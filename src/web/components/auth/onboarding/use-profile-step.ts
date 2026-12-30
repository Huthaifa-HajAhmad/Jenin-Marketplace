import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { OTHER_TOWN, TOWNS } from '@web/components/auth/towns';
import { markWelcomePending } from '@web/components/auth/onboarding/is-onboarding';
import { cancelPendingGoogleLink, saveProfile, type AuthUser, type fetchMe } from '@web/lib/api';
import { clearPendingGoogleState, readPendingGoogleState, saveGoogleLinkOutcome } from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';
import { useMe } from '@web/lib/use-shell';

export { OTHER_TOWN, TOWNS };

// New accounts get a placeholder name such as "مستخدم 1380" until they choose one.
const PLACEHOLDER_ALIAS = /^مستخدم \d{4}$/;

/** State of "tell us about yourself": name, town (from the list or typed) and the 18+ box. */
export function useProfileStep(user: AuthUser) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: meData } = useMe();
  const [localPending, setLocalPending] = useState(() => readPendingGoogleState());
  const pendingGoogle = meData?.pendingGoogle ?? localPending;
  const pendingConfirmationId = pendingGoogle?.confirmationId;
  const consentKey = pendingConfirmationId ? `${pendingConfirmationId}:${user.id}` : null;
  const [consentedKey, setConsentedKey] = useState<string | null>(null);
  if (consentedKey !== null && consentedKey !== consentKey) {
    setConsentedKey(null);
  }
  const confirmGoogleLink = Boolean(consentKey && consentedKey === consentKey);
  const setConfirmGoogleLink = (checked: boolean) => setConsentedKey(checked ? consentKey : null);
  const [aliasName, setAliasName] = useState(PLACEHOLDER_ALIAS.test(user.aliasName) ? '' : user.aliasName);
  const [town, setTown] = useState('');
  const [otherTown, setOtherTown] = useState('');
  const [isAdult, setIsAdult] = useState(false);
  const area = (town === OTHER_TOWN ? otherTown : town).trim();

  const cancelPendingGoogle = () => {
    clearPendingGoogleState();
    setLocalPending(null);
    setConfirmGoogleLink(false);
    qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), (old) => {
      if (!old) return old;
      const next = { ...old };
      delete next.pendingGoogle;
      return next;
    });
    void cancelPendingGoogleLink().catch(() => undefined);
  };

  const save = useMutation({
    mutationFn: () =>
      saveProfile({
        aliasName: aliasName.trim(),
        area,
        isAdultConfirmed: true,
        ...(confirmGoogleLink && pendingConfirmationId
          ? { linkPendingGoogle: true, linkPendingGoogleConfirmation: pendingConfirmationId }
          : {}),
      }),
    onSuccess: (res) => {
      clearPendingGoogleState();
      setLocalPending(null);
      if (res.googleLinkOutcome) {
        saveGoogleLinkOutcome(res.googleLinkOutcome);
      }
      markWelcomePending(res.user.id);
      qc.setQueryData<Awaited<ReturnType<typeof fetchMe>>>(queryKeys.me(), (old) => {
        if (!old) return { user: res.user };
        const next = { ...old, user: res.user };
        delete next.pendingGoogle;
        return next;
      });
      navigate('/auth', { replace: true, state: { welcome: true } });
    },
  });

  return {
    aliasName, setAliasName, town, setTown, otherTown, setOtherTown, isAdult, setIsAdult, area, save,
    pendingGoogle, confirmGoogleLink, setConfirmGoogleLink, cancelPendingGoogle,
    canSave: aliasName.trim().length >= 2 && area.length >= 2 && area !== OTHER_TOWN && isAdult && !save.isPending,
  };
}
