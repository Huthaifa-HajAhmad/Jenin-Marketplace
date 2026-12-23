import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { saveProfile, type AuthUser } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

export const TOWNS = ['جنين', 'قباطية', 'يعبد', 'عرابة', 'برقين', 'اليامون'] as const;
export const OTHER_TOWN = 'أخرى';

// New accounts get a placeholder name such as "مستخدم 1380" until they choose one.
const PLACEHOLDER_ALIAS = /^مستخدم \d{4}$/;

/** State of "tell us about yourself": name, town (from the list or typed) and the 18+ box. */
export function useProfileStep(user: AuthUser) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [aliasName, setAliasName] = useState(PLACEHOLDER_ALIAS.test(user.aliasName) ? '' : user.aliasName);
  const [town, setTown] = useState('');
  const [otherTown, setOtherTown] = useState('');
  const [isAdult, setIsAdult] = useState(false);
  const area = (town === OTHER_TOWN ? otherTown : town).trim();

  const save = useMutation({
    mutationFn: () => saveProfile({ aliasName: aliasName.trim(), area, isAdultConfirmed: true }),
    onSuccess: (res) => {
      qc.setQueryData(queryKeys.me(), (old: object | undefined) => ({ ...old, user: res.user }));
      navigate('/auth', { replace: true, state: { welcome: true } });
    },
  });

  return {
    aliasName, setAliasName, town, setTown, otherTown, setOtherTown, isAdult, setIsAdult, area, save,
    canSave: aliasName.trim().length >= 2 && area.length >= 2 && isAdult && !save.isPending,
  };
}
