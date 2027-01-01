export interface QueueChip {
  id: string;
  label: string;
  count: number;
}

/** Sticky row of actionable counters; empty queues stay hidden. */
export function QueueSummary({ chips }: { chips: readonly QueueChip[] }) {
  const active = chips.filter((chip) => chip.count > 0);
  if (active.length === 0) return null;
  return (
    <nav
      aria-label="ملخص الطوابير"
      className="queue-summary horizontal-controls sticky top-[calc(4rem+env(safe-area-inset-top))] z-10 -mx-tight overflow-x-auto bg-canvas/90 px-tight py-related backdrop-blur"
    >
      <ul className="flex list-none gap-2 p-0">
        {active.map((chip) => (
          <li key={chip.id} className="shrink-0">
            <a
              href={`#${chip.id}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-surface ps-3.5 pe-2 text-caption font-medium whitespace-nowrap text-ink no-underline shadow-card hover:bg-sunken"
            >
              {chip.label}
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-micro font-semibold tabular-nums text-white">
                {chip.count}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** One quiet line that replaces every queue with nothing waiting in it. */
export function EmptyQueuesRow({ names }: { names: readonly string[] }) {
  if (names.length === 0) return null;
  return (
    <p className="rounded-tile bg-sunken px-4 py-3 text-caption text-ink-muted">
      لا يوجد شيء في: {names.join('، ')}
    </p>
  );
}
