import { AlertCircle, CheckCircle2, SlidersHorizontal } from 'lucide-react';
import type { NotificationDigestMode, NotificationPreferencesData } from '@domain/notifications/rules';
import { PushToggleRow } from '@web/components/notifications/PushToggleRow';
import { useNotificationPrefs, type NotificationPrefs } from '@web/components/notifications/use-notification-prefs';
import { Button, Card, Disclosure, Field, Segmented, Select, SwitchRow } from '@web/components/ui';

const PREF_TOGGLES: Array<{
  key: keyof Pick<
    NotificationPreferencesData,
    'ordersEnabled' | 'messagesEnabled' | 'payoutsEnabled' | 'disputesEnabled' | 'discoveryEnabled' | 'donationsEnabled'
  >;
  labelAr: string;
}> = [
  { key: 'ordersEnabled', labelAr: 'الطلبات والتجهيز والتسليم' },
  { key: 'messagesEnabled', labelAr: 'الرسائل والمحادثات' },
  { key: 'payoutsEnabled', labelAr: 'الدفعات وكشوفات الحساب' },
  { key: 'disputesEnabled', labelAr: 'الإرجاع والشكاوى' },
  { key: 'discoveryEnabled', labelAr: 'البحث المحفوظ وتخفيضات الأسعار' },
  { key: 'donationsEnabled', labelAr: 'التبرعات الخاصة' },
];

type PrefsProps = { prefs: NotificationPrefs };

function DigestChoice({ prefs: { form, setForm } }: PrefsProps) {
  return (
    <div className="space-y-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="text-subhead font-medium text-ink">وتيرة استلام الإشعارات</div>
          {form.digestMode === 'daily' && (
            <p className="text-caption text-ink-muted">
              تُجمع التنبيهات غير العاجلة يومياً الساعة{' '}
              <bdi dir="ltr" className="tabular-nums">
                09:00
              </bdi>{' '}
              صباحاً. تظهر الطلبات والقرارات المحددة بمهلة فوراً داخل التطبيق.
            </p>
          )}
        </div>
        <Segmented<NotificationDigestMode>
          mode="toggle"
          label="وتيرة استلام الإشعارات"
          value={form.digestMode}
          onChange={(digestMode) => setForm((prev) => ({ ...prev, digestMode }))}
          options={[
            { value: 'instant', label: 'فوري' },
            { value: 'daily', label: 'ملخص يومي' },
          ]}
        />
      </div>
    </div>
  );
}

function TimeSelect({ label, value, onChange, options, error }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  error?: string;
}) {
  return (
    <Field label={label} error={error}>
      {(control) => (
        <Select {...control} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

function QuietHours({ prefs: p }: PrefsProps) {
  return (
    <div>
      <SwitchRow
        label="تفعيل ساعات الهدوء (توقيت فلسطين)"
        checked={p.form.quietHoursEnabled}
        onChange={(checked) => p.setForm((prev) => ({ ...prev, quietHoursEnabled: checked }))}
      />
      {p.form.quietHoursEnabled && (
        <div className="grid grid-cols-1 gap-3 pb-3 pt-1 sm:grid-cols-2">
          <TimeSelect label="من الساعة" value={p.startStr} onChange={p.setStartStr} options={p.startOptions} />
          <TimeSelect
            label="حتى الساعة"
            value={p.endStr}
            onChange={p.setEndStr}
            options={p.endOptions}
            error={p.startStr === p.endStr ? 'اختر وقت انتهاء مختلف عن البداية لتفعيل ساعات الهدوء.' : undefined}
          />
        </div>
      )}
    </div>
  );
}

function SaveRow({ prefs: { save, savedNotice, prefError } }: PrefsProps) {
  return (
    <div className="flex flex-col gap-2.5 sm:items-start">
      <Button type="button" disabled={save.isPending} onClick={() => save.mutate()} fullWidthOnMobile>
        {save.isPending ? 'جارٍ الحفظ...' : 'حفظ التفضيلات'}
      </Button>
      {savedNotice && (
        <div role="status" className="flex items-center gap-2 rounded-control bg-brand-soft px-3 py-2 text-caption font-medium text-brand">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          <span>{savedNotice}</span>
        </div>
      )}
      {prefError && (
        <div role="alert" className="flex items-center gap-2 rounded-control bg-danger-soft px-3 py-2 text-caption font-medium text-danger">
          <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
          <span>{prefError}</span>
        </div>
      )}
    </div>
  );
}

/** Which notifications to receive, how often, quiet hours, and lock-screen privacy. */
export function NotificationPrefsCard({ userId }: { userId: string | null }) {
  const prefs = useNotificationPrefs(userId);
  const { form, setForm } = prefs;
  return (
    <Card>
      <Disclosure
        label={
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal className="size-5 shrink-0 text-brand" aria-hidden="true" />
            <span>تفضيلات الإشعارات وساعات الهدوء</span>
          </span>
        }
      >
        <div className="space-y-5 pt-2">
          <div className="max-w-2xl divide-y divide-line">
            {PREF_TOGGLES.map(({ key, labelAr }) => (
              <SwitchRow key={key} label={labelAr} checked={form[key]} onChange={(checked) => setForm((prev) => ({ ...prev, [key]: checked }))} />
            ))}
            <DigestChoice prefs={prefs} />
            <QuietHours prefs={prefs} />
            <PushToggleRow userId={userId} />
            <SwitchRow
              label="إخفاء التفاصيل الحساسة على شاشة القفل"
              checked={form.lockScreenPrivateMode}
              onChange={(checked) => setForm((prev) => ({ ...prev, lockScreenPrivateMode: checked }))}
            />
          </div>
          <SaveRow prefs={prefs} />
        </div>
      </Disclosure>
    </Card>
  );
}
