import { useEffect, useState, type FormEvent } from 'react';
import type { DonationFulfillmentMethod } from '@domain/donations/rules';
import type { DonationRequestPayload } from '@web/components/donations/use-donation-mutations';
import type { DonationDiscoveryItemDto } from '@web/lib/donation-api';

/** The pickup method actually used: the chosen one if this item offers it, else what the item supports. */
function effectiveMethodFor(chosen: DonationFulfillmentMethod, supportsPickup: boolean, supportsDelivery: boolean): DonationFulfillmentMethod {
  if (chosen === 'recipient_paid_delivery' && supportsDelivery) return 'recipient_paid_delivery';
  return supportsPickup ? 'shop_pickup' : 'recipient_paid_delivery';
}

/**
 * The private request form for the opened donation. The chosen method and area are kept when
 * another donation opens; the note is cleared.
 */
export function useDonationRequestForm(
  focusedItem: DonationDiscoveryItemDto | null,
  onSubmitRequest: (listingId: string, payload: DonationRequestPayload) => Promise<unknown>,
) {
  const [fulfillmentMethod, setFulfillmentMethod] = useState<DonationFulfillmentMethod>('shop_pickup');
  const [deliveryArea, setDeliveryArea] = useState('جنين');
  const [deliveryLandmark, setDeliveryLandmark] = useState('');
  const [deliveryPhone, setDeliveryPhone] = useState('');
  const [noteAr, setNoteAr] = useState('');

  const focusedId = focusedItem?.id ?? null;
  useEffect(() => {
    setNoteAr('');
  }, [focusedId]);

  const supportsPickup = focusedItem?.fulfillmentOptions.includes('shop_pickup') ?? true;
  const supportsDelivery = focusedItem?.fulfillmentOptions.includes('courier_delivery') ?? false;
  const effectiveMethod = effectiveMethodFor(fulfillmentMethod, supportsPickup, supportsDelivery);

  async function handleRequestSubmit(e: FormEvent) {
    e.preventDefault();
    if (!focusedItem) return;
    try {
      const isDelivery = effectiveMethod === 'recipient_paid_delivery';
      await onSubmitRequest(focusedItem.id, {
        fulfillmentMethod: effectiveMethod,
        deliveryArea: isDelivery ? deliveryArea : undefined,
        deliveryLandmark: isDelivery ? deliveryLandmark.trim() : undefined,
        deliveryPhone: isDelivery ? deliveryPhone.trim() : undefined,
        expectedDeliveryFeeAgorot: isDelivery ? focusedItem.quotedDeliveryFeeAgorot : 0,
        noteAr: noteAr.trim() || undefined,
      });
      setNoteAr('');
      setDeliveryLandmark('');
      setDeliveryPhone('');
    } catch {
      // Keep noteAr intact when the request fails so the user can edit and retry.
    }
  }

  return {
    supportsPickup, supportsDelivery, effectiveMethod, setFulfillmentMethod,
    deliveryArea, setDeliveryArea, deliveryLandmark, setDeliveryLandmark,
    deliveryPhone, setDeliveryPhone, noteAr, setNoteAr, handleRequestSubmit,
  };
}

export type DonationRequestForm = ReturnType<typeof useDonationRequestForm>;
