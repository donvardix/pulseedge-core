import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BarChart2,
  Clock,
  Eye,
  History,
  Layers,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Link } from 'react-router';
import type {
  DimensionRow,
  FilterKey,
  KpiMetricKey,
  OverviewDimensionKey,
  OverviewResponse,
} from '../../shared/analytics';
import { AreaChart, Sparkline } from '../components/Charts';
import {
  BrowserIcon,
  CountryFlag,
  DeviceTypeIcon,
  getCountryFullName,
  OsIcon,
  SourceIcon,
} from '../components/TableCells';
import { t, type TranslationKey } from '../i18n';
import { apiFetch } from '../lib/api';
import {
  buildAnalyticsQueryString,
  formatDuration,
  formatNumber,
  formatPercent,
  type QueryState,
} from '../lib/format';

const KPI_CONFIG: Array<{
  key: KpiMetricKey;
  labelKey: TranslationKey;
  icon: ReactNode;
  invertDelta?: boolean;
  format: (v: number) => string;
}> = [
  {
    key: 'visitors',
    labelKey: 'kpi.visitors',
    icon: <Users className="h-3.5 w-3.5" />,
    format: formatNumber,
  },
  {
    key: 'sessions',
    labelKey: 'kpi.sessions',
    icon: <History className="h-3.5 w-3.5" />,
    format: formatNumber,
  },
  {
    key: 'pageviews',
    labelKey: 'kpi.pageviews',
    icon: <Eye className="h-3.5 w-3.5" />,
    format: formatNumber,
  },
  {
    key: 'pagesPerSession',
    labelKey: 'kpi.pagesPerSession',
    icon: <Layers className="h-3.5 w-3.5" />,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'bounceRate',
    labelKey: 'kpi.bounceRate',
    icon: <TrendingDown className="h-3.5 w-3.5" />,
    invertDelta: true,
    format: formatPercent,
  },
  {
    key: 'avgDurationSec',
    labelKey: 'kpi.avgDurationSec',
    icon: <Clock className="h-3.5 w-3.5" />,
    format: formatDuration,
  },
];

const CARD_GROUPS: Array<{
  id: 'sources' | 'content' | 'tech' | 'geo';
  titleKey: TranslationKey;
  tabs: Array<{ key: OverviewDimensionKey; labelKey: TranslationKey }>;
}> = [
  {
    id: 'sources',
    titleKey: 'dim.sources',
    tabs: [
      { key: 'referrer', labelKey: 'dim.referrer' },
      { key: 'channel', labelKey: 'dim.channel' },
      { key: 'utm_source', labelKey: 'dim.utm_source' },
      { key: 'utm_medium', labelKey: 'dim.utm_medium' },
      { key: 'utm_campaign', labelKey: 'dim.utm_campaign' },
    ],
  },
  {
    id: 'content',
    titleKey: 'dim.content',
    tabs: [
      { key: 'page', labelKey: 'dim.page' },
      { key: 'entry', labelKey: 'dim.entry' },
      { key: 'exit', labelKey: 'dim.exit' },
      { key: 'hostname', labelKey: 'dim.hostname' },
    ],
  },
  {
    id: 'tech',
    titleKey: 'dim.tech',
    tabs: [
      { key: 'browser', labelKey: 'dim.browser' },
      { key: 'device', labelKey: 'dim.device' },
      { key: 'os', labelKey: 'dim.os' },
    ],
  },
  {
    id: 'geo',
    titleKey: 'dim.geo',
    tabs: [
      { key: 'country', labelKey: 'dim.country' },
      { key: 'city', labelKey: 'dim.city' },
    ],
  },
];

