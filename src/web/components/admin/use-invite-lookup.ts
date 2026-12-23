import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  deleteRevokedInvitedUser,
  lookupAdminInvitation,
  revokeAdminInvitation,
  type AdminInviteLookupItem,
} from '@web/lib/api';
import { invalidateAfterAdminMutation } from '@web/lib/query-keys';

/** State for finding one participant by phone and then withdrawing their invitation or deleting their account. */
export function useInviteLookup() {
  const qc = useQueryClient();
  const [phone, setPhone] = useState('');
  const [item, setItem] = useState<AdminInviteLookupItem | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const lookup = useMutation({
    mutationFn: () => lookupAdminInvitation(phone.trim()),
    onSuccess: (res) => {
      setItem(res.item);
      setConfirmingDelete(false);
      setNotice(null);
    },
    onError: () => {
      setItem(null);
      setConfirmingDelete(false);
      setNotice(null);
    },
  });

  const revoke = useMutation({
    mutationFn: (id: string) => revokeAdminInvitation(id),
    onSuccess: () => {
      setItem((prev) => (prev ? { ...prev, invitationId: null, access: 'revoked_or_uninvited' } : null));
      setConfirmingDelete(false);
      setNotice('تم سحب الدعوة وإنهاء جلسات المشارك.');
      return invalidateAfterAdminMutation(qc);
    },
    onError: () => setNotice(null),
  });

  const deleteUser = useMutation({
    mutationFn: (target: string) => deleteRevokedInvitedUser(target),
    onSuccess: () => {
      setItem(null);
      setConfirmingDelete(false);
      setPhone('');
      setNotice('تم حذف الحساب المسحوب وإخفاء الرقم من سجل التأكيد.');
      return invalidateAfterAdminMutation(qc);
    },
    onError: () => setNotice(null),
  });

  const busy = lookup.isPending || revoke.isPending || deleteUser.isPending;
  const error = lookup.error ?? revoke.error ?? deleteUser.error;
  return { phone, setPhone, item, confirmingDelete, setConfirmingDelete, notice, lookup, revoke, deleteUser, busy, error };
}

export type InviteLookupState = ReturnType<typeof useInviteLookup>;
