import { eq } from 'drizzle-orm';
import { ACTIVE_DISPUTE_STATUSES } from '../../domain/disputes/rules';
import type { AppDb } from '../db/connection';
import { disputeCases } from '../db/dispute-schema';

export function getHeldCase(db: AppDb, orderId: string) {
  return db.select().from(disputeCases).where(eq(disputeCases.orderId, orderId)).all()
    .find(row => ACTIVE_DISPUTE_STATUSES.includes(row.status) || row.refundProcessingStatus === 'pending_cash_refund');
}
