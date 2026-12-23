import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { extractWhatsappFields } from '@web/components/admin/whatsapp-paste';
import { confirmAdminPhoneRequest } from '@web/lib/api';
import { invalidateAfterAdminMutation } from '@web/lib/query-keys';

/**
 * The manual phone confirmation form. Pasting the WhatsApp message fills in the
 * reference and the sender's number when they can be read from it.
 */
export function usePhoneConfirmation() {
  const qc = useQueryClient();
  const [pasted, setPasted] = useState('');
  const [reference, setReference] = useState('');
  const [senderPhone, setSenderPhone] = useState('');
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const confirm = useMutation({
    mutationFn: () =>
      confirmAdminPhoneRequest({
        reference: reference.trim(),
        senderPhone: senderPhone.trim(),
        note: note.trim() || undefined,
      }),
    onSuccess: () => {
      setNotice('تم تأكيد رقم المشارك بنجاح. يمكنه الآن إكمال الدخول من متصفحه الأصلي.');
      setPasted('');
      setReference('');
      setSenderPhone('');
      setNote('');
      return invalidateAfterAdminMutation(qc);
    },
    onError: () => setNotice(null),
  });

  function readPastedMessage(message: string) {
    setPasted(message);
    const found = extractWhatsappFields(message);
    if (found.reference) setReference(found.reference);
    if (found.senderPhone) setSenderPhone(found.senderPhone);
  }

  const canConfirm = Boolean(reference.trim() && senderPhone.trim());
  return { pasted, readPastedMessage, reference, setReference, senderPhone, setSenderPhone, note, setNote, notice, confirm, canConfirm };
}

export type PhoneConfirmationForm = ReturnType<typeof usePhoneConfirmation>;
