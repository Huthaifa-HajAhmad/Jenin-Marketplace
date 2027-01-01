import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ErrorBanner } from '@web/components/admin/Banners';
import { OTHER_TOWN, TOWNS } from '@web/components/auth/towns';
import { Button, Field, Input } from '@web/components/ui';
import { updateProfile, type AuthUser } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

function initialTownState(currentArea: string): { town: string; otherTown: string } {
  const known = TOWNS.find((t) => t === currentArea);
  return known ? { town: known, otherTown: '' } : { town: OTHER_TOWN, otherTown: currentArea };
}

function TownChoices({
  town,
  otherTown,
  onTown,
  onOtherTown,
}: {
  town: string;
  otherTown: string;
  onTown: (value: string) => void;
  onOtherTown: (value: string) => void;
}) {
  return (
    <fieldset className="space-y-2 border-0 p-0">
      <legend className="mb-1 text-subhead font-semibold text-ink">البلدة أو المنطقة</legend>
      <div role="radiogroup" aria-label="البلدة أو المنطقة" className="flex flex-wrap gap-2">
        {[...TOWNS, OTHER_TOWN].map((choice) => {
          const active = town === choice;
          return (
            <button
              key={choice}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onTown(choice)}
              className={`min-h-11 rounded-full px-4 text-subhead font-medium transition-colors ${
                active
                  ? 'bg-brand text-canvas'
                  : 'bg-surface text-ink ring-1 ring-inset ring-line-strong hover:bg-sunken'
              }`}
            >
              {choice}
            </button>
          );
        })}
      </div>
      {town === OTHER_TOWN && (
        <Field
          label="اسم القرية أو البلدة"
          error={otherTown.trim() === OTHER_TOWN ? 'اكتب اسم بلدتك الفعلي.' : undefined}
        >
          {(control) => (
            <Input
              {...control}
              maxLength={40}
              value={otherTown}
              onChange={(e) => onOtherTown(e.target.value)}
            />
          )}
        </Field>
      )}
    </fieldset>
  );
}

/** Inline form inside AccountHub letting verified users update their public name and town. */
export function EditProfileForm({
  user,
  onCancel,
  onSaved,
}: {
  user: AuthUser;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const qc = useQueryClient();
  const aliasInputRef = useRef<HTMLInputElement>(null);
  const initialTown = initialTownState(user.area);
  const [aliasName, setAliasName] = useState(user.aliasName);
  const [town, setTown] = useState(initialTown.town);
  const [otherTown, setOtherTown] = useState(initialTown.otherTown);
  const area = (town === OTHER_TOWN ? otherTown : town).trim();
  const valid = aliasName.trim().length >= 2 && area.length >= 2 && area !== OTHER_TOWN;

  useEffect(() => {
    aliasInputRef.current?.focus();
  }, []);

  const save = useMutation({
    mutationFn: () => updateProfile({ aliasName: aliasName.trim(), area }),
    onSuccess: (res) => {
      qc.setQueryData(queryKeys.me(), (old: object | undefined) => ({ ...old, user: res.user }));
      onSaved();
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (valid && !save.isPending) save.mutate();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-tile bg-sunken p-4">
      <Field label="اسم المستخدم">
        {(control) => (
          <Input
            {...control}
            ref={aliasInputRef}
            maxLength={40}
            value={aliasName}
            onChange={(e) => setAliasName(e.target.value)}
          />
        )}
      </Field>
      <TownChoices town={town} otherTown={otherTown} onTown={setTown} onOtherTown={setOtherTown} />
      <ErrorBanner message={save.error?.message} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!valid || save.isPending} fullWidthOnMobile>
          {save.isPending ? 'جارٍ الحفظ…' : 'حفظ التعديلات'}
        </Button>
        <Button type="button" variant="secondary" disabled={save.isPending} onClick={onCancel} fullWidthOnMobile>
          إلغاء
        </Button>
      </div>
    </form>
  );
}
