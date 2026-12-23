export interface QueueChip {
  id: string;
  label: string;
  count: number;
}

/** Sticky row of counters; each one jumps to its section on the page. */
export function QueueSummary({ chips }: { chips: readonly QueueChip[] }) {
  return (
    <nav
      aria-label="ملخص الطوابير"
      className="sticky top-14 z-10 -mx-1 overflow-x-auto bg-canvas/90 px-1 py-2 backdrop-blur"
    >
      <ul className="m-0 flex list-none gap-2 p-0">
        {chips.map((chip) => (
          <li key={chip.id} className="shrink-0">
            <a
              href={`#${chip.id}`}
              className="inline-flex h-9 items-center gap-2 rounded-full bg-surface ps-3.5 pe-2 text-caption font-medium whitespace-nowrap text-ink no-underline shadow-card hover:bg-sunken"
            >
              {chip.label}
              <span
                className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-micro font-semibold tabular-nums ${
                  chip.count > 0 ? 'bg-accent text-white' : 'bg-sunken text-ink-muted'
                }`}
              >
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
export function EmptyQueuesRow({ names, total }: { names: readonly string[]; total: number }) {
  if (names.length === 0) return null;
  return (
    <p className="m-0 rounded-tile bg-sunken px-4 py-3 text-caption text-ink-muted">
      {names.length === total ? 'كل الطوابير فارغة' : `لا يوجد شيء في: ${names.join('، ')}`}
    </p>
  );
}
