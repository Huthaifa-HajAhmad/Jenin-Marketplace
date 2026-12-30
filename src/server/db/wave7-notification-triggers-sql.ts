/** Fulfillment-aware, actor-aware triggers for orders, refunds, donations, payouts, disputes, and price drops. */
export const wave7NotificationTriggersSql = `
DROP TRIGGER IF EXISTS trg_notif_order_created;
DROP TRIGGER IF EXISTS trg_notif_order_status_updated;
DROP TRIGGER IF EXISTS notify_donor_of_request;
DROP TRIGGER IF EXISTS notify_donation_status;
DROP TRIGGER IF EXISTS trg_notif_payout_created;
DROP TRIGGER IF EXISTS trg_notif_dispute_updated;
DROP TRIGGER IF EXISTS trg_notif_favorite_price_drop;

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
    CASE WHEN NEW.service_mode = 'managed' THEN 'بيعت قطعتك في «خلّيها علينا»' ELSE 'طلب جديد بانتظار التأكيد' END,
    CASE WHEN NEW.service_mode = 'managed'
      THEN 'بيعت قطعتك الموجودة في المحل، وسيتولى الفريق تجهيز الطلب وتسليمه.'
      ELSE 'وصلك طلب جديد. أكّد توفر القطعة قبل انتهاء المهلة.'
    END,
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
    CASE
      WHEN NEW.service_mode = 'managed' AND NEW.fulfillment_method = 'shop_pickup' THEN 'طلبك جاهز للاستلام من المحل'
      WHEN NEW.service_mode = 'managed' THEN 'تم تسجيل طلبك وجاهز للشحن'
      ELSE 'تم تسجيل طلبك بنجاح'
    END,
    CASE
      WHEN NEW.service_mode = 'managed' AND NEW.fulfillment_method = 'shop_pickup'
        THEN 'قطعتك جاهزة في محل السوق. راجع موعد الاستلام والعنوان في طلباتي.'
      WHEN NEW.service_mode = 'managed'
        THEN 'القطعة جاهزة في المحل وبانتظار تسليمها لمندوب التوصيل.'
      ELSE 'أُرسل طلبك للبائع وبانتظار تأكيده قبل التجهيز.'
    END,
    'سوق جنين للملابس', 'تحديث على طلبك في سوق جنين', '/orders?orderId=' || NEW.id,
    '{"orderId":"' || NEW.id || '","status":"' || NEW.status || '"}', 'queued', NEW.created_at
  );
END;

CREATE TRIGGER trg_notif_order_status_updated
AFTER UPDATE OF status, custody_status, payment_status ON orders
WHEN NEW.status != OLD.status OR NEW.custody_status != OLD.custody_status OR NEW.payment_status != OLD.payment_status
BEGIN
  -- Refunds (partial or full): keyed per refund event so multiple partial refunds stay distinct.
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  )
  SELECT
    'ntf_ordrb_' || NEW.id || '_' || hex(randomblob(4)), NEW.buyer_id, 'orders',
    'order_status_changed', 'order', NEW.id,
    'order_refund:' || NEW.id || ':' || NEW.payment_status || ':' || COALESCE(NEW.refunded_at, NEW.updated_at) || ':buyer',
    'تم تسجيل استرداد المبلغ',
    'سُجّل استرداد المبلغ على طلبك. راجع التفاصيل في طلباتي.',
    'سوق جنين للملابس', 'تحديث على طلبك في سوق جنين', '/orders?orderId=' || NEW.id,
    '{"orderId":"' || NEW.id || '","paymentStatus":"' || NEW.payment_status || '"}', 'queued', NEW.updated_at
  WHERE NEW.payment_status != OLD.payment_status AND NEW.payment_status IN ('partially_refunded', 'refunded');

  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  )
  SELECT
    'ntf_ordrs_' || NEW.id || '_' || hex(randomblob(4)), NEW.seller_id, 'orders',
    'order_status_changed', 'order', NEW.id,
    'order_refund:' || NEW.id || ':' || NEW.payment_status || ':' || COALESCE(NEW.refunded_at, NEW.updated_at) || ':seller',
    'سُجّل استرداد على أحد طلباتك',
    'سُجّل استرداد مالي على أحد طلباتك. راجع أثره في كشف الحساب.',
    'سوق جنين للملابس', 'تحديث مالي على حسابك في سوق جنين', '/statement',
    '{"orderId":"' || NEW.id || '","paymentStatus":"' || NEW.payment_status || '"}', 'queued', NEW.updated_at
  WHERE NEW.payment_status != OLD.payment_status AND NEW.payment_status IN ('partially_refunded', 'refunded');

  -- Buyer order progress (never self-notifies buyer cancellations or refunded completions).
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  )
  SELECT
    'ntf_ordub_' || NEW.id || '_' || hex(randomblob(4)), NEW.buyer_id, 'orders',
    'order_status_changed', 'order', NEW.id,
    'order_status:' || NEW.id || ':' || NEW.status || ':' || NEW.custody_status || ':buyer',
    CASE
      WHEN NEW.status = 'cancelled' THEN 'أُلغي طلبك'
      WHEN NEW.status = 'confirmed_preparing' THEN 'أكّد البائع طلبك'
      WHEN NEW.custody_status = 'dispatched_courier' THEN 'طلبك مع مندوب التوصيل'
      WHEN NEW.fulfillment_method = 'direct_courier' AND NEW.status = 'ready_for_handover' THEN 'جهّز البائع طلبك للتوصيل'
      WHEN NEW.status = 'ready_for_handover' AND NEW.fulfillment_method = 'shop_pickup' THEN 'طلبك جاهز للاستلام من المحل'
      WHEN NEW.status = 'ready_for_handover' THEN 'اكتمل تجميع طلبك في المحل'
      WHEN NEW.status = 'completed' THEN 'تم تسليم طلبك بنجاح'
      ELSE 'تحديث حالة طلبك'
    END,
    CASE
      WHEN NEW.status = 'cancelled' THEN 'أُلغي الطلب ولم تدفع عنه شيئاً. راجع التفاصيل في طلباتي.'
      WHEN NEW.status = 'confirmed_preparing' THEN 'أكّد البائع توفر القطعة وبدأ تجهيزها. سنخبرك عند جاهزيتها.'
      WHEN NEW.custody_status = 'dispatched_courier' THEN 'استلم المندوب طلبك وهو في طريقه إليك.'
      WHEN NEW.fulfillment_method = 'direct_courier' AND NEW.status = 'ready_for_handover' THEN 'جهّز البائع القطعة، وهي بانتظار استلام مندوب التوصيل.'
      WHEN NEW.status = 'ready_for_handover' AND NEW.fulfillment_method = 'shop_pickup' THEN 'طلبك جاهز للاستلام من محل السوق في جنين. راجع عنوان المحل ومهلة الاستلام في طلباتي.'
      WHEN NEW.status = 'ready_for_handover' THEN 'وصلت قطع طلبك إلى المحل، وهي بانتظار تسليمها لمندوب التوصيل.'
      WHEN NEW.status = 'completed' THEN 'تم تسليم الطلب وإتمامه. يمكنك تقييم التجربة من طلباتي.'
      ELSE 'تم تحديث حالة الطلب. راجع التفاصيل في طلباتي.'
    END,
    'سوق جنين للملابس', 'تحديث على طلبك في سوق جنين', '/orders?orderId=' || NEW.id,
    '{"orderId":"' || NEW.id || '","status":"' || NEW.status || '","custodyStatus":"' || NEW.custody_status || '"}',
    'queued', NEW.updated_at
  WHERE NEW.payment_status NOT IN ('partially_refunded', 'refunded')
    AND NEW.custody_status != 'refunded'
    AND (
      (NEW.status = 'cancelled' AND OLD.status != 'cancelled' AND COALESCE(NEW.cancel_reason, '') != 'ألغاه المشتري' AND COALESCE(NEW.cancellation_type, '') != 'buyer_delay_cancel')
      OR (NEW.status = 'confirmed_preparing' AND OLD.status = 'pending_seller_confirmation')
      OR (NEW.fulfillment_method = 'direct_courier' AND NEW.status = 'ready_for_handover' AND OLD.status != 'ready_for_handover' AND NEW.custody_status = 'with_seller')
      OR (NEW.custody_status = 'dispatched_courier' AND OLD.custody_status != 'dispatched_courier')
      OR (NEW.status = 'ready_for_handover' AND OLD.status != 'ready_for_handover' AND NEW.custody_status = 'at_hub')
      OR (NEW.status = 'completed' AND OLD.status != 'completed')
    );

  -- Seller order progress (no self-alert on confirm/ready_for_courier; single alert on hub arrival).
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  )
  SELECT
    'ntf_ordus_' || NEW.id || '_' || hex(randomblob(4)), NEW.seller_id, 'orders',
    'order_status_changed', 'order', NEW.id,
    CASE
      WHEN NEW.custody_status = 'at_hub' AND OLD.custody_status != 'at_hub' THEN 'order_arrived:' || NEW.id || ':seller'
      ELSE 'order_status:' || NEW.id || ':' || NEW.status || ':' || NEW.custody_status || ':seller'
    END,
    CASE
      WHEN NEW.status = 'cancelled' THEN 'تم إلغاء أحد طلباتك'
      WHEN NEW.custody_status = 'at_hub' AND OLD.custody_status != 'at_hub' THEN 'استلم المحل قطعتك'
      WHEN NEW.custody_status = 'dispatched_courier' AND OLD.custody_status != 'dispatched_courier' THEN 'استلم المندوب قطعتك'
      WHEN NEW.status = 'completed' THEN 'تم تسليم وإتمام أحد طلباتك'
      ELSE 'تحديث على أحد طلباتك'
    END,
    CASE
      WHEN NEW.status = 'cancelled' AND OLD.custody_status = 'at_hub' THEN 'أُلغي الطلب. قطعتك ما زالت في المحل، وعاد إعلانك متاحاً للبيع.'
      WHEN NEW.status = 'cancelled' THEN 'تم إلغاء الطلب وإعادة القطعة للمتوفر في إعلانك.'
      WHEN NEW.custody_status = 'at_hub' AND OLD.custody_status != 'at_hub' THEN 'وصلت قطعتك إلى محل السوق وبانتظار تسليم الطلب للمشتري.'
      WHEN NEW.custody_status = 'dispatched_courier' AND OLD.custody_status != 'dispatched_courier' THEN 'استلم مندوب التوصيل القطعة وهي في الطريق للمشتري.'
      WHEN NEW.status = 'completed' THEN 'تم تسليم الطلب للمشتري وإتمامه بنجاح. يمكنك متابعة المستحقات في كشف الحساب.'
      ELSE 'تم تحديث حالة أحد طلباتك. افتح صفحة إعلاناتي للاطلاع على التفاصيل.'
    END,
    'سوق جنين للملابس', 'تحديث على طلبك في سوق جنين',
    CASE WHEN NEW.status = 'completed' THEN '/statement' ELSE '/my-listings?orderId=' || NEW.id END,
    '{"orderId":"' || NEW.id || '","status":"' || NEW.status || '","custodyStatus":"' || NEW.custody_status || '"}',
    'queued', NEW.updated_at
  WHERE NEW.payment_status NOT IN ('partially_refunded', 'refunded')
    AND NEW.custody_status != 'refunded'
    AND (
      (NEW.status = 'cancelled' AND OLD.status != 'cancelled')
      OR (NEW.custody_status = 'at_hub' AND OLD.custody_status != 'at_hub')
      OR (NEW.custody_status = 'dispatched_courier' AND OLD.custody_status != 'dispatched_courier')
      OR (NEW.status = 'completed' AND OLD.status != 'completed')
    );
END;

CREATE TRIGGER notify_donor_of_request
AFTER INSERT ON donation_requests WHEN NEW.status = 'pending'
BEGIN
  INSERT INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path, created_at
  ) VALUES (
    'ntf_request_' || NEW.id, NEW.donor_id, 'donations', 'donation_private_update',
    'donation_request', NEW.id, 'طلب تبرع جديد', 'راجع طلبات التبرع لاختيار المستفيد.',
    'سوق جنين للملابس', 'لديك تحديث خاص في سوق جنين', '/donations?tab=mine&requestId=' || NEW.id, NEW.created_at
  );
END;

CREATE TRIGGER notify_donation_status
AFTER UPDATE OF status ON donation_requests WHEN OLD.status <> NEW.status
BEGIN
  INSERT INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path, created_at
  ) VALUES (
    'ntf_donation_' || hex(randomblob(16)),
    CASE WHEN NEW.status = 'cancelled' THEN NEW.donor_id ELSE NEW.requester_id END,
    'donations', 'donation_private_update', 'donation_request', NEW.id,
    CASE NEW.status
      WHEN 'selected' THEN 'تم اختيارك لاستلام القطعة'
      WHEN 'declined' THEN 'لم يُقبل طلب التبرع'
      WHEN 'released' THEN 'أُلغي حجز القطعة'
      WHEN 'completed' THEN 'اكتمل استلام التبرع'
      WHEN 'cancelled' THEN 'أُلغي طلب التبرع'
      ELSE 'تحديث طلب التبرع'
    END,
    CASE NEW.status
      WHEN 'selected' THEN 'اختارك المتبرع وحُجزت القطعة لك. راجع تعليمات الاستلام.'
      WHEN 'declined' THEN 'لم يُقبل طلبك لهذه القطعة. يمكنك تصفح تبرعات أخرى.'
      WHEN 'released' THEN 'أُلغي حجز القطعة. يمكنك تصفح التبرعات المتاحة.'
      WHEN 'completed' THEN 'تم تأكيد استلام القطعة وإغلاق الطلب.'
      WHEN 'cancelled' THEN 'تراجع طالب التبرع عن طلبه.'
      ELSE 'راجع حالة الطلب في صفحة التبرعات.'
    END,
    'سوق جنين للملابس', 'لديك تحديث خاص في سوق جنين', '/donations?tab=mine&requestId=' || NEW.id, NEW.updated_at
  );
END;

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
    'سوق جنين للملابس', 'تحديث مالي على حسابك في سوق جنين', '/statement?settlementId=' || NEW.id,
    '{"settlementId":"' || NEW.id || '","status":"' || NEW.status || '"}', 'queued', NEW.created_at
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
  )
  SELECT
    'ntf_dsp_ub_' || NEW.id || '_' || NEW.status, NEW.buyer_id, 'disputes',
    CASE WHEN NEW.status IN ('decided', 'final_closed') THEN 'dispute_decided' ELSE 'dispute_updated' END,
    'dispute', NEW.id, 'dispute_status:' || NEW.id || ':' || NEW.status || ':buyer',
    CASE NEW.status
      WHEN 'responded_under_review' THEN 'ردّ الطرف الآخر على شكواك'
      WHEN 'decided' THEN 'صدر قرار الإدارة بشأن الشكوى'
      WHEN 'appealed' THEN 'قُدّم استئناف على القرار'
      WHEN 'final_closed' THEN 'أُغلقت الشكوى بقرار نهائي'
      ELSE 'تحديث على حالة الشكوى'
    END,
    CASE NEW.status
      WHEN 'responded_under_review' THEN 'ردّ الطرف الآخر على شكواك. راجع الرد والتفاصيل.'
      WHEN 'decided' THEN 'صدر قرار الإدارة. راجع القرار ومهلة الاستئناف.'
      WHEN 'appealed' THEN 'قُدّم استئناف على القرار. القضية قيد المراجعة.'
      WHEN 'final_closed' THEN 'صدر القرار النهائي وأُغلقت الشكوى.'
      ELSE 'تم تحديث حالة الشكوى المرتبطة بطلبك. افتح صفحة الإرجاع والشكاوى للمراجعة.'
    END,
    'سوق جنين للملابس', 'تحديث على حالة شكوى في سوق جنين', '/disputes?disputeId=' || NEW.id,
    '{"disputeId":"' || NEW.id || '","status":"' || NEW.status || '"}', 'queued', NEW.updated_at
  WHERE NOT (
    OLD.status = 'open_awaiting_response' AND NEW.status = 'responded_under_review' AND NEW.opened_by_id != NEW.buyer_id
  );
  INSERT OR IGNORE INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
    payload_json, delivery_status, created_at
  )
  SELECT
    'ntf_dsp_us_' || NEW.id || '_' || NEW.status, NEW.seller_id, 'disputes',
    CASE WHEN NEW.status IN ('decided', 'final_closed') THEN 'dispute_decided' ELSE 'dispute_updated' END,
    'dispute', NEW.id, 'dispute_status:' || NEW.id || ':' || NEW.status || ':seller',
    CASE NEW.status
      WHEN 'responded_under_review' THEN 'ردّ الطرف الآخر على شكواك'
      WHEN 'decided' THEN 'صدر قرار الإدارة بشأن الشكوى'
      WHEN 'appealed' THEN 'قُدّم استئناف على القرار'
      WHEN 'final_closed' THEN 'أُغلقت الشكوى بقرار نهائي'
      ELSE 'تحديث على حالة الشكوى'
    END,
    CASE NEW.status
      WHEN 'responded_under_review' THEN 'ردّ الطرف الآخر على شكواك. راجع الرد والتفاصيل.'
      WHEN 'decided' THEN 'صدر قرار الإدارة. راجع القرار ومهلة الاستئناف.'
      WHEN 'appealed' THEN 'قُدّم استئناف على القرار. القضية قيد المراجعة.'
      WHEN 'final_closed' THEN 'صدر القرار النهائي وأُغلقت الشكوى.'
      ELSE 'تم تحديث حالة الشكوى المرتبطة بأحد طلباتك. افتح صفحة الإرجاع والشكاوى للمراجعة.'
    END,
    'سوق جنين للملابس', 'تحديث على حالة شكوى في سوق جنين', '/disputes?disputeId=' || NEW.id,
    '{"disputeId":"' || NEW.id || '","status":"' || NEW.status || '"}', 'queued', NEW.updated_at
  WHERE NOT (
    OLD.status = 'open_awaiting_response' AND NEW.status = 'responded_under_review' AND NEW.opened_by_id != NEW.seller_id
  );
END;

CREATE TRIGGER trg_notif_favorite_price_drop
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
    'price_drop:' || NEW.id || ':' || NEW.price_agorot || ':' || NEW.updated_at || ':' || f.user_id,
    'انخفاض سعر قطعة في مفضلتك',
    'انخفض سعر "' || NEW.title_ar || '" من \u2066₪' || printf('%.2f', OLD.price_agorot / 100.0) || '\u2069 إلى \u2066₪' || printf('%.2f', NEW.price_agorot / 100.0) || '\u2069.',
    'سوق جنين للملابس', 'تحديث جديد على عناصر المتابعة والبحث', '/items/' || NEW.id,
    '{"listingId":"' || NEW.id || '","oldPriceAgorot":' || OLD.price_agorot || ',"newPriceAgorot":' || NEW.price_agorot || '}',
    'queued', NEW.updated_at
  FROM favorites f
  WHERE f.listing_id = NEW.id AND f.user_id != NEW.seller_id;
END;
`;
