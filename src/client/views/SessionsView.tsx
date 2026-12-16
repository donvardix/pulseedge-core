import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Clock,
  Eye,
  History,
  IdCard,
  Layers,
  TrendingDown,
  Zap,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import type {
  SessionDetailResponse,
  SessionDurationFilter,
  SessionEventsFilter,
  SessionListItem,
  SessionPageviewsFilter,
  SessionSegmentFilter,
  SessionSortKey,
  SessionsResponse,
  TimelineEventItem,
} from '../../shared/analytics';
import {
  DataTable,
  type DataTableColumn,
  type DataTableSortState,
} from '../components/DataTable';
import { ModalDialog } from '../components/Drawer';
import { StatStrip, type StatStripItem } from '../components/StatStrip';
import {
  BrowserIcon,
  CountryFlag,
  DeviceIconsCell,
  DeviceTypeIcon,
  getCountryFullName,
  LocationCell,
  OsIcon,
  RelativeTimeCell,
  SourceCell,
  VisitorAvatar,
  VisitorCell,
} from '../components/TableCells';
import { t } from '../i18n';
import { apiFetch } from '../lib/api';
import {
  buildAnalyticsQueryString,
  formatDateTimeLocal,
  formatDuration,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  formatTimeLocal,
  type QueryState,
} from '../lib/format';

export type TimelineFilterMode = 'all' | 'pageview' | 'event';

