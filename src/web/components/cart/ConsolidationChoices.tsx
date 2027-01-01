import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ErrorBanner } from '@web/components/admin/Banners';
import { Button, Money } from '@web/components/ui';
import { submitDelayChoice } from '@web/lib/api';
import { invalidateAfterOrderMutation } from '@web/lib/query-keys';

type Choice = 'wait' | 'cancel_missing' | 'split_delivery' | 'collect_available_now';

/** Separate shipping costs an extra parcel fee, so the button stays off until the buyer ticks the consent box. */
function SplitDeliveryConsent({ parcelFeeAgorot, pending, onChoose }: {
  parcelFeeAgorot: number;
  pending: boolean;
  onChoose: () => void;
}) {
  const [consent, setConsent] = useState(false);
  return (
    <div className="space-y-2 rounded-tile bg-sunken p-3">
      <label className="flex min-h-11 items-start gap-2.5 text-caption text-ink">
        <input
          type="checkbox"
          className="mt-0.5 size-5 shrink-0 accent-brand"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        <span>
          أوافق على شحن منفصل بتكلفة توصيل إضافية قدرها <Money agorot={parcelFeeAgorot} />
        </span>
      </label>
      <Button variant="secondary" disabled={!consent || pending} onClick={onChoose} fullWidthOnMobile>
        شحن منفصل
      </Button>
    </div>
  );
}

/** What the buyer can do when one seller is late and the parcel group cannot be completed yet. */
export function ConsolidationChoices({
  groupId,
  parcelFeeAgorot,
  canShip,
  onDone,
}: {
  groupId: string;
  /** False for a parcel collected from the shop, which has no address to ship to. */
  canShip: boolean;
  parcelFeeAgorot: number;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const choose = useMutation({
    mutationFn: (p: { choice: Choice; consentGiven?: boolean; consentedExtraFeeAgorot?: number }) =>
      submitDelayChoice(groupId, p),
    onSuccess: () => {
      onDone();
      return invalidateAfterOrderMutation(qc);
    },
  });

  return (
    <div className="space-y-3 border-t border-line pt-3">
      <div className="grid gap-2 sm:flex sm:flex-wrap">
        <Button variant="secondary" disabled={choose.isPending} onClick={() => choose.mutate({ choice: 'wait' })} fullWidthOnMobile>
          الانتظار حتى وصول القطعة
        </Button>
        <Button disabled={choose.isPending} onClick={() => choose.mutate({ choice: 'cancel_missing' })} fullWidthOnMobile>
          إلغاء المتأخر واستلام الجاهز
        </Button>
        <Button variant="secondary" disabled={choose.isPending} onClick={() => choose.mutate({ choice: 'collect_available_now' })} fullWidthOnMobile>
          استلام الجاهز من المحل
        </Button>
      </div>
      {canShip && (
        <SplitDeliveryConsent
          parcelFeeAgorot={parcelFeeAgorot}
          pending={choose.isPending}
          onChoose={() => choose.mutate({ choice: 'split_delivery', consentGiven: true, consentedExtraFeeAgorot: parcelFeeAgorot })}
        />
      )}
      <ErrorBanner message={choose.error ? `تعذّر تحديث قرار التجميع. ${choose.error.message}` : undefined} />
    </div>
  );
}
