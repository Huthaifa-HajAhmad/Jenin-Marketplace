import type { Hono } from 'hono';
import { DISPUTE_STATUSES, type DisputeStatus } from '../../../domain/disputes/rules';
import {
  acceptMutualAgreementSchema,
  addDisputeResponseSchema,
  adjudicateDisputeSchema,
  openDisputeSchema,
  recordBuyerReliabilityEventSchema,
  resolveDisputeAppealSchema,
  submitDisputeAppealSchema,
} from '../../../shared/contracts/disputes';
import {
  acceptMutualAgreement,
  addDisputeResponse,
  adjudicateDisputeCase,
  getBuyerReliabilityView,
  getDisputeCaseDetail,
  listAccessibleOrdersForDisputes,
  listDisputeCases,
  openDisputeCase,
  recordBuyerReliabilityEvent,
  resolveDisputeAppeal,
  submitDisputeAppeal,
} from '../../services/dispute-service';
import { requireStaff, requireVerifiedPhone, type AppDependencies } from '../context';


function parseStatusFilter(raw: string | undefined): DisputeStatus | undefined {
  if (!raw) return undefined;
  return (DISPUTE_STATUSES as readonly string[]).includes(raw)
    ? (raw as DisputeStatus)
    : undefined;
}

export function registerDisputeRoutes(
  app: Hono,
  deps: AppDependencies,
): void {
  const serviceDeps = () => ({
    db: deps.db,
    sqlite: deps.sqlite,
    now: deps.now,
  });

  app.get('/api/disputes/orders', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    return c.json(
      listAccessibleOrdersForDisputes(serviceDeps(), {
        id: userOrRes.id,
        role: userOrRes.role,
      }, c.req.query('orderId')?.trim()),
    );
  });

  app.get('/api/disputes', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const status = parseStatusFilter(c.req.query('status'));
    const orderId = c.req.query('orderId')?.trim() || undefined;
    const scope = c.req.query('scope');

    return c.json(
      listDisputeCases(
        serviceDeps(),
        { id: userOrRes.id, role: userOrRes.role },
        { status, orderId, staffScope: scope === 'mine' ? false : undefined },
      ),
    );
  });

  app.post('/api/disputes', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = openDisputeSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'بيانات فتح الشكوى غير صالحة.' },
        400,
      );
    }

    const res = openDisputeCase(
      serviceDeps(),
      { id: userOrRes.id, role: userOrRes.role },
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res, 201);
  });

  app.get('/api/disputes/:id', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = getDisputeCaseDetail(
      serviceDeps(),
      { id: userOrRes.id, role: userOrRes.role },
      c.req.param('id'),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/disputes/:id/responses', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = addDisputeResponseSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'بيانات الرد غير صالحة.' },
        400,
      );
    }

    const res = addDisputeResponse(
      serviceDeps(),
      { id: userOrRes.id, role: userOrRes.role },
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res, 201);
  });

  app.post('/api/disputes/:id/agreement/accept', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => ({}));
    const parsed = acceptMutualAgreementSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'بيانات تأكيد الاتفاق غير صالحة.' },
        400,
      );
    }

    const res = acceptMutualAgreement(
      serviceDeps(),
      { id: userOrRes.id, role: userOrRes.role },
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/disputes/:id/appeal', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = submitDisputeAppealSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'بيانات الاستئناف غير صالحة.' },
        400,
      );
    }

    const res = submitDisputeAppeal(
      serviceDeps(),
      { id: userOrRes.id, role: userOrRes.role },
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.get('/api/admin/disputes', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const status = parseStatusFilter(c.req.query('status'));
    const orderId = c.req.query('orderId')?.trim() || undefined;

    return c.json(
      listDisputeCases(
        serviceDeps(),
        { id: staffOrRes.id, role: staffOrRes.role },
        { status, orderId, staffScope: true },
      ),
    );
  });

  app.post('/api/admin/disputes/:id/decide', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = adjudicateDisputeSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'بيانات قرار الإدارة غير صالحة.' },
        400,
      );
    }

    const res = adjudicateDisputeCase(
      serviceDeps(),
      { id: staffOrRes.id, role: staffOrRes.role },
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/admin/disputes/:id/appeal-decision', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = resolveDisputeAppealSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'بيانات قرار الاستئناف غير صالحة.' },
        400,
      );
    }

    const res = resolveDisputeAppeal(
      serviceDeps(),
      { id: staffOrRes.id, role: staffOrRes.role },
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.get('/api/admin/buyers/:userId/reliability', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    return c.json(getBuyerReliabilityView(serviceDeps(), c.req.param('userId')));
  });

  app.post('/api/admin/reliability/events', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = recordBuyerReliabilityEventSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'بيانات سجل الموثوقية غير صالحة.' },
        400,
      );
    }

    const res = recordBuyerReliabilityEvent(
      serviceDeps(),
      { id: staffOrRes.id, role: staffOrRes.role },
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res, 201);
  });
}
