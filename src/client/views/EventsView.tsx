import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  FileText,
  Filter,
  Hash,
  Percent,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type {
  EventPropsResponse,
  EventsResponse,
  EventSummaryItem,
  FilterKey,
} from '../../shared/analytics';
import type { EventKind } from '../../shared/tracker';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { StatStrip, type StatStripItem } from '../components/StatStrip';
import { t, type TranslationKey } from '../i18n';
import { apiFetch } from '../lib/api';
import {
  buildAnalyticsQueryString,
  formatNumber,
  formatPercent,
  type QueryState,
} from '../lib/format';

type EventTypeFilter = 'all' | Exclude<EventKind, 'pageview'>;

const EVENT_TYPE_LABELS: Record<EventTypeFilter, TranslationKey> = {
  all: 'events.type.all',
  custom: 'events.type.custom',
  outbound: 'events.type.outbound',
  download: 'events.type.download',
  messenger: 'events.type.messenger',
  contact: 'events.type.contact',
};

function eventTypeBadgeClass(type: EventKind): string {
  if (type === 'custom') return 'bg-pe-emerald/15 text-pe-emerald';
  if (type === 'outbound') return 'bg-[#38bdf8]/15 text-[#38bdf8]';
  if (type === 'download') return 'bg-pe-warning/15 text-pe-warning';
  return 'bg-pe-teal/15 text-pe-teal';
}

