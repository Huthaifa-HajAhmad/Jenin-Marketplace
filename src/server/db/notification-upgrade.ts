export const notificationUpgradeSql = `
DROP TRIGGER IF EXISTS trg_notif_order_status_updated;

CREATE TRIGGER trg_notif_order_status_updated
AFTER UPDATE OF status, custody_status ON orders
WHEN NEW.status != OLD.status OR NEW.custody_status != OLD.custody_status
BEGIN
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  ) VALUES (
    'ntf_ordu_' || NEW.id || '_' || hex(randomblob(4)), NEW.buyer_id, 'orders',
    'order_status_changed', 'order', NEW.id,
    'order_status:' || NEW.id || ':' || NEW.status || ':' || NEW.custody_status || ':buyer',
    'تحديث حالة طلبك',
    'تم تحديث حالة الطلب والتسليم. افتح صفحة الطلبات للاطلاع على التفاصيل.',
    'سوق جنين للملابس', 'تحديث على طلبك في سوق جنين', '/cart',
    '{"orderId":"' || NEW.id || '","status":"' || NEW.status || '","custodyStatus":"' || NEW.custody_status || '"}',
    'queued', NEW.updated_at
  );
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  )
  SELECT
    'ntf_ordus_' || NEW.id || '_' || hex(randomblob(4)), NEW.seller_id, 'orders',
    'order_status_changed', 'order', NEW.id,
    'order_status:' || NEW.id || ':' || NEW.status || ':' || NEW.custody_status || ':seller',
    CASE
      WHEN NEW.status = 'cancelled' OR NEW.custody_status = 'cancelled' THEN 'تم إلغاء أحد طلباتك'
      ELSE 'تم تسليم وإتمام أحد طلباتك'
    END,
    CASE
      WHEN NEW.status = 'cancelled' OR NEW.custody_status = 'cancelled' THEN 'تم إلغاء الطلب وتحرير الحجز المخزني المرتبط به.'
      ELSE 'تم تسليم الطلب للمشتري وإتمامه بنجاح. يمكنك متابعة المستحقات في كشف الحساب.'
    END,
    'سوق جنين للملابس', 'تحديث على طلبك في سوق جنين', '/my-listings',
    '{"orderId":"' || NEW.id || '","status":"' || NEW.status || '","custodyStatus":"' || NEW.custody_status || '"}',
    'queued', NEW.updated_at
  WHERE NEW.status IN ('cancelled', 'completed') OR NEW.custody_status IN ('cancelled', 'handed_over');
END;

DROP TRIGGER IF EXISTS trg_notif_payout_updated;

CREATE TRIGGER trg_notif_payout_updated
AFTER UPDATE OF status ON weekly_settlements
WHEN NEW.status != OLD.status
BEGIN
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  ) VALUES (
    'ntf_pay_u_' || NEW.id || '_' || NEW.status, NEW.seller_id, 'payouts',
    CASE WHEN NEW.status = 'paid' THEN 'payout_paid' ELSE 'payout_invalidated' END,
    'settlement', NEW.id, 'payout_status:' || NEW.id || ':' || NEW.status,
    CASE WHEN NEW.status = 'paid' THEN 'تم صرف دفعتك الأسبوعية' ELSE 'تحديث على كشف الدفعة الأسبوعية' END,
    CASE WHEN NEW.status = 'paid' THEN 'تم تأكيد صرف الدفعة وتسجيل إيصالها في كشف الحساب.' ELSE 'تم تحديث حالة الدفعة بسبب تغيير في الرصيد أو النزاعات.' END,
    'سوق جنين للملابس', 'تحديث مالي على حسابك في سوق جنين', '/statement',
    '{"settlementId":"' || NEW.id || '","status":"' || NEW.status || '"}',
    'queued',
    CASE
      WHEN NEW.status = 'paid' AND NEW.paid_at IS NOT NULL THEN NEW.paid_at
      ELSE strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    END
  );
END;
`;
