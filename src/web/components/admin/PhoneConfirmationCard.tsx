import { useQuery } from '@tanstack/react-query';
import { isSamePalestinePhone } from '@shared/arabic/normalize';
import type { PendingPhoneRequest } from '@shared/contracts/api';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { QueueList, QueueSection } from '@web/components/admin/QueueSection';
import { Disclosure } from '@web/components/ui';
import { Skeleton } from '@web/components/ui/shadcn/skeleton';
import { PhoneRequestRow } from '@web/components/admin/PhoneRequestRow';
import { useConfirmPhone, usePhoneRequests } from '@web/components/admin/use-phone-requests';
import { fetchAdminPhoneConfirmations } from '@web/lib/api';
import { formatInternationalPhone, formatPalestineDateTime } from '@web/lib/formatters';
import { queryKeys } from '@web/lib/query-keys';

type RecentConfirmation = Awaited<ReturnType<typeof fetchAdminPhoneConfirmations>>['items'][number];

function RecentConfirmations({ items }: { items: readonly RecentConfirmation[] }) {
  return (
    <Disclosure label="آخر التأكيدات">
      <ul className="list-none divide-y divide-line p-0 text-caption text-ink-muted">
        {items.map((item) => (
          <li key={item.id} className="py-2 [overflow-wrap:anywhere]">
            <bdi dir="ltr" className="font-semibold text-ink">{item.phoneMasked}</bdi>
            {' · '}
            {item.staffActor === 'admin-bootstrap' ? 'تفعيل دخول المشرف' : item.evidenceNote}
            {' · '}
            {formatPalestineDateTime(item.confirmedAt)}
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

/** All requests of one phone number together, so a second one for the same number never looks like a second person. */
function groupByPhone(requests: readonly PendingPhoneRequest[]) {
  return requests.reduce<Array<[PendingPhoneRequest, ...PendingPhoneRequest[]]>>((groups, request) => {
    const group = groups.find(([first]) => isSamePalestinePhone(first.phoneE164, request.phoneE164));
    if (group) group.push(request);
    else groups.push([request]);
    return groups;
  }, []);
}

/**
 * Visitors who asked to sign in. Staff check the shop's phone, then confirm the number here.
 * `linkedReference` is the request whose link staff tapped inside the WhatsApp message; the link
 * only finds the request and never confirms it.
 */
export function PhoneConfirmationCard({ userId, linkedReference, isAdminViewer = true }: { userId: string | null; linkedReference: string; isAdminViewer?: boolean }) {
  const requests = usePhoneRequests(userId);
  const confirm = useConfirmPhone();
  const { data: recent } = useQuery({
    queryKey: [...queryKeys.adminPhoneConfirmations(), userId],
    queryFn: fetchAdminPhoneConfirmations,
  });
  const isLinked = (request: PendingPhoneRequest) => request.reference === linkedReference;
  const waiting = groupByPhone(requests.data?.items ?? [])
    .toSorted((a, b) => Number(b.some(isLinked)) - Number(a.some(isLinked)));
  const linkIsDead = linkedReference !== '' && requests.isSuccess && !requests.data.items.some(isLinked)
    && confirm.variables?.request.reference !== linkedReference;

  return (
    <QueueSection id="queue-phones" title="تأكيد أرقام الهواتف" count={requests.data && waiting.length}>
      {requests.isPending && <Skeleton className="h-10" />}
      {linkIsDead && (
        <p role="status" className="rounded-control bg-info-soft px-3 py-2.5 text-caption font-medium text-info">
          الطلب الذي فتحته لم يعد صالحاً: مضت عليه 30 دقيقة، أو أُكّد من قبل، أو أن صاحبه بلا دعوة. اطلب منه البدء من جديد، أو أرسل له رابط دعوة.
        </p>
      )}
      {waiting.length > 0 && (
        <>
          <p className="text-caption text-ink-muted">
            اكتب آخر 4 أرقام من رقم المرسل كما تظهر في واتساب المحل، والرمز الذي أرسله أو قرأه لك من شاشته.
          </p>
          <QueueList>
            {waiting.map((group) => (
              <PhoneRequestRow
                key={group[0].phoneE164}
                requests={group}
                linked={group.find(isLinked)}
                isAdminViewer={isAdminViewer}
                isBusy={confirm.isPending}
                isLeaving={confirm.isPending && group.includes(confirm.variables.request)}
                onConfirm={(request, proof) => confirm.mutate({ request, proof })}
              />
            ))}
          </QueueList>
        </>
      )}
      {requests.data && waiting.length === 0 && !linkIsDead && (
        <p className="text-caption text-ink-muted">
          لا أحد ينتظر الآن. من أرسل رسالة ولم يظهر هنا يحتاج رابط دعوة صالحاً أو طلباً جديداً.
        </p>
      )}
      {confirm.isSuccess && (
        <NoticeBanner>
          تم تأكيد <bdi dir="ltr">{formatInternationalPhone(confirm.variables.request.phoneE164)}</bdi>. يكتمل الدخول تلقائياً في متصفحه.
        </NoticeBanner>
      )}
      <ErrorBanner message={confirm.error?.message ?? requests.error?.message} />
      {recent && recent.items.length > 0 && <RecentConfirmations items={recent.items} />}
    </QueueSection>
  );
}
