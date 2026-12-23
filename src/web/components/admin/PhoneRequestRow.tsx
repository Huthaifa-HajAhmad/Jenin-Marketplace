import { useState } from 'react';
import type { PendingPhoneRequest } from '@shared/contracts/api';
import { QueueRow } from '@web/components/admin/QueueSection';
import type { PhoneProof } from '@web/components/admin/use-phone-requests';
import { Badge, Button, Field, Input } from '@web/components/ui';
import { formatInternationalPhone, formatPalestineTime, normalizeDigits } from '@web/lib/formatters';

/** How many characters of the reference staff compare with the end of the message. */
const CODE_LENGTH = 5;
/** How many last digits of the sender's number staff read from WhatsApp. */
const SENDER_DIGITS = 4;

/** Hides the last digits, so they can only come from the shop's phone and not from this page. */
function maskedPhone(phoneE164: string): string {
  const visible = phoneE164.slice(0, -SENDER_DIGITS);
  return formatInternationalPhone(phoneE164).replace(/\d/g, (digit, offset: number, whole: string) =>
    whole.slice(0, offset + 1).replace(/\D/g, '').length < visible.length ? digit : '•');
}

/**
 * One visitor waiting to sign in. Anyone can ask to sign in with somebody else's number and send
 * the link from their own phone. So staff type the end of the real sender's number first, and the
 * buttons work only when it is the number that asked.
 */
export function PhoneRequestRow({ request, isLinked, isBusy, isLeaving, onConfirm }: {
  request: PendingPhoneRequest;
  isLinked: boolean;
  isBusy: boolean;
  isLeaving: boolean;
  onConfirm: (proof: PhoneProof) => void;
}) {
  const [sender, setSender] = useState('');
  const isMatch = sender === request.phoneE164.slice(-SENDER_DIGITS);
  const isOtherNumber = sender.length === SENDER_DIGITS && !isMatch;
  return (
    <QueueRow
      isLeaving={isLeaving}
      details={
        <>
          <p id={request.reference} className="text-body font-semibold text-ink">
            <bdi dir="ltr" className="tabular-nums">{maskedPhone(request.phoneE164)}</bdi>
          </p>
          <p className="flex flex-wrap items-center gap-2 text-ink">
            {request.name}
            <Badge tone={request.isMember ? 'info' : 'neutral'}>{request.isMember ? 'عضو حالي' : 'مشارك جديد'}</Badge>
            {isLinked && <Badge tone="accent">الطلب الذي فتحته</Badge>}
          </p>
          <p>
            آخر الرسالة <bdi dir="ltr" className="font-semibold text-ink">{request.reference.slice(-CODE_LENGTH)}</bdi>
            {' · '}ينتهي الطلب {formatPalestineTime(request.expiresAt)}
          </p>
        </>
      }
      actions={
        <div className="grid w-full gap-3 sm:w-72">
          <Field
            label="آخر 4 أرقام من رقم المرسل"
            error={isOtherNumber && 'هذا رقم آخر. لا تؤكد الطلب: ربما يحاول شخص الدخول برقم غيره.'}
          >
            {(control) => (
              <Input
                {...control}
                dir="ltr"
                inputMode="numeric"
                autoComplete="off"
                value={sender}
                onChange={(e) => setSender(normalizeDigits(e.target.value).replace(/\D/g, '').slice(0, SENDER_DIGITS))}
              />
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button aria-describedby={request.reference} disabled={isBusy || !isMatch} onClick={() => onConfirm('رسالة واتساب')}>
              وصلت رسالته
            </Button>
            <Button variant="secondary" aria-describedby={request.reference} disabled={isBusy || !isMatch} onClick={() => onConfirm('مكالمة واردة')}>
              اتصل من رقمه
            </Button>
          </div>
        </div>
      }
    />
  );
}