function renderDimensionLabel(dim: OverviewDimensionKey, rawKey: string): ReactNode {
  if (dim === 'country') {
    return (
      <span className="flex min-w-0 items-center gap-2">
        <CountryFlag country={rawKey} />
        <span className="truncate">{getCountryFullName(rawKey)}</span>
      </span>
    );
  }
  if (dim === 'browser') {
    return (
      <span className="flex min-w-0 items-center gap-2">
        <BrowserIcon browser={rawKey} />
        <span className="truncate">{rawKey}</span>
      </span>
    );
  }
  if (dim === 'os') {
    return (
      <span className="flex min-w-0 items-center gap-2">
        <OsIcon os={rawKey} />
        <span className="truncate">{rawKey}</span>
      </span>
    );
  }
  if (dim === 'device') {
    return (
      <span className="flex min-w-0 items-center gap-2">
        <DeviceTypeIcon device={rawKey} />
        <span className="truncate">{rawKey}</span>
      </span>
    );
  }
  if (dim === 'referrer' || dim === 'channel') {
    return (
      <span className="flex min-w-0 items-center gap-2">
        <SourceIcon source={rawKey} />
        <span className="truncate">{rawKey}</span>
      </span>
    );
  }
  const isPath = dim === 'page' || dim === 'entry' || dim === 'exit';
  return (
    <span className={`truncate ${isPath ? 'font-mono' : ''}`} title={rawKey}>
      {rawKey}
    </span>
  );
}

