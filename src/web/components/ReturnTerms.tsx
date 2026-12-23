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
    ? `المقاس غير المناسب أو تغيير الرأي: الإرجاع للمحل خلال ${snapshotHours ?? 48} ساعة من الاستلام.`
    : `المقاس غير المناسب أو تغيير الرأي: الإرجاع بموافقة البائع خلال ${snapshotHours ?? 24} ساعة من الاستلام.`;

  return (
    <p className="m-0 text-caption text-ink-muted">
      <strong className="font-semibold text-ink">الإرجاع</strong> · عيب غير معلن أو اختلاف عن الوصف يتحمّل البائع تكلفة إرجاعه.{' '}
      {fitRule} النقل في الإرجاع الاختياري على المشتري.
    </p>
  );
}
