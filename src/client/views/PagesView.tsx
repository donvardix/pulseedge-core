import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Eye,
  FileText,
  Layers,
  LogIn,
  LogOut,
  TrendingDown,
} from 'lucide-react';
import type { DimensionRow, FilterKey, PagesResponse } from '../../shared/analytics';
import {
  DataTable,
  type DataTableColumn,
} from '../components/DataTable';
import { StatStrip, type StatStripItem } from '../components/StatStrip';
import { t, type TranslationKey } from '../i18n';
import { apiFetch } from '../lib/api';
import {
  buildAnalyticsQueryString,
  formatNumber,
  formatPercent,
  type QueryState,
} from '../lib/format';

type PageTab = 'page' | 'entry' | 'exit' | 'hostname';
type FlowCardTab = 'entry' | 'exit';

const TABS: Array<{
  id: PageTab;
  labelKey: TranslationKey;
  dataKey: keyof Pick<PagesResponse, 'pages' | 'entries' | 'exits' | 'hostnames'>;
}> = [
  { id: 'page', labelKey: 'dim.page', dataKey: 'pages' },
  { id: 'entry', labelKey: 'dim.entry', dataKey: 'entries' },
  { id: 'exit', labelKey: 'dim.exit', dataKey: 'exits' },
  { id: 'hostname', labelKey: 'dim.hostname', dataKey: 'hostnames' },
];

function bounceColorClass(rate: number): string {
  if (rate >= 75) return 'text-pe-warning';
  if (rate > 0 && rate <= 40) return 'text-pe-emerald';
  return 'text-zinc-300';
}

