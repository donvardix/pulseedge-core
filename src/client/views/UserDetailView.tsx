import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Eye,
  FileText,
  History,
  Layers,
  Sparkles,
  TrendingDown,
  Zap,
} from 'lucide-react';
import { Link } from 'react-router';
import type {
  SessionListItem,
  TimelineEventItem,
  UserActivityDay,
  UserDetailResponse,
} from '../../shared/analytics';
import { StatStrip, type StatStripItem } from '../components/StatStrip';
import {
  BrowserIcon,
  CountryFlag,
  DeviceTypeIcon,
  getCountryFullName,
  OsIcon,
  SourceCell,
  VisitorAvatar,
} from '../components/TableCells';
import { getIntlLocale, t } from '../i18n';
import { apiFetch } from '../lib/api';
import {
  buildAnalyticsQueryString,
  formatDateTimeLocal,
  formatDuration,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  type QueryState,
} from '../lib/format';
import { TimelineList } from './SessionsView';

const HEATMAP_WEEKS = 20;
const SESSIONS_PAGE_SIZE = 15;

function toYmdLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildHeatmapGrid(activityDays: UserActivityDay[]) {
  const dayMap = new Map<string, UserActivityDay>();
  for (const d of activityDays) {
    dayMap.set(d.dateYmd, d);
  }

  const today = new Date();
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const todayDow = (todayMidnight.getDay() + 6) % 7; // Monday = 0
  const currentWeekMonday = new Date(todayMidnight);
  currentWeekMonday.setDate(todayMidnight.getDate() - todayDow);

  const startMonday = new Date(currentWeekMonday);
  startMonday.setDate(currentWeekMonday.getDate() - (HEATMAP_WEEKS - 1) * 7);

  const locale = getIntlLocale();
  const weeks: Array<{
    monthLabel: string | null;
    days: Array<{ ymd: string; sessions: number; pageviews: number; isFuture: boolean }>;
  }> = [];

  let prevMonth = -1;
  let activeDaysCount = 0;
  let longestStreak = 0;
  let currentStreak = 0;
  const weekdayTotals = [0, 0, 0, 0, 0, 0, 0];

  for (let w = 0; w < HEATMAP_WEEKS; w++) {
    const weekStart = new Date(startMonday);
    weekStart.setDate(startMonday.getDate() + w * 7);
    const m = weekStart.getMonth();
    const monthLabel =
      m !== prevMonth ? weekStart.toLocaleDateString(locale, { month: 'short' }) : null;
    prevMonth = m;

    const days: Array<{ ymd: string; sessions: number; pageviews: number; isFuture: boolean }> = [];
    for (let d = 0; d < 7; d++) {
      const cellDate = new Date(weekStart);
      cellDate.setDate(weekStart.getDate() + d);
      const ymd = toYmdLocal(cellDate);
      const isFuture = cellDate > todayMidnight;
      const stat = dayMap.get(ymd);
      const sessions = stat?.sessions ?? 0;
      const pageviews = stat?.pageviews ?? 0;
      days.push({ ymd, sessions, pageviews, isFuture });

      if (!isFuture) {
        if (sessions > 0) {
          activeDaysCount += 1;
          currentStreak += 1;
          if (currentStreak > longestStreak) longestStreak = currentStreak;
          weekdayTotals[d] += sessions;
        } else {
          currentStreak = 0;
        }
      }
    }
    weeks.push({ monthLabel, days });
  }

  let busiestIdx = -1;
  let busiestVal = 0;
  for (let i = 0; i < 7; i++) {
    if (weekdayTotals[i] > busiestVal) {
      busiestVal = weekdayTotals[i];
      busiestIdx = i;
    }
  }
  const busiestDayName =
    busiestIdx >= 0
      ? new Date(2026, 10, 30 + busiestIdx).toLocaleDateString(locale, { weekday: 'long' })
      : '—';

  const maxSessions = Math.max(1, ...activityDays.map((d) => d.sessions));

  return { weeks, activeDaysCount, longestStreak, busiestDayName, maxSessions };
}

