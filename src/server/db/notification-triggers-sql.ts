export const NOTIFICATION_TRIGGERS_SQL = `
CREATE TRIGGER IF NOT EXISTS trg_notif_order_created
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

CREATE TRIGGER IF NOT EXISTS trg_notif_order_status_updated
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

CREATE TRIGGER IF NOT EXISTS trg_notif_message_created
AFTER INSERT ON messages
BEGIN
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  )
  SELECT
    'ntf_msg_' || NEW.id,
    CASE WHEN t.buyer_id = NEW.sender_id THEN t.seller_id ELSE t.buyer_id END,
    'messages', 'message_received', 'thread', NEW.thread_id, 'message:' || NEW.id,
    'رسالة جديدة',
    'وصلك رد جديد بخصوص إحدى القطع. افتح المحادثة للرد بأمان داخل التطبيق.',
    'سوق جنين للملابس', 'لديك رسالة جديدة في سوق جنين', '/messages?threadId=' || NEW.thread_id,
    '{"threadId":"' || NEW.thread_id || '","listingId":"' || t.listing_id || '"}',
    'queued', NEW.created_at
  FROM threads t WHERE t.id = NEW.thread_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_notif_payout_created
AFTER INSERT ON weekly_settlements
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

CREATE TRIGGER IF NOT EXISTS trg_notif_payout_updated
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
    'queued', COALESCE(NEW.paid_at, NEW.created_at)
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_notif_dispute_opened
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

CREATE TRIGGER IF NOT EXISTS trg_notif_dispute_updated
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

CREATE TRIGGER IF NOT EXISTS trg_notif_favorite_price_drop
AFTER UPDATE OF price_agorot ON listings
WHEN NEW.listing_type = 'sale'
  AND NEW.moderation_status = 'active'
  AND NEW.price_agorot > 0
  AND NEW.price_agorot < OLD.price_agorot
BEGIN
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  )
  SELECT
    'ntf_pd_' || NEW.id || '_' || hex(randomblob(4)),
    f.user_id, 'discovery', 'favorite_price_drop', 'listing', NEW.id,
    'price_drop:' || NEW.id || ':' || NEW.price_agorot || ':' || f.user_id,
    'انخفاض سعر قطعة في مفضلتك',
    'انخفض سعر "' || NEW.title_ar || '" من \u2066₪' || printf('%.2f', OLD.price_agorot / 100.0) || '\u2069 إلى \u2066₪' || printf('%.2f', NEW.price_agorot / 100.0) || '\u2069.',
    'سوق جنين للملابس', 'تحديث جديد على عناصر المتابعة والبحث', '/items/' || NEW.id,
    '{"listingId":"' || NEW.id || '","oldPriceAgorot":' || OLD.price_agorot || ',"newPriceAgorot":' || NEW.price_agorot || '}',
    'queued', NEW.updated_at
  FROM favorites f
  WHERE f.listing_id = NEW.id AND f.user_id != NEW.seller_id;
END;
`;
