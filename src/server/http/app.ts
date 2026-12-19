import { registerPaymentReview } from './routes/payment-review';
import { getPrivateDonationListingDetail } from '../services/donation-queries';
import { registerDonationRoutes } from './routes/donation-routes';
import { registerNotificationRoutes } from './routes/notification-routes';
import { registerReportRoutes } from './routes/report-routes';
import { registerDisputeRoutes } from './routes/dispute-routes';
import { registerReviewRoutes } from './routes/review-routes';
import { registerRefundRoutes } from './routes/refund-routes';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { CONDITION_META } from '../../domain/listings/rules';
import { formatShekels } from '../../shared/arabic/normalize';
import { SimulatedCashCollectionAdapter } from '../adapters/cash-collection';
import { getPublicListingById, type PublicListingDto } from '../services/listing-search';
import { getAuthenticatedUser, createCsrfOriginMiddleware, type AppDependencies } from './context';
import { registerAdminRoutes } from './routes/admin-routes';
import { registerAuthRoutes } from './routes/auth-routes';
import { registerCommerceRoutes } from './routes/commerce-routes';
import { registerFulfillmentRoutes } from './routes/fulfillment-routes';
import { registerListingRoutes } from './routes/listing-routes';

export type { AppDependencies } from './context';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildOpenGraphTags(listing: PublicListingDto, originUrl: string): string {
  const priceLabel =
    listing.listingType === 'donation' ? 'تبرع مجاني' : formatShekels(listing.priceAgorot);
  const conditionLabel = CONDITION_META[listing.condition]?.ar ?? listing.condition;
  const title = `${listing.titleAr} — ${priceLabel} | سوق جنين للملابس`;
  const description = `${conditionLabel} • المقاس: ${listing.sizeLabel} • ${listing.area}`;
  const firstThumb = listing.photos[0]?.displayUrl ?? listing.photos[0]?.thumbUrl;
  const imageTag = firstThumb
    ? `<meta property="og:image" content="${escapeHtml(new URL(firstThumb, originUrl).toString())}" />`
    : '';
  const itemUrl = new URL(`/items/${listing.id}`, originUrl).toString();

  return [
    `<title>${escapeHtml(title)}</title>`,
    `<meta property="og:type" content="product" />`,
    `<meta property="og:locale" content="ar_PS" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${escapeHtml(itemUrl)}" />`,
    imageTag,
  ]
    .filter(Boolean)
    .join('\n    ');
}

function contentTypeForStatic(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.js' || ext === '.mjs') return 'application/javascript; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.webmanifest') return 'application/manifest+json; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'application/octet-stream';
}

export function createApp(deps: AppDependencies): Hono {
  const app = new Hono();
  const cashProvider = deps.cashProvider ?? new SimulatedCashCollectionAdapter();

  app.use('/api/*', createCsrfOriginMiddleware(deps));
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    await next();
  });

  app.get('/api/health', (c) => {
    return c.json({ ok: true, service: 'jenin-marketplace' });
  });

  registerAuthRoutes(app, deps);
  registerListingRoutes(app, deps);
  registerCommerceRoutes(app, deps);
  registerFulfillmentRoutes(app, deps, cashProvider);
  registerRefundRoutes(app, deps, cashProvider);
  registerDisputeRoutes(app, deps);
  registerReviewRoutes(app, deps);
  registerAdminRoutes(app, deps);
  registerPaymentReview(app, deps);
  registerDonationRoutes(app, deps);
  registerNotificationRoutes(app, deps);
  registerReportRoutes(app, deps);

  app.get('/uploads/:key', async (c) => {
    const key = c.req.param('key');
    const photo = deps.sqlite.prepare(`
      SELECT p.uploader_id, l.id, l.listing_type FROM listing_photos p LEFT JOIN listings l ON l.id = p.listing_id
      WHERE p.display_key = ? OR p.thumb_key = ?
    `).get(key, key) as { id: string; listing_type: 'sale' | 'donation' } | { id: null; listing_type: null; uploader_id: string } | undefined;
    if (!photo) return c.notFound();
    if (photo.listing_type !== 'sale') {
      const user = getAuthenticatedUser(c, deps);
      if (!user?.phoneVerified || !user.isAdultConfirmed) return c.notFound();
      const staff = user.role === 'staff' || user.role === 'admin';
      if (!staff && photo.id === null && photo.uploader_id !== user.id) return c.notFound();
      if (!staff && photo.id && !getPrivateDonationListingDetail(deps, user.id, photo.id)) return c.notFound();
    }
    try {
      const obj = await deps.imageStorage.get(key);
      if (!obj) {
        return c.notFound();
      }
      return new Response(new Uint8Array(obj.data), {
        status: 200,
        headers: {
          'Content-Type': obj.contentType,
          'Cache-Control': photo.listing_type !== 'sale' ? 'private, no-store' : 'public, max-age=31536000, immutable',
        },
      });
    } catch {
      return c.json({ error: 'Invalid upload key' }, 400);
    }
  });

  // Dynamic Open Graph tags for WhatsApp/Facebook garment link previews
  app.get('/items/:id', async (c, next) => {
    const accept = c.req.header('accept') ?? '';
    if (!accept.includes('text/html')) {
      return next();
    }

    const now = (deps.now ?? (() => new Date()))();
    const listing = getPublicListingById(deps.sqlite, c.req.param('id'), null, now);
    const origin = new URL(c.req.url).origin;
    const ogTags = listing
      ? buildOpenGraphTags(listing, origin)
      : '<title>سوق جنين للملابس</title>';

    if (deps.webDistDir) {
      const indexPath = path.join(deps.webDistDir, 'index.html');
      try {
        const html = await fs.readFile(indexPath, 'utf8');
        const injected = html.replace(/<title>.*?<\/title>/s, ogTags);
        return c.html(injected);
      } catch {
        // Fall through to minimal HTML preview when dist/web is absent (e.g. unit/integration tests)
      }
    }

    return c.html(`<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    ${ogTags}
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`);
  });

  if (deps.webDistDir) {
    const distRoot = path.resolve(deps.webDistDir);
    app.get('*', async (c, next) => {
      if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/uploads/')) {
        return next();
      }
      const reqPath = c.req.path === '/' ? 'index.html' : c.req.path.replace(/^\/+/, '');
      const resolved = path.resolve(distRoot, reqPath);
      if (resolved.startsWith(distRoot + path.sep) || resolved === distRoot) {
        try {
          const stat = await fs.stat(resolved);
          if (stat.isFile()) {
            const bytes = await fs.readFile(resolved);
            return new Response(new Uint8Array(bytes), {
              status: 200,
              headers: { 'Content-Type': contentTypeForStatic(resolved) },
            });
          }
        } catch {
          // Fall back to index.html for SPA routes
        }
      }

      try {
        const indexHtml = await fs.readFile(path.join(distRoot, 'index.html'), 'utf8');
        return c.html(indexHtml);
      } catch {
        return next();
      }
    });
  }

  return app;
}
