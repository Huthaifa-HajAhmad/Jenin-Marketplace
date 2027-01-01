import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { DEFAULT_ACCEPTED_OFFER_CHECKOUT_HOURS, DEFAULT_INSPECTION_DECISION_HOURS } from '../../../domain/inventory/rules';
import { DEFAULT_MERCHANT_RETURN_WINDOW_HOURS, DEFAULT_PERSONAL_RETURN_WINDOW_HOURS } from '../../../domain/settlement/ledger';
import type { AdminSystemStatus, PendingPhoneRequestsResponse } from '../../../shared/contracts/api';
import { createBackupArchiveStream } from '../../backup';
import { DEFAULT_INSPECTION_COMPLETION_HOURS } from '../../services/inspection-service';
import { runMaintenance } from '../../services/maintenance';
import { sha256Hex } from '../../services/phone-requests';
import { recordRateLimitHit } from '../../services/rate-limit';
import { DEFAULT_BANK_TRANSFER_FEE_AGOROT } from '../../services/settlement-service';
import { deleteAccount } from '../../services/account-deletion';
import { issueInvite, listInvitations, listRecentPhoneConfirmations, lookupInvite, revokeInvite } from '../../services/invitations';
import { confirmSender, isAdminPhone, listPendingPhoneRequests } from '../../services/staff-confirmation';
import { isInviteOnly, requireStaff, resolveClientKey, resolveParcelDeliveryFeeAgorot, type AppDependencies } from '../context';
import { updateStorefrontThemeSchema } from '../../../shared/contracts/storefront-theme';
import { wholeNumber } from '../../../shared/contracts/zod3-behaviour';
import { computeDbSizeBytes, computeDirectoryBytes, lastBackupByDb, readAppVersion, resolveDataDir, resolveLastBackupAt } from './admin-helpers';

