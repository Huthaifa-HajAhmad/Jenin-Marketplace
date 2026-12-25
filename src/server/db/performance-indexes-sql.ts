/** An index is a sorted lookup table, so SQLite finds matching rows without reading the whole table. */
export const performanceIndexesSql = `
  CREATE INDEX idx_messages_thread ON messages(thread_id, created_at);
  CREATE INDEX idx_threads_buyer ON threads(buyer_id);
  CREATE INDEX idx_threads_seller ON threads(seller_id);
  CREATE INDEX idx_orders_buyer ON orders(buyer_id, created_at);
  CREATE INDEX idx_orders_seller ON orders(seller_id, created_at);
  CREATE INDEX idx_orders_group ON orders(checkout_group_id);
  CREATE INDEX idx_orders_created ON orders(created_at);
  CREATE INDEX idx_order_items_order ON order_items(order_id);
  CREATE INDEX idx_reservations_order ON inventory_reservations(order_id);
  CREATE INDEX idx_reservations_listing ON inventory_reservations(listing_id);
  CREATE INDEX idx_cash_events_order ON cash_collection_events(order_id);
  CREATE INDEX idx_cash_events_settlement ON cash_collection_events(settlement_id);
  CREATE INDEX idx_ledger_order ON ledger_entries(order_id);
  CREATE INDEX idx_refund_allocations_order ON refund_allocations(order_id);
  CREATE INDEX idx_settlements_seller ON weekly_settlements(seller_id);
  CREATE INDEX idx_settlement_allocations_settlement ON settlement_allocations(settlement_id);
  CREATE INDEX idx_dispute_holds_order ON dispute_holds(order_id);
  CREATE INDEX idx_financial_ops_entity ON financial_operations(entity_id, operation_type);
  CREATE INDEX idx_moderation_logs_listing ON moderation_logs(listing_id);
`;
