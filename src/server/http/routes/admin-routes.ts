import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { desc, eq } from 'drizzle-orm';
import type { AdminSystemStatus, NavCountsResponse } from '../../../shared/contracts/api';
import {
  merchantDecisionSchema,
  moderationDecisionSchema,
  reportResolveSchema,
  submitInspectionReportSchema,
} from '../../../shared/contracts/api';
import { listingReports, listings, users } from '../../db/schema';
import {
  listAdminInspections,
  submitInspectionReport,
} from '../../services/inspection-service';
import { archiveExpiredListings } from '../../services/inventory-service';
import {
  decideMerchantApplication,
  moderateListing,
  resolveListingReport,
} from '../../services/listing-service';
import { deleteAccount } from '../../services/account-deletion';
import {
  issueInvite,
  listInvitations,
  listRecentPhoneConfirmations,
  lookupInvite,
  revokeInvite,
} from '../../services/invitations';
import { confirmSender } from '../../services/staff-confirmation';
import { getAuthenticatedUser, requireStaff, type AppDependencies } from '../context';

const lastBackupByDb = new WeakMap<Database.Database, string>();

let cachedAppVersion: string | null = null;
function readAppVersion(): string {
  if (cachedAppVersion) return cachedAppVersion;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as {
      version?: string;
    };
    cachedAppVersion = pkg.version || '0.1.0';
  } catch {
    cachedAppVersion = '0.1.0';
  }
  return cachedAppVersion;
}

function resolveDataDir(deps: AppDependencies): string | null {
  if (deps.config?.dataDir) return deps.config.dataDir;
  if (deps.sqlite.name && deps.sqlite.name !== ':memory:') {
    return path.dirname(deps.sqlite.name);
  }
  return null;
}

function resolveLastBackupAt(deps: AppDependencies, dataDir: string | null): string | null {
  const inMemory = lastBackupByDb.get(deps.sqlite);
  if (inMemory) return inMemory;
  if (!dataDir) return null;
  try {
    const val = fs.readFileSync(path.join(dataDir, '.last-backup-at'), 'utf8').trim();
    return val || null;
  } catch {
    return null;
  }
}

async function computeDirectoryBytes(dirPath: string): Promise<number | null> {
  try {
    const stat = await fsp.stat(dirPath);
    if (!stat.isDirectory()) return 0;
  } catch {
    return 0;
  }
  try {
    let total = 0;
    const entries = await fsp.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += (await computeDirectoryBytes(fullPath)) ?? 0;
      } else if (entry.isFile()) {
        const st = await fsp.stat(fullPath);
        total += st.size;
      }
    }
    return total;
  } catch {
    return null;
  }
}

async function computeDbSizeBytes(deps: AppDependencies, dataDir: string | null): Promise<number> {
  const basePath =
    deps.sqlite.name && deps.sqlite.name !== ':memory:'
      ? deps.sqlite.name
      : dataDir
        ? path.join(dataDir, 'jenin.db')
        : null;
  if (!basePath) return 0;
  let total = 0;
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      const st = await fsp.stat(basePath + suffix);
      total += st.size;
    } catch {
      // File may not exist
    }
  }
  return total;
}

