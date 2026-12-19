import type { SellerChannel } from '@domain/pricing/fees';
import { toArabicIndicDigits } from '@web/lib/formatters';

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

  return (
    <p className="text-sm leading-6 text-[#4c5750]">
      <strong>سياسة الإرجاع</strong> · إذا ظهر عيب غير معلن أو كانت القطعة أو قياساتها تخالف الوصف، يتحمّل البائع تكلفة الإرجاع عند ثبوت الخطأ.
      {' '}
      {isMerchantPolicy
        ? `للمقاس غير المناسب أو تغيير الرأي، المهلة المقترحة للإرجاع من المحل ${toArabicIndicDigits(snapshotHours ?? 48)} ساعة من الاستلام.`
        : snapshotHours
          ? `للمقاس غير المناسب أو تغيير الرأي، الإرجاع بموافقة البائع (المهلة المسجّلة في الطلب ${toArabicIndicDigits(snapshotHours)} ساعة من الاستلام).`
          : 'للمقاس غير المناسب أو تغيير الرأي، الإرجاع بموافقة البائع.'}
      {' '}يتحمّل المشتري تكلفة النقل في الإرجاع الاختياري.
    </p>
  );
}
