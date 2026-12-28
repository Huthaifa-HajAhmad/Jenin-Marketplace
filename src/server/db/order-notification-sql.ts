/** A cancelled order now says so to the buyer, and tells the seller when the item is still at the shop. */
export const orderNotificationSql = `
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
    CASE WHEN NEW.status = 'cancelled' THEN 'أُلغي طلبك' ELSE 'تحديث حالة طلبك' END,
    CASE
      WHEN NEW.status = 'cancelled' THEN 'أُلغي الطلب ولم تدفع عنه شيئاً. افتح صفحة الطلبات للاطلاع على التفاصيل.'
      ELSE 'تم تحديث حالة الطلب والتسليم. افتح صفحة الطلبات للاطلاع على التفاصيل.'
    END,
    'سوق جنين للملابس', 'تحديث على طلبك في سوق جنين', '/orders?orderId=' || NEW.id,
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
      WHEN NEW.status = 'cancelled' AND OLD.custody_status = 'at_hub' THEN 'أُلغي الطلب. قطعتك ما زالت في المحل، وعاد إعلانك متاحاً للبيع.'
      WHEN NEW.status = 'cancelled' OR NEW.custody_status = 'cancelled' THEN 'تم إلغاء الطلب وإعادة القطعة للمتوفر في إعلانك.'
      WHEN NEW.status = 'completed' OR NEW.custody_status = 'handed_over' THEN 'تم تسليم الطلب للمشتري وإتمامه بنجاح. يمكنك متابعة المستحقات في كشف الحساب.'
      WHEN NEW.status = 'confirmed_preparing' THEN 'تم تأكيد الطلب. يرجى تجهيز القطعة وتسليمها حسب الموعد المحدد.'
      WHEN NEW.custody_status = 'at_hub' OR NEW.status = 'ready_for_handover' THEN 'وصلت القطعة إلى المحل وهي جاهزة للتسليم للمشتري.'
      ELSE 'تم تحديث حالة أحد طلباتك. افتح صفحة إعلاناتي للاطلاع على التفاصيل.'
    END,
    'سوق جنين للملابس', 'تحديث على طلبك في سوق جنين',
    CASE
      WHEN NEW.status = 'completed' OR NEW.custody_status = 'handed_over' THEN '/statement'
      ELSE '/my-listings?orderId=' || NEW.id
    END,
    '{"orderId":"' || NEW.id || '","status":"' || NEW.status || '","custodyStatus":"' || NEW.custody_status || '"}',
    'queued', NEW.updated_at
  );
END;
`;

/** A settlement that sums to zero is closed at once. The seller is told only about money to receive. */
export const payoutNotificationSql = `
DROP TRIGGER IF EXISTS trg_notif_payout_created;

CREATE TRIGGER trg_notif_payout_created
AFTER INSERT ON weekly_settlements
WHEN NEW.status = 'ready'
BEGIN
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  ) VALUES (
    'ntf_pay_c_' || NEW.id, NEW.seller_id, 'payouts', 'payout_ready', 'settlement', NEW.id,
    'payout_ready:' || NEW.id,
    'كشف دفعة أسبوعية جاهز',
    'أصبحت دفعتك الأسبوعية جاهزة في كشف الحساب المالي.',
    'سوق جنين للملابس', 'تحديث مالي على حسابك في سوق جنين', '/statement',
    '{"settlementId":"' || NEW.id || '","status":"' || NEW.status || '"}', 'queued', NEW.created_at
  );
END;
`;