export function PagesView({
  apiBase,
  query,
  onToggleFilter,
  onRetentionNotice,
  liveVersion = 0,
}: {
  apiBase: string;
  query: QueryState;
  onToggleFilter: (key: FilterKey, value: string) => void;
  onRetentionNotice: (msg: string | null) => void;
  liveVersion?: number;
}) {
  const [tab, setTab] = useState<PageTab>('page');
  const [flowTab, setFlowTab] = useState<FlowCardTab>('entry');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<PagesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const lastFetchKeyRef = useRef('');

  useEffect(() => {
    let cancelled = false;
    const qs = buildAnalyticsQueryString(query);
    const fetchKey = `${apiBase}/pages?${qs}`;
    const isSilent = lastFetchKeyRef.current === fetchKey;
    lastFetchKeyRef.current = fetchKey;
    if (!isSilent) {
      setLoading(true);
    }
    apiFetch<PagesResponse>(fetchKey)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        onRetentionNotice(res.retentionNotice);
      })
      .finally(() => {
        if (!cancelled && !isSilent) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase, query, liveVersion, onRetentionNotice]);

  function handleSelectTab(nextTab: PageTab) {
    setTab(nextTab);
  }

  const entriesMap = useMemo(() => {
    const map = new Map<string, DimensionRow>();
    for (const r of data?.entries ?? []) map.set(r.key, r);
    return map;
  }, [data?.entries]);

  const exitsMap = useMemo(() => {
    const map = new Map<string, DimensionRow>();
    for (const r of data?.exits ?? []) map.set(r.key, r);
    return map;
  }, [data?.exits]);

  const totalPageviewsAll = useMemo(
    () => (data?.pages ?? []).reduce((sum, r) => sum + r.pageviews, 0),
    [data?.pages],
  );

  const totalTabPrimary = useMemo(() => {
    if (!data) return 0;
    const list =
      tab === 'page'
        ? data.pages
        : tab === 'entry'
          ? data.entries
          : tab === 'exit'
            ? data.exits
            : data.hostnames;
    return list.reduce((sum, r) => sum + (tab === 'page' ? r.pageviews : r.sessions), 0);
  }, [data, tab]);

  const totalExitsSessions = useMemo(
    () => (data?.exits ?? []).reduce((sum, r) => sum + r.sessions, 0),
    [data?.exits],
  );

  const rawRows = useMemo(() => {
    if (!data) return [];
    const activeTab = TABS.find((x) => x.id === tab)!;
    const list = data[activeTab.dataKey];
    const clean = search.trim().toLowerCase();
    if (!clean) return list;
    return list.filter((r) => r.key.toLowerCase().includes(clean));
  }, [data, tab, search]);

  const maxPrimaryInRows = useMemo(() => {
    let max = 1;
    for (const r of rawRows) {
      const val = tab === 'page' ? r.pageviews : r.sessions;
      if (val > max) max = val;
    }
    return max;
  }, [rawRows, tab]);

  const summaryItems = useMemo<StatStripItem[] | null>(() => {
    const s = data?.summary;
    if (!s) return null;
    const prevLabel = (formatted: string, delta: number | null) =>
      delta === null
        ? t('datePicker.noComparison')
        : t('pages.summary.prevPeriod', { val: formatted });

    const avgPerPage = s.uniquePages > 0 ? s.pageviews.value / s.uniquePages : 0;
    const exitShare =
      s.topExit && totalExitsSessions > 0
        ? ((s.topExit.sessions / totalExitsSessions) * 100).toFixed(1)
        : '0.0';

    return [
      {
        id: 'pageviews',
        label: t('pages.summary.pageviews'),
        icon: <Eye className="h-3.5 w-3.5" />,
        value: formatNumber(s.pageviews.value),
        deltaPct: s.pageviews.deltaPct,
        subtext: prevLabel(formatNumber(s.pageviews.previous), s.pageviews.deltaPct),
      },
      {
        id: 'uniquePages',
        label: t('pages.summary.uniquePages'),
        icon: <FileText className="h-3.5 w-3.5" />,
        value: formatNumber(s.uniquePages),
        subtext: t('pages.summary.avgPerPage', { avg: avgPerPage.toFixed(1) }),
      },
      {
        id: 'viewsPerSession',
        label: t('pages.summary.viewsPerSession'),
        icon: <Layers className="h-3.5 w-3.5" />,
        value: s.viewsPerSession.value.toFixed(2),
        deltaPct: s.viewsPerSession.deltaPct,
        subtext: prevLabel(s.viewsPerSession.previous.toFixed(2), s.viewsPerSession.deltaPct),
      },
      {
        id: 'bounceRate',
        label: t('pages.summary.bounceRate'),
        icon: <TrendingDown className="h-3.5 w-3.5" />,
        value: formatPercent(s.bounceRate.value),
        deltaPct: s.bounceRate.deltaPct,
        invertDelta: true,
        subtext: prevLabel(formatPercent(s.bounceRate.previous), s.bounceRate.deltaPct),
      },
      {
        id: 'topEntry',
        label: t('pages.summary.topEntry'),
        icon: <LogIn className="h-3.5 w-3.5 text-pe-emerald" />,
        value: s.topEntry ? s.topEntry.key : '—',
        subtext: s.topEntry
          ? t('pages.summary.entryStats', {
              sessions: formatNumber(s.topEntry.sessions),
              bounce: formatPercent(s.topEntry.bounceRate),
            })
          : t('common.noData'),
      },
      {
        id: 'topExit',
        label: t('pages.summary.topExit'),
        icon: <LogOut className="h-3.5 w-3.5 text-pe-teal" />,
        value: s.topExit ? s.topExit.key : '—',
        subtext: s.topExit
          ? t('pages.summary.exitStats', {
              sessions: formatNumber(s.topExit.sessions),
              share: exitShare,
            })
          : t('common.noData'),
      },
    ];
  }, [data?.summary, totalExitsSessions]);

  const columns = useMemo<DataTableColumn<DimensionRow>[]>(() => {
    const activeTabMeta = TABS.find((x) => x.id === tab)!;

    const keyCol: DataTableColumn<DimensionRow> = {
      id: 'key',
      label: t(activeTabMeta.labelKey),
      hideable: false,
      sortable: true,
      sortValue: (r) => r.key,
      render: (r) => {
        const primary = tab === 'page' ? r.pageviews : r.sessions;
        const barPct = Math.max(3, Math.round((primary / maxPrimaryInRows) * 100));
        return (
          <div className="relative flex max-w-[360px] items-center overflow-hidden rounded px-2 py-1">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 rounded bg-pe-emerald/12"
              style={{ width: `${barPct}%` }}
            />
            <span className="relative z-10 truncate font-mono text-zinc-100" title={r.key}>
              {r.key}
            </span>
          </div>
        );
      },
    };

    if (tab === 'page') {
      return [
        keyCol,
        {
          id: 'pageviews',
          label: t('pages.col.pageviews'),
          align: 'right',
          sortable: true,
          sortValue: (r) => r.pageviews,
          render: (r) => <span className="font-medium text-zinc-100">{formatNumber(r.pageviews)}</span>,
        },
        {
          id: 'share',
          label: t('pages.col.share'),
          align: 'right',
          sortable: true,
          sortValue: (r) => (totalTabPrimary > 0 ? (r.pageviews / totalTabPrimary) * 100 : 0),
          render: (r) => {
            const pct = totalTabPrimary > 0 ? (r.pageviews / totalTabPrimary) * 100 : 0;
            return <span className="text-zinc-400">{formatPercent(pct)}</span>;
          },
        },
        {
          id: 'visitors',
          label: t('pages.col.visitors'),
          align: 'right',
          sortable: true,
          sortValue: (r) => r.visitors,
          render: (r) => <span className="text-zinc-200">{formatNumber(r.visitors)}</span>,
        },
        {
          id: 'sessions',
          label: t('pages.col.sessions'),
          align: 'right',
          sortable: true,
          sortValue: (r) => r.sessions,
          render: (r) => <span className="text-zinc-300">{formatNumber(r.sessions)}</span>,
        },
        {
          id: 'viewsPerSession',
          label: t('pages.col.viewsPerSession'),
          align: 'right',
          sortable: true,
          sortValue: (r) => (r.sessions > 0 ? r.pageviews / r.sessions : 0),
          render: (r) => (
            <span className="text-zinc-300">
              {r.sessions > 0 ? (r.pageviews / r.sessions).toFixed(2) : '0.00'}
            </span>
          ),
        },
        {
          id: 'entries',
          label: t('pages.col.entries'),
          align: 'right',
          sortable: true,
          sortValue: (r) => entriesMap.get(r.key)?.sessions ?? 0,
          render: (r) => {
            const cnt = entriesMap.get(r.key)?.sessions ?? 0;
            return (
              <span className={cnt > 0 ? 'text-pe-emerald' : 'text-zinc-500'}>
                {formatNumber(cnt)}
              </span>
            );
          },
        },
        {
          id: 'exits',
          label: t('pages.col.exits'),
          align: 'right',
          sortable: true,
          sortValue: (r) => exitsMap.get(r.key)?.sessions ?? 0,
          render: (r) => {
            const cnt = exitsMap.get(r.key)?.sessions ?? 0;
            return (
              <span className={cnt > 0 ? 'text-pe-teal' : 'text-zinc-500'}>
                {formatNumber(cnt)}
              </span>
            );
          },
        },
        {
          id: 'bounceRate',
          label: t('pages.col.bounceRate'),
          align: 'right',
          defaultVisible: false,
          sortable: true,
          sortValue: (r) => entriesMap.get(r.key)?.bounceRate ?? -1,
          render: (r) => {
            const entry = entriesMap.get(r.key);
            if (!entry || entry.sessions === 0) {
              return <span className="text-zinc-500">—</span>;
            }
            return (
              <span className={bounceColorClass(entry.bounceRate)}>
                {formatPercent(entry.bounceRate)}
              </span>
            );
          },
        },
      ];
    }

    return [
      keyCol,
      {
        id: 'sessions',
        label: t('pages.col.sessions'),
        align: 'right',
        sortable: true,
        sortValue: (r) => r.sessions,
        render: (r) => <span className="font-medium text-zinc-100">{formatNumber(r.sessions)}</span>,
      },
      {
        id: 'share',
        label: t('pages.col.share'),
        align: 'right',
        sortable: true,
        sortValue: (r) => (totalTabPrimary > 0 ? (r.sessions / totalTabPrimary) * 100 : 0),
        render: (r) => {
          const pct = totalTabPrimary > 0 ? (r.sessions / totalTabPrimary) * 100 : 0;
          return <span className="text-zinc-400">{formatPercent(pct)}</span>;
        },
      },
      {
        id: 'visitors',
        label: t('pages.col.visitors'),
        align: 'right',
        sortable: true,
        sortValue: (r) => r.visitors,
        render: (r) => <span className="text-zinc-200">{formatNumber(r.visitors)}</span>,
      },
      {
        id: 'bounceRate',
        label: t('pages.col.bounceRate'),
        align: 'right',
        sortable: true,
        sortValue: (r) => r.bounceRate,
        render: (r) => (
          <span className={bounceColorClass(r.bounceRate)}>{formatPercent(r.bounceRate)}</span>
        ),
      },
    ];
  }, [tab, maxPrimaryInRows, totalTabPrimary, entriesMap, exitsMap]);

  const topPages = useMemo(() => (data?.pages ?? []).slice(0, 6), [data?.pages]);
  const topFlowRows = useMemo(
    () => (flowTab === 'entry' ? data?.entries ?? [] : data?.exits ?? []).slice(0, 6),
    [data?.entries, data?.exits, flowTab],
  );
  const maxTopViews = Math.max(1, ...topPages.map((p) => p.pageviews));
  const maxTopFlow = Math.max(1, ...topFlowRows.map((p) => p.sessions));

  const itemLabel =
    tab === 'hostname'
      ? { singular: t('pages.hostnameSingular'), plural: t('pages.hostnamePlural') }
      : { singular: t('pages.itemSingular'), plural: t('pages.itemPlural') };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold text-zinc-100">{t('pages.title')}</h1>
        <span className="text-xs text-zinc-500">{t('pages.filterHint')}</span>
      </div>

      {summaryItems && <StatStrip items={summaryItems} />}

      {data && (topPages.length > 0 || topFlowRows.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Top Pages by Views */}
          <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Eye className="h-3.5 w-3.5 text-pe-emerald" aria-hidden="true" />
                <h2 className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                  {t('pages.card.topPages')}
                </h2>
              </div>
              <span className="text-[11px] tabular-nums text-zinc-500">
                {formatNumber(totalPageviewsAll)} {t('pages.col.pageviews').toLowerCase()}
              </span>
            </div>

            {topPages.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500">{t('common.noData')}</div>
            ) : (
              <div className="space-y-1.5">
                {topPages.map((row) => {
                  const barPct = Math.max(4, Math.round((row.pageviews / maxTopViews) * 100));
                  const sharePct =
                    totalPageviewsAll > 0 ? (row.pageviews / totalPageviewsAll) * 100 : 0;
                  const active = query.filters.page === row.key;
                  return (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() => onToggleFilter('page', row.key)}
                      className={`relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                        active ? 'bg-pe-emerald/15 ring-1 ring-pe-emerald' : 'hover:bg-pe-hover'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-0 bg-pe-emerald/12"
                        style={{ width: `${barPct}%` }}
                      />
                      <span className="relative z-10 min-w-0 truncate font-mono text-zinc-200" title={row.key}>
                        {row.key}
                      </span>
                      <span className="relative z-10 flex shrink-0 items-center gap-2 tabular-nums">
                        <span className="font-medium text-zinc-100">{formatNumber(row.pageviews)}</span>
                        <span className="w-12 text-right text-[11px] text-zinc-400">
                          {formatPercent(sharePct)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Top Landing / Exit Pages */}
          <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {flowTab === 'entry' ? (
                  <ArrowDownRight className="h-3.5 w-3.5 text-pe-emerald" aria-hidden="true" />
                ) : (
                  <ArrowUpRight className="h-3.5 w-3.5 text-pe-teal" aria-hidden="true" />
                )}
                <h2 className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                  {flowTab === 'entry' ? t('pages.card.topEntries') : t('pages.card.topExits')}
                </h2>
              </div>

              <div className="inline-flex items-center rounded-lg border border-pe-border bg-pe-input p-0.5">
                {(
                  [
                    { id: 'entry', label: t('pages.card.entriesMode') },
                    { id: 'exit', label: t('pages.card.exitsMode') },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setFlowTab(m.id)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      flowTab === m.id
                        ? 'bg-pe-emerald/15 text-pe-emerald'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {topFlowRows.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500">{t('common.noData')}</div>
            ) : (
              <div className="space-y-1.5">
                {topFlowRows.map((row) => {
                  const barPct = Math.max(4, Math.round((row.sessions / maxTopFlow) * 100));
                  const active = query.filters[flowTab] === row.key;
                  return (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() => onToggleFilter(flowTab, row.key)}
                      className={`relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                        active ? 'bg-pe-emerald/15 ring-1 ring-pe-emerald' : 'hover:bg-pe-hover'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-y-0 left-0 ${
                          flowTab === 'entry' ? 'bg-pe-emerald/12' : 'bg-pe-teal/12'
                        }`}
                        style={{ width: `${barPct}%` }}
                      />
                      <span className="relative z-10 min-w-0 truncate font-mono text-zinc-200" title={row.key}>
                        {row.key}
                      </span>
                      <span className="relative z-10 flex shrink-0 items-center gap-2 tabular-nums">
                        <span className="font-medium text-zinc-100">{formatNumber(row.sessions)}</span>
                        <span className={`w-12 text-right text-[11px] ${bounceColorClass(row.bounceRate)}`}>
                          {formatPercent(row.bounceRate)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      <DataTable
        key={tab}
        rows={rawRows}
        columns={columns}
        getRowKey={(r) => r.key}
        caption={t('pages.tableCaption')}
        storageKey={`pages_${tab}`}
        loading={loading && !data}
        itemLabel={itemLabel}
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={t('pages.searchPlaceholder')}
        defaultSort={{
          key: tab === 'page' ? 'pageviews' : 'sessions',
          direction: 'desc',
        }}
        toolbarExtra={
          <div className="inline-flex flex-wrap items-center rounded-lg border border-pe-border bg-pe-input p-0.5">
            {TABS.map((item) => {
              const count = data ? data[item.dataKey].length : null;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    tab === item.id
                      ? 'bg-pe-emerald/15 text-pe-emerald'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span>{t(item.labelKey)}</span>
                  {count !== null && (
                    <span className="tabular-nums text-[11px] opacity-75">{formatNumber(count)}</span>
                  )}
                </button>
              );
            })}
          </div>
        }
        isRowActive={(r) => query.filters[tab] === r.key}
        onRowClick={(r) => onToggleFilter(tab, r.key)}
      />
    </div>
  );
}