export function EventsView({
  apiBase,
  query,
  onToggleFilter,
  onRetentionNotice,
  liveVersion = 0,
}: {
  apiBase: string;
  query: QueryState;
  onToggleFilter?: (key: FilterKey, value: string) => void;
  onRetentionNotice: (msg: string | null) => void;
  liveVersion?: number;
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<EventTypeFilter>('all');
  const [data, setData] = useState<EventsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedEvent, setSelectedEvent] = useState<string | null>(null);
  const [propsData, setPropsData] = useState<EventPropsResponse | null>(null);
  const [loadingProps, setLoadingProps] = useState(false);
  const lastFetchKeyRef = useRef('');
  const lastPropsKeyRef = useRef('');

  useEffect(() => {
    let cancelled = false;
    const qs = buildAnalyticsQueryString(query);
    const fetchKey = `${apiBase}/events?${qs}`;
    const isSilent = lastFetchKeyRef.current === fetchKey;
    lastFetchKeyRef.current = fetchKey;
    if (!isSilent) {
      setLoading(true);
    }
    apiFetch<EventsResponse>(fetchKey)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        onRetentionNotice(res.retentionNotice);
        setSelectedEvent((prev) => {
          if (prev && res.events.some((e) => e.eventName === prev)) {
            return prev;
          }
          return res.events[0]?.eventName ?? null;
        });
      })
      .finally(() => {
        if (!cancelled && !isSilent) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase, query, liveVersion, onRetentionNotice]);

  useEffect(() => {
    if (!selectedEvent) {
      setPropsData(null);
      lastPropsKeyRef.current = '';
      return;
    }
    let cancelled = false;
    const qs = buildAnalyticsQueryString(query);
    const fetchKey = `${apiBase}/events/${encodeURIComponent(selectedEvent)}/properties?${qs}`;
    const isSilent = lastPropsKeyRef.current === fetchKey;
    lastPropsKeyRef.current = fetchKey;
    if (!isSilent) {
      setLoadingProps(true);
    }
    apiFetch<EventPropsResponse>(fetchKey)
      .then((res) => {
        if (!cancelled) setPropsData(res);
      })
      .finally(() => {
        if (!cancelled && !isSilent) setLoadingProps(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase, query, selectedEvent, liveVersion]);

  const typeCounts = useMemo(() => {
    const counts: Record<EventTypeFilter, number> = {
      all: 0,
      custom: 0,
      outbound: 0,
      download: 0,
      messenger: 0,
      contact: 0,
    };
    for (const ev of data?.events ?? []) {
      counts.all += 1;
      if (ev.type in counts) {
        counts[ev.type as EventTypeFilter] += 1;
      }
    }
    return counts;
  }, [data?.events]);

  const availableTypeTabs = useMemo(() => {
    const order: EventTypeFilter[] = ['all', 'custom', 'outbound', 'download', 'messenger', 'contact'];
    return order.filter((id) => id === 'all' || id === 'custom' || typeCounts[id] > 0);
  }, [typeCounts]);

  const filteredEvents = useMemo(() => {
    const list = data?.events ?? [];
    const clean = search.trim().toLowerCase();
    return list.filter((ev) => {
      if (typeFilter !== 'all' && ev.type !== typeFilter) return false;
      if (clean && !ev.eventName.toLowerCase().includes(clean)) return false;
      return true;
    });
  }, [data?.events, typeFilter, search]);

  const totalEventCountAll = useMemo(
    () => (data?.events ?? []).reduce((sum, ev) => sum + ev.count, 0),
    [data?.events],
  );

  const maxEventCount = useMemo(
    () => Math.max(1, ...filteredEvents.map((ev) => ev.count)),
    [filteredEvents],
  );

  const selectedSummary = useMemo(
    () => (data?.events ?? []).find((ev) => ev.eventName === selectedEvent) ?? null,
    [data?.events, selectedEvent],
  );

  const summaryItems = useMemo<StatStripItem[] | null>(() => {
    const s = data?.summary;
    if (!s) return null;
    const totalSessions = data?.totalSessions ?? 0;
    const pctSessions =
      totalSessions > 0 ? ((s.sessionsWithEvents.value / totalSessions) * 100).toFixed(1) : '0.0';
    const prevLabel = (formatted: string, delta: number | null) =>
      delta === null
        ? t('datePicker.noComparison')
        : t('events.summary.prevPeriod', { val: formatted });

    return [
      {
        id: 'totalEvents',
        label: t('events.summary.totalEvents'),
        icon: <Zap className="h-3.5 w-3.5" />,
        value: formatNumber(s.totalEvents.value),
        deltaPct: s.totalEvents.deltaPct,
        subtext: prevLabel(formatNumber(s.totalEvents.previous), s.totalEvents.deltaPct),
      },
      {
        id: 'uniqueEvents',
        label: t('events.summary.uniqueEvents'),
        icon: <Hash className="h-3.5 w-3.5" />,
        value: formatNumber(s.uniqueEventNames),
        subtext: t('events.summary.typesBreakdown', {
          custom: formatNumber(s.customEventNames),
          auto: formatNumber(s.autotrackEventNames),
        }),
      },
      {
        id: 'sessionsWithEvents',
        label: t('events.summary.sessionsWithEvents'),
        icon: <Activity className="h-3.5 w-3.5" />,
        value: formatNumber(s.sessionsWithEvents.value),
        deltaPct: s.sessionsWithEvents.deltaPct,
        subtext: t('events.summary.pctOfSessions', { pct: pctSessions }),
      },
      {
        id: 'conversionRate',
        label: t('events.summary.conversionRate'),
        icon: <Percent className="h-3.5 w-3.5" />,
        value: formatPercent(s.conversionRate.value),
        deltaPct: s.conversionRate.deltaPct,
        subtext: t('events.summary.sessionsRatio', {
          part: formatNumber(s.sessionsWithEvents.value),
          total: formatNumber(totalSessions),
        }),
      },
      {
        id: 'eventsPerSession',
        label: t('events.summary.eventsPerSession'),
        icon: <TrendingUp className="h-3.5 w-3.5" />,
        value: s.eventsPerSession.value.toFixed(2),
        deltaPct: s.eventsPerSession.deltaPct,
        subtext: prevLabel(s.eventsPerSession.previous.toFixed(2), s.eventsPerSession.deltaPct),
      },
      {
        id: 'topEvent',
        label: t('events.summary.topEvent'),
        icon: <Award className="h-3.5 w-3.5 text-pe-emerald" />,
        value: s.topEvent ? s.topEvent.eventName : '—',
        subtext: s.topEvent
          ? t('events.summary.topEventSub', {
              count: formatNumber(s.topEvent.count),
              conv: formatPercent(s.topEvent.conversionRate),
            })
          : t('common.noData'),
      },
    ];
  }, [data?.summary, data?.totalSessions]);

  const columns = useMemo<DataTableColumn<EventSummaryItem>[]>(
    () => [
      {
        id: 'eventName',
        label: t('events.col.event'),
        hideable: false,
        sortable: true,
        sortValue: (ev) => ev.eventName,
        render: (ev) => {
          const barPct = Math.max(4, Math.round((ev.count / maxEventCount) * 100));
          return (
            <div className="relative flex max-w-[260px] items-center overflow-hidden rounded px-2 py-1">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 rounded bg-pe-teal/15"
                style={{ width: `${barPct}%` }}
              />
              <span className="relative z-10 truncate font-mono font-medium text-zinc-100" title={ev.eventName}>
                {ev.eventName}
              </span>
            </div>
          );
        },
      },
      {
        id: 'type',
        label: t('events.col.type'),
        sortable: true,
        sortValue: (ev) => ev.type,
        render: (ev) => (
          <span
            className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${eventTypeBadgeClass(ev.type)}`}
          >
            {ev.type}
          </span>
        ),
      },
      {
        id: 'count',
        label: t('events.col.count'),
        align: 'right',
        sortable: true,
        sortValue: (ev) => ev.count,
        render: (ev) => <span className="font-medium text-zinc-100">{formatNumber(ev.count)}</span>,
      },
      {
        id: 'share',
        label: t('events.col.share'),
        align: 'right',
        sortable: true,
        sortValue: (ev) => (totalEventCountAll > 0 ? (ev.count / totalEventCountAll) * 100 : 0),
        render: (ev) => {
          const pct = totalEventCountAll > 0 ? (ev.count / totalEventCountAll) * 100 : 0;
          return <span className="text-zinc-400">{formatPercent(pct)}</span>;
        },
      },
      {
        id: 'uniqueVisitors',
        label: t('events.col.uniqueUsers'),
        align: 'right',
        sortable: true,
        sortValue: (ev) => ev.uniqueVisitors,
        render: (ev) => <span className="text-zinc-300">{formatNumber(ev.uniqueVisitors)}</span>,
      },
      {
        id: 'conversionRate',
        label: t('events.col.conversion'),
        align: 'right',
        sortable: true,
        sortValue: (ev) => ev.conversionRate,
        render: (ev) => (
          <span className="font-medium text-pe-emerald">{formatPercent(ev.conversionRate)}</span>
        ),
      },
    ],
    [maxEventCount, totalEventCountAll],
  );

  const isFilteredBySelected =
    Boolean(selectedEvent) && query.filters.event === selectedEvent;
  const maxTopPageHits = Math.max(1, ...(propsData?.topPages ?? []).map((p) => p.count));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold text-zinc-100">{t('events.title')}</h1>
      </div>

      {summaryItems && <StatStrip items={summaryItems} />}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <DataTable
            rows={filteredEvents}
            columns={columns}
            getRowKey={(ev) => ev.eventName}
            caption={t('events.tableCaption')}
            storageKey="events"
            loading={loading && !data}
            itemLabel={{ singular: t('events.itemSingular'), plural: t('events.itemPlural') }}
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder={t('events.searchPlaceholder')}
            defaultSort={{ key: 'count', direction: 'desc' }}
            toolbarExtra={
              <div className="inline-flex flex-wrap items-center rounded-lg border border-pe-border bg-pe-input p-0.5">
                {availableTypeTabs.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTypeFilter(id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      typeFilter === id
                        ? 'bg-pe-emerald/15 text-pe-emerald'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <span>{t(EVENT_TYPE_LABELS[id])}</span>
                    <span className="tabular-nums text-[11px] opacity-75">
                      {formatNumber(typeCounts[id])}
                    </span>
                  </button>
                ))}
              </div>
            }
            isRowActive={(ev) => selectedEvent === ev.eventName}
            onRowClick={(ev) => setSelectedEvent(ev.eventName)}
          />
        </div>

        {/* Right Inspector Panel */}
        <section className="rounded-xl border border-pe-border bg-pe-surface p-4 lg:sticky lg:top-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pe-border pb-3">
            <div className="flex min-w-0 items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-pe-teal" aria-hidden="true" />
              <h2 className="truncate text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                {t('events.propertiesTitle')}
              </h2>
            </div>

            {selectedEvent && onToggleFilter && (
              <button
                type="button"
                onClick={() => onToggleFilter('event', selectedEvent)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                  isFilteredBySelected
                    ? 'border-pe-emerald bg-pe-emerald/15 text-pe-emerald'
                    : 'border-pe-border bg-pe-input text-zinc-300 hover:border-pe-border-hover hover:text-zinc-100'
                }`}
              >
                <Filter className="h-3 w-3" aria-hidden="true" />
                <span>
                  {isFilteredBySelected ? t('events.filteredBadge') : t('events.filterByEvent')}
                </span>
              </button>
            )}
          </div>

          {!selectedEvent ? (
            <div className="py-10 text-center text-xs text-zinc-500">{t('events.selectHint')}</div>
          ) : loadingProps && !propsData ? (
            <div className="py-10 text-center text-xs text-zinc-400">{t('common.loading')}</div>
          ) : (
            <div className="mt-3.5 space-y-4">
              {/* Selected event title + mini metrics */}
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-mono text-sm font-semibold text-zinc-100">
                    {selectedEvent}
                  </span>
                  {selectedSummary && (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${eventTypeBadgeClass(
                        selectedSummary.type,
                      )}`}
                    >
                      {selectedSummary.type}
                    </span>
                  )}
                </div>

                <div className="mt-2.5 grid grid-cols-3 divide-x divide-pe-border rounded-lg border border-pe-border bg-pe-input py-2 text-center text-xs">
                  <div className="px-2">
                    <div className="text-[11px] text-zinc-500">{t('events.inspector.hits')}</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-zinc-100">
                      {formatNumber(propsData?.totalMatches ?? selectedSummary?.count ?? 0)}
                    </div>
                  </div>
                  <div className="px-2">
                    <div className="text-[11px] text-zinc-500">{t('events.inspector.users')}</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-zinc-100">
                      {formatNumber(propsData?.uniqueVisitors ?? selectedSummary?.uniqueVisitors ?? 0)}
                    </div>
                  </div>
                  <div className="px-2">
                    <div className="text-[11px] text-zinc-500">{t('events.inspector.sessions')}</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-pe-emerald">
                      {propsData?.uniqueSessions !== undefined
                        ? formatNumber(propsData.uniqueSessions)
                        : formatPercent(selectedSummary?.conversionRate ?? 0)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Top Trigger Pages */}
              {(propsData?.topPages ?? []).length > 0 && (
                <div className="space-y-2 border-t border-pe-border pt-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                    <FileText className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                    <span>{t('events.topPagesSection')}</span>
                  </div>
                  <div className="space-y-1">
                    {(propsData?.topPages ?? []).map((p) => {
                      const barPct = Math.max(5, Math.round((p.count / maxTopPageHits) * 100));
                      return (
                        <div
                          key={p.path}
                          className="relative flex items-center justify-between gap-2 overflow-hidden rounded-md bg-pe-input px-2.5 py-1.5 text-xs"
                        >
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-0 left-0 bg-pe-emerald/15"
                            style={{ width: `${barPct}%` }}
                          />
                          <span className="relative z-10 min-w-0 truncate font-mono text-zinc-200" title={p.path}>
                            {p.path}
                          </span>
                          <span className="relative z-10 shrink-0 font-medium tabular-nums text-zinc-300">
                            {formatNumber(p.count)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Properties Breakdown */}
              <div className="space-y-3 border-t border-pe-border pt-3">
                <div className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                  {t('events.propertiesSection')}
                </div>

                {!propsData || propsData.properties.length === 0 ? (
                  <div className="py-4 text-center text-xs text-zinc-500">
                    {t('events.noProperties')}
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {propsData.properties.map((prop) => {
                      const totalPropHits = Math.max(
                        1,
                        propsData.totalMatches ||
                          prop.values.reduce((s, v) => s + v.count, 0),
                      );
                      const maxVal = Math.max(1, ...prop.values.map((v) => v.count));
                      return (
                        <div key={prop.key} className="space-y-1.5">
                          <div className="font-mono text-xs font-medium text-pe-teal">
                            {prop.key}
                          </div>
                          <div className="space-y-1">
                            {prop.values.map((val) => {
                              const barPct = Math.max(4, Math.round((val.count / maxVal) * 100));
                              const sharePct = (val.count / totalPropHits) * 100;
                              return (
                                <div
                                  key={val.value}
                                  className="relative flex items-center justify-between gap-2 overflow-hidden rounded-md bg-pe-input px-2.5 py-1.5 text-xs"
                                >
                                  <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-y-0 left-0 bg-pe-teal/15"
                                    style={{ width: `${barPct}%` }}
                                  />
                                  <span
                                    className="relative z-10 min-w-0 truncate font-mono text-zinc-200"
                                    title={val.value}
                                  >
                                    {val.value}
                                  </span>
                                  <span className="relative z-10 flex shrink-0 items-center gap-2 tabular-nums">
                                    <span className="font-medium text-zinc-200">
                                      {formatNumber(val.count)}
                                    </span>
                                    <span className="w-11 text-right text-[11px] text-zinc-500">
                                      {formatPercent(sharePct)}
                                    </span>
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
