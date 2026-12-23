import { useEffect } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Share2 } from 'lucide-react';
import { PHOTO_BUTTON, PHOTO_BUTTON_MESSAGE } from '@web/components/listings/photo-button';

const MESSAGE_MS = 2_500;

/** Opens the phone's share menu. Where there is none, such as many desktop browsers, it copies the link instead. */
export function ShareButton({ listingId, title }: { listingId: string; title: string }) {
  const url = `${window.location.origin}/items/${encodeURIComponent(listingId)}`;
  const copy = useMutation({ mutationFn: () => navigator.clipboard.writeText(url) });
  const { isIdle, reset } = copy;

  useEffect(() => {
    if (isIdle) return;
    const timer = window.setTimeout(reset, MESSAGE_MS);
    return () => window.clearTimeout(timer);
  }, [isIdle, reset]);

  const share = () => {
    if (!navigator.share) return copy.mutate();
    // Closing the share menu without choosing an app rejects the promise; that is not a failure.
    void navigator.share({ title, url }).catch(() => undefined);
  };

  return (
    <div className="relative">
      <button type="button" aria-label="مشاركة القطعة" onClick={share} className={PHOTO_BUTTON}>
        <Share2 className="size-5" aria-hidden="true" />
      </button>
      {copy.isSuccess && <span role="status" className={`${PHOTO_BUTTON_MESSAGE} text-ink`}>نُسخ الرابط</span>}
      {copy.isError && <span role="alert" className={`${PHOTO_BUTTON_MESSAGE} text-danger`}>تعذّر نسخ الرابط</span>}
    </div>
  );
}
