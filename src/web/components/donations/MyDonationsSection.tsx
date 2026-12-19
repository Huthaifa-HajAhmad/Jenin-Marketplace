import { useState } from 'react';
import { CheckCircle2, Lock, PackageCheck, RotateCcw, XCircle } from 'lucide-react';
import {
  DONATION_FULFILLMENT_LABELS_AR,
  DONATION_STATUS_LABELS_AR,
} from '@domain/donations/rules';
import { Money } from '@web/components/Badges';
import type { DonorOwnListingDto, RequesterOwnRequestDto } from '@web/lib/donation-api';

interface MyDonationsSectionProps {
  myDonationListings: DonorOwnListingDto[];
  myRequests: RequesterOwnRequestDto[];
  isMutating: boolean;
  onSelectRecipient: (requestId: string, donorNoteAr?: string) => void;
  onDeclineRequest: (requestId: string) => void;
  onReleaseReservation: (requestId: string) => void;
  onCancelRequest: (requestId: string) => void;
  onCompleteHandover: (requestId: string, handoverNoteAr?: string) => void;
}

const RESERVATION_STATE_AR: Record<DonorOwnListingDto['reservationState'], string> = {
  open: 'متاح لاستقبال الطلبات',
  reserved: 'محجوز سرياً لمستلم واحد',
  completed: 'تم التسليم وإغلاق الإعلان',
  closed: 'مغلق / غير نشط',
};

export function MyDonationsSection({
  myDonationListings,
  myRequests,
  isMutating,
  onSelectRecipient,
  onDeclineRequest,
  onReleaseReservation,
  onCancelRequest,
  onCompleteHandover,
}: MyDonationsSectionProps) {
  const [donorNotes, setDonorNotes] = useState<Record<string, string>>({});
  const [handoverNotes, setHandoverNotes] = useState<Record<string, string>>({});

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-stone-900">تبرعاتي والطلبات الواردة (سري لك فقط)</h2>
          <span className="inline-flex items-center gap-1 text-xs text-stone-500">
            <Lock className="h-3.5 w-3.5" />
            لا تظهر الطلبات لأي طرف آخر
          </span>
        </div>

        {myDonationListings.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 text-sm text-stone-600">
            لم تنشر قطعاً للتبرع بعد.
          </div>
        ) : (
          <div className="space-y-4">
            {myDonationListings.map((listing) => (
              <div
                key={listing.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-stone-900">{listing.titleAr}</h3>
                    <p className="text-xs text-stone-600">
                      المقاس: {listing.sizeLabel} • {listing.colorAr} • {listing.area}
                    </p>
                  </div>
                  <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-800">
                    {RESERVATION_STATE_AR[listing.reservationState]}
                  </span>
                </div>

                {listing.requests.length === 0 ? (
                  <p className="text-xs text-stone-500">لا توجد طلبات واردة لهذه القطعة بعد.</p>
                ) : (
                  <div className="space-y-3">
                    {listing.requests.map((req) => (
                      <div
                        key={req.id}
                        className="rounded-xl border border-stone-200 bg-stone-50 p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-sm font-semibold text-stone-900">
                            {req.requesterAlias}{' '}
                            <span className="font-normal text-xs text-stone-600">
                              ({req.requesterArea})
                            </span>
                          </div>
                          <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-emerald-800 border border-emerald-200">
                            {DONATION_STATUS_LABELS_AR[req.status]}
                          </span>
                        </div>

                        <div className="text-xs text-stone-700">
                          طريقة الاستلام: {DONATION_FULFILLMENT_LABELS_AR[req.fulfillmentMethod]}
                          {req.deliveryFeeAgorot > 0 && (
                            <>
                              {' '}
                              — أجرة التوصيل على المستلم: <Money agorot={req.deliveryFeeAgorot} />
                            </>
                          )}
                        </div>
                        {req.noteAr && (
                          <p className="text-xs text-stone-600">ملاحظة المستلم: {req.noteAr}</p>
                        )}

                        {req.status === 'pending' && listing.reservationState === 'open' && (
                          <div className="space-y-2 pt-1">
                            <input
                              type="text"
                              value={donorNotes[req.id] ?? ''}
                              onChange={(e) =>
                                setDonorNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                              }
                              placeholder="ملاحظة تنسيق خاصة للمستلم المختار (اختيارية)..."
                              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs"
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => onSelectRecipient(req.id, donorNotes[req.id])}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                اختيار وحجز سري
                              </button>
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => onDeclineRequest(req.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                اعتذار
                              </button>
                            </div>
                          </div>
                        )}

                        {req.status === 'selected' && (
                          <div className="space-y-2 pt-1">
                            <input
                              type="text"
                              value={handoverNotes[req.id] ?? ''}
                              onChange={(e) =>
                                setHandoverNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                              }
                              placeholder="ملاحظة تأكيد التسليم (اختيارية)..."
                              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs"
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => onCompleteHandover(req.id, handoverNotes[req.id])}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                <PackageCheck className="h-3.5 w-3.5" />
                                تأكيد التسليم وإغلاق التبرع
                              </button>
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => onReleaseReservation(req.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                فك الحجز
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-stone-900">طلباتي الخاصة للتبرعات</h2>
        {myRequests.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 text-sm text-stone-600">
            لم ترسل أي طلب تبرع بعد.
          </div>
        ) : (
          <div className="space-y-3">
            {myRequests.map((req) => (
              <div
                key={req.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-stone-900">{req.listingTitleAr}</h3>
                    <p className="text-xs text-stone-600">
                      المقاس: {req.listingSizeLabel} • {req.listingColorAr} • {req.listingArea} •
                      المتبرع: {req.donorAlias}
                    </p>
                  </div>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
                    {DONATION_STATUS_LABELS_AR[req.status]}
                  </span>
                </div>

                <div className="text-xs text-stone-700">
                  سعر القطعة: <Money agorot={0} /> • عمولة المنصة: <Money agorot={0} /> •{' '}
                  {DONATION_FULFILLMENT_LABELS_AR[req.fulfillmentMethod]}
                  {req.deliveryFeeAgorot > 0 && (
                    <>
                      {' '}
                      (<Money agorot={req.deliveryFeeAgorot} />)
                    </>
                  )}
                </div>

                {req.donorNoteAr && (
                  <p className="rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-900">
                    ملاحظة المتبرع للتسليم: {req.donorNoteAr}
                  </p>
                )}

                {(req.status === 'pending' || req.status === 'selected') && (
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => onCancelRequest(req.id)}
                    className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                  >
                    إلغاء الطلب
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
