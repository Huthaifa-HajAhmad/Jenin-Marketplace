import type { SellerChannel } from '@domain/pricing/fees';

/**
 * Return rules for one listing or order. An order stores a snapshot of the
 * policy (code and hours) at purchase time; that snapshot wins over the channel default.
 */
export function ReturnTerms({
  channel,
  returnPolicyCode,
  returnWindowHours,
}: {
  channel: SellerChannel;
  returnPolicyCode?: string | null;
  returnWindowHours?: number | null;
}) {
  const isMerchantPolicy =
    returnPolicyCode === 'merchant_48h_fit'
      ? true
      : returnPolicyCode === 'individual_discretion'
        ? false
        : channel === 'merchant';
  const snapshotHours =
    typeof returnWindowHours === 'number' && Number.isFinite(returnWindowHours) && returnWindowHours > 0
      ? Math.trunc(returnWindowHours)
      : null;

  const fitRule = isMerchantPolicy
    ? `الإرجاع للمحل خلال ${snapshotHours ?? 48} ساعة من الاستلام، ويدفع المشتري أجرة إعادة القطعة.`
    : `الإرجاع بموافقة البائع خلال ${snapshotHours ?? 24} ساعة من الاستلام، ويدفع المشتري أجرة إعادة القطعة.`;

  return (
    <dl className="space-y-1 text-caption text-ink-muted">
      <div>
        <dt className="inline font-semibold text-ink">العيب غير المعلن أو الاختلاف عن الوصف: </dt>
        <dd className="inline">يتحمّل البائع تكلفة الإرجاع.</dd>
      </div>
      <div>
        <dt className="inline font-semibold text-ink">المقاس غير المناسب أو تغيير الرأي: </dt>
        <dd className="inline">{fitRule}</dd>
      </div>
    </dl>
  );
}
