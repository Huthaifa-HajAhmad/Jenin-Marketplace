import { formatShekels } from '@web/lib/formatters';

/**
 * Shows an amount stored in agorot (1 shekel = 100 agorot) as shekels, for example 2050 -> ₪20.50.
 * The left-to-right isolate keeps "₪0" from turning into "(0₪)" inside Arabic text.
 */
export function Money({
  agorot,
  showDecimals = false,
  className = '',
}: {
  agorot: number;
  /** Always show two decimals (₪20.00) instead of dropping them for whole shekels (₪20). */
  showDecimals?: boolean;
  className?: string;
}) {
  return (
    <bdi dir="ltr" className={`inline-block tabular-nums ${className}`.trim()}>
      {formatShekels(agorot, { alwaysDecimals: showDecimals })}
    </bdi>
  );
}
