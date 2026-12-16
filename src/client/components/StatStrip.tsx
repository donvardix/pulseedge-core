import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';

export interface StatStripItem {
  id: string;
  label: string;
  icon: ReactNode;
  value: string;
  deltaPct?: number | null;
  invertDelta?: boolean;
  subtext: string;
}

export function StatStrip({ items }: { items: StatStripItem[] }) {
  const gridColsClass =
    items.length <= 1
      ? 'grid-cols-1'
      : items.length === 2
        ? 'grid-cols-1 sm:grid-cols-2 sm:divide-x sm:divide-y-0'
        : items.length === 3
          ? 'grid-cols-1 sm:grid-cols-3 sm:divide-x sm:divide-y-0'
          : items.length === 4
            ? 'grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0'
            : items.length === 5
              ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 lg:divide-x lg:divide-y-0'
              : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0';

  return (
    <div
      className={`grid divide-y divide-pe-border overflow-hidden rounded-xl border border-pe-border bg-pe-surface ${gridColsClass}`}
    >
      {items.map((item) => {
        const delta = item.deltaPct;
        const hasDelta = delta !== undefined && delta !== null;
        return (
          <div key={item.id} className="px-4 py-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium tracking-wider text-zinc-400 uppercase">
              <span className="shrink-0 text-zinc-500" aria-hidden="true">
                {item.icon}
              </span>
              <span className="truncate">{item.label}</span>
            </div>

            <div className="mt-1.5 flex min-w-0 items-baseline gap-2">
              <span
                className="truncate text-xl font-semibold tracking-tight tabular-nums text-zinc-100"
                title={item.value}
              >
                {item.value}
              </span>
              {hasDelta && (
                <span
                  className={`inline-flex items-center gap-0.5 text-xs font-medium tabular-nums ${
                    delta === 0
                      ? 'text-zinc-500'
                      : (item.invertDelta ? delta < 0 : delta > 0)
                        ? 'text-pe-positive'
                        : 'text-pe-negative'
                  }`}
                >
                  {delta > 0 ? (
                    <ArrowUp className="h-3 w-3" aria-hidden="true" />
                  ) : delta < 0 ? (
                    <ArrowDown className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <span aria-hidden="true">—</span>
                  )}
                  <span>{Math.abs(delta).toFixed(1)}%</span>
                </span>
              )}
            </div>

            <div className="mt-1 truncate text-[12px] text-zinc-500" title={item.subtext}>
              {item.subtext}
            </div>
          </div>
        );
      })}
    </div>
  );
}
