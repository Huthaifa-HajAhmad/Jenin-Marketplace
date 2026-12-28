/** Routes order notifications to /orders?orderId= and /my-listings?orderId=, and dispute notifications to /disputes?disputeId=. */
export const orderDisputePathsSql = `
DROP TRIGGER IF EXISTS trg_notif_order_created;
DROP TRIGGER IF EXISTS trg_notif_order_status_updated;
DROP TRIGGER IF EXISTS trg_notif_dispute_opened;
DROP TRIGGER IF EXISTS trg_notif_dispute_updated;

CREATE TRIGGER trg_notif_order_created
AFTER INSERT ON orders
BEGIN
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  ) VALUES (
    'ntf_ord_s_' || NEW.id, NEW.seller_id, 'orders', 'order_created', 'order', NEW.id,
    'order_created:' || NEW.id || ':seller',
    'طلب جديد بانتظار التأكيد',
    'لديك طلب جديد يحتاج إلى تأكيدك وتجهيزه خلال المهلة المحددة.',
    'سوق جنين للملابس', 'تحديث على طلبك في سوق جنين', '/my-listings?orderId=' || NEW.id,
    '{"orderId":"' || NEW.id || '","status":"' || NEW.status || '"}', 'queued', NEW.created_at
  );
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  ) VALUES (
    'ntf_ord_b_' || NEW.id, NEW.buyer_id, 'orders', 'order_created', 'order', NEW.id,
    'order_created:' || NEW.id || ':buyer',
    'تم تسجيل طلبك بنجاح',
    'تم إرسال طلبك للبائع وبانتظار تأكيده قبل التجهيز.',
    'سوق جنين للملابس', 'تحديث على طلبك في سوق جنين', '/orders?orderId=' || NEW.id,
    '{"orderId":"' || NEW.id || '","status":"' || NEW.status || '"}', 'queued', NEW.created_at
  );
END;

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
      WHEN NEW.status = 'cancelled' THEN 'أُلغي الطلب ولم تدفع عنه شيئاً. افتح صفحة طلباتي للاطلاع على التفاصيل.'
      ELSE 'تم تحديث حالة الطلب والتسليم. افتح صفحة طلباتي للاطلاع على التفاصيل.'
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

CREATE TRIGGER trg_notif_dispute_opened
AFTER INSERT ON dispute_cases
BEGIN
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  ) VALUES (
    'ntf_dsp_o_' || NEW.id,
    CASE WHEN NEW.opened_by_id = NEW.buyer_id THEN NEW.seller_id ELSE NEW.buyer_id END,
    'disputes', 'dispute_opened', 'dispute', NEW.id, 'dispute_opened:' || NEW.id,
    'تم فتح شكوى جديدة على طلب',
    'تم فتح شكوى على أحد طلباتك، يرجى الرد خلال 48 ساعة عبر صفحة الإرجاع والشكاوى.',
    'سوق جنين للملابس', 'تحديث على حالة شكوى في سوق جنين', '/disputes?disputeId=' || NEW.id,
    '{"disputeId":"' || NEW.id || '","orderId":"' || NEW.order_id || '"}', 'queued', NEW.created_at
  );
END;

CREATE TRIGGER trg_notif_dispute_updated
AFTER UPDATE OF status ON dispute_cases
WHEN NEW.status != OLD.status
BEGIN
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  ) VALUES (
    'ntf_dsp_ub_' || NEW.id || '_' || NEW.status, NEW.buyer_id, 'disputes',
    CASE WHEN NEW.status IN ('decided', 'final_closed') THEN 'dispute_decided' ELSE 'dispute_updated' END,
    'dispute', NEW.id, 'dispute_status:' || NEW.id || ':' || NEW.status || ':buyer',
    'تحديث على حالة الشكوى',
    'تم تحديث حالة الشكوى المرتبطة بطلبك. افتح صفحة الإرجاع والشكاوى للمراجعة.',
    'سوق جنين للملابس', 'تحديث على حالة شكوى في سوق جنين', '/disputes?disputeId=' || NEW.id,
    '{"disputeId":"' || NEW.id || '","status":"' || NEW.status || '"}', 'queued', NEW.updated_at
  );
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  ) VALUES (
    'ntf_dsp_us_' || NEW.id || '_' || NEW.status, NEW.seller_id, 'disputes',
    CASE WHEN NEW.status IN ('decided', 'final_closed') THEN 'dispute_decided' ELSE 'dispute_updated' END,
    'dispute', NEW.id, 'dispute_status:' || NEW.id || ':' || NEW.status || ':seller',
    'تحديث على حالة الشكوى',
    'تم تحديث حالة الشكوى المرتبطة بأحد طلباتك. افتح صفحة الإرجاع والشكاوى للمراجعة.',
    'سوق جنين للملابس', 'تحديث على حالة شكوى في سوق جنين', '/disputes?disputeId=' || NEW.id,
    '{"disputeId":"' || NEW.id || '","status":"' || NEW.status || '"}', 'queued', NEW.updated_at
  );
END;

UPDATE notification_events
SET action_path = '/orders'
WHERE category = 'orders' AND action_path = '/cart';
`;
