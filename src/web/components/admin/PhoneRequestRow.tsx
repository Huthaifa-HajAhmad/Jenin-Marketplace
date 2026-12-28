import { useState } from 'react';
import type { PendingPhoneRequest } from '@shared/contracts/api';
import { PHONE_REQUEST_CODE_LENGTH, phoneRequestCode } from '@shared/phone-request-code';
import { QueueRow } from '@web/components/admin/QueueSection';
import type { PhoneProof } from '@web/components/admin/use-phone-requests';
import { Badge, Button, Field, Input } from '@web/components/ui';
import { formatInternationalPhone, formatPalestineTime, normalizeDigits } from '@web/lib/formatters';

/** How many last digits of the sender's number staff read from WhatsApp. */
const SENDER_DIGITS = 4;

/** Hides the last digits, so they can only come from the shop's phone and not from this page. */
function maskedPhone(phoneE164: string): string {
  const visible = phoneE164.slice(0, -SENDER_DIGITS);
  return formatInternationalPhone(phoneE164).replace(/\d/g, (digit, offset: number, whole: string) =>
    whole.slice(0, offset + 1).replace(/\D/g, '').length < visible.length ? digit : '•');
}

/** A box for a few digits. Arabic digits are accepted too. */
function DigitsField({ label, length, value, error, onChange }: {
  label: string;
  length: number;
  value: string;
  error?: string | false;
  onChange: (digits: string) => void;
}) {
  return (
    <Field label={label} error={error}>
      {(control) => (
        <Input
          {...control}
          dir="ltr"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(normalizeDigits(e.target.value).replace(/\D/g, '').slice(0, length))}
        />
      )}
    </Field>
  );
}

/**
 * One phone number waiting to sign in. Anyone can start a request with somebody else's number, so
 * one number can have several requests, and this page cannot tell which one is honest. Staff type
 * two things that come only from the visitor: the end of the real sender's number, and the code on
 * the visitor's screen, which picks the request. `linked` is the request whose link staff opened
 * from the message, so its code is already known.
 */
export function PhoneRequestRow({ requests, linked, isAdminViewer = true, isBusy, isLeaving, onConfirm }: {
  requests: readonly [PendingPhoneRequest, ...PendingPhoneRequest[]];
  linked: PendingPhoneRequest | undefined;
  isAdminViewer?: boolean;
  isBusy: boolean;
  isLeaving: boolean;
  onConfirm: (request: PendingPhoneRequest, proof: PhoneProof) => void;
}) {
  const [sender, setSender] = useState('');
  const [code, setCode] = useState('');
  const { phoneE164, name, isMember, isAdmin } = requests[0];
  const requiresAdmin = Boolean(isAdmin && !isAdminViewer);
  const isSender = sender === phoneE164.slice(-SENDER_DIGITS);
  const chosen = linked ?? requests.find((request) => phoneRequestCode(request.reference) === code);
  const confirm = (proof: PhoneProof) => chosen && onConfirm(chosen, proof);
  const buttonProps = { 'aria-describedby': phoneE164, disabled: isBusy || !isSender || !chosen };
  return (
    <QueueRow
      isLeaving={isLeaving}
      details={
        <>
          <p id={phoneE164} className="text-body font-semibold text-ink">
            <bdi dir="ltr" className="tabular-nums">{maskedPhone(phoneE164)}</bdi>
          </p>
          <p className="flex flex-wrap items-center gap-2 text-ink">
            {name}
            <Badge tone={isMember ? 'info' : 'neutral'}>{isMember ? 'عضو حالي' : 'مشارك جديد'}</Badge>
            {linked && <Badge tone="accent">الطلب الذي فتحته</Badge>}
          </p>
          <p>ينتهي الطلب {formatPalestineTime((linked ?? requests.at(-1)!).expiresAt)}</p>
        </>
      }
      actions={
        requiresAdmin ? (
          <Badge tone="accent">يتطلب صلاحية مدير</Badge>
        ) : (
        <div className="grid w-full gap-3 sm:w-72">
          <DigitsField
            label="آخر 4 أرقام من رقم المرسل"
            length={SENDER_DIGITS}
            value={sender}
            onChange={setSender}
            error={sender.length === SENDER_DIGITS && !isSender && 'هذا رقم آخر. لا تؤكد الطلب: ربما يحاول شخص الدخول برقم غيره.'}
          />
          {!linked && (
            <DigitsField
              label="الرمز في رسالته أو على شاشته"
              length={PHONE_REQUEST_CODE_LENGTH}
              value={code}
              onChange={setCode}
              error={code.length === PHONE_REQUEST_CODE_LENGTH && !chosen && 'لا يوجد طلب بهذا الرمز لهذا الرقم. لا تؤكد قبل أن يقرأ لك الرمز من شاشته.'}
            />
          )}
          <div className="flex flex-wrap gap-2">
            <Button {...buttonProps} onClick={() => confirm('رسالة واتساب')}>وصلت رسالته</Button>
            {!linked && <Button variant="secondary" {...buttonProps} onClick={() => confirm('مكالمة واردة')}>اتصل من رقمه</Button>}
          </div>
        </div>
        )
      }
    />
  );
}
