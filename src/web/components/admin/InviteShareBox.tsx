import { useState } from 'react';
import { Copy, MessageCircle, Share2 } from 'lucide-react';
import { Button, buttonClass } from '@web/components/ui';

type CopyState = 'idle' | 'copied' | 'failed';

function WhatsappShareLink({ message }: { message: string }) {
  return (
    <a
      href={`https://wa.me/?text=${encodeURIComponent(message)}`}
      target="_blank"
      rel="noreferrer"
      className={buttonClass({ variant: 'tonal', fullWidthOnMobile: true })}
    >
      <MessageCircle className="size-4" aria-hidden="true" />
      إرسال عبر واتساب
    </a>
  );
}

/** The freshly issued invitation link with one-tap copy, share and WhatsApp buttons. */
export function InviteShareBox({ inviteUrl }: { inviteUrl: string }) {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const message = `دعوة للانضمام إلى سوق جنين — من الناس لكل الناس: ${inviteUrl}`;
  const canShare = typeof navigator.share === 'function';

  function copy() {
    if (!navigator.clipboard?.writeText) {
      setCopyState('failed');
      return;
    }
    void navigator.clipboard.writeText(inviteUrl).then(
      () => setCopyState('copied'),
      () => setCopyState('failed'),
    );
  }

  function share() {
    // Closing the share sheet rejects the promise; that is not an error worth showing.
    void navigator.share({ text: message }).catch(() => undefined);
  }

  return (
    <div className="space-y-3">
      <bdi dir="ltr" className="block rounded-tile bg-sunken p-3 text-caption leading-6 break-all text-ink">
        {inviteUrl}
      </bdi>
      <div className="grid gap-2 sm:flex sm:flex-wrap">
        <Button onClick={copy} fullWidthOnMobile>
          <Copy className="size-4" aria-hidden="true" />
          {copyState === 'copied' ? 'تم النسخ' : 'نسخ الرابط'}
        </Button>
        {canShare && (
          <Button variant="secondary" onClick={share} fullWidthOnMobile>
            <Share2 className="size-4" aria-hidden="true" />
            مشاركة
          </Button>
        )}
        <WhatsappShareLink message={message} />
      </div>
      <p aria-live="polite" className="min-h-5 text-caption font-medium text-danger">
        {copyState === 'failed' ? 'تعذّر النسخ. انسخ الرابط يدوياً من الأعلى.' : ''}
      </p>
    </div>
  );
}
