import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Flag } from 'lucide-react';
import { Notice, errorText } from '@web/components/listings/Notice';
import { Button, Field, Select, Textarea } from '@web/components/ui';
import { reportListing } from '@web/lib/api';
import { REPORT_REASON_LABELS_AR } from '@web/lib/formatters';

function ReportReasonField({ reason, onChange }: { reason: string; onChange: (reason: string) => void }) {
  return (
    <Field label="سبب البلاغ">
      {(control) => (
        <Select {...control} value={reason} onChange={(e) => onChange(e.target.value)}>
          {Object.entries(REPORT_REASON_LABELS_AR).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/** A private report to the moderators. The seller never sees who reported. */
export function ReportListingForm({ listingId }: { listingId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('inflated_reference_price');
  const [details, setDetails] = useState('');
  const [sent, setSent] = useState(false);
  const report = useMutation({
    mutationFn: () => reportListing(listingId, { reason, details }),
    onSuccess: () => {
      setOpen(false);
      setDetails('');
      setSent(true);
    },
  });
  const error = errorText(report.error);

  return (
    <div className="space-y-3">
      {sent && <Notice tone="success">وصل بلاغك إلى الإدارة بسرية.</Notice>}
      <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="text-danger hover:bg-danger-soft">
        <Flag className="size-4" aria-hidden="true" />
        الإبلاغ عن المنتج
      </Button>
      {open && (
        <div className="space-y-3">
          <ReportReasonField reason={reason} onChange={setReason} />
          <Field label="تفاصيل البلاغ" hint={details.trim().length < 5 ? 'اكتب 5 أحرف على الأقل' : undefined}>
            {(control) => (
              <Textarea {...control} rows={3} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="ما الذي لاحظته؟" />
            )}
          </Field>
          {error && <Notice tone="error">{error}</Notice>}
          <Button
            variant="danger"
            fullWidthOnMobile
            disabled={report.isPending || details.trim().length < 5}
            onClick={() => report.mutate()}
          >
            إرسال البلاغ
          </Button>
        </div>
      )}
    </div>
  );
}