function DimensionCard({
  title,
  tabs,
  dimensions,
  activeFilterKey,
  activeFilterVal,
  onToggleFilter,
  headerLink,
}: {
  title: string;
  tabs: Array<{ key: OverviewDimensionKey; labelKey: TranslationKey }>;
  dimensions: Record<OverviewDimensionKey, DimensionRow[]>;
  activeFilterKey?: FilterKey;
  activeFilterVal?: string;
  onToggleFilter: (key: FilterKey, value: string) => void;
  headerLink?: { to: string; label: string };
}) {
  const [selectedTab, setSelectedTab] = useState<OverviewDimensionKey>(tabs[0].key);
  const [expanded, setExpanded] = useState(false);

  const rows = dimensions[selectedTab] ?? [];
  const limit = expanded ? 16 : 8;
  const visibleRows = rows.slice(0, limit);
  const maxVal = Math.max(...rows.map((r) => r.visitors || r.sessions || r.pageviews), 1);
  const totalVisitorsInDim = rows.reduce((sum, r) => sum + (r.visitors || r.sessions), 0);

  return (
    <section className="flex flex-col rounded-xl border border-pe-border bg-pe-surface p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">{title}</h2>
          {headerLink && (
            <Link
              to={headerLink.to}
              className="inline-flex items-center gap-0.5 text-[11px] text-zinc-400 transition-colors hover:text-pe-emerald"
            >
              <span>{headerLink.label}</span>
              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          )}
        </div>

        <div className="flex flex-wrap gap-1">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setSelectedTab(tab.key);
                setExpanded(false);
              }}
              className={`rounded-md px-2 py-1 text-[12px] font-medium transition-colors ${
                selectedTab === tab.key
                  ? 'bg-pe-emerald/15 text-pe-emerald'
                  : 'text-zinc-400 hover:bg-pe-hover hover:text-zinc-200'
              }`}
            >
              {t(tab.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-8 text-xs text-zinc-500">
          {t('common.noData')}
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-between space-y-1.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-2 text-[12px] text-zinc-500">
              <span>{t(tabs.find((x) => x.key === selectedTab)!.labelKey)}</span>
              <span className="tabular-nums">
                {selectedTab === 'page'
                  ? t('overview.visitorsViews')
                  : t('overview.visitorsShare')}
              </span>
            </div>

            {visibleRows.map((row) => {
              const primaryMetric = row.visitors || row.sessions;
              const widthPct = Math.max(4, Math.round((primaryMetric / maxVal) * 100));
              const sharePct =
                totalVisitorsInDim > 0 ? (primaryMetric / totalVisitorsInDim) * 100 : 0;
              const isSelected = activeFilterKey === selectedTab && activeFilterVal === row.key;
              return (
                <button
                  key={row.key}
                  type="button"
                  onClick={() => onToggleFilter(selectedTab, row.key)}
                  className={`relative flex w-full items-center justify-between gap-2 overflow-hidden rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                    isSelected
                      ? 'bg-pe-emerald/15 ring-1 ring-pe-emerald'
                      : 'hover:bg-pe-hover'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 bg-pe-emerald/12"
                    style={{ width: `${widthPct}%` }}
                  />
                  <span className="relative z-10 min-w-0 flex-1 pr-2 font-medium text-zinc-200">
                    {renderDimensionLabel(selectedTab, row.key)}
                  </span>
                  <span className="relative z-10 flex shrink-0 items-center gap-2 tabular-nums">
                    <span className="font-medium text-zinc-100">
                      {formatNumber(row.visitors)}
                    </span>
                    {selectedTab === 'page' && row.pageviews > 0 ? (
                      <span className="w-14 text-right text-[11px] text-zinc-400">
                        ({formatNumber(row.pageviews)})
                      </span>
                    ) : (
                      <span className="w-11 text-right text-[11px] text-zinc-400">
                        {formatPercent(sharePct)}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {rows.length > 8 && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="mt-2 self-start px-2 py-0.5 text-[11px] font-medium text-zinc-400 transition-colors hover:text-pe-emerald"
            >
              {expanded
                ? t('overview.showLess')
                : t('overview.showMore', { count: Math.min(rows.length, 16) - 8 })}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function OverviewView({
  apiBase,
  query,
  onChangeQuery,
  onRetentionNotice,
  liveVersion = 0,
}: {
  apiBase: string;
  query: QueryState;
  onChangeQuery: (updater: (prev: QueryState) => QueryState) => void;
  onRetentionNotice: (msg: string | null) => void;
  liveVersion?: number;
}) {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [activeMetric, setActiveMetric] = useState<KpiMetricKey>('visitors');
  const [chartMode, setChartMode] = useState<'area' | 'bar'>('area');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const lastFetchKeyRef = useRef('');

  useEffect(() => {
    let cancelled = false;
    const qs = buildAnalyticsQueryString(query);
    const fetchKey = `${apiBase}/overview?${qs}`;
    const isSilent = lastFetchKeyRef.current === fetchKey;
    lastFetchKeyRef.current = fetchKey;
    if (!isSilent) {
      setLoading(true);
      setError(null);
    }
    apiFetch<OverviewResponse>(fetchKey)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
        onRetentionNotice(res.retentionNotice);
      })
      .catch((err: unknown) => {
        if (cancelled || isSilent) return;
        setError(err instanceof Error ? err.message : t('overview.loadFailed'));
      })
      .finally(() => {
        if (!cancelled && !isSilent) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase, query, liveVersion, onRetentionNotice]);

  function handleToggleFilter(key: FilterKey, value: string) {
    onChangeQuery((prev) => {
      const nextFilters = { ...prev.filters };
      if (nextFilters[key] === value) {
        delete nextFilters[key];
      } else {
        nextFilters[key] = value;
      }
      return { ...prev, filters: nextFilters };
    });
  }

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-pe-border bg-pe-surface p-8 text-center text-xs text-zinc-400">
        {t('common.loading')}
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-pe-negative/40 bg-pe-negative/10 p-4 text-xs text-pe-negative">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const allowHourToggle = query.period === 'today' || query.period === '24h' || query.period === '7d';
  const showPrevious = query.period !== 'all_time';
  const activeCfg = KPI_CONFIG.find((k) => k.key === activeMetric)!;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {KPI_CONFIG.map((item) => {
          const metric = data.kpis[item.key];
          const isActive = activeMetric === item.key;
          const delta = metric.deltaPct;
          const hasDelta = showPrevious && delta !== null;
          let deltaColor = 'text-zinc-500';
          if (hasDelta && delta !== 0) {
            const isPositiveOutcome = item.invertDelta ? delta < 0 : delta > 0;
            deltaColor = isPositiveOutcome ? 'text-pe-positive' : 'text-pe-negative';
          }

          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActiveMetric(item.key)}
              className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition-colors ${
                isActive
                  ? 'border-pe-emerald bg-pe-surface ring-1 ring-pe-emerald/30'
                  : 'border-pe-border bg-pe-surface hover:border-pe-border-hover'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium tracking-wider text-zinc-400 uppercase">
                  <span className={isActive ? 'text-pe-emerald' : 'text-zinc-500'} aria-hidden="true">
                    {item.icon}
                  </span>
                  <span className="truncate">{t(item.labelKey)}</span>
                </span>
                {hasDelta && (
                  <span
                    className={`inline-flex shrink-0 items-center gap-0.5 text-[12px] font-medium tabular-nums ${deltaColor}`}
                  >
                    {delta > 0 ? (
                      <ArrowUp className="h-3 w-3" aria-hidden="true" />
                    ) : delta < 0 ? (
                      <ArrowDown className="h-3 w-3" aria-hidden="true" />
                    ) : null}
                    <span>{Math.abs(delta).toFixed(1)}%</span>
                  </span>
                )}
              </div>

              <div className="mt-2 flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-xl font-semibold tracking-tight tabular-nums text-zinc-100">
                    {item.format(metric.value)}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] tabular-nums text-zinc-500">
                    {showPrevious
                      ? t('overview.prevValue', { val: item.format(metric.previous) })
                      : t('datePicker.noComparison')}
                  </div>
                </div>
                <Sparkline
                  values={metric.sparkline}
                  color={isActive ? '#10b981' : '#14b8a6'}
                />
              </div>
            </button>
          );
        })}
      </div>

      <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="text-pe-emerald" aria-hidden="true">
                {activeCfg.icon}
              </span>
              <h2 className="text-sm font-semibold text-zinc-100">{t(activeCfg.labelKey)}</h2>
            </div>

            <div className="flex items-center gap-3 text-[12px] text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-pe-emerald" /> {t('charts.current')}
              </span>
              {showPrevious && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-3 border-t border-dashed border-pe-muted" />{' '}
                  {t('charts.previous')}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg border border-pe-border bg-pe-input p-0.5">
              {(
                [
                  { id: 'area', label: t('charts.area'), icon: <TrendingUp className="h-3 w-3" /> },
                  { id: 'bar', label: t('charts.bars'), icon: <BarChart2 className="h-3 w-3" /> },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setChartMode(m.id)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                    chartMode === m.id
                      ? 'bg-pe-emerald/15 text-pe-emerald'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {m.icon}
                  <span>{m.label}</span>
                </button>
              ))}
            </div>

            {allowHourToggle && (
              <div className="flex items-center rounded-lg border border-pe-border bg-pe-input p-0.5">
                {(['hour', 'day'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => onChangeQuery((prev) => ({ ...prev, granularity: g }))}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      data.granularity === g
                        ? 'bg-pe-emerald/15 text-pe-emerald'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {t(g === 'hour' ? 'period.hour' : 'period.day')}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <AreaChart
          series={data.series}
          metric={activeMetric}
          granularity={data.granularity}
          showPrevious={showPrevious}
          mode={chartMode}
        />
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {CARD_GROUPS.map((group) => {
          const activeEntry = group.tabs.find((tab) => query.filters[tab.key]);
          return (
            <DimensionCard
              key={group.titleKey}
              title={t(group.titleKey)}
              tabs={group.tabs}
              dimensions={data.dimensions}
              activeFilterKey={activeEntry?.key}
              activeFilterVal={activeEntry ? query.filters[activeEntry.key] : undefined}
              onToggleFilter={handleToggleFilter}
              headerLink={
                group.id === 'content' ? { to: '/pages', label: t('overview.allPages') } : undefined
              }
            />
          );
        })}
      </div>
    </div>
  );
}