function heatCellClass(sessions: number, maxSessions: number, isFuture: boolean): string {
  if (isFuture) return 'bg-pe-bg/50';
  if (sessions <= 0) return 'bg-pe-input';
  const ratio = sessions / maxSessions;
  if (ratio <= 0.34) return 'bg-[#065f46]';
  if (ratio <= 0.68) return 'bg-[#059669]';
  return 'bg-pe-emerald';
}

export function UserDetailView({
  visitorId,
  apiBase,
  query,
  onRetentionNotice,
  onBack,
  liveVersion = 0,
  pagesPath = '/pages',
  eventsPath = '/events',
}: {
  visitorId: string;
  apiBase: string;
  query: QueryState;
  onRetentionNotice: (msg: string | null) => void;
  onBack: () => void;
  liveVersion?: number;
  pagesPath?: string;
  eventsPath?: string;
}) {
  const [detail, setDetail] = useState<UserDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [sessionPage, setSessionPage] = useState(1);
  const lastFetchKeyRef = useRef('');

  useEffect(() => {
    setSessionPage(1);
  }, [visitorId, query]);

  useEffect(() => {
    if (!visitorId || !apiBase) return;
    let cancelled = false;
    const qs = buildAnalyticsQueryString(query);
    const fetchKey = `${apiBase}/users/${encodeURIComponent(visitorId)}?${qs}`;
    const isSilent = lastFetchKeyRef.current === fetchKey;
    lastFetchKeyRef.current = fetchKey;
    if (!isSilent) {
      setLoading(true);
      setNotFound(false);
    }

    apiFetch<UserDetailResponse>(fetchKey)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        setNotFound(false);
        onRetentionNotice(res.retentionNotice ?? null);
      })
      .catch(() => {
        if (cancelled || isSilent) return;
        setNotFound(true);
      })
      .finally(() => {
        if (!cancelled && !isSilent) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [apiBase, visitorId, query, liveVersion, onRetentionNotice]);

  const summaryItems = useMemo<StatStripItem[] | null>(() => {
    const s = detail?.summary;
    if (!s) return null;
    const prevLabel = (formatted: string, delta: number | null) =>
      delta === null
        ? t('datePicker.noComparison')
        : t('userDetail.kpi.prevVal', { val: formatted });

    return [
      {
        id: 'sessions',
        label: t('userDetail.kpi.sessions'),
        icon: <History className="h-3.5 w-3.5" />,
        value: formatNumber(s.sessions.value),
        deltaPct: s.sessions.deltaPct,
        subtext: prevLabel(formatNumber(s.sessions.previous), s.sessions.deltaPct),
      },
      {
        id: 'pageviews',
        label: t('userDetail.kpi.pageviews'),
        icon: <Eye className="h-3.5 w-3.5" />,
        value: formatNumber(s.pageviews.value),
        deltaPct: s.pageviews.deltaPct,
        subtext: prevLabel(formatNumber(s.pageviews.previous), s.pageviews.deltaPct),
      },
      {
        id: 'events',
        label: t('userDetail.kpi.events'),
        icon: <Sparkles className="h-3.5 w-3.5" />,
        value: formatNumber(s.events.value),
        deltaPct: s.events.deltaPct,
        subtext: prevLabel(formatNumber(s.events.previous), s.events.deltaPct),
      },
      {
        id: 'avgDuration',
        label: t('userDetail.kpi.avgDuration'),
        icon: <Clock className="h-3.5 w-3.5" />,
        value: formatDuration(s.avgDurationSec.value),
        deltaPct: s.avgDurationSec.deltaPct,
        subtext: prevLabel(formatDuration(s.avgDurationSec.previous), s.avgDurationSec.deltaPct),
      },
      {
        id: 'activeDays',
        label: t('userDetail.kpi.activeDays'),
        icon: <CalendarDays className="h-3.5 w-3.5" />,
        value: `${formatNumber(s.activeDays.value)} ${t('userDetail.kpi.ofDays', {
          total: formatNumber(s.totalDaysInRange),
        })}`,
        deltaPct: s.activeDays.deltaPct,
        subtext: prevLabel(formatNumber(s.activeDays.previous), s.activeDays.deltaPct),
      },
      {
        id: 'bounceRate',
        label: t('userDetail.kpi.bounceRate'),
        icon: <TrendingDown className="h-3.5 w-3.5" />,
        value: formatPercent(s.bounceRate.value),
        deltaPct: s.bounceRate.deltaPct,
        invertDelta: true,
        subtext: prevLabel(formatPercent(s.bounceRate.previous), s.bounceRate.deltaPct),
      },
    ];
  }, [detail?.summary]);

  const heatmap = useMemo(
    () => buildHeatmapGrid(detail?.activityDays ?? []),
    [detail?.activityDays],
  );

  const allSessions = detail?.sessions ?? [];
  const totalSessions = allSessions.length;
  const totalSessionPages = Math.max(1, Math.ceil(totalSessions / SESSIONS_PAGE_SIZE));
  const safeSessionPage = Math.min(sessionPage, totalSessionPages);

  const groupedSessions = useMemo(() => {
    const start = (safeSessionPage - 1) * SESSIONS_PAGE_SIZE;
    const slice = allSessions.slice(start, start + SESSIONS_PAGE_SIZE);
    const locale = getIntlLocale();

    const groups: Array<{
      dateKey: string;
      dateLabel: string;
      totalDuration: number;
      totalViews: number;
      items: Array<{ session: SessionListItem; events: TimelineEventItem[] }>;
    }> = [];
    const groupMap = new Map<string, (typeof groups)[number]>();

    for (const item of slice) {
      const d = new Date(item.session.startedAt * 1000);
      const dateKey = toYmdLocal(d);
      let g = groupMap.get(dateKey);
      if (!g) {
        g = {
          dateKey,
          dateLabel: d.toLocaleDateString(locale, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
          }),
          totalDuration: 0,
          totalViews: 0,
          items: [],
        };
        groupMap.set(dateKey, g);
        groups.push(g);
      }
      g.totalDuration += item.session.durationSec;
      g.totalViews += item.session.pageviews;
      g.items.push(item);
    }
    return groups;
  }, [allSessions, safeSessionPage]);

  if (loading && !detail) {
    return (
      <div className="rounded-xl border border-pe-border bg-pe-surface p-10 text-center text-xs text-zinc-400">
        {t('common.loading')}
      </div>
    );
  }

  if (notFound || !detail) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{t('userDetail.back')}</span>
        </button>
        <div className="rounded-xl border border-pe-border bg-pe-surface p-10 text-center text-xs text-zinc-400">
          {t('userDetail.notFound')}
        </div>
      </div>
    );
  }

  const u = detail.user;
  const displayId = u.isIdentified ? u.externalId || u.visitorId : u.visitorId;
  const headingLabel = u.isIdentified ? 'Identified' : 'Anonymous';
  const locale = getIntlLocale();
  const maxPageSessions = Math.max(1, ...(detail.topPages ?? []).map((p) => p.sessions));

  const handleCopyId = () => {
    void navigator.clipboard.writeText(displayId);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1500);
  };

  return (
    <div className="space-y-4">
      {/* Top breadcrumb + identity header */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('userDetail.back')}</span>
        </button>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <VisitorAvatar
              visitorId={u.visitorId}
              isIdentified={u.isIdentified}
              isOnline={u.isOnline}
              size="lg"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1
                  className={`text-lg font-semibold ${
                    u.isIdentified ? 'text-pe-emerald' : 'text-zinc-100'
                  }`}
                >
                  {headingLabel}
                </h1>
                {u.isIdentified && (u.name || u.email) && (
                  <span className="text-sm font-medium text-zinc-300">
                    {[u.name, u.email].filter(Boolean).join(' · ')}
                  </span>
                )}
              </div>

              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                <span>
                  {t('userDetail.activeAgo', { ago: formatRelativeTime(u.lastSeen) })}
                </span>
                <span className="text-zinc-600">·</span>
                <button
                  type="button"
                  onClick={handleCopyId}
                  title={t('userDetail.copyId')}
                  className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-mono text-zinc-300 transition-colors hover:bg-pe-hover hover:text-zinc-100"
                >
                  <span>{displayId}</span>
                  {copiedId ? (
                    <Check className="h-3 w-3 text-pe-emerald" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3 text-zinc-500" aria-hidden="true" />
                  )}
                </button>
                {(u.country || u.city) && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="inline-flex items-center gap-1.5 text-zinc-300">
                      <CountryFlag country={u.country} />
                      <span>{[u.city, getCountryFullName(u.country)].filter(Boolean).join(', ')}</span>
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 6-metric KPI strip */}
      {summaryItems && <StatStrip items={summaryItems} />}

      {/* Bento details grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Left column: Profile (if identified) + Acquisition + Location & Device */}
        <div className="space-y-4">
          {u.isIdentified && (
            <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                  {t('users.identifiedProfile')}
                </h2>
                {u.externalId && (
                  <span className="font-mono text-[11px] text-pe-emerald">
                    {t('users.idLabel', { id: u.externalId })}
                  </span>
                )}
              </div>
              <dl className="space-y-2 text-xs">
                {u.name && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-zinc-500">{t('users.field.name')}</dt>
                    <dd className="truncate font-medium text-zinc-200">{u.name}</dd>
                  </div>
                )}
                {u.email && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-zinc-500">{t('users.field.email')}</dt>
                    <dd className="truncate font-medium text-zinc-200">{u.email}</dd>
                  </div>
                )}
                {u.traits &&
                  Object.entries(u.traits).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-3">
                      <dt className="text-zinc-500">{k}</dt>
                      <dd className="truncate font-mono text-zinc-200">{String(v)}</dd>
                    </div>
                  ))}
              </dl>
            </section>
          )}

          {/* Acquisition */}
          <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-100">
                {t('userDetail.acquisition')}
              </h2>
              <span className="text-[10px] font-medium tracking-wider text-zinc-500 uppercase">
                {t('userDetail.firstTouch')}
              </span>
            </div>

            {detail.firstTouch ? (
              <dl className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-zinc-500">{t('userDetail.channel')}</dt>
                  <dd>
                    <SourceCell source={detail.firstTouch.sourceLabel} />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-zinc-500">{t('userDetail.referrer')}</dt>
                  <dd className="truncate text-zinc-300">
                    {detail.firstTouch.referrerDomain || '—'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="shrink-0 text-zinc-500">{t('userDetail.landingPage')}</dt>
                  <dd
                    className="truncate font-mono text-zinc-200"
                    title={detail.firstTouch.landingPage}
                  >
                    {detail.firstTouch.landingPage}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-zinc-500">{t('userDetail.firstSeen')}</dt>
                  <dd className="tabular-nums text-zinc-300">
                    {formatDateTimeLocal(detail.firstTouch.firstSeen)} ·{' '}
                    <span className="text-zinc-500">
                      {formatRelativeTime(detail.firstTouch.firstSeen)}
                    </span>
                  </dd>
                </div>
              </dl>
            ) : (
              <div className="py-4 text-center text-xs text-zinc-500">{t('common.noData')}</div>
            )}
          </section>

          {/* Location & Device */}
          <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
            <h2 className="mb-3 text-sm font-semibold text-zinc-100">
              {t('userDetail.locationDevice')}
            </h2>

            {(detail.locations ?? []).length > 0 && (
              <div className="mb-4 space-y-1.5">
                <div className="text-[11px] font-medium tracking-wider text-zinc-500 uppercase">
                  {t('userDetail.locationsCount', { count: detail.locations?.length ?? 0 })}
                </div>
                {(detail.locations ?? []).map((loc, idx) => {
                  const fullCountry = getCountryFullName(loc.country);
                  const label = [loc.city, fullCountry].filter(Boolean).join(', ') || t('common.unknown');
                  return (
                    <div
                      key={`${loc.country}-${loc.city}-${idx}`}
                      className="relative overflow-hidden rounded-md border border-pe-border/60 bg-pe-input px-2.5 py-1.5 text-xs"
                    >
                      <div
                        className="absolute inset-y-0 left-0 bg-pe-emerald/15"
                        style={{ width: `${Math.max(4, loc.pct)}%` }}
                        aria-hidden="true"
                      />
                      <div className="relative flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <CountryFlag country={loc.country} />
                          <span className="truncate text-zinc-200" title={label}>
                            {label}
                          </span>
                        </div>
                        <span className="shrink-0 tabular-nums text-zinc-300">{loc.pct}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <dl className="space-y-2.5 border-t border-pe-border pt-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500">{t('userDetail.device')}</dt>
                <dd className="inline-flex items-center gap-1.5 text-zinc-200">
                  <DeviceTypeIcon device={u.device} />
                  <span>{u.device || '—'}</span>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500">{t('userDetail.browser')}</dt>
                <dd className="inline-flex items-center gap-1.5 text-zinc-200">
                  <BrowserIcon browser={u.browser} />
                  <span>{u.browser || '—'}</span>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500">{t('userDetail.os')}</dt>
                <dd className="inline-flex items-center gap-1.5 text-zinc-200">
                  <OsIcon os={u.os} />
                  <span>{u.os || '—'}</span>
                </dd>
              </div>
            </dl>
          </section>
        </div>

        {/* Right 2 columns: Activity Heatmap + Top Pages + Events */}
        <div className="space-y-4 lg:col-span-2">
          {/* Activity Heatmap */}
          <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-pe-emerald" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-zinc-100">
                  {t('userDetail.activity')}
                </h2>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                <span>{t('userDetail.less')}</span>
                <span className="h-3 w-3 rounded-[3px] bg-pe-input" />
                <span className="h-3 w-3 rounded-[3px] bg-[#065f46]" />
                <span className="h-3 w-3 rounded-[3px] bg-[#059669]" />
                <span className="h-3 w-3 rounded-[3px] bg-pe-emerald" />
                <span>{t('userDetail.more')}</span>
              </div>
            </div>

            <div className="overflow-x-auto pb-1">
              <div className="inline-flex flex-col gap-1.5">
                {/* Month header */}
                <div className="flex items-center gap-1 pl-8 text-[11px] text-zinc-500">
                  {heatmap.weeks.map((wk, idx) => (
                    <div key={idx} className="w-3.5 shrink-0 text-left">
                      {wk.monthLabel ?? ''}
                    </div>
                  ))}
                </div>

                {/* 7 rows x 20 weeks */}
                <div className="flex gap-2">
                  <div className="flex w-6 shrink-0 flex-col justify-between py-0.5 text-[10px] text-zinc-500">
                    <span>Mon</span>
                    <span>Wed</span>
                    <span>Fri</span>
                    <span>Sun</span>
                  </div>
                  <div className="flex gap-1">
                    {heatmap.weeks.map((wk, wIdx) => (
                      <div key={wIdx} className="flex flex-col gap-1">
                        {wk.days.map((day) => (
                          <div
                            key={day.ymd}
                            title={
                              day.isFuture
                                ? day.ymd
                                : `${day.ymd}: ${day.sessions} sessions, ${day.pageviews} views`
                            }
                            className={`h-3.5 w-3.5 rounded-[3px] ${heatCellClass(
                              day.sessions,
                              heatmap.maxSessions,
                              day.isFuture,
                            )}`}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-pe-border pt-2.5 text-xs text-zinc-400">
              <span>{t('userDetail.activeDaysInRange', { count: heatmap.activeDaysCount })}</span>
              <span>{t('userDetail.longestStreak', { count: heatmap.longestStreak })}</span>
              <span>{t('userDetail.busiestDay', { day: heatmap.busiestDayName })}</span>
            </div>
          </section>

          {/* Top Pages + Events */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Top Pages */}
            <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-zinc-100">
                    {t('userDetail.topPages')}
                  </h2>
                </div>
                <Link
                  to={pagesPath}
                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-pe-emerald"
                >
                  <span>{t('userDetail.openInPages')}</span>
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>

              {(detail.topPages ?? []).length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-500">{t('common.noData')}</div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex justify-between px-1 text-[11px] text-zinc-500">
                    <span>{t('userDetail.col.pages')}</span>
                    <span>{t('userDetail.col.sessions')}</span>
                  </div>
                  {(detail.topPages ?? []).map((p) => {
                    const pct = Math.max(6, Math.round((p.sessions / maxPageSessions) * 100));
                    return (
                      <div
                        key={p.path}
                        className="relative overflow-hidden rounded-md bg-pe-input px-2.5 py-1.5 text-xs"
                      >
                        <div
                          className="absolute inset-y-0 left-0 bg-pe-emerald/15"
                          style={{ width: `${pct}%` }}
                          aria-hidden="true"
                        />
                        <div className="relative flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-zinc-200" title={p.path}>
                            {p.path}
                          </span>
                          <span className="shrink-0 font-medium tabular-nums text-zinc-200">
                            {formatNumber(p.sessions)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Events */}
            <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap className="h-3.5 w-3.5 text-pe-teal" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-zinc-100">
                    {t('userDetail.events')}
                  </h2>
                </div>
                <Link
                  to={eventsPath}
                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-pe-emerald"
                >
                  <span>{t('userDetail.openInEvents')}</span>
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>

              {(detail.eventsBreakdown ?? []).length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-500">{t('common.noData')}</div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex justify-between px-1 text-[11px] text-zinc-500">
                    <span>{t('userDetail.col.events')}</span>
                    <span>{t('userDetail.col.count')}</span>
                  </div>
                  {(detail.eventsBreakdown ?? []).map((ev) => (
                    <div
                      key={`${ev.type}-${ev.eventName}`}
                      className="flex items-center justify-between gap-2 rounded-md bg-pe-input px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-mono text-zinc-200">{ev.eventName}</span>
                        <span className="shrink-0 rounded bg-pe-teal/15 px-1.5 py-0.5 text-[10px] font-medium text-pe-teal">
                          {ev.type}
                        </span>
                      </div>
                      <span className="shrink-0 font-medium tabular-nums text-zinc-200">
                        {formatNumber(ev.count)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* Bottom Sessions list grouped by day */}
      <section className="space-y-3 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-zinc-100">
              {t('userDetail.sessionsTitle')}
            </h2>
            <span className="rounded-md border border-pe-border bg-pe-surface px-2 py-0.5 text-xs font-medium tabular-nums text-zinc-300">
              {formatNumber(totalSessions)}
            </span>
          </div>

          {totalSessions > 0 && (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span className="tabular-nums">
                {t('userDetail.showingRange', {
                  from: formatNumber((safeSessionPage - 1) * SESSIONS_PAGE_SIZE + 1),
                  to: formatNumber(Math.min(totalSessions, safeSessionPage * SESSIONS_PAGE_SIZE)),
                  total: formatNumber(totalSessions),
                })}
              </span>
              <div className="inline-flex items-center divide-x divide-pe-border rounded-md border border-pe-border bg-pe-surface">
                <button
                  type="button"
                  aria-label={t('common.previous')}
                  disabled={safeSessionPage <= 1}
                  onClick={() => setSessionPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 text-zinc-300 hover:bg-pe-hover disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-2.5 py-1 text-xs font-medium tabular-nums text-zinc-200">
                  {t('userDetail.pageLabel', { page: safeSessionPage })}
                </span>
                <button
                  type="button"
                  aria-label={t('common.next')}
                  disabled={safeSessionPage >= totalSessionPages}
                  onClick={() => setSessionPage((p) => Math.min(totalSessionPages, p + 1))}
                  className="p-1.5 text-zinc-300 hover:bg-pe-hover disabled:opacity-40"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {groupedSessions.length === 0 ? (
          <div className="rounded-xl border border-pe-border bg-pe-surface p-8 text-center text-xs text-zinc-500">
            {t('common.noData')}
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-pe-border bg-pe-surface">
            {groupedSessions.map((group) => (
              <div key={group.dateKey} className="border-b border-pe-border last:border-b-0">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pe-border bg-pe-header px-4 py-2 text-xs">
                  <span className="font-semibold text-zinc-200">{group.dateLabel}</span>
                  <span className="tabular-nums text-zinc-400">
                    {group.items.length === 1
                      ? t('userDetail.singleSessionSummary', {
                          duration: formatDuration(group.totalDuration),
                          views: formatNumber(group.totalViews),
                        })
                      : t('userDetail.daySessionsSummary', {
                          count: formatNumber(group.items.length),
                          duration: formatDuration(group.totalDuration),
                          views: formatNumber(group.totalViews),
                        })}
                  </span>
                </div>

                <div className="divide-y divide-pe-border/70">
                  {group.items.map(({ session, events }) => {
                    const expanded = expandedSessionId === session.id;
                    const timeStr = new Date(session.startedAt * 1000).toLocaleTimeString(locale, {
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: false,
                    });
                    return (
                      <div key={session.id}>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSessionId((prev) =>
                              prev === session.id ? null : session.id,
                            )
                          }
                          className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-left text-xs transition-colors hover:bg-pe-hover/70"
                        >
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                            <span className="w-12 shrink-0 font-medium tabular-nums text-zinc-200">
                              {timeStr}
                            </span>
                            <span className="w-16 shrink-0 tabular-nums text-zinc-400">
                              {formatDuration(session.durationSec)}
                            </span>

                            <div className="flex shrink-0 items-center gap-2">
                              <CountryFlag country={session.country} />
                              <BrowserIcon browser={session.browser} />
                              <OsIcon os={session.os} />
                              <DeviceTypeIcon device={session.device} />
                            </div>

                            <div className="shrink-0">
                              <SourceCell
                                source={session.referrerDomain || session.utmSource || session.channel}
                              />
                            </div>

                            <div className="flex min-w-0 items-center gap-1.5 font-mono text-zinc-200">
                              <span className="max-w-[200px] truncate" title={session.entryPath}>
                                {session.entryPath}
                              </span>
                              <span className="text-zinc-500">→</span>
                              <span className="max-w-[200px] truncate text-zinc-400" title={session.exitPath}>
                                {session.exitPath}
                              </span>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                            <span className="inline-flex items-center gap-1 rounded border border-pe-border bg-pe-input px-2 py-0.5 text-[11px] text-zinc-300">
                              <Eye className="h-3 w-3 text-zinc-400" aria-hidden="true" />
                              <span>{formatNumber(session.pageviews)}</span>
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded border border-pe-border bg-pe-input px-2 py-0.5 text-[11px] ${
                                session.eventsCount > 0 ? 'text-pe-teal' : 'text-zinc-400'
                              }`}
                            >
                              <Zap className="h-3 w-3" aria-hidden="true" />
                              <span>{formatNumber(session.eventsCount)}</span>
                            </span>
                            {expanded ? (
                              <ChevronDown className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                            )}
                          </div>
                        </button>

                        {expanded && (
                          <div className="border-t border-pe-border bg-pe-bg/40 px-6 py-3.5">
                            <TimelineList events={events} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
