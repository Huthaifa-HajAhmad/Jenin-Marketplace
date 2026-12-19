import { expect, it, vi, onTestFinished } from 'vitest';
import { openDatabase } from '../../src/server/db/connection';
import { executeIdempotentFinancialOp, type FinancialOperationType } from '../../src/server/services/financial-ops';

function fixture(operationType: FinancialOperationType = 'buyer_refund') {
  const bundle = openDatabase(':memory:');
  const { sqlite } = bundle;
  onTestFinished(() => { sqlite.close(); });
  const provider = vi.fn(async () => ({ receiptRef: 'receipt-1' }));
  const commit = vi.fn<() => { ok: true; receiptRef: string } | { ok: false; status: 409; error: string }>(() => ({ ok: true, receiptRef: 'receipt-1' }));
  const run = (amount = 3000, key = 'key-1', custodian = 'shop', entityId = 'entity', manualReceipt?: string) => executeIdempotentFinancialOp({
    ...bundle, operationType, entityId, manualReceipt, idempotencyKey: key,
    request: { amount, custodian }, nowIso: '2026-12-18T10:00:00Z',
    prepareTx: () => ({ ok: true, data: { amountAgorot: amount } }),
    runExternal: provider, commitTx: commit,
  });
  return { sqlite, provider, commit, run };
}

const conflict = { ok: false, status: 409 };
const operations: FinancialOperationType[] = ['buyer_refund', 'order_collection', 'seller_payout', 'inspection_fee_collection'];
it.each(operations)('replays only an identical %s request', async type => {
  const { provider, run } = fixture(type);
  const first = await run();
  expect(first).toEqual({ ok: true, receiptRef: 'receipt-1' });
  expect(await run()).toEqual(first);
  expect(await run(4000)).toMatchObject(conflict);
  expect(await run(3000, 'key-1', 'courier')).toMatchObject(conflict);
  expect(provider).toHaveBeenCalledTimes(1);
});

it('blocks a second provider attempt after an uncertain response', async () => {
  const { provider, run } = fixture();
  provider.mockRejectedValueOnce(new Error('lost response'));
  await expect(run()).rejects.toThrow('lost response');
  expect(await run(4000)).toMatchObject(conflict);
  expect(await run()).toMatchObject(conflict);
  expect(await run(3000, 'new-key')).toMatchObject(conflict);
  expect(provider).toHaveBeenCalledTimes(1);
});

it('retains the receipt and rolls back incomplete local recording', async () => {
  const { sqlite, provider, commit, run } = fixture();
  sqlite.exec('CREATE TABLE effects (value INTEGER)');
  commit.mockImplementationOnce(() => {
    sqlite.exec('INSERT INTO effects VALUES (1)');
    throw new Error('write failed');
  });
  await expect(run()).rejects.toThrow('write failed');
  expect(await run()).toMatchObject(conflict);
  expect(await run(3000, 'new-key')).toMatchObject(conflict);
  expect(provider).toHaveBeenCalledTimes(1);
  expect(sqlite.prepare('SELECT * FROM effects').all()).toEqual([]);
  expect(sqlite.prepare('SELECT provider_ref FROM financial_operations').get()).toEqual({ provider_ref: 'receipt-1' });
});

it('refuses to replay legacy results without matching request details', async () => {
  const { sqlite, provider, run } = fixture();
  await run();
  sqlite.prepare('UPDATE financial_operations SET result_json=?').run(JSON.stringify({ ok: true }));
  expect(await run()).toMatchObject(conflict);
  expect(provider).toHaveBeenCalledTimes(1);
});

it('keeps a rejected local decision pending after provider success', async () => {
  const { sqlite, provider, commit, run } = fixture();
  commit.mockReturnValueOnce({ ok: false, status: 409, error: 'order changed' });
  expect(await run()).toMatchObject({ ...conflict, error: expect.stringContaining('تحقق من سجل العملية') });
  expect(sqlite.prepare('SELECT status, provider_ref, error_text FROM financial_operations').get())
    .toEqual({ status: 'pending', provider_ref: 'receipt-1', error_text: 'order changed' });
  expect(await run()).toMatchObject(conflict);
  expect(provider).toHaveBeenCalledTimes(1);
});

it('reserves a manual receipt across orders even after local rollback', async () => {
  const { provider, commit, run } = fixture('order_collection');
  commit.mockImplementationOnce(() => { throw new Error('write failed'); });
  await expect(run(3000, 'first', 'shop', 'A', 'receipt-1')).rejects.toThrow('write failed');
  expect(await run(3000, 'second', 'shop', 'B', 'receipt-1')).toMatchObject(conflict);
  expect(provider).toHaveBeenCalledTimes(1);
});
