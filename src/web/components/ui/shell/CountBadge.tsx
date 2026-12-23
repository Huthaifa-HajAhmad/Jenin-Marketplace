/**
 * A small counter bubble on a navigation item. The bubble itself is hidden from
 * screen readers so the link name stays short ("السلة"); the number is read out
 * as the link's description through the hidden span and aria-describedby.
 */
export function CountBadge({ count, descriptionId, className = '' }: { count: number; descriptionId: string; className?: string }) {
  if (count <= 0) return null;
  return (
    <>
      <span
        aria-hidden="true"
        className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-micro font-semibold text-white tabular-nums ${className}`.trim()}
      >
        {count > 99 ? '99+' : count}
      </span>
      <span id={descriptionId} hidden>
        {`${count} بانتظارك`}
      </span>
    </>
  );
}
