import { useState } from 'react';
import { OTHER_TOWN, TOWNS } from '@web/components/auth/towns';
import { Field, Input, Select } from '@web/components/ui';

/** The item's town: one of the usual towns, or "أخرى" with a text field for any other village. */
export function TownField({ area, error, onChange }: { area: string; error?: string; onChange: (area: string) => void }) {
  const isListed = TOWNS.some((town) => town === area);
  const [isOther, setIsOther] = useState(!isListed);
  return (
    <div className="space-y-3">
      <Field isRequired label="المنطقة">
        {(control) => (
          <Select
            {...control}
            value={isOther ? OTHER_TOWN : area}
            onChange={(e) => {
              setIsOther(e.target.value === OTHER_TOWN);
              onChange(e.target.value === OTHER_TOWN ? '' : e.target.value);
            }}
          >
            {[...TOWNS, OTHER_TOWN].map((town) => <option key={town} value={town}>{town}</option>)}
          </Select>
        )}
      </Field>
      {isOther && (
        <Field isRequired label="اسم القرية أو البلدة" error={error}>
          {(control) => <Input {...control} maxLength={40} value={area} onChange={(e) => onChange(e.target.value)} />}
        </Field>
      )}
    </div>
  );
}