export function registerAdminPilotOpsRoutes(app: Hono, deps: AppDependencies): void {
  app.get('/api/admin/phone-requests', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    const items = listPendingPhoneRequests(deps.sqlite, (deps.now ?? (() => new Date()))());
    return c.json({ items } satisfies PendingPhoneRequestsResponse);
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
    if (staffOrRes.role !== 'admin' && isAdminPhone(deps.sqlite, parsed.data.senderPhone)) {
      return c.json({ error: 'هذا رقم المدير. لا يؤكده إلا المدير نفسه.' }, 403);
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

  app.put('/api/admin/invitations/mode', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'إدارة الدعوات للمدير فقط.' }, 403);
    const parsed = z.object({ inviteOnly: z.boolean() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'بيانات غير صالحة.' }, 400);
    const nowIso = (deps.now ?? (() => new Date()))().toISOString();
    deps.sqlite
      .prepare(
        `INSERT INTO app_settings (id, invite_only, updated_by_id, updated_at)
         VALUES (1, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           invite_only = excluded.invite_only,
           updated_by_id = excluded.updated_by_id,
           updated_at = excluded.updated_at`,
      )
      .run(parsed.data.inviteOnly ? 1 : 0, staffOrRes.id, nowIso);
    return c.json({ inviteOnly: parsed.data.inviteOnly });
  });

  app.put('/api/admin/settings/delivery-fee', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'تعديل أجرة التوصيل للمدير فقط.' }, 403);
    const parsed = z.object({
      parcelDeliveryFeeAgorot: wholeNumber().min(0).max(100_000).refine(
        (v) => v % 100 === 0,
        'أدخل أجرة التوصيل بالشيكل الكامل.',
      ),
    }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'قيمة غير صالحة.' }, 400);
    const nowIso = (deps.now ?? (() => new Date()))().toISOString();
    deps.sqlite
      .prepare(
        `INSERT INTO app_settings (id, parcel_delivery_fee_agorot, updated_by_id, updated_at)
         VALUES (1, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           parcel_delivery_fee_agorot = excluded.parcel_delivery_fee_agorot,
           updated_by_id = excluded.updated_by_id,
           updated_at = excluded.updated_at`,
      )
      .run(parsed.data.parcelDeliveryFeeAgorot, staffOrRes.id, nowIso);
    return c.json({ parcelDeliveryFeeAgorot: parsed.data.parcelDeliveryFeeAgorot });
  });

  app.put('/api/admin/settings/theme', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'تغيير ألوان المتجر للمدير فقط.' }, 403);
    const parsed = updateStorefrontThemeSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'قيمة غير صالحة.' }, 400);
    const nowIso = (deps.now ?? (() => new Date()))().toISOString();
    deps.sqlite
      .prepare(
        `INSERT INTO app_settings (id, theme, updated_by_id, updated_at)
         VALUES (1, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           theme = excluded.theme,
           updated_by_id = excluded.updated_by_id,
           updated_at = excluded.updated_at`,
      )
      .run(parsed.data.theme, staffOrRes.id, nowIso);
    return c.json({ theme: parsed.data.theme });
  });

  app.post('/api/admin/invitations', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'إدارة الدعوات للمدير فقط.' }, 403);
    if (!isInviteOnly(deps)) {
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
    const dataDir = resolveDataDir(deps);
    if (c.req.query('format') === 'sqlite') {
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
    }

    const uploadsDir = dataDir ? path.join(dataDir, 'uploads') : '';
    const { stream } = await createBackupArchiveStream(deps.sqlite, uploadsDir);
    lastBackupByDb.set(deps.sqlite, nowIso);
    if (dataDir) {
      await fsp.writeFile(path.join(dataDir, '.last-backup-at'), nowIso, 'utf8').catch(() => undefined);
    }
    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Disposition': `attachment; filename="jenin-marketplace-${stamp}.tar.gz"`,
        'Cache-Control': 'no-store',
      },
    });
  });

  app.post('/api/admin/maintenance/run', async (c) => {
    const now = (deps.now ?? (() => new Date()))();
    const authHeader = c.req.header('authorization') ?? '';
    let authorized = false;
    if (authHeader.startsWith('Bearer ')) {
      const clientKey = resolveClientKey(c, deps);
      if (!recordRateLimitHit(deps.sqlite, `maint:${clientKey}`, now.getTime(), 10 * 60 * 1000, 10)) {
        return c.json({ error: 'محاولات كثيرة. انتظر بضع دقائق.' }, 429);
      }
      const configured = deps.config?.maintenanceToken;
      if (!configured) return c.json({ error: 'غير مصرّح.' }, 401);
      const suppliedHash = Buffer.from(sha256Hex(authHeader.slice(7).trim()), 'utf8');
      const expectedHash = Buffer.from(sha256Hex(configured), 'utf8');
      authorized = suppliedHash.length === expectedHash.length && crypto.timingSafeEqual(suppliedHash, expectedHash);
      if (!authorized) return c.json({ error: 'غير مصرّح.' }, 401);
    } else {
      const staffOrRes = requireStaff(c, deps);
      if (staffOrRes instanceof Response) return staffOrRes;
      if (staffOrRes.role !== 'admin') return c.json({ error: 'تشغيل الصيانة للمدير فقط.' }, 403);
      authorized = true;
    }
    const dataDir = resolveDataDir(deps);
    const uploadsDir = dataDir ? path.join(dataDir, 'uploads') : undefined;
    const result = await runMaintenance(
      { db: deps.db, sqlite: deps.sqlite, imageStorage: deps.imageStorage, pushProvider: deps.pushProvider, uploadsDir },
      now,
    );
    return c.json(result);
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
      whatsappAutoVerifyConfigured: Boolean(deps.config?.whatsappAppSecret),
      pushConfigured: Boolean(deps.config?.vapidPublicKey && deps.pushProvider),
      maintenanceTokenConfigured: Boolean(deps.config?.maintenanceToken),
      operationalConfig: {
        parcelDeliveryFeeAgorot: resolveParcelDeliveryFeeAgorot(deps),
        bankTransferFeeAgorot: deps.config?.defaultBankTransferFeeAgorot ?? DEFAULT_BANK_TRANSFER_FEE_AGOROT,
        inspectionDecisionHours: deps.config?.inspectionDecisionHours ?? DEFAULT_INSPECTION_DECISION_HOURS,
        inspectionCompletionHours: deps.config?.inspectionCompletionHours ?? DEFAULT_INSPECTION_COMPLETION_HOURS,
        acceptedOfferCheckoutHours: deps.config?.acceptedOfferCheckoutHours ?? DEFAULT_ACCEPTED_OFFER_CHECKOUT_HOURS,
        returnWindowHours: deps.config?.returnWindowHours ?? DEFAULT_PERSONAL_RETURN_WINDOW_HOURS,
        merchantReturnWindowHours:
          deps.config?.merchantReturnWindowHours ??
          deps.config?.returnWindowHours ??
          DEFAULT_MERCHANT_RETURN_WINDOW_HOURS,
      },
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
