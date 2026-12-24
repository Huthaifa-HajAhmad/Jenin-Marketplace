import { Clock, MapPin, MessageCircle, Phone, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ShopDetails, ShopResponse } from '@shared/contracts/shop';
import { buttonClass } from '@web/components/ui';
import { whatsappLink } from '@web/lib/shop-api';

function InfoRow({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon className="mt-0.5 size-5 shrink-0 text-ink-muted" aria-hidden="true" />
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <dt className="sr-only">{label}</dt>
        <dd className="text-subhead text-ink">{children}</dd>
      </div>
    </div>
  );
}

/** Where the shop is and when it is open. */
export function ShopInfo({ shop }: { shop: ShopDetails }) {
  return (
    <dl className="space-y-2">
      <InfoRow icon={MapPin} label="العنوان">
        <bdi>{shop.address}</bdi>
        {shop.mapUrl && (
          <a href={shop.mapUrl} target="_blank" rel="noreferrer" className="flex min-h-11 w-fit items-center font-semibold text-ink underline">
            افتح الخريطة
          </a>
        )}
      </InfoRow>
      <InfoRow icon={Clock} label="ساعات الدوام"><bdi>{shop.hours}</bdi></InfoRow>
    </dl>
  );
}

/** WhatsApp and call buttons. Shows nothing while the shop has no number. */
export function ShopContact({ contact: { phone, whatsapp } }: { contact: ShopResponse['contact'] }) {
  if (!phone && !whatsapp) return null;
  return (
    <div className="grid gap-2 sm:flex">
      {whatsapp && (
        <a href={whatsappLink(whatsapp)} target="_blank" rel="noreferrer" className={buttonClass({ fullWidthOnMobile: true })}>
          <MessageCircle className="size-5" aria-hidden="true" />
          واتساب
        </a>
      )}
      {phone && (
        <a href={`tel:${phone}`} className={buttonClass({ variant: 'secondary', fullWidthOnMobile: true })}>
          <Phone className="size-5" aria-hidden="true" />
          اتصال
        </a>
      )}
    </div>
  );
}