export function TimelineList({
  events,
  sessionStartedAt,
  filter = 'all',
}: {
  events: TimelineEventItem[];
  sessionStartedAt?: number;
  filter?: TimelineFilterMode;
}) {
  const filtered = useMemo(() => {
    if (filter === 'pageview') return events.filter((ev) => ev.type === 'pageview');
    if (filter === 'event') return events.filter((ev) => ev.type !== 'pageview');
    return events;
  }, [events, filter]);

  if (events.length === 0) {
    return <div className="text-xs text-zinc-500">{t('sessions.noEvents')}</div>;
  }

  if (filtered.length === 0) {
    return <div className="text-xs text-zinc-500">{t('sessions.noMatchingTimeline')}</div>;
  }

  return (
    <ol className="space-y-2.5 border-l border-pe-border pl-4">
      {filtered.map((ev) => {
        const isPageview = ev.type === 'pageview';
        const label = isPageview ? t('sessions.timeline.pageview') : ev.eventName ?? ev.type;
        const offsetSec =
          sessionStartedAt !== undefined ? Math.max(0, ev.createdAt - sessionStartedAt) : null;

        return (
          <li key={ev.id} className="relative text-xs">
            <span
              className={`absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full border border-pe-bg ${
                isPageview ? 'bg-pe-emerald' : 'bg-pe-teal'
              }`}
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="tabular-nums text-zinc-400">{formatTimeLocal(ev.createdAt)}</span>
              {offsetSec !== null && (
                <span className="tabular-nums text-[11px] text-zinc-500">
                  +{formatDuration(offsetSec)}
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ${
                  isPageview
                    ? 'bg-pe-emerald/15 text-pe-emerald'
                    : 'bg-pe-teal/15 text-pe-teal'
                }`}
              >
                {isPageview ? (
                  <Eye className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Zap className="h-3 w-3" aria-hidden="true" />
                )}
                <span>{label}</span>
              </span>
              {!isPageview && ev.eventName && ev.eventName !== ev.type && (
                <span className="rounded border border-pe-border bg-pe-input px-1.5 py-0.5 text-[10px] text-zinc-400">
                  {ev.type}
                </span>
              )}
              <span className="font-mono text-zinc-200">{ev.path}</span>
            </div>
            {ev.props && Object.keys(ev.props).length > 0 && (
              <div className="mt-1.5 rounded-md border border-pe-border bg-pe-input px-2.5 py-1.5 font-mono text-[12px] text-zinc-300">
                {Object.entries(ev.props).map(([k, v]) => (
                  <div key={k} className="flex flex-wrap gap-x-1.5">
                    <span className="text-zinc-500">{k}:</span>
                    <span className="break-all text-zinc-200">{String(v)}</span>
                  </div>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

const SEGMENT_TABS: Array<{
  id: SessionSegmentFilter;
  labelKey:
    | 'sessions.segment.all'
    | 'sessions.segment.identified'
    | 'sessions.segment.withEvents'
    | 'sessions.segment.engaged'
    | 'sessions.segment.bounced';
  countKey: keyof NonNullable<SessionsResponse['summary']>['counts'];
}> = [
  { id: 'all', labelKey: 'sessions.segment.all', countKey: 'all' },
  { id: 'identified', labelKey: 'sessions.segment.identified', countKey: 'identified' },
  { id: 'with_events', labelKey: 'sessions.segment.withEvents', countKey: 'withEvents' },
  { id: 'engaged', labelKey: 'sessions.segment.engaged', countKey: 'engaged' },
  { id: 'bounced', labelKey: 'sessions.segment.bounced', countKey: 'bounced' },
];

export function SessionsView({
  apiBase,
  query,
  onRetentionNotice,
  liveVersion = 0,
}: {
  apiBase: string;
  query: QueryState;
  onRetentionNotice: (msg: string | null) => void;
  liveVersion?: number;
}) {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [segment, setSegment] = useState<SessionSegmentFilter>('all');
  const [pageviewsFilter, setPageviewsFilter] = useState<SessionPageviewsFilter>('any');
  const [eventsFilter, setEventsFilter] = useState<SessionEventsFilter>('any');
  const [durationFilter, setDurationFilter] = useState<SessionDurationFilter>('any');
  const [sort, setSort] = useState<DataTableSortState>({
    key: 'startedAt',
    direction: 'desc',
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<SessionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SessionDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilterMode>('all');
  const lastFetchKeyRef = useRef('');
  const lastDetailKeyRef = useRef('');

  useEffect(() => {
    setPage(1);
  }, [query, search, segment, pageviewsFilter, eventsFilter, durationFilter, pageSize]);

  useEffect(() => {
    let cancelled = false;
    const qs = buildAnalyticsQueryString(query, {
      page,
      pageSize,
      search: search.trim() || undefined,
      segment: segment !== 'all' ? segment : undefined,
      pageviews: pageviewsFilter !== 'any' ? pageviewsFilter : undefined,
      events: eventsFilter !== 'any' ? eventsFilter : undefined,
      duration: durationFilter !== 'any' ? durationFilter : undefined,
      sortBy: sort.key,
      sortDir: sort.direction,
    });
    const fetchKey = `${apiBase}/sessions?${qs}`;
    const isSilent = lastFetchKeyRef.current === fetchKey;
    lastFetchKeyRef.current = fetchKey;
    if (!isSilent) {
      setLoading(true);
    }
    apiFetch<SessionsResponse>(fetchKey)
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
  }, [
    apiBase,
    query,
    page,
    pageSize,
    search,
    segment,
    pageviewsFilter,
    eventsFilter,
    durationFilter,
    sort,
    liveVersion,
    onRetentionNotice,
  ]);

  useEffect(() => {
    if (!selectedSessionId) {
      setDetail(null);
      lastDetailKeyRef.current = '';
      return;
    }
    let cancelled = false;
    const fetchKey = `${apiBase}/sessions/${selectedSessionId}`;
    const isSilent = lastDetailKeyRef.current === fetchKey;
    lastDetailKeyRef.current = fetchKey;
    if (!isSilent) {
      setLoadingDetail(true);
    }
    apiFetch<SessionDetailResponse>(fetchKey)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .finally(() => {
        if (!cancelled && !isSilent) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase, selectedSessionId, liveVersion]);

  function handleOpenSession(sessionId: string) {
    setTimelineFilter('all');
    setSelectedSessionId(sessionId);
  }

  function handleOpenUser(visitorId: string) {
    setSelectedSessionId(null);
    navigate(`/users/${encodeURIComponent(visitorId)}`);
  }

  const hasQuickFilters =
    pageviewsFilter !== 'any' || eventsFilter !== 'any' || durationFilter !== 'any';

  function clearQuickFilters() {
    setPageviewsFilter('any');
    setEventsFilter('any');
    setDurationFilter('any');
  }

  const summaryItems = useMemo<StatStripItem[] | null>(() => {
    const s = data?.summary;
    if (!s) return null;
    const total = s.sessions.value;
    const pct = (part: number) => (total > 0 ? ((part / total) * 100).toFixed(1) : '0.0');
    const prevLabel = (formatted: string, delta: number | null) =>
      delta === null
        ? t('datePicker.noComparison')
        : t('sessions.summary.prevPeriod', { val: formatted });

    return [
      {
        id: 'sessions',
        label: t('sessions.summary.sessions'),
        icon: <History className="h-3.5 w-3.5" />,
        value: formatNumber(s.sessions.value),
        deltaPct: s.sessions.deltaPct,
        subtext: prevLabel(formatNumber(s.sessions.previous), s.sessions.deltaPct),
      },
      {
        id: 'avgDuration',
        label: t('sessions.summary.avgDuration'),
        icon: <Clock className="h-3.5 w-3.5" />,
        value: formatDuration(s.avgDurationSec.value),
        deltaPct: s.avgDurationSec.deltaPct,
        subtext: prevLabel(formatDuration(s.avgDurationSec.previous), s.avgDurationSec.deltaPct),
      },
      {
        id: 'pagesPerSession',
        label: t('sessions.summary.pagesPerSession'),
        icon: <Layers className="h-3.5 w-3.5" />,
        value: s.pagesPerSession.value.toFixed(2),
        deltaPct: s.pagesPerSession.deltaPct,
        subtext: prevLabel(s.pagesPerSession.previous.toFixed(2), s.pagesPerSession.deltaPct),
      },
      {
        id: 'bounceRate',
        label: t('sessions.summary.bounceRate'),
        icon: <TrendingDown className="h-3.5 w-3.5" />,
        value: formatPercent(s.bounceRate.value),
        deltaPct: s.bounceRate.deltaPct,
        invertDelta: true,
        subtext: prevLabel(formatPercent(s.bounceRate.previous), s.bounceRate.deltaPct),
      },
      {
        id: 'withEvents',
        label: t('sessions.summary.withEvents'),
        icon: <Zap className="h-3.5 w-3.5" />,
        value: formatNumber(s.withEvents.value),
        deltaPct: s.withEvents.deltaPct,
        subtext: t('sessions.summary.pctOfSessions', { pct: pct(s.withEvents.value) }),
      },
      {
        id: 'identified',
        label: t('sessions.summary.identified'),
        icon: <IdCard className="h-3.5 w-3.5" />,
        value: formatNumber(s.identified.value),
        deltaPct: s.identified.deltaPct,
        subtext: t('sessions.summary.pctOfSessions', { pct: pct(s.identified.value) }),
      },
    ];
  }, [data?.summary]);

  const columns = useMemo<DataTableColumn<SessionListItem>[]>(
    () => [
      {
        id: 'user',
        label: t('sessions.col.user'),
        hideable: false,
        render: (s) => (
          <VisitorCell
            visitorId={s.visitorId}
            externalId={s.externalId}
            name={s.name}
            email={s.email}
            isIdentified={s.isIdentified}
            isOnline={s.isOnline}
          />
        ),
      },
      {
        id: 'location',
        label: t('sessions.col.location'),
        render: (s) => <LocationCell country={s.country} city={s.city} />,
      },
      {
        id: 'device',
        label: t('sessions.col.device'),
        render: (s) => <DeviceIconsCell device={s.device} browser={s.browser} os={s.os} />,
      },
      {
        id: 'pagesFlow',
        label: t('sessions.col.entryExit'),
        render: (s) => {
          const isSingle = s.pageviews <= 1;
          const tooltip = isSingle ? s.entryPath : `${s.entryPath} → ${s.exitPath}`;
          return (
            <div className="flex max-w-[200px] items-center gap-1.5 xl:max-w-[230px]" title={tooltip}>
              <span className="min-w-0 truncate font-mono text-zinc-200">{s.entryPath}</span>
              {isSingle ? (
                <span className="shrink-0 rounded bg-pe-input px-1.5 py-0.5 text-[11px] text-zinc-500">
                  {t('sessions.singlePage')}
                </span>
              ) : (
                <>
                  <span className="shrink-0 text-zinc-500">→</span>
                  <span className="min-w-0 truncate font-mono text-zinc-400">{s.exitPath}</span>
                </>
              )}
            </div>
          );
        },
      },
      {
        id: 'pageviews',
        label: t('sessions.col.pages'),
        align: 'right',
        sortable: true,
        render: (s) => <span className="text-zinc-200">{formatNumber(s.pageviews)}</span>,
      },
      {
        id: 'eventsCount',
        label: t('sessions.col.events'),
        align: 'right',
        sortable: true,
        render: (s) => (
          <span className={s.eventsCount > 0 ? 'font-medium text-pe-teal' : 'text-zinc-500'}>
            {formatNumber(s.eventsCount)}
          </span>
        ),
      },
      {
        id: 'durationSec',
        label: t('sessions.col.duration'),
        align: 'right',
        sortable: true,
        render: (s) => <span className="text-zinc-300">{formatDuration(s.durationSec)}</span>,
      },
      {
        id: 'source',
        label: t('sessions.col.source'),
        render: (s) => (
          <SourceCell source={s.referrerDomain || s.utmSource || s.channel} />
        ),
      },
      {
        id: 'status',
        label: t('sessions.col.status'),
        align: 'right',
        defaultVisible: false,
        render: (s) => (
          <span
            className={`rounded px-1.5 py-0.5 text-[12px] font-medium ${
              s.isBounce ? 'bg-pe-border text-zinc-300' : 'bg-pe-emerald/15 text-pe-emerald'
            }`}
          >
            {s.isBounce ? t('sessions.status.bounce') : t('sessions.status.engaged')}
          </span>
        ),
      },
      {
        id: 'startedAt',
        label: t('sessions.col.started'),
        align: 'right',
        sortable: true,
        render: (s) => <RelativeTimeCell timestamp={s.startedAt} />,
      },
    ],
    [],
  );

  const timelineCounts = useMemo(() => {
    const all = detail?.events ?? [];
    let pages = 0;
    let custom = 0;
    for (const ev of all) {
      if (ev.type === 'pageview') pages += 1;
      else custom += 1;
    }
    return { all: all.length, pages, custom };
  }, [detail?.events]);

  const counts = data?.summary?.counts;

  const quickFilters = [
    {
      label: t('sessions.filter.pageviews'),
      value: pageviewsFilter,
      onChange: (v: string) => setPageviewsFilter(v as SessionPageviewsFilter),
      options: [
        { value: 'any', label: t('sessions.filter.any') },
        { value: '1', label: t('sessions.filter.pv1') },
        { value: '2+', label: t('sessions.filter.pv2plus') },
        { value: '5+', label: t('sessions.filter.pv5plus') },
      ],
    },
    {
      label: t('sessions.filter.events'),
      value: eventsFilter,
      onChange: (v: string) => setEventsFilter(v as SessionEventsFilter),
      options: [
        { value: 'any', label: t('sessions.filter.any') },
        { value: '1+', label: t('sessions.filter.ev1plus') },
        { value: '0', label: t('sessions.filter.ev0') },
        { value: '5+', label: t('sessions.filter.ev5plus') },
      ],
    },
    {
      label: t('sessions.filter.duration'),
      value: durationFilter,
      onChange: (v: string) => setDurationFilter(v as SessionDurationFilter),
      options: [
        { value: 'any', label: t('sessions.filter.any') },
        { value: 'lt_10s', label: t('sessions.filter.durLt10s') },
        { value: '10s_1m', label: t('sessions.filter.dur10s1m') },
        { value: '1m_5m', label: t('sessions.filter.dur1m5m') },
        { value: 'gt_5m', label: t('sessions.filter.durGt5m') },
      ],
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold text-zinc-100">{t('sessions.title')}</h1>

        <div className="flex flex-wrap items-center gap-2">
          {quickFilters.map((qf) => (
            <label
              key={qf.label}
              className="inline-flex items-center gap-1.5 rounded-lg border border-pe-border bg-pe-surface px-2.5 py-1 text-xs"
            >
              <span className="text-zinc-400">{qf.label}</span>
              <select
                aria-label={qf.label}
                value={qf.value}
                onChange={(e) => qf.onChange(e.target.value)}
                className="bg-transparent font-medium text-zinc-100 outline-none"
              >
                {qf.options.map((opt) => (
                  <option key={opt.value} value={opt.value} className="bg-pe-surface text-zinc-100">
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          ))}

          {hasQuickFilters && (
            <button
              type="button"
              onClick={clearQuickFilters}
              className="rounded-lg border border-pe-border bg-pe-input px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:border-pe-border-hover hover:text-zinc-100"
            >
              {t('common.clearAll')}
            </button>
          )}
        </div>
      </div>

      {summaryItems && <StatStrip items={summaryItems} />}

      <DataTable
        rows={data?.sessions ?? []}
        columns={columns}
        getRowKey={(s) => s.id}
        caption={t('sessions.tableCaption')}
        storageKey="sessions"
        loading={loading && !data}
        itemLabel={{ singular: t('sessions.itemSingular'), plural: t('sessions.itemPlural') }}
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={t('sessions.searchPlaceholder')}
        toolbarExtra={
          <div className="inline-flex flex-wrap items-center rounded-lg border border-pe-border bg-pe-input p-0.5">
            {SEGMENT_TABS.map((tab) => {
              const cnt = counts ? counts[tab.countKey] : null;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSegment(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    segment === tab.id
                      ? 'bg-pe-emerald/15 text-pe-emerald'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span>{t(tab.labelKey)}</span>
                  {cnt !== null && (
                    <span className="tabular-nums text-[11px] opacity-75">{formatNumber(cnt)}</span>
                  )}
                </button>
              );
            })}
          </div>
        }
        sort={sort}
        onSortChange={(next) => {
          setSort({
            key: next.key as SessionSortKey,
            direction: next.direction,
          });
          setPage(1);
        }}
        page={page}
        pageSize={pageSize}
        total={data?.total ?? 0}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        isRowActive={(s) => s.id === selectedSessionId}
        onRowClick={(s) => handleOpenSession(s.id)}
      />

      <ModalDialog
        open={selectedSessionId !== null}
        onClose={() => setSelectedSessionId(null)}
        size="xl"
        title={t('sessions.modalTitle')}
        subtitle={
          detail ? (
            <span className="tabular-nums">
              {formatDateTimeLocal(detail.session.startedAt)} ·{' '}
              {formatRelativeTime(detail.session.startedAt)}
            </span>
          ) : undefined
        }
        headerExtra={
          detail ? (
            <div className="flex items-center gap-2">
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                  detail.session.isBounce
                    ? 'bg-pe-border text-zinc-300'
                    : 'bg-pe-emerald/15 text-pe-emerald'
                }`}
              >
                {detail.session.isBounce
                  ? t('sessions.status.bounce')
                  : t('sessions.status.engaged')}
              </span>
              <button
                type="button"
                onClick={() => handleOpenUser(detail.session.visitorId)}
                className="inline-flex items-center gap-1 rounded-lg border border-pe-border bg-pe-input px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-pe-emerald/60 hover:text-pe-emerald"
              >
                <span>{t('sessions.openUserProfile')}</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : undefined
        }
      >
        {loadingDetail || !detail ? (
          <div className="py-8 text-center text-xs text-zinc-400">{t('common.loading')}</div>
        ) : (
          <div className="space-y-4">
            {/* Visitor identity card (matches Users table logic) */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-pe-border bg-pe-bg/60 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <VisitorAvatar
                  visitorId={detail.session.visitorId}
                  isIdentified={detail.session.isIdentified}
                  isOnline={detail.session.isOnline}
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-xs font-semibold ${
                        detail.session.isIdentified ? 'text-pe-emerald' : 'text-zinc-100'
                      }`}
                    >
                      {detail.session.isIdentified
                        ? t('users.type.identified')
                        : t('users.type.anonymous')}
                    </span>
                    {detail.session.isIdentified &&
                      (detail.session.name || detail.session.email) && (
                        <span className="truncate text-xs text-zinc-300">
                          {[detail.session.name, detail.session.email].filter(Boolean).join(' · ')}
                        </span>
                      )}
                  </div>
                  <div className="truncate font-mono text-[12px] text-zinc-500">
                    {detail.session.isIdentified
                      ? detail.session.externalId || detail.session.visitorId
                      : detail.session.visitorId}
                  </div>
                </div>
              </div>

              {detail.session.hostname && (
                <span className="rounded border border-pe-border bg-pe-input px-2 py-0.5 font-mono text-[11px] text-zinc-400">
                  {detail.session.hostname}
                </span>
              )}
            </div>

            {/* Session metadata grid */}
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-pe-border bg-pe-bg/40 p-3.5 text-xs sm:grid-cols-4">
              <div>
                <div className="text-[11px] text-zinc-500">{t('sessions.detail.location')}</div>
                <div className="mt-1 flex items-center gap-1.5 text-zinc-200">
                  <CountryFlag country={detail.session.country} />
                  <span className="truncate">
                    {[detail.session.city, getCountryFullName(detail.session.country)]
                      .filter(Boolean)
                      .join(', ') || '—'}
                  </span>
                </div>
              </div>

              <div>
                <div className="text-[11px] text-zinc-500">{t('sessions.detail.tech')}</div>
                <div className="mt-1 flex items-center gap-1.5 text-zinc-200">
                  <DeviceTypeIcon device={detail.session.device} />
                  <BrowserIcon browser={detail.session.browser} />
                  <OsIcon os={detail.session.os} />
                  <span className="truncate text-zinc-400">
                    {[detail.session.browser, detail.session.os].filter(Boolean).join(' · ') || '—'}
                  </span>
                </div>
              </div>

              <div>
                <div className="text-[11px] text-zinc-500">{t('sessions.detail.source')}</div>
                <div className="mt-1">
                  <SourceCell
                    source={
                      detail.session.referrerDomain ||
                      detail.session.utmSource ||
                      detail.session.channel
                    }
                  />
                  {(detail.session.utmMedium || detail.session.utmCampaign) && (
                    <div className="mt-1 truncate font-mono text-[11px] text-zinc-500">
                      {[detail.session.utmMedium, detail.session.utmCampaign]
                        .filter(Boolean)
                        .join(' / ')}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-zinc-500">{t('sessions.detail.metrics')}</div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums text-zinc-200">
                  <span className="font-medium">{formatDuration(detail.session.durationSec)}</span>
                  <span className="text-zinc-500">·</span>
                  <span>
                    {t('sessions.detail.pagesCount', {
                      count: formatNumber(detail.session.pageviews),
                    })}
                  </span>
                  <span className="text-zinc-500">·</span>
                  <span className={detail.session.eventsCount > 0 ? 'text-pe-teal' : 'text-zinc-400'}>
                    {t('sessions.detail.eventsCount', {
                      count: formatNumber(detail.session.eventsCount),
                    })}
                  </span>
                </div>
              </div>
            </div>

            {/* Timeline header + filter pills */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pe-border pb-2.5">
              <h2 className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                {t('sessions.detail.timelineTitle')}
              </h2>

              <div className="inline-flex items-center rounded-lg border border-pe-border bg-pe-input p-0.5">
                {(
                  [
                    {
                      id: 'all',
                      label: t('sessions.timeline.all', {
                        count: formatNumber(timelineCounts.all),
                      }),
                    },
                    {
                      id: 'pageview',
                      label: t('sessions.timeline.pages', {
                        count: formatNumber(timelineCounts.pages),
                      }),
                    },
                    {
                      id: 'event',
                      label: t('sessions.timeline.events', {
                        count: formatNumber(timelineCounts.custom),
                      }),
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTimelineFilter(item.id)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      timelineFilter === item.id
                        ? 'bg-pe-emerald/15 text-pe-emerald'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <TimelineList
              events={detail.events}
              sessionStartedAt={detail.session.startedAt}
              filter={timelineFilter}
            />
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
