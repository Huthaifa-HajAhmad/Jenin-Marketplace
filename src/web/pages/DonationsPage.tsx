import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Gift, Lock, PlusCircle } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import type { DonationFulfillmentMethod } from '@domain/donations/rules';
import { DonationDiscoverySection } from '@web/components/donations/DonationDiscoverySection';
import { MyDonationsSection } from '@web/components/donations/MyDonationsSection';
import { fetchMe } from '@web/lib/api';
import {
  cancelDonationRequestApi,
  completeDonationHandoverApi,
  createDonationRequestApi,
  declineDonationRequestApi,
  fetchDonationListingDetail,
  fetchDonationListings,
  fetchMyDonationActivity,
  releaseDonationReservationApi,
  selectDonationRecipientApi,
} from '@web/lib/donation-api';

export function DonationsPage() {
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const listingIdParam = searchParams.get('listingId');

  const { data: meData } = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const user = meData?.user ?? null;
  const isVerified = Boolean(user?.phoneVerified && user?.isAdultConfirmed);

  const [tab, setTab] = useState<'discover' | 'mine'>('discover');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: discoveryData, isLoading: isLoadingDiscovery } = useQuery({
    queryKey: ['donations-listings', user?.id ?? null, searchQuery, selectedCategory],
    queryFn: () => fetchDonationListings({ q: searchQuery, category: selectedCategory }),
    enabled: isVerified,
  });

  const { data: focusedDetailData } = useQuery({
    queryKey: ['donations-listing-detail', user?.id ?? null, listingIdParam],
    queryFn: () => fetchDonationListingDetail(listingIdParam!),
    enabled: Boolean(isVerified && listingIdParam),
    retry: false,
  });

  const { data: myActivityData } = useQuery({
    queryKey: ['donations-mine', user?.id ?? null],
    queryFn: fetchMyDonationActivity,
    enabled: isVerified,
  });

  function refreshAll(successMsg: string) {
    setErrorMsg(null);
    setNotice(successMsg);
    qc.invalidateQueries({ queryKey: ['donations-listings'] });
    qc.invalidateQueries({ queryKey: ['donations-listing-detail'] });
    qc.invalidateQueries({ queryKey: ['donations-mine'] });
  }

  function handleSelectListing(listingId: string | null) {
    const next = new URLSearchParams(searchParams);
    if (listingId) {
      next.set('listingId', listingId);
    } else {
      next.delete('listingId');
    }
    setSearchParams(next);
  }

  const createReqMutation = useMutation({
    mutationFn: (vars: {
      listingId: string;
      payload: {
        fulfillmentMethod: DonationFulfillmentMethod;
        deliveryArea?: string;
        noteAr?: string;
      };
    }) => createDonationRequestApi(vars.listingId, vars.payload),
    onSuccess: () => refreshAll('تم إرسال طلب التبرع الخاص بنجاح بسرية تامة.'),
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const selectRecipientMutation = useMutation({
    mutationFn: (vars: { requestId: string; donorNoteAr?: string }) =>
      selectDonationRecipientApi(vars.requestId, vars.donorNoteAr),
    onSuccess: () => refreshAll('تم اختيار المستلم وحجز القطعة سرياً بنجاح.'),
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const declineMutation = useMutation({
    mutationFn: (requestId: string) => declineDonationRequestApi(requestId),
    onSuccess: () => refreshAll('تم تحديث حالة الطلب بسرية.'),
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const releaseMutation = useMutation({
    mutationFn: (requestId: string) => releaseDonationReservationApi(requestId),
    onSuccess: () => refreshAll('تم فك الحجز وإعادة القطعة للتصفح المتاح.'),
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (requestId: string) => cancelDonationRequestApi(requestId),
    onSuccess: () => refreshAll('تم إلغاء طلبك بنجاح.'),
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const completeMutation = useMutation({
    mutationFn: (vars: { requestId: string; handoverNoteAr?: string }) =>
      completeDonationHandoverApi(vars.requestId, vars.handoverNoteAr),
    onSuccess: () => refreshAll('تم تأكيد التسليم وإغلاق إعلان التبرع بنجاح.'),
    onError: (err: Error) => {
      setNotice(null);
      setErrorMsg(err.message);
    },
  });

  const isMutating =
    createReqMutation.isPending ||
    selectRecipientMutation.isPending ||
    declineMutation.isPending ||
    releaseMutation.isPending ||
    cancelMutation.isPending ||
    completeMutation.isPending;

  const items = discoveryData?.items ?? [];
  const focusedItem =
    (listingIdParam
      ? (focusedDetailData?.item ?? items.find((i) => i.id === listingIdParam) ?? null)
      : null);

  return (
    <div dir="rtl" className="mx-auto max-w-5xl space-y-6 py-2">
      <header className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Gift className="h-6 w-6 text-emerald-700" />
            <h1 className="text-2xl font-bold text-stone-900">التبرعات الخاصة (للتبرع)</h1>
          </div>
          {isVerified && (
            <Link
              to="/sell"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <PlusCircle className="h-4 w-4" />
              أضف قطعة للتبرع
            </Link>
          )}
        </div>
        <p className="text-sm text-stone-700">
          القطع المعروضة للتبرع مجانية بالكامل (₪0) وبدون أي عمولة. يختار المتبرع المستلم الموثق
          بسرية تامة، بدون قوائم متقدمين علنية أو شارات تبرع على الملفات الشخصية.
        </p>
      </header>

      {!isVerified ? (
        <section className="rounded-2xl border border-stone-200 bg-white p-8 text-center space-y-4">
          <Lock className="mx-auto h-10 w-10 text-emerald-700" />
          <h2 className="text-lg font-bold text-stone-900">
            توثيق الهاتف مطلوب لتصفح وطلب التبرعات الخاصة
          </h2>
          <p className="mx-auto max-w-md text-sm text-stone-600">
            حفاظاً على خصوصية المتبرعين والمستلمين، تقتصر خدمة التبرعات على الحسابات الموثقة برقم
            هاتف (+970 / +972) وتأكيد العمر 18+.
          </p>
          <Link
            to="/auth"
            className="inline-block rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            دخول وتوثيق الهاتف
          </Link>
        </section>
      ) : (
        <>
          {notice && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex gap-2 border-b border-stone-200 pb-2">
            <button
              type="button"
              onClick={() => setTab('discover')}
              className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                tab === 'discover'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
              }`}
            >
              تصفح التبرعات المتاحة
            </button>
            <button
              type="button"
              onClick={() => setTab('mine')}
              className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                tab === 'mine'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
              }`}
            >
              تبرعاتي وطلباتي الخاصة
            </button>
          </div>

          {tab === 'discover' ? (
            <DonationDiscoverySection
              items={items}
              focusedItem={focusedItem}
              searchQuery={searchQuery}
              selectedCategory={selectedCategory}
              isLoading={isLoadingDiscovery}
              isSubmitting={createReqMutation.isPending}
              onSearchChange={setSearchQuery}
              onCategoryChange={setSelectedCategory}
              onSelectListing={handleSelectListing}
              onSubmitRequest={(listingId, payload) =>
                createReqMutation.mutate({ listingId, payload })
              }
            />
          ) : (
            <MyDonationsSection
              myDonationListings={myActivityData?.myDonationListings ?? []}
              myRequests={myActivityData?.myRequests ?? []}
              isMutating={isMutating}
              onSelectRecipient={(requestId, donorNoteAr) =>
                selectRecipientMutation.mutate({ requestId, donorNoteAr })
              }
              onDeclineRequest={(requestId) => declineMutation.mutate(requestId)}
              onReleaseReservation={(requestId) => releaseMutation.mutate(requestId)}
              onCancelRequest={(requestId) => cancelMutation.mutate(requestId)}
              onCompleteHandover={(requestId, handoverNoteAr) =>
                completeMutation.mutate({ requestId, handoverNoteAr })
              }
            />
          )}
        </>
      )}
    </div>
  );
}
