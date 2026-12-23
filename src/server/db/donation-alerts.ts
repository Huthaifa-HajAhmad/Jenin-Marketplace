export const donationAlertSql = `
CREATE TRIGGER IF NOT EXISTS notify_donor_of_request
AFTER INSERT ON donation_requests WHEN NEW.status = 'pending'
BEGIN
  INSERT INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path, created_at
  ) VALUES (
    'ntf_request_' || NEW.id, NEW.donor_id, 'donations', 'donation_private_update',
    'donation_request', NEW.id, 'طلب تبرع جديد', 'راجع طلبات التبرع لاختيار المستفيد.',
    'سوق جنين للملابس', 'لديك تحديث خاص في سوق جنين', '/donations?tab=mine', NEW.created_at
  );
END;

CREATE TRIGGER IF NOT EXISTS notify_donation_status
AFTER UPDATE OF status ON donation_requests WHEN OLD.status <> NEW.status
BEGIN
  INSERT INTO notification_events (
    id, recipient_user_id, category, event_type, entity_type, entity_id,
    title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path, created_at
  ) VALUES (
    'ntf_donation_' || hex(randomblob(16)),
    CASE WHEN NEW.status = 'cancelled' THEN NEW.donor_id ELSE NEW.requester_id END,
    'donations', 'donation_private_update', 'donation_request', NEW.id,
    'تحديث طلب التبرع', 'راجع حالة الطلب في صفحة التبرعات.',
    'سوق جنين للملابس', 'لديك تحديث خاص في سوق جنين', '/donations?tab=mine', NEW.updated_at
  );
END;
`;
