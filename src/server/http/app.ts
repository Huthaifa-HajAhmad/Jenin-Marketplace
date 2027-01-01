import { registerPasswordRoutes } from './routes/password-routes';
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
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { CONDITION_META } from '../../domain/listings/rules';
import { formatShekels } from '../../shared/arabic/normalize';
import { SimulatedCashCollectionAdapter, StaffReceipts } from '../adapters/cash-collection';
import { getPublicListingById, type PublicListingDto } from '../services/listing-search';
import { palettes } from '../../shared/storefront-palettes';
import { getAuthenticatedUser, guestAuthMeta, isInviteOnly, isVerifiedAccount, createCsrfOriginMiddleware, resolveStorefrontTheme, type AppDependencies } from './context';
import { registerAdminRoutes } from './routes/admin-routes';
import { registerAdminsRoutes } from './routes/admins-routes';
import { registerGoogleRoutes } from './routes/google-routes';
import { registerAuthRoutes } from './routes/auth-routes';
import { registerWhatsappWebhookRoutes } from './routes/whatsapp-webhook-routes';
import { registerCommerceRoutes } from './routes/commerce-routes';
import { registerAdminOrdersRoutes } from './routes/admin-orders-routes';
import { registerFulfillmentRoutes } from './routes/fulfillment-routes';
import { registerListingRoutes } from './routes/listing-routes';
import { registerShopRoutes } from './routes/shop-routes';
import { registerOperations } from './operations';
import { createSecurityHeadersMiddleware } from './security-headers';
import { createThrottledMaintenance } from '../services/maintenance';
import { deliverQueuedNotifications } from '../services/notification-delivery';
import { invitationRequired } from '../services/invitations';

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
  // Send the public palette with the page so rendering does not wait for the account request.
  const withTheme = (html: string) => {
    const id = resolveStorefrontTheme(deps.sqlite);
    const p = palettes.find(option => option.id === id) ?? palettes[0];
    const colors = `--store-brand:${p.brand};--store-canvas:${p.canvas};--store-tint:${p.tint}`;
    return html.replace('<html ', `<html data-storefront="${p.id}" data-palette="${p.id}" style="${colors}" `)
      .replace('name="theme-color" content="#193f33"', `name="theme-color" content="${p.brand}"`);
  };
  const app = new Hono();
  app.use('*', createSecurityHeadersMiddleware(deps));
  app.use('*', compress());
  if (deps.config?.enableLazyMaintenance) {
    const uploadsDir = deps.config.dataDir ? path.join(deps.config.dataDir, 'uploads') : undefined;
    const throttled = createThrottledMaintenance({
      db: deps.db,
      sqlite: deps.sqlite,
      imageStorage: deps.imageStorage,
      pushProvider: deps.pushProvider,
      uploadsDir,
    });
    app.use('*', async (_c, next) => {
      throttled.maybeRun();
      await next();
    });
  }
  const cashProvider = deps.config?.staffReceipts
    ? new StaffReceipts(deps.config.pilotPayments === 'cash_only')
    : deps.cashProvider ?? new SimulatedCashCollectionAdapter();

  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    await next();
    // A change by one member (a message, a confirmed order) reaches the other member's phone right away.
    if (deps.pushProvider && c.req.method !== 'GET' && c.res.ok) {
      deliverQueuedNotifications(deps, (deps.now ?? (() => new Date()))());
    }
  });

  const uploadBodyLimit = bodyLimit({
    maxSize: 10 * 1024 * 1024,
    onError: (c) => c.json({ error: 'حجم الملف يتجاوز الحد الأقصى المسموح (10 ميجابايت).' }, 413),
  });
  const jsonBodyLimit = bodyLimit({
    maxSize: 256 * 1024,
    onError: (c) => c.json({ error: 'حجم الطلب يتجاوز الحد الأقصى المسموح.' }, 413),
  });
  app.use('/api/*', (c, next) =>
    c.req.path.startsWith('/api/uploads/') ? uploadBodyLimit(c, next) : jsonBodyLimit(c, next),
  );

  registerOperations(app, deps);
  registerWhatsappWebhookRoutes(app, deps);
  app.use('/api/*', createCsrfOriginMiddleware(deps));

  const signIn = new Set(['/api/auth/google', '/api/auth/google/complete', '/api/auth/google/pending', '/api/auth/request-otp', '/api/auth/verify-otp', '/api/auth/password-sign-in', '/api/auth/logout', '/api/webhooks/whatsapp']);
  app.use('*', async (c, next) => {
    if (!isInviteOnly(deps)) return next();
    const route = c.req.path;
    if (signIn.has(route)) return next();
    // The help page is open to everyone, and it says where the shop is and how to reach it.
    if (route === '/api/shop' && c.req.method === 'GET') return next();
    if (route === '/api/admin/maintenance/run' && c.req.header('authorization')?.startsWith('Bearer ')) {
      return next();
    }
    const api = route.startsWith('/api/') || route.startsWith('/uploads/');
    if (!api && route !== '/' && !route.startsWith('/items/')) return next();
    c.header('Cache-Control', 'private, no-store');
    const user = getAuthenticatedUser(c, deps);
    if (user && deps.sqlite.prepare('SELECT 1 FROM pilot_invitations WHERE user_id = ?').get(user.id)) {
      return next();
    }
    if (route === '/api/auth/me') return c.json(guestAuthMeta(c, deps));
    if (!api) return c.redirect('/auth');
    return c.json({ error: invitationRequired.error }, 403);
  });

  registerAuthRoutes(app, deps);
  registerGoogleRoutes(app, deps);
  registerPasswordRoutes(app, deps);
  registerListingRoutes(app, deps);
  registerCommerceRoutes(app, deps);
  registerAdminOrdersRoutes(app, deps);
  registerFulfillmentRoutes(app, deps, cashProvider);
  registerRefundRoutes(app, deps, cashProvider);
  registerDisputeRoutes(app, deps);
  registerReviewRoutes(app, deps);
  registerAdminRoutes(app, deps);
  registerAdminsRoutes(app, deps);
  registerPaymentReview(app, deps);
  registerDonationRoutes(app, deps);
  registerNotificationRoutes(app, deps);
  registerReportRoutes(app, deps);
  registerShopRoutes(app, deps);

  app.get('/uploads/:key', async (c) => {
    const key = c.req.param('key');
    const nowIso = (deps.now ?? (() => new Date()))().toISOString();
    const photo = deps.sqlite.prepare(`
      SELECT p.uploader_id, l.id, l.seller_id, l.listing_type, l.moderation_status, l.expires_at
      FROM listing_photos p
      LEFT JOIN listings l ON l.id = p.listing_id
      WHERE p.display_key = ? OR p.thumb_key = ?
    `).get(key, key) as
      | {
          uploader_id: string;
          id: string;
          seller_id: string;
          listing_type: 'sale' | 'donation';
          moderation_status: string;
          expires_at: string;
        }
      | {
          uploader_id: string;
          id: null;
          seller_id: null;
          listing_type: null;
          moderation_status: null;
          expires_at: null;
        }
      | undefined;
    if (!photo) return c.notFound();
    const isPublicSalePhoto =
      photo.listing_type === 'sale' &&
      photo.moderation_status === 'active' &&
      photo.expires_at > nowIso;
    if (!isPublicSalePhoto) {
      const user = getAuthenticatedUser(c, deps);
      if (!user || !isVerifiedAccount(deps.sqlite, user) || !user.isAdultConfirmed) return c.notFound();
      const staff = user.role === 'staff' || user.role === 'admin';
      if (!staff) {
        if (photo.id === null && photo.uploader_id !== user.id) return c.notFound();
        if (photo.id && photo.listing_type === 'donation' && !getPrivateDonationListingDetail(deps, user.id, photo.id)) {
          return c.notFound();
        }
        if (photo.id && photo.listing_type === 'sale' && photo.seller_id !== user.id && photo.uploader_id !== user.id) {
          const hasParticipantLink = deps.sqlite.prepare(`
            SELECT 1 FROM order_items oi JOIN orders o ON o.id = oi.order_id
              WHERE oi.listing_id = ? AND o.buyer_id = ?
            UNION
            SELECT 1 FROM inspection_requests
              WHERE listing_id = ? AND requester_id = ?
            UNION
            SELECT 1 FROM threads
              WHERE listing_id = ? AND buyer_id = ?
            LIMIT 1
          `).get(photo.id, user.id, photo.id, user.id, photo.id, user.id);
          if (!hasParticipantLink) return c.notFound();
        }
      }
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
          'Cache-Control': !isPublicSalePhoto || isInviteOnly(deps)
            ? 'private, no-store' : 'public, max-age=31536000, immutable',
        },
      });
    } catch {
      return c.json({ error: 'رابط الصورة غير صالح.' }, 400);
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
        const injected = html.replace(/<title>.*?<\/title>/s, () => ogTags);
        c.header('Cache-Control', 'no-cache');
        return c.html(withTheme(injected));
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
            const normalizedPath = reqPath.replace(/\\/g, '/');
            const headers: Record<string, string> = {
              'Content-Type': contentTypeForStatic(resolved),
            };
            if (normalizedPath.startsWith('assets/')) {
              headers['Cache-Control'] = 'public, max-age=31536000, immutable';
            } else if (
              normalizedPath === 'index.html' ||
              normalizedPath === 'sw.js' ||
              normalizedPath === 'app.webmanifest'
            ) {
              headers['Cache-Control'] = 'no-cache';
            }
            if (normalizedPath === 'index.html') return new Response(withTheme(bytes.toString('utf8')), { headers });
            return new Response(new Uint8Array(bytes), {
              status: 200,
              headers,
            });
          }
        } catch {
          // Fall back to index.html for SPA routes
        }
      }

      try {
        const indexHtml = await fs.readFile(path.join(distRoot, 'index.html'), 'utf8');
        c.header('Cache-Control', 'no-cache');
        return c.html(withTheme(indexHtml));
      } catch {
        return next();
      }
    });
  }

  return app;
}
