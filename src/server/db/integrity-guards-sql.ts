const ORDER_STATES_ARE_KNOWN = `
  NEW.status IN ('pending_seller_confirmation', 'confirmed_preparing', 'ready_for_handover', 'completed', 'cancelled')
  AND NEW.payment_status IN ('outstanding', 'collected', 'partially_refunded', 'refunded')
  AND NEW.custody_status IN ('with_seller', 'at_hub', 'dispatched_courier', 'handed_over', 'refunded', 'cancelled')`;

/**
 * The last line of defence for orders and money. The services already follow these rules, so a guard
 * only fires when new code or a manual change breaks one. Money records are append-only: a mistake is
 * corrected with a new record that says why, never by changing or removing the old one.
 */
export const integrityGuardsSql = `
  CREATE TRIGGER guard_order_states_insert BEFORE INSERT ON orders WHEN NOT (${ORDER_STATES_ARE_KNOWN})
  BEGIN SELECT RAISE(ABORT, 'unknown order state'); END;
  CREATE TRIGGER guard_order_states_update BEFORE UPDATE OF status, payment_status, custody_status ON orders
  WHEN NOT (${ORDER_STATES_ARE_KNOWN})
  BEGIN SELECT RAISE(ABORT, 'unknown order state'); END;
  CREATE TRIGGER guard_order_is_final BEFORE UPDATE OF status ON orders
  WHEN OLD.status IN ('completed', 'cancelled') AND NEW.status != OLD.status
  BEGIN SELECT RAISE(ABORT, 'a finished order cannot be reopened'); END;

  CREATE TRIGGER guard_ledger_update BEFORE UPDATE ON ledger_entries
  BEGIN SELECT RAISE(ABORT, 'ledger entries are append-only'); END;
  CREATE TRIGGER guard_ledger_delete BEFORE DELETE ON ledger_entries
  BEGIN SELECT RAISE(ABORT, 'ledger entries are append-only'); END;
  CREATE TRIGGER guard_cash_events_update BEFORE UPDATE ON cash_collection_events
  BEGIN SELECT RAISE(ABORT, 'cash events are append-only'); END;
  CREATE TRIGGER guard_cash_events_delete BEFORE DELETE ON cash_collection_events
  BEGIN SELECT RAISE(ABORT, 'cash events are append-only'); END;
`;
