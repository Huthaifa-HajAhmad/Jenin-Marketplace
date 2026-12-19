import { reviewPayment, paymentReviewSchema } from '../../services/payment-review';
import type { Hono } from 'hono';
import { requireStaff, type AppDependencies } from '../context';

export function registerPaymentReview(app: Hono, deps: AppDependencies) {
  app.get('/api/admin/payment-review/history', c => {
    const actor = requireStaff(c, deps);
    if (actor instanceof Response) return actor;
    if (actor.role !== 'admin') return c.json({ error: 'السجل للمدير فقط.' }, 403);
    const items = deps.sqlite.prepare(`
      SELECT r.id, r.actor_id AS actorId, r.operation_id AS operationId, f.entity_id AS entityId,
        r.outcome, r.evidence, r.reason, r.receipt, r.amount_agorot AS amountAgorot, r.created_at AS createdAt
      FROM payment_reviews r JOIN financial_operations f ON f.id=r.operation_id
      ORDER BY r.rowid DESC LIMIT 100
    `).all();
    return c.json({ items });
  });

  app.post('/api/admin/payment-review/:id', async c => {
    const actor = requireStaff(c, deps);
    if (actor instanceof Response) return actor;
    if (actor.role !== 'admin') return c.json({ error: 'تسجيل القرار للمدير فقط.' }, 403);
    const parsed = paymentReviewSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'أدخل مرجع الدليل والسبب وبيانات الدفع الصحيحة.' }, 400);
    const result = await reviewPayment(deps, c.req.param('id'), actor.id, parsed.data);
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json({ ok: true });
  });

  app.get('/api/admin/payment-review', c => {
    const actor = requireStaff(c, deps);
    if (actor instanceof Response) return actor;
    const items = deps.sqlite.prepare(`
      SELECT (f.status = 'failed' OR f.error_text IS NOT NULL) AS reviewable, f.id, f.operation_type AS operationType, f.entity_id AS entityId, f.status,
        f.amount_agorot AS amountAgorot, f.provider_ref AS receipt, f.created_at AS createdAt,
        (SELECT json_group_array(r.id) FROM weekly_settlements r
          WHERE r.seller_id = s.seller_id AND r.id != s.id AND r.status = 'ready'
            AND EXISTS (
              SELECT 1 FROM settlement_allocations a JOIN settlement_allocations b
                ON a.ledger_entry_id=b.ledger_entry_id
              WHERE a.settlement_id=s.id AND a.status='voided'
                AND b.settlement_id=r.id AND b.status='active'
            )) AS replacements
      FROM financial_operations f
      LEFT JOIN weekly_settlements s ON f.operation_type = 'seller_payout' AND s.id = f.entity_id
      WHERE f.status IN ('pending','failed') ORDER BY f.created_at, f.id
    `).all() as Array<{ replacements: string }>;
    return c.json({ items: items.map(row => ({ ...row, replacements: JSON.parse(row.replacements) })) });
  });
}
