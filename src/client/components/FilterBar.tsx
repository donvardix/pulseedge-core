import { AlertTriangle, ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { FilterKey } from '../../shared/analytics';
import { t, type TranslationKey } from '../i18n';
import type { QueryState } from '../lib/format';
import { DateRangePicker } from './DateRangePicker';

const FILTER_LABEL_KEYS: Record<FilterKey, TranslationKey> = {
  country: 'filter.country',
  city: 'filter.city',
  browser: 'filter.browser',
  os: 'filter.os',
  device: 'filter.device',
  channel: 'filter.channel',
  referrer: 'filter.referrer',
  utm_source: 'filter.utm_source',
  utm_medium: 'filter.utm_medium',
  utm_campaign: 'filter.utm_campaign',
  hostname: 'filter.hostname',
  entry: 'filter.entry',
  exit: 'filter.exit',
  page: 'filter.page',
  event: 'filter.event',
};

export function FilterBar({
  query,
  onChangeQuery,
  onlineCount,
  retentionNotice,
}: {
  query: QueryState;
  onChangeQuery: (updater: (prev: QueryState) => QueryState) => void;
  onlineCount?: number;
  retentionNotice?: string | null;
}) {
  const activeFilters = Object.entries(query.filters).filter(
    (entry): entry is [FilterKey, string] => Boolean(entry[1]),
  );

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {typeof onlineCount === 'number' && (
            <div className="inline-flex items-center gap-2 rounded-lg border border-pe-border bg-pe-surface px-3 py-1.5 text-xs font-medium text-zinc-200">
              <span className="h-2 w-2 animate-pulse rounded-full bg-pe-emerald" />
              <span className="tabular-nums">{t('common.online', { count: onlineCount })}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DateRangePicker query={query} onChangeQuery={onChangeQuery} />

          <div className="flex items-center rounded-lg border border-pe-border bg-pe-surface p-0.5">
            <button
              type="button"
              aria-label={t('period.shiftBackward')}
              disabled={query.period === 'all_time'}
              onClick={() =>
                onChangeQuery((prev) => ({ ...prev, offset: prev.offset - 1 }))
              }
              className="rounded-md p-1.5 text-zinc-400 hover:bg-pe-hover hover:text-zinc-100 disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={t('period.shiftForward')}
              disabled={query.offset >= 0 || query.period === 'all_time'}
              onClick={() =>
                onChangeQuery((prev) => ({
                  ...prev,
                  offset: Math.min(0, prev.offset + 1),
                }))
              }
              className="rounded-md p-1.5 text-zinc-400 hover:bg-pe-hover hover:text-zinc-100 disabled:opacity-35"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {activeFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {activeFilters.map(([key, value]) => (
            <button
              key={key}
              type="button"
              onClick={() =>
                onChangeQuery((prev) => {
                  const nextFilters = { ...prev.filters };
                  delete nextFilters[key];
                  return { ...prev, filters: nextFilters };
                })
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-pe-emerald/35 bg-pe-emerald/10 px-2.5 py-1 text-xs text-pe-emerald hover:bg-pe-emerald/20"
            >
              <span className="text-zinc-400">{t(FILTER_LABEL_KEYS[key])} =</span>
              <span className="font-medium text-zinc-100">{value}</span>
              <X className="h-3 w-3" />
            </button>
          ))}
          <button
            type="button"
            onClick={() => onChangeQuery((prev) => ({ ...prev, filters: {} }))}
            className="px-2 py-1 text-xs text-zinc-400 hover:text-zinc-200"
          >
            {t('common.clearAll')}
          </button>
        </div>
      )}

      {retentionNotice && (
        <div className="flex items-center gap-2 rounded-lg border border-pe-warning/35 bg-pe-warning/10 px-3 py-2 text-xs text-pe-warning">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{retentionNotice}</span>
        </div>
      )}
    </div>
  );
}
