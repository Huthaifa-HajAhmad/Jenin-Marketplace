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
  ) VALUES (
    'ntf_ordus_' || NEW.id || '_' || hex(randomblob(4)), NEW.seller_id, 'orders',
    'order_status_changed', 'order', NEW.id,
    'order_status:' || NEW.id || ':' || NEW.status || ':' || NEW.custody_status || ':seller',
    CASE
      WHEN NEW.status = 'cancelled' OR NEW.custody_status = 'cancelled' THEN 'تم إلغاء أحد طلباتك'
      WHEN NEW.status = 'completed' OR NEW.custody_status = 'handed_over' THEN 'تم تسليم وإتمام أحد طلباتك'
      WHEN NEW.status = 'confirmed_preparing' THEN 'تم تأكيد الطلب وجارٍ التجهيز'
      WHEN NEW.custody_status = 'at_hub' OR NEW.status = 'ready_for_handover' THEN 'وصل الطلب إلى المحل وجاهز للتسليم'
      ELSE 'تحديث على أحد طلباتك'
    END,
    CASE
      WHEN NEW.status = 'cancelled' OR NEW.custody_status = 'cancelled' THEN 'تم إلغاء الطلب وإعادة القطعة للمتوفر في إعلانك.'
      WHEN NEW.status = 'completed' OR NEW.custody_status = 'handed_over' THEN 'تم تسليم الطلب للمشتري وإتمامه بنجاح. يمكنك متابعة المستحقات في كشف الحساب.'
      WHEN NEW.status = 'confirmed_preparing' THEN 'تم تأكيد الطلب. يرجى تجهيز القطعة وتسليمها حسب الموعد المحدد.'
      WHEN NEW.custody_status = 'at_hub' OR NEW.status = 'ready_for_handover' THEN 'وصلت القطعة إلى المحل وهي جاهزة للتسليم للمشتري.'
      ELSE 'تم تحديث حالة أحد طلباتك. افتح صفحة إعلاناتي للاطلاع على التفاصيل.'
    END,
    'سوق جنين للملابس', 'تحديث على طلبك في سوق جنين',
    CASE
      WHEN NEW.status = 'completed' OR NEW.custody_status = 'handed_over' THEN '/statement'
      ELSE '/my-listings'
    END,
    '{"orderId":"' || NEW.id || '","status":"' || NEW.status || '","custodyStatus":"' || NEW.custody_status || '"}',
    'queued', NEW.updated_at
  );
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
