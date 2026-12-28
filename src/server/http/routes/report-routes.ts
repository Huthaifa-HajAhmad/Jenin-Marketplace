import type { Hono } from 'hono';
import { z } from 'zod';
import { wholeNumber } from '../../../shared/contracts/zod3-behaviour';
import {
  hebronDayRangeToUtcIso,
  normalizeReportPeriod,
  OWNER_HOUR_CATEGORIES,
} from '../../../domain/reports/types';
import {
  createOwnerHourEntry,
  deleteOwnerHourEntry,
  getAllStaffReports,
  getSingleStaffReport,
  isReportKey,
  listOwnerHours,
} from '../../services/report-service';
import { requireStaff, type AppDependencies } from '../context';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(dateYmd: string): boolean {
  try {
    hebronDayRangeToUtcIso(dateYmd);
    return true;
  } catch {
    return false;
  }
}

const createOwnerHourSchema = z.object({
  workDate: z
    .string()
    .regex(DATE_RE, 'يرجى إدخال تاريخ عمل صحيح بصيغة YYYY-MM-DD.')
    .refine(isValidCalendarDate, 'تاريخ العمل غير صالح.'),
  category: z.enum(OWNER_HOUR_CATEGORIES),
  durationMinutes: wholeNumber('المدة يجب أن تكون بالدقائق الصحيحة.')
    .min(1, 'المدة يجب أن تكون دقيقة واحدة على الأقل.')
    .max(1440, 'المدة اليومية لا يمكن أن تتجاوز 1440 دقيقة.'),
  expenseAgorot: wholeNumber('المصروف يجب أن يكون قيمة صحيحة.')
    .min(0, 'المصروف لا يمكن أن يكون سالباً.')
    .max(10_000_000, 'قيمة المصروف غير منطقية.')
    .optional(),
  notesAr: z.string().max(500, 'الملاحظة طويلة جداً.').optional(),
});

function validatePeriodQuery(from?: string, to?: string): string | null {
  if (from && (!DATE_RE.test(from) || !isValidCalendarDate(from))) {
    return 'تاريخ البداية غير صالح (YYYY-MM-DD).';
  }
  if (to && (!DATE_RE.test(to) || !isValidCalendarDate(to))) {
    return 'تاريخ النهاية غير صالح (YYYY-MM-DD).';
  }
  if (from && to && from > to) {
    return 'تاريخ البداية لا يمكن أن يكون بعد تاريخ النهاية.';
  }
  return null;
}

export function registerReportRoutes(app: Hono, deps: AppDependencies): void {
  app.get('/api/admin/staff-reports', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const from = c.req.query('from');
    const to = c.req.query('to');
    const err = validatePeriodQuery(from, to);
    if (err) return c.json({ error: err }, 400);

    const bundle = getAllStaffReports({ sqlite: deps.sqlite, now: deps.now }, from, to);
    return c.json(bundle);
  });

  app.get('/api/admin/staff-reports/:reportKey', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const reportKey = c.req.param('reportKey');
    if (!isReportKey(reportKey)) {
      return c.json({ error: 'معرّف التقرير غير معروف.' }, 404);
    }

    const from = c.req.query('from');
    const to = c.req.query('to');
    const err = validatePeriodQuery(from, to);
    if (err) return c.json({ error: err }, 400);

    const data = getSingleStaffReport({ sqlite: deps.sqlite, now: deps.now }, reportKey, from, to);
    return c.json(data);
  });

  app.get('/api/admin/owner-hours', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'ساعات عمل المالك للمدير فقط.' }, 403);

    const from = c.req.query('from');
    const to = c.req.query('to');
    const err = validatePeriodQuery(from, to);
    if (err) return c.json({ error: err }, 400);

    const period = normalizeReportPeriod(from, to);
    const entries = listOwnerHours(deps.sqlite, period);
    return c.json({ period, entries });
  });

  app.post('/api/admin/owner-hours', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'ساعات عمل المالك للمدير فقط.' }, 403);

    const raw = await c.req.json().catch(() => null);
    const parsed = createOwnerHourSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات ساعات العمل غير صالحة.' }, 400);
    }

    const now = (deps.now ?? (() => new Date()))();
    const entry = createOwnerHourEntry(deps.sqlite, staffOrRes.id, parsed.data, now);
    return c.json({ entry }, 201);
  });

  app.delete('/api/admin/owner-hours/:id', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'ساعات عمل المالك للمدير فقط.' }, 403);

    const deleted = deleteOwnerHourEntry(deps.sqlite, c.req.param('id'));
    if (!deleted) {
      return c.json({ error: 'سجل ساعات العمل غير موجود.' }, 404);
    }
    return c.json({ ok: true });
  });
}
