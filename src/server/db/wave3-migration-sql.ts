/** Prevents self-notifying the counterparty when their reply moves a dispute to responded_under_review. */
export const wave3DisputeTriggerSql = `
DROP TRIGGER IF EXISTS trg_notif_dispute_updated;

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
    'تحديث على حالة الشكوى',
    'تم تحديث حالة الشكوى المرتبطة بطلبك. افتح صفحة الإرجاع والشكاوى للمراجعة.',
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
    'تحديث على حالة الشكوى',
    'تم تحديث حالة الشكوى المرتبطة بأحد طلباتك. افتح صفحة الإرجاع والشكاوى للمراجعة.',
    'سوق جنين للملابس', 'تحديث على حالة شكوى في سوق جنين', '/disputes?disputeId=' || NEW.id,
    '{"disputeId":"' || NEW.id || '","status":"' || NEW.status || '"}', 'queued', NEW.updated_at
  WHERE NOT (
    OLD.status = 'open_awaiting_response' AND NEW.status = 'responded_under_review' AND NEW.opened_by_id != NEW.seller_id
  );
END;
`;