function scalarCount(sqlite: Database.Database, sqlText: string, ...args: unknown[]): number {
  const value = sqlite.prepare(sqlText).pluck().get(...args);
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

const ALLOWED_MODERATION_STATUSES = new Set([
  'pending_review',
  'active',
  'rejected',
  'archived',
] as const);

export function registerAdminRoutes(app: Hono, deps: AppDependencies): void {
  app.get('/api/nav-counts', (c) => {
    const user = getAuthenticatedUser(c, deps);
    if (!user) {
      return c.json({ error: 'يرجى تسجيل الدخول أولاً.' }, 401);
    }
    const nowIso = (deps.now ?? (() => new Date()))().toISOString();
    const unreadNotifications = scalarCount(
      deps.sqlite,
      `SELECT COUNT(*) FROM notification_events
       WHERE recipient_user_id = ? AND delivery_status = 'delivered' AND read_at IS NULL`,
      user.id,
    );
    const cartItems = scalarCount(
      deps.sqlite,
      'SELECT COALESCE(SUM(quantity), 0) FROM cart_items WHERE user_id = ?',
      user.id,
    );
    const unreadMessages = scalarCount(
      deps.sqlite,
      `SELECT COUNT(*) FROM notification_events
       WHERE recipient_user_id = ? AND category = 'messages' AND delivery_status = 'delivered' AND read_at IS NULL`,
      user.id,
    );

    let admin: NavCountsResponse['admin'] = null;
    if (user.role === 'staff' || user.role === 'admin') {
      const pendingListings = scalarCount(
        deps.sqlite,
        "SELECT COUNT(*) FROM listings WHERE moderation_status = 'pending_review'",
      );
      const pendingMerchants = scalarCount(
        deps.sqlite,
        "SELECT COUNT(*) FROM users WHERE merchant_application_status = 'pending'",
      );
      const pendingReports = scalarCount(
        deps.sqlite,
        "SELECT COUNT(*) FROM listing_reports WHERE status = 'open'",
      );
      const pendingPayments = scalarCount(
        deps.sqlite,
        "SELECT COUNT(*) FROM financial_operations WHERE status = 'failed' OR (status = 'pending' AND error_text IS NOT NULL)",
      );
      const openDisputes = scalarCount(
        deps.sqlite,
        "SELECT COUNT(*) FROM dispute_cases WHERE status IN ('open_awaiting_response', 'responded_under_review', 'appealed')",
      );
      const pendingPhoneRequests = scalarCount(
        deps.sqlite,
        'SELECT COUNT(*) FROM otp_challenges WHERE staff_confirmed = 0 AND consumed_at IS NULL AND expires_at > ?',
        nowIso,
      );
      const ordersAtHub = scalarCount(
        deps.sqlite,
        "SELECT COUNT(*) FROM orders WHERE custody_status = 'at_hub' AND status NOT IN ('completed', 'cancelled')",
      );
      admin = {
        pendingListings,
        pendingMerchants,
        pendingReports,
        pendingPayments,
        openDisputes,
        pendingPhoneRequests,
        ordersAtHub,
        totalActionable:
          pendingListings +
          pendingMerchants +
          pendingReports +
          pendingPayments +
          openDisputes +
          pendingPhoneRequests +
          ordersAtHub,
      };
    }

    const payload: NavCountsResponse = {
      unreadNotifications,
      cartItems,
      unreadMessages,
      admin,
    };
    return c.json(payload);
  });

  app.get('/api/admin/moderation/listings', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    archiveExpiredListings(deps.sqlite, (deps.now ?? (() => new Date()))().toISOString());

    const statusParam = c.req.query('status') || 'pending_review';
    const statusFilter = ALLOWED_MODERATION_STATUSES.has(
      statusParam as 'pending_review' | 'active' | 'rejected' | 'archived',
    )
      ? (statusParam as 'pending_review' | 'active' | 'rejected' | 'archived')
      : 'pending_review';

    const rows = deps.db
      .select({
        id: listings.id,
        titleAr: listings.titleAr,
        category: listings.category,
        sellerChannel: listings.sellerChannel,
        listingType: listings.listingType,
        serviceMode: listings.serviceMode,
        priceAgorot: listings.priceAgorot,
        regularPriceAgorot: listings.regularPriceAgorot,
        discountPct: listings.discountPct,
        area: listings.area,
        moderationStatus: listings.moderationStatus,
        archiveReason: listings.archiveReason,
        managedIntakeAt: listings.managedIntakeAt,
        createdAt: listings.createdAt,
        sellerAlias: users.aliasName,
        shopName: users.shopName,
        isApprovedMerchant: users.isApprovedMerchant,
      })
      .from(listings)
      .innerJoin(users, eq(listings.sellerId, users.id))
      .where(eq(listings.moderationStatus, statusFilter))
      .orderBy(desc(listings.createdAt))
      .all();

    return c.json({ items: rows });
  });

  app.post('/api/admin/moderation/listings/:id/decision', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = moderationDecisionSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'قرار غير صالح.' }, 400);
    }

    const res = moderateListing(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      {
        listingId: c.req.param('id'),
        reviewerId: staffOrRes.id,
        decision: parsed.data.decision,
        note: parsed.data.note,
        markInspected: parsed.data.markInspected,
      },
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ moderationStatus: res.moderationStatus });
  });

  app.get('/api/admin/merchants', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const rows = deps.db
      .select({
        id: users.id,
        aliasName: users.aliasName,
        shopName: users.shopName,
        area: users.area,
        merchantProofNote: users.merchantProofNote,
        merchantApplicationStatus: users.merchantApplicationStatus,
        isApprovedMerchant: users.isApprovedMerchant,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.merchantApplicationStatus, 'pending'))
      .all();

    return c.json({ items: rows });
  });

  app.post('/api/admin/merchants/:userId/decision', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = merchantDecisionSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'قرار غير صالح.' }, 400);
    }

    const res = decideMerchantApplication(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      { targetUserId: c.req.param('userId'), decision: parsed.data.decision },
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ isApprovedMerchant: res.isApprovedMerchant });
  });

  app.get('/api/admin/reports', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const rows = deps.db
      .select({
        id: listingReports.id,
        listingId: listingReports.listingId,
        listingTitle: listings.titleAr,
        reason: listingReports.reason,
        details: listingReports.details,
        status: listingReports.status,
        createdAt: listingReports.createdAt,
      })
      .from(listingReports)
      .innerJoin(listings, eq(listingReports.listingId, listings.id))
      .orderBy(desc(listingReports.createdAt))
      .all();

    return c.json({ items: rows });
  });

  app.post('/api/admin/reports/:id/resolve', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = reportResolveSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات القرار غير صالحة.' }, 400);
    }

    const res = resolveListingReport(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      {
        reportId: c.req.param('id'),
        reviewerId: staffOrRes.id,
        resolution: parsed.data.resolution,
        note: parsed.data.note,
        archiveListing: parsed.data.archiveListing,
        flagSeller: parsed.data.flagSeller,
      },
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ ok: true });
  });

  app.get('/api/admin/inspections', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    const items = listAdminInspections({ db: deps.db, sqlite: deps.sqlite, now: deps.now });
    return c.json({ items });
  });

  app.post('/api/admin/inspections/:id/report', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = submitInspectionReportSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات التقرير غير صالحة.' }, 400);
    }

    const res = submitInspectionReport(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        now: deps.now,
        decisionWindowHours: deps.config?.inspectionDecisionHours,
      },
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ inspection: res.inspection });
  });

  app.get('/api/admin/phone-confirmations', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    return c.json({ items: listRecentPhoneConfirmations(deps.sqlite, 10) });
  });

  app.post('/api/admin/phone-confirmations', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    const raw = await c.req.json().catch(() => null);
    const parsed = z.object({
      reference: z.string().trim().min(5).max(80),
      senderPhone: z.string().trim().min(6).max(30),
      note: z.string().trim().max(160).optional(),
    }).safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'أدخل المرجع الوارد ورقم المرسل مع رمز الدولة.' }, 400);
    }
    const confirmed = confirmSender(
      deps.sqlite,
      parsed.data.reference,
      parsed.data.senderPhone,
      (deps.now ?? (() => new Date()))(),
      { actor: staffOrRes.id, note: parsed.data.note || 'تأكيد عبر لوحة الإدارة' },
    );
    if (!confirmed) {
      return c.json({ error: 'لم يتطابق الرقم أو المرجع مع طلب حالي نشط. تحقق من بادئة +970 أو +972.' }, 409);
    }
    return c.json({ ok: true });
  });

  app.get('/api/admin/invitations', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'إدارة الدعوات للمدير فقط.' }, 403);
    const now = (deps.now ?? (() => new Date()))();
    return c.json({ items: listInvitations(deps.sqlite, now) });
  });

  app.post('/api/admin/invitations', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'إدارة الدعوات للمدير فقط.' }, 403);
    if (!deps.config?.inviteOnly) {
      return c.json({ error: 'نظام الدعوات غير مفعّل على هذا الخادم.' }, 409);
    }
    const raw = await c.req.json().catch(() => null);
    const parsed = z.object({ note: z.string().trim().max(160).optional() }).safeParse(raw ?? {});
    const note = parsed.success ? parsed.data.note : undefined;
    const now = (deps.now ?? (() => new Date()))();
    const { id, token, expiresAt } = issueInvite(deps.sqlite, note, now);
    const origin = new URL(c.req.url).origin;
    return c.json({ id, inviteUrl: `${origin}/auth#invite=${token}`, expiresAt }, 201);
  });

  app.get('/api/admin/invitations/lookup', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'إدارة الدعوات للمدير فقط.' }, 403);
    const phone = c.req.query('phone') ?? '';
    const found = lookupInvite(deps.sqlite, phone);
    if (!found) return c.json({ error: 'لا يوجد حساب مسجّل بهذا الرقم.' }, 404);
    return c.json({
      item: { ...found, access: found.invitationId ? 'invited' : 'revoked_or_uninvited' },
    });
  });

  const handleRevokeInvitation = (c: Context) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'إدارة الدعوات للمدير فقط.' }, 403);
    const id = c.req.param('id');
    if (!id) return c.json({ error: 'الدعوة غير موجودة.' }, 404);
    const ownerId = deps.sqlite.prepare<[string], string | null>(
      'SELECT user_id FROM pilot_invitations WHERE id = ?',
    ).pluck().get(id);
    if (ownerId && ownerId === staffOrRes.id) {
      return c.json({ error: 'لا يمكنك سحب دعوة حسابك الإداري الحالي.' }, 409);
    }
    const now = (deps.now ?? (() => new Date()))();
    if (!revokeInvite(deps.sqlite, id, now)) {
      return c.json({ error: 'الدعوة غير موجودة.' }, 404);
    }
    return c.json({ ok: true });
  };

  app.delete('/api/admin/invitations/:id', handleRevokeInvitation);
  app.post('/api/admin/invitations/:id/revoke', handleRevokeInvitation);

  app.get('/api/admin/backup', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'النسخ الاحتياطي للمدير فقط.' }, 403);

    const nowIso = (deps.now ?? (() => new Date()))().toISOString();
    const stamp = nowIso.replace(/[:.]/g, '-');
    const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'jenin-backup-'));
    const tempPath = path.join(tempDir, 'jenin.sqlite');
    try {
      await deps.sqlite.backup(tempPath);
      const snapshotDb = new Database(tempPath, { fileMustExist: true, readonly: true });
      try {
        const integrity = snapshotDb.pragma('integrity_check', { simple: true });
        if (integrity !== 'ok') {
          return c.json({ error: 'فشل فحص سلامة النسخة الاحتياطية.' }, 500);
        }
      } finally {
        snapshotDb.close();
      }
      const bytes = await fsp.readFile(tempPath);
      lastBackupByDb.set(deps.sqlite, nowIso);
      const dataDir = resolveDataDir(deps);
      if (dataDir) {
        await fsp.writeFile(path.join(dataDir, '.last-backup-at'), nowIso, 'utf8').catch(() => undefined);
      }
      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="jenin-marketplace-${stamp}.sqlite"`,
          'Cache-Control': 'no-store',
        },
      });
    } finally {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  app.get('/api/admin/system-status', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'حالة النظام للمدير فقط.' }, 403);

    const dataDir = resolveDataDir(deps);
    const dbSizeBytes = await computeDbSizeBytes(deps, dataDir);
    const uploadsBytes = dataDir ? ((await computeDirectoryBytes(path.join(dataDir, 'uploads'))) ?? 0) : 0;
    const dataDirBytes = dataDir ? await computeDirectoryBytes(dataDir) : null;

    let diskFreeBytes: number | null = null;
    let diskTotalBytes: number | null = null;
    if (dataDir && typeof fsp.statfs === 'function') {
      try {
        const fsStats = await fsp.statfs(dataDir);
        diskFreeBytes = Number(fsStats.bavail) * Number(fsStats.bsize);
        diskTotalBytes = Number(fsStats.blocks) * Number(fsStats.bsize);
      } catch {
        diskFreeBytes = null;
        diskTotalBytes = null;
      }
    }

    const status: AdminSystemStatus = {
      uptimeSeconds: Math.floor(process.uptime()),
      version: readAppVersion(),
      nodeVersion: process.version,
      dataDirBytes,
      diskFreeBytes,
      diskTotalBytes,
      dbSizeBytes,
      uploadsBytes,
      bootstrapTokenConfigured: Boolean(deps.config?.adminBootstrapToken),
      whatsappAutoVerifyConfigured: Boolean(deps.config?.whatsappAppSecret),
      lastBackupAt: resolveLastBackupAt(deps, dataDir),
    };
    return c.json(status);
  });

  app.post('/api/admin/invitations/delete-revoked-user', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'إدارة الدعوات للمدير فقط.' }, 403);
    const raw = await c.req.json().catch(() => null);
    const parsed = z.object({
      phone: z.string().trim().min(6).max(30),
      confirm: z.literal(true),
    }).safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'أدخل رقم الهاتف وأكّد الحذف.' }, 400);
    }
    const found = lookupInvite(deps.sqlite, parsed.data.phone);
    if (!found) return c.json({ error: 'لا يوجد حساب مسجّل بهذا الرقم.' }, 404);
    if (found.role !== 'user') return c.json({ error: 'لا يمكن حذف حساب الإدارة.' }, 403);
    if (found.invitationId) return c.json({ error: 'اسحب الدعوة أولاً قبل حذف الحساب.' }, 409);
    if (!deleteAccount(deps.sqlite, found.userId, (deps.now ?? (() => new Date()))().toISOString())) {
      return c.json({ error: 'تعذّر الحذف لوجود معاملات أو التزامات معلّقة.' }, 409);
    }
    return c.json({ ok: true, deletedUserId: found.userId });
  });
}
