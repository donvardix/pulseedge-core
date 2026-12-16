import { and, asc, desc, eq, exists, gte, inArray, lt, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import {
  getVisitorAlias,
  type BotCategoryKey,
  type BotsResponse,
  type DimensionRow,
  type EventPageCountItem,
  type EventPropertyKeySummary,
  type EventPropsResponse,
  type EventsResponse,
  type EventsSummaryStats,
  type EventSummaryItem,
  type KpiMetricKey,
  type KpiValue,
  type OverviewDimensionKey,
  type OverviewResponse,
  type PagesResponse,
  type PagesSummary,
  type SeriesPoint,
  type SessionDetailResponse,
  type SessionDurationFilter,
  type SessionEventsFilter,
  type SessionListItem,
  type SessionPageviewsFilter,
  type SessionSegmentFilter,
  type SessionSortKey,
  type SessionsResponse,
  type SessionsSummary,
  type TimelineEventItem,
  type UserActivityDay,
  type UserDetailResponse,
  type UserDetailSummary,
  type UserEventStat,
  type UserFirstTouch,
  type UserListItem,
  type UserLocationBreakdown,
  type UserPageStat,
  type UserSearchField,
  type UsersResponse,
  type UserSortKey,
  type UsersSummary,
  type UserTypeFilter,
} from '../../shared/analytics';
import type { BotReason, EventKind } from '../../shared/tracker';
import { chunkArray, IN_ARRAY_CHUNK_SIZE } from '../db/chunk';
import type { Database } from '../db/client';
import {
  botStatsDaily,
  events,
  sessions,
  statsDailyDimensions,
  statsDailyMetrics,
  statsHourly,
  visitors,
} from '../db/schema';
import type { ParsedAnalyticsQuery } from './range';

const ALL_DIM_KEYS: readonly OverviewDimensionKey[] = [
  'referrer',
  'channel',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'page',
  'entry',
  'exit',
  'hostname',
  'browser',
  'device',
  'os',
  'country',
  'city',
] as const;

interface BucketTotals {
  visitors: number;
  sessions: number;
  pageviews: number;
  bounces: number;
  durationSum: number;
}

function emptyTotals(): BucketTotals {
  return { visitors: 0, sessions: 0, pageviews: 0, bounces: 0, durationSum: 0 };
}

function round1(num: number): number {
  return Math.round(num * 10) / 10;
}

function round2(num: number): number {
  return Math.round(num * 100) / 100;
}

function calcDeltaPct(current: number, previous: number): number | null {
  if (previous <= 0) {
    return current > 0 ? 100 : null;
  }
  return round1(((current - previous) / previous) * 100);
}

function computeDerivedRates(t: BucketTotals) {
  const pagesPerSession = t.sessions > 0 ? round2(t.pageviews / t.sessions) : 0;
  const bounceRate = t.sessions > 0 ? round1((t.bounces / t.sessions) * 100) : 0;
  const avgDurationSec = t.sessions > 0 ? Math.round(t.durationSum / t.sessions) : 0;
  return { pagesPerSession, bounceRate, avgDurationSec };
}

function toUtcYmd(tsSec: number): string {
  return new Date(tsSec * 1000).toISOString().slice(0, 10);
}

function enumerateHourBuckets(fromSec: number, toSec: number): number[] {
  const start = Math.floor(fromSec / 3600) * 3600;
  const end = Math.floor(toSec / 3600) * 3600;
  const out: number[] = [];
  for (let ts = start; ts <= end && out.length < 200; ts += 3600) {
    out.push(ts);
  }
  return out;
}

function enumerateDayBuckets(fromYmd: string, toYmd: string): Array<{ ymd: string; ts: number }> {
  const startMs = Date.parse(`${fromYmd}T00:00:00Z`);
  const endMs = Date.parse(`${toYmd}T00:00:00Z`);
  const out: Array<{ ymd: string; ts: number }> = [];
  for (let ms = startMs; ms <= endMs && out.length < 400; ms += 86_400_000) {
    const ts = Math.floor(ms / 1000);
    out.push({ ymd: toUtcYmd(ts), ts });
  }
  return out;
}

function buildSessionFilterConditions(
  db: Database,
  siteId: string,
  fromSec: number,
  toSec: number,
  filters: ParsedAnalyticsQuery['filters'],
): SQL[] {
  const conditions: SQL[] = [
    eq(sessions.siteId, siteId),
    gte(sessions.startedAt, fromSec),
    lte(sessions.startedAt, toSec),
  ];

  if (filters.country) conditions.push(eq(sessions.country, filters.country));
  if (filters.city) conditions.push(eq(sessions.city, filters.city));
  if (filters.browser) conditions.push(eq(sessions.browser, filters.browser));
  if (filters.os) conditions.push(eq(sessions.os, filters.os));
  if (filters.device) conditions.push(eq(sessions.device, filters.device));
  if (filters.channel) conditions.push(eq(sessions.channel, filters.channel));
  if (filters.referrer) conditions.push(eq(sessions.referrerDomain, filters.referrer));
  if (filters.utm_source) conditions.push(eq(sessions.utmSource, filters.utm_source));
  if (filters.utm_medium) conditions.push(eq(sessions.utmMedium, filters.utm_medium));
  if (filters.utm_campaign) conditions.push(eq(sessions.utmCampaign, filters.utm_campaign));
  if (filters.hostname) conditions.push(eq(sessions.hostname, filters.hostname));
  if (filters.entry) conditions.push(eq(sessions.entryPath, filters.entry));
  if (filters.exit) conditions.push(eq(sessions.exitPath, filters.exit));

  if (filters.page) {
    const targetPage = filters.page;
    conditions.push(
      exists(
        db
          .select({ id: events.id })
          .from(events)
          .where(
            and(
              eq(events.sessionId, sessions.id),
              eq(events.type, 'pageview'),
              eq(events.path, targetPage),
            ),
          ),
      ),
    );
  }

  if (filters.event) {
    const targetEvent = filters.event;
    conditions.push(
      exists(
        db
          .select({ id: events.id })
          .from(events)
          .where(
            and(
              eq(events.sessionId, sessions.id),
              ne(events.type, 'pageview'),
              or(eq(events.eventName, targetEvent), eq(events.type, targetEvent)),
            ),
          ),
      ),
    );
  }

  return conditions;
}

function emptyDimensionMap(): Record<OverviewDimensionKey, DimensionRow[]> {
  return {
    referrer: [],
    channel: [],
    utm_source: [],
    utm_medium: [],
    utm_campaign: [],
    page: [],
    entry: [],
    exit: [],
    hostname: [],
    browser: [],
    device: [],
    os: [],
    country: [],
    city: [],
  };
}

function formatSeriesPoints(
  granularity: 'hour' | 'day',
  buckets: Array<{ label: string; ts: number; curr: BucketTotals; prev: BucketTotals }>,
): SeriesPoint[] {
  return buckets.map(({ label, ts, curr, prev }) => {
    const cRates = computeDerivedRates(curr);
    const pRates = computeDerivedRates(prev);
    return {
      ts,
      label: granularity === 'hour' ? new Date(ts * 1000).toISOString().slice(11, 16) : label,
      visitors: curr.visitors,
      prevVisitors: prev.visitors,
      sessions: curr.sessions,
      prevSessions: prev.sessions,
      pageviews: curr.pageviews,
      prevPageviews: prev.pageviews,
      pagesPerSession: cRates.pagesPerSession,
      prevPagesPerSession: pRates.pagesPerSession,
      bounceRate: cRates.bounceRate,
      prevBounceRate: pRates.bounceRate,
      avgDurationSec: cRates.avgDurationSec,
      prevAvgDurationSec: pRates.avgDurationSec,
    };
  });
}

function buildKpisFromTotals(
  curr: BucketTotals,
  prev: BucketTotals,
  series: SeriesPoint[],
): Record<KpiMetricKey, KpiValue> {
  const cRates = computeDerivedRates(curr);
  const pRates = computeDerivedRates(prev);
  return {
    visitors: {
      value: curr.visitors,
      previous: prev.visitors,
      deltaPct: calcDeltaPct(curr.visitors, prev.visitors),
      sparkline: series.map((s) => s.visitors),
    },
    sessions: {
      value: curr.sessions,
      previous: prev.sessions,
      deltaPct: calcDeltaPct(curr.sessions, prev.sessions),
      sparkline: series.map((s) => s.sessions),
    },
    pageviews: {
      value: curr.pageviews,
      previous: prev.pageviews,
      deltaPct: calcDeltaPct(curr.pageviews, prev.pageviews),
      sparkline: series.map((s) => s.pageviews),
    },
    pagesPerSession: {
      value: cRates.pagesPerSession,
      previous: pRates.pagesPerSession,
      deltaPct: calcDeltaPct(cRates.pagesPerSession, pRates.pagesPerSession),
      sparkline: series.map((s) => s.pagesPerSession),
    },
    bounceRate: {
      value: cRates.bounceRate,
      previous: pRates.bounceRate,
      deltaPct: calcDeltaPct(cRates.bounceRate, pRates.bounceRate),
      sparkline: series.map((s) => s.bounceRate),
    },
    avgDurationSec: {
      value: cRates.avgDurationSec,
      previous: pRates.avgDurationSec,
      deltaPct: calcDeltaPct(cRates.avgDurationSec, pRates.avgDurationSec),
      sparkline: series.map((s) => s.avgDurationSec),
    },
  };
}

async function aggregateRawDimensions(
  db: Database,
  siteId: string,
  sessionRows: Array<typeof sessions.$inferSelect>,
  fromSec: number,
  toSec: number,
  searchFilter?: string,
): Promise<Record<OverviewDimensionKey, DimensionRow[]>> {
  const acc = new Map<OverviewDimensionKey, Map<string, { visitors: Set<string>; sessions: number; pageviews: number; bounces: number }>>();
  for (const key of ALL_DIM_KEYS) {
    acc.set(key, new Map());
  }

  const addEntry = (
    dim: OverviewDimensionKey,
    rawKey: string,
    visitorId: string,
    opts: { session?: number; pageview?: number; bounce?: number },
  ) => {
    const key = rawKey.trim();
    if (!key) return;
    if (searchFilter && !key.toLowerCase().includes(searchFilter)) return;
    const map = acc.get(dim)!;
    let entry = map.get(key);
    if (!entry) {
      entry = { visitors: new Set(), sessions: 0, pageviews: 0, bounces: 0 };
      map.set(key, entry);
    }
    entry.visitors.add(visitorId);
    entry.sessions += opts.session ?? 0;
    entry.pageviews += opts.pageview ?? 0;
    entry.bounces += opts.bounce ?? 0;
  };

  const sessionIds = new Set<string>();
  for (const s of sessionRows) {
    sessionIds.add(s.id);
    const b = s.isBounce === 1 ? 1 : 0;
    addEntry('referrer', s.referrerDomain, s.visitorId, { session: 1, bounce: b });
    addEntry('channel', s.channel, s.visitorId, { session: 1, bounce: b });
    addEntry('utm_source', s.utmSource, s.visitorId, { session: 1, bounce: b });
    addEntry('utm_medium', s.utmMedium, s.visitorId, { session: 1, bounce: b });
    addEntry('utm_campaign', s.utmCampaign, s.visitorId, { session: 1, bounce: b });
    addEntry('entry', s.entryPath, s.visitorId, { session: 1, bounce: b });
    addEntry('exit', s.exitPath, s.visitorId, { session: 1, bounce: b });
    addEntry('hostname', s.hostname, s.visitorId, { session: 1, bounce: b });
    addEntry('browser', s.browser, s.visitorId, { session: 1, bounce: b });
    addEntry('device', s.device, s.visitorId, { session: 1, bounce: b });
    addEntry('os', s.os, s.visitorId, { session: 1, bounce: b });
    addEntry('country', s.country, s.visitorId, { session: 1, bounce: b });
    addEntry('city', s.city, s.visitorId, { session: 1, bounce: b });
  }

  if (sessionIds.size > 0) {
    const evRows = await db
      .select({
        sessionId: events.sessionId,
        visitorId: events.visitorId,
        type: events.type,
        path: events.path,
      })
      .from(events)
      .where(
        and(
          eq(events.siteId, siteId),
          gte(events.createdAt, fromSec),
          lte(events.createdAt, toSec),
          eq(events.type, 'pageview'),
        ),
      );

    const seenSessionPage = new Set<string>();
    for (const ev of evRows) {
      if (!sessionIds.has(ev.sessionId)) continue;
      const spKey = `${ev.sessionId}|${ev.path}`;
      const isNewSessionPage = !seenSessionPage.has(spKey);
      if (isNewSessionPage) {
        seenSessionPage.add(spKey);
      }
      addEntry('page', ev.path, ev.visitorId, {
        session: isNewSessionPage ? 1 : 0,
        pageview: 1,
      });
    }
  }

  const result = emptyDimensionMap();
  for (const dim of ALL_DIM_KEYS) {
    const rows: DimensionRow[] = [];
    for (const [key, item] of acc.get(dim)!) {
      rows.push({
        key,
        visitors: item.visitors.size,
        sessions: item.sessions,
        pageviews: item.pageviews,
        bounceRate: item.sessions > 0 ? round1((item.bounces / item.sessions) * 100) : 0,
      });
    }
    rows.sort((a, b) => b.visitors - a.visitors || b.pageviews - a.pageviews || b.sessions - a.sessions);
    result[dim] = rows.slice(0, 100);
  }
  return result;
}

async function queryRawSessionsAndSeries(
  db: Database,
  siteId: string,
  fromSec: number,
  toSec: number,
  prevFromSec: number,
  prevToSec: number,
  granularity: 'hour' | 'day',
  filters: ParsedAnalyticsQuery['filters'],
) {
  const [currRows, prevRows] = await Promise.all([
    db
      .select()
      .from(sessions)
      .where(and(...buildSessionFilterConditions(db, siteId, fromSec, toSec, filters))),
    db
      .select()
      .from(sessions)
      .where(and(...buildSessionFilterConditions(db, siteId, prevFromSec, prevToSec, filters))),
  ]);

  const bucketUnit = granularity === 'hour' ? 3600 : 86400;
  const currBucketVisitors = new Map<number, Set<string>>();
  const prevBucketVisitors = new Map<number, Set<string>>();
  const currBuckets = new Map<number, BucketTotals>();
  const prevBuckets = new Map<number, BucketTotals>();

  const currVisitorsAll = new Set<string>();
  const prevVisitorsAll = new Set<string>();
  const currTotals = emptyTotals();
  const prevTotals = emptyTotals();

  for (const s of currRows) {
    currVisitorsAll.add(s.visitorId);
    currTotals.sessions += 1;
    currTotals.pageviews += s.pageviews;
    currTotals.bounces += s.isBounce === 1 ? 1 : 0;
    currTotals.durationSum += s.durationSec;

    const bTs = Math.floor(s.startedAt / bucketUnit) * bucketUnit;
    const bt = currBuckets.get(bTs) ?? emptyTotals();
    bt.sessions += 1;
    bt.pageviews += s.pageviews;
    bt.bounces += s.isBounce === 1 ? 1 : 0;
    bt.durationSum += s.durationSec;
    currBuckets.set(bTs, bt);

    let vSet = currBucketVisitors.get(bTs);
    if (!vSet) {
      vSet = new Set();
      currBucketVisitors.set(bTs, vSet);
    }
    vSet.add(s.visitorId);
  }
  currTotals.visitors = currVisitorsAll.size;

  for (const s of prevRows) {
    prevVisitorsAll.add(s.visitorId);
    prevTotals.sessions += 1;
    prevTotals.pageviews += s.pageviews;
    prevTotals.bounces += s.isBounce === 1 ? 1 : 0;
    prevTotals.durationSum += s.durationSec;

    const bTs = Math.floor(s.startedAt / bucketUnit) * bucketUnit;
    const bt = prevBuckets.get(bTs) ?? emptyTotals();
    bt.sessions += 1;
    bt.pageviews += s.pageviews;
    bt.bounces += s.isBounce === 1 ? 1 : 0;
    bt.durationSum += s.durationSec;
    prevBuckets.set(bTs, bt);

    let vSet = prevBucketVisitors.get(bTs);
    if (!vSet) {
      vSet = new Set();
      prevBucketVisitors.set(bTs, vSet);
    }
    vSet.add(s.visitorId);
  }
  prevTotals.visitors = prevVisitorsAll.size;

  const currKeys =
    granularity === 'hour'
      ? enumerateHourBuckets(fromSec, toSec).map((ts) => ({ ts, label: toUtcYmd(ts) }))
      : enumerateDayBuckets(toUtcYmd(fromSec), toUtcYmd(toSec)).map((d) => ({ ts: d.ts, label: d.ymd }));
  const prevKeys =
    granularity === 'hour'
      ? enumerateHourBuckets(prevFromSec, prevToSec).map((ts) => ({ ts, label: toUtcYmd(ts) }))
      : enumerateDayBuckets(toUtcYmd(prevFromSec), toUtcYmd(prevToSec)).map((d) => ({ ts: d.ts, label: d.ymd }));

  const mergedBuckets = currKeys.map((item, idx) => {
    const c = currBuckets.get(item.ts) ?? emptyTotals();
    c.visitors = currBucketVisitors.get(item.ts)?.size ?? 0;

    const pKey = prevKeys[idx];
    const p = pKey ? (prevBuckets.get(pKey.ts) ?? emptyTotals()) : emptyTotals();
    if (pKey) {
      p.visitors = prevBucketVisitors.get(pKey.ts)?.size ?? 0;
    }

    return { label: item.label, ts: item.ts, curr: c, prev: p };
  });

  const series = formatSeriesPoints(granularity, mergedBuckets);
  const kpis = buildKpisFromTotals(currTotals, prevTotals, series);

  return { currRows, kpis, series };
}

export async function getOverviewStats(
  db: Database,
  siteId: string,
  query: ParsedAnalyticsQuery,
): Promise<OverviewResponse> {
  if (query.hasFilters || (query.hasExactTimeWindow && !query.exceedsRetention)) {
    const { currRows, kpis, series } = await queryRawSessionsAndSeries(
      db,
      siteId,
      query.fromSec,
      query.toSec,
      query.prevFromSec,
      query.prevToSec,
      query.granularity,
      query.filters,
    );
    const dimensions = await aggregateRawDimensions(db, siteId, currRows, query.fromSec, query.toSec);
    return {
      granularity: query.granularity,
      fromSec: query.fromSec,
      toSec: query.toSec,
      retentionNotice: query.retentionNotice,
      kpis,
      series,
      dimensions,
    };
  }

  if (query.granularity === 'hour') {
    const fromHour = Math.floor(query.fromSec / 3600) * 3600;
    const toHour = Math.floor(query.toSec / 3600) * 3600;
    const prevFromHour = Math.floor(query.prevFromSec / 3600) * 3600;
    const prevToHour = Math.floor(query.prevToSec / 3600) * 3600;

    const [currHourly, prevHourly, currSessions, prevVisitorsRows] = await Promise.all([
      db
        .select()
        .from(statsHourly)
        .where(
          and(
            eq(statsHourly.siteId, siteId),
            gte(statsHourly.hourTs, fromHour),
            lte(statsHourly.hourTs, toHour),
          ),
        ),
      db
        .select()
        .from(statsHourly)
        .where(
          and(
            eq(statsHourly.siteId, siteId),
            gte(statsHourly.hourTs, prevFromHour),
            lte(statsHourly.hourTs, prevToHour),
          ),
        ),
      db
        .select()
        .from(sessions)
        .where(
          and(
            eq(sessions.siteId, siteId),
            gte(sessions.startedAt, query.fromSec),
            lte(sessions.startedAt, query.toSec),
          ),
        ),
      query.period !== 'all_time' && !query.exceedsRetention
        ? db
            .select({ visitors: sql<number>`COUNT(DISTINCT ${sessions.visitorId})` })
            .from(sessions)
            .where(
              and(
                eq(sessions.siteId, siteId),
                gte(sessions.startedAt, query.prevFromSec),
                lte(sessions.startedAt, query.prevToSec),
              ),
            )
        : Promise.resolve(null),
    ]);

    const currMap = new Map<number, BucketTotals>();
    const prevMap = new Map<number, BucketTotals>();
    const currTotals = emptyTotals();
    const prevTotals = emptyTotals();

    for (const r of currHourly) {
      currTotals.visitors += r.visitors;
      currTotals.sessions += r.sessions;
      currTotals.pageviews += r.pageviews;
      currTotals.bounces += r.bounces;
      currTotals.durationSum += r.durationSum;
      currMap.set(r.hourTs, {
        visitors: r.visitors,
        sessions: r.sessions,
        pageviews: r.pageviews,
        bounces: r.bounces,
        durationSum: r.durationSum,
      });
    }
    if (currSessions.length > 0 || !query.exceedsRetention) {
      currTotals.visitors = new Set(currSessions.map((s) => s.visitorId)).size;
    }
    for (const r of prevHourly) {
      prevTotals.visitors += r.visitors;
      prevTotals.sessions += r.sessions;
      prevTotals.pageviews += r.pageviews;
      prevTotals.bounces += r.bounces;
      prevTotals.durationSum += r.durationSum;
      prevMap.set(r.hourTs, {
        visitors: r.visitors,
        sessions: r.sessions,
        pageviews: r.pageviews,
        bounces: r.bounces,
        durationSum: r.durationSum,
      });
    }
    if (prevVisitorsRows) {
      prevTotals.visitors = Number(prevVisitorsRows[0]?.visitors ?? 0);
    }

    const currHours = enumerateHourBuckets(query.fromSec, query.toSec);
    const prevHours = enumerateHourBuckets(query.prevFromSec, query.prevToSec);
    const buckets = currHours.map((ts, idx) => ({
      ts,
      label: toUtcYmd(ts),
      curr: currMap.get(ts) ?? emptyTotals(),
      prev: prevMap.get(prevHours[idx] ?? -1) ?? emptyTotals(),
    }));

    const series = formatSeriesPoints('hour', buckets);
    const kpis = buildKpisFromTotals(currTotals, prevTotals, series);
    const dimensions = await aggregateRawDimensions(
      db,
      siteId,
      currSessions,
      query.fromSec,
      query.toSec,
    );

    return {
      granularity: 'hour',
      fromSec: query.fromSec,
      toSec: query.toSec,
      retentionNotice: null,
      kpis,
      series,
      dimensions,
    };
  }

  // Day granularity unfiltered fast path: read stats_daily_metrics + stats_daily_dimensions
  const [currDaily, prevDaily, dimRows] = await Promise.all([
    db
      .select()
      .from(statsDailyMetrics)
      .where(
        and(
          eq(statsDailyMetrics.siteId, siteId),
          gte(statsDailyMetrics.dateYmd, query.fromYmd),
          lte(statsDailyMetrics.dateYmd, query.toYmd),
        ),
      ),
    query.period === 'all_time'
      ? Promise.resolve([])
      : db
          .select()
          .from(statsDailyMetrics)
          .where(
            and(
              eq(statsDailyMetrics.siteId, siteId),
              gte(statsDailyMetrics.dateYmd, query.prevFromYmd),
              lte(statsDailyMetrics.dateYmd, query.prevToYmd),
            ),
          ),
    db
      .select({
        dimType: statsDailyDimensions.dimType,
        dimKey: statsDailyDimensions.dimKey,
        sessionsCount: sql<number>`SUM(${statsDailyDimensions.sessionsCount})`,
        visitorsCount: sql<number>`SUM(${statsDailyDimensions.visitorsCount})`,
        pageviewsCount: sql<number>`SUM(${statsDailyDimensions.pageviewsCount})`,
        bouncesCount: sql<number>`SUM(${statsDailyDimensions.bouncesCount})`,
      })
      .from(statsDailyDimensions)
      .where(
        and(
          eq(statsDailyDimensions.siteId, siteId),
          gte(statsDailyDimensions.dateYmd, query.fromYmd),
          lte(statsDailyDimensions.dateYmd, query.toYmd),
        ),
      )
      .groupBy(statsDailyDimensions.dimType, statsDailyDimensions.dimKey),
  ]);

  const currMap = new Map<string, BucketTotals>();
  const prevMap = new Map<string, BucketTotals>();
  const currTotals = emptyTotals();
  const prevTotals = emptyTotals();

  for (const r of currDaily) {
    currTotals.visitors += r.visitors;
    currTotals.sessions += r.sessions;
    currTotals.pageviews += r.pageviews;
    currTotals.bounces += r.bounces;
    currTotals.durationSum += r.durationSum;
    currMap.set(r.dateYmd, {
      visitors: r.visitors,
      sessions: r.sessions,
      pageviews: r.pageviews,
      bounces: r.bounces,
      durationSum: r.durationSum,
    });
  }
  for (const r of prevDaily) {
    prevTotals.visitors += r.visitors;
    prevTotals.sessions += r.sessions;
    prevTotals.pageviews += r.pageviews;
    prevTotals.bounces += r.bounces;
    prevTotals.durationSum += r.durationSum;
    prevMap.set(r.dateYmd, {
      visitors: r.visitors,
      sessions: r.sessions,
      pageviews: r.pageviews,
      bounces: r.bounces,
      durationSum: r.durationSum,
    });
  }

  let chartFromYmd = query.fromYmd;
  if (query.period === 'all_time') {
    const fallbackStart = toUtcYmd(Math.max(0, query.toSec - 29 * 86400));
    const minExisting = currDaily.reduce<string | null>(
      (acc, r) => (acc === null || r.dateYmd < acc ? r.dateYmd : acc),
      null,
    );
    const maxChartStart = toUtcYmd(Math.max(0, query.toSec - 364 * 86400));
    chartFromYmd = minExisting
      ? minExisting > maxChartStart
        ? minExisting
        : maxChartStart
      : fallbackStart;
  }

  const currDays = enumerateDayBuckets(chartFromYmd, query.toYmd);
  const prevDays =
    query.period === 'all_time'
      ? []
      : enumerateDayBuckets(query.prevFromYmd, query.prevToYmd);
  const buckets = currDays.map((d, idx) => ({
    ts: d.ts,
    label: d.ymd,
    curr: currMap.get(d.ymd) ?? emptyTotals(),
    prev: prevMap.get(prevDays[idx]?.ymd ?? '') ?? emptyTotals(),
  }));

  const series = formatSeriesPoints('day', buckets);
  const kpis = buildKpisFromTotals(currTotals, prevTotals, series);
  const dimensions = emptyDimensionMap();

  for (const r of dimRows) {
    const dimType = r.dimType as OverviewDimensionKey;
    if (!(dimType in dimensions)) continue;
    const sessionsCount = Number(r.sessionsCount ?? 0);
    const visitorsCount = Number(r.visitorsCount ?? 0);
    const pageviewsCount = Number(r.pageviewsCount ?? 0);
    const bouncesCount = Number(r.bouncesCount ?? 0);
    dimensions[dimType].push({
      key: r.dimKey,
      visitors: visitorsCount,
      sessions: sessionsCount,
      pageviews: pageviewsCount,
      bounceRate: sessionsCount > 0 ? round1((bouncesCount / sessionsCount) * 100) : 0,
    });
  }

  for (const dim of ALL_DIM_KEYS) {
    dimensions[dim].sort(
      (a, b) => b.visitors - a.visitors || b.pageviews - a.pageviews || b.sessions - a.sessions,
    );
    dimensions[dim] = dimensions[dim].slice(0, 100);
  }

  return {
    granularity: 'day',
    fromSec: query.fromSec,
    toSec: query.toSec,
    retentionNotice: null,
    kpis,
    series,
    dimensions,
  };
}

interface PageAggTotals {
  sessions: number;
  pageviews: number;
  bounces: number;
}

function buildPagesSummary(
  curr: PageAggTotals,
  prev: PageAggTotals | null,
  pages: DimensionRow[],
  entries: DimensionRow[],
  exits: DimensionRow[],
): PagesSummary {
  const deltaOrNull = (c: number, p: number) => (prev ? calcDeltaPct(c, p) : null);
  const currVps = curr.sessions > 0 ? round2(curr.pageviews / curr.sessions) : 0;
  const prevVps = prev && prev.sessions > 0 ? round2(prev.pageviews / prev.sessions) : 0;
  const currBounce = curr.sessions > 0 ? round1((curr.bounces / curr.sessions) * 100) : 0;
  const prevBounce = prev && prev.sessions > 0 ? round1((prev.bounces / prev.sessions) * 100) : 0;

  const pickTop = (list: DimensionRow[]) => {
    if (list.length === 0) return null;
    const top = list.reduce((best, r) => (r.sessions > best.sessions ? r : best), list[0]);
    return { key: top.key, sessions: top.sessions, bounceRate: top.bounceRate };
  };

  return {
    pageviews: {
      value: curr.pageviews,
      previous: prev?.pageviews ?? 0,
      deltaPct: deltaOrNull(curr.pageviews, prev?.pageviews ?? 0),
    },
    sessions: {
      value: curr.sessions,
      previous: prev?.sessions ?? 0,
      deltaPct: deltaOrNull(curr.sessions, prev?.sessions ?? 0),
    },
    viewsPerSession: {
      value: currVps,
      previous: prevVps,
      deltaPct: deltaOrNull(currVps, prevVps),
    },
    bounceRate: {
      value: currBounce,
      previous: prevBounce,
      deltaPct: deltaOrNull(currBounce, prevBounce),
    },
    uniquePages: pages.length,
    topEntry: pickTop(entries),
    topExit: pickTop(exits),
  };
}

export async function getPagesStats(
  db: Database,
  siteId: string,
  query: ParsedAnalyticsQuery,
  search: string,
): Promise<PagesResponse> {
  const cleanSearch = search.trim().toLowerCase();
  const hasPrevPeriod = query.period !== 'all_time' && query.prevToSec > 0;

  if (query.hasFilters || query.granularity === 'hour') {
    const [rows, prevAgg] = await Promise.all([
      db
        .select()
        .from(sessions)
        .where(and(...buildSessionFilterConditions(db, siteId, query.fromSec, query.toSec, query.filters))),
      hasPrevPeriod
        ? db
            .select({
              sessions: sql<number>`COUNT(*)`,
              pageviews: sql<number>`COALESCE(SUM(${sessions.pageviews}), 0)`,
              bounces: sql<number>`COALESCE(SUM(CASE WHEN ${sessions.isBounce} = 1 THEN 1 ELSE 0 END), 0)`,
            })
            .from(sessions)
            .where(
              and(...buildSessionFilterConditions(db, siteId, query.prevFromSec, query.prevToSec, query.filters)),
            )
        : Promise.resolve(null),
    ]);

    const dims = await aggregateRawDimensions(
      db,
      siteId,
      rows,
      query.fromSec,
      query.toSec,
      cleanSearch || undefined,
    );

    const currTotals: PageAggTotals = { sessions: rows.length, pageviews: 0, bounces: 0 };
    for (const s of rows) {
      currTotals.pageviews += s.pageviews;
      currTotals.bounces += s.isBounce === 1 ? 1 : 0;
    }
    const prevTotals: PageAggTotals | null = prevAgg
      ? {
          sessions: Number(prevAgg[0]?.sessions ?? 0),
          pageviews: Number(prevAgg[0]?.pageviews ?? 0),
          bounces: Number(prevAgg[0]?.bounces ?? 0),
        }
      : null;

    const entries = [...dims.entry].sort((a, b) => b.sessions - a.sessions || b.visitors - a.visitors);
    const exits = [...dims.exit].sort((a, b) => b.sessions - a.sessions || b.visitors - a.visitors);
    const hostnames = [...dims.hostname].sort(
      (a, b) => b.sessions - a.sessions || b.visitors - a.visitors,
    );

    return {
      fromSec: query.fromSec,
      toSec: query.toSec,
      retentionNotice: query.hasFilters ? query.retentionNotice : null,
      summary: buildPagesSummary(currTotals, prevTotals, dims.page, entries, exits),
      pages: dims.page,
      entries,
      exits,
      hostnames,
    };
  }

  const [dimRows, currMetricRows, prevMetricRows] = await Promise.all([
    db
      .select({
        dimType: statsDailyDimensions.dimType,
        dimKey: statsDailyDimensions.dimKey,
        sessionsCount: sql<number>`SUM(${statsDailyDimensions.sessionsCount})`,
        visitorsCount: sql<number>`SUM(${statsDailyDimensions.visitorsCount})`,
        pageviewsCount: sql<number>`SUM(${statsDailyDimensions.pageviewsCount})`,
        bouncesCount: sql<number>`SUM(${statsDailyDimensions.bouncesCount})`,
      })
      .from(statsDailyDimensions)
      .where(
        and(
          eq(statsDailyDimensions.siteId, siteId),
          gte(statsDailyDimensions.dateYmd, query.fromYmd),
          lte(statsDailyDimensions.dateYmd, query.toYmd),
          inArray(statsDailyDimensions.dimType, ['page', 'entry', 'exit', 'hostname']),
        ),
      )
      .groupBy(statsDailyDimensions.dimType, statsDailyDimensions.dimKey),
    db
      .select({
        sessions: sql<number>`COALESCE(SUM(${statsDailyMetrics.sessions}), 0)`,
        pageviews: sql<number>`COALESCE(SUM(${statsDailyMetrics.pageviews}), 0)`,
        bounces: sql<number>`COALESCE(SUM(${statsDailyMetrics.bounces}), 0)`,
      })
      .from(statsDailyMetrics)
      .where(
        and(
          eq(statsDailyMetrics.siteId, siteId),
          gte(statsDailyMetrics.dateYmd, query.fromYmd),
          lte(statsDailyMetrics.dateYmd, query.toYmd),
        ),
      ),
    hasPrevPeriod
      ? db
          .select({
            sessions: sql<number>`COALESCE(SUM(${statsDailyMetrics.sessions}), 0)`,
            pageviews: sql<number>`COALESCE(SUM(${statsDailyMetrics.pageviews}), 0)`,
            bounces: sql<number>`COALESCE(SUM(${statsDailyMetrics.bounces}), 0)`,
          })
          .from(statsDailyMetrics)
          .where(
            and(
              eq(statsDailyMetrics.siteId, siteId),
              gte(statsDailyMetrics.dateYmd, query.prevFromYmd),
              lte(statsDailyMetrics.dateYmd, query.prevToYmd),
            ),
          )
      : Promise.resolve(null),
  ]);

  const buckets: Record<'page' | 'entry' | 'exit' | 'hostname', DimensionRow[]> = {
    page: [],
    entry: [],
    exit: [],
    hostname: [],
  };

  for (const r of dimRows) {
    if (cleanSearch && !r.dimKey.toLowerCase().includes(cleanSearch)) continue;
    const type = r.dimType as keyof typeof buckets;
    if (!(type in buckets)) continue;
    const sCount = Number(r.sessionsCount ?? 0);
    const bCount = Number(r.bouncesCount ?? 0);
    buckets[type].push({
      key: r.dimKey,
      visitors: Number(r.visitorsCount ?? 0),
      sessions: sCount,
      pageviews: Number(r.pageviewsCount ?? 0),
      bounceRate: sCount > 0 ? round1((bCount / sCount) * 100) : 0,
    });
  }

  buckets.page.sort(
    (a, b) => b.pageviews - a.pageviews || b.visitors - a.visitors || b.sessions - a.sessions,
  );
  buckets.page = buckets.page.slice(0, 150);

  for (const key of ['entry', 'exit', 'hostname'] as const) {
    buckets[key].sort((a, b) => b.sessions - a.sessions || b.visitors - a.visitors);
    buckets[key] = buckets[key].slice(0, 150);
  }

  const currTotals: PageAggTotals = {
    sessions: Number(currMetricRows[0]?.sessions ?? 0),
    pageviews: Number(currMetricRows[0]?.pageviews ?? 0),
    bounces: Number(currMetricRows[0]?.bounces ?? 0),
  };
  const prevTotals: PageAggTotals | null = prevMetricRows
    ? {
        sessions: Number(prevMetricRows[0]?.sessions ?? 0),
        pageviews: Number(prevMetricRows[0]?.pageviews ?? 0),
        bounces: Number(prevMetricRows[0]?.bounces ?? 0),
      }
    : null;

  return {
    fromSec: query.fromSec,
    toSec: query.toSec,
    retentionNotice: null,
    summary: buildPagesSummary(currTotals, prevTotals, buckets.page, buckets.entry, buckets.exit),
    pages: buckets.page,
    entries: buckets.entry,
    exits: buckets.exit,
    hostnames: buckets.hostname,
  };
}

const BOT_CATEGORY_BY_LABEL: Record<string, BotCategoryKey> = {
  Googlebot: 'search_crawler',
  Bingbot: 'search_crawler',
  YandexBot: 'search_crawler',
  Applebot: 'search_crawler',
  Baiduspider: 'search_crawler',
  DuckDuckBot: 'search_crawler',
  GPTBot: 'ai_scraper',
  'OAI-SearchBot': 'ai_scraper',
  'ChatGPT-User': 'ai_scraper',
  ClaudeBot: 'ai_scraper',
  PerplexityBot: 'ai_scraper',
  Bytespider: 'ai_scraper',
  CCBot: 'ai_scraper',
  MetaBot: 'ai_scraper',
  AhrefsBot: 'seo_social',
  SemrushBot: 'seo_social',
  MJ12bot: 'seo_social',
  DotBot: 'seo_social',
  Twitterbot: 'seo_social',
  LinkedInBot: 'seo_social',
  TelegramBot: 'seo_social',
  Slackbot: 'seo_social',
  Discordbot: 'seo_social',
  HeadlessChrome: 'headless_automation',
  Playwright: 'headless_automation',
  Puppeteer: 'headless_automation',
  Selenium: 'headless_automation',
  PhantomJS: 'headless_automation',
  curl: 'http_client',
  wget: 'http_client',
  'Python-HTTP': 'http_client',
  'Go-http-client': 'http_client',
  axios: 'http_client',
  'Node-fetch': 'http_client',
  Scrapy: 'http_client',
  GenericBot: 'generic_bot',
};

function calcSharePct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

export async function getBotsStats(
  db: Database,
  siteId: string,
  query: ParsedAnalyticsQuery,
): Promise<BotsResponse> {
  const [rows, humanRows] = await Promise.all([
    db
      .select()
      .from(botStatsDaily)
      .where(
        and(
          eq(botStatsDaily.siteId, siteId),
          gte(botStatsDaily.dateYmd, query.fromYmd),
          lte(botStatsDaily.dateYmd, query.toYmd),
        ),
      ),
    db
      .select({
        pageviews: sql<number>`COALESCE(SUM(${statsDailyMetrics.pageviews}), 0)`,
      })
      .from(statsDailyMetrics)
      .where(
        and(
          eq(statsDailyMetrics.siteId, siteId),
          gte(statsDailyMetrics.dateYmd, query.fromYmd),
          lte(statsDailyMetrics.dateYmd, query.toYmd),
        ),
      ),
  ]);

  const humanPageviews = Number(humanRows[0]?.pageviews ?? 0);
  const dayMap = new Map<string, number>();
  const reasonMap = new Map<BotReason, number>();
  const categoryMap = new Map<BotCategoryKey, number>();
  const namedBotsMap = new Map<string, { label: string; category: BotCategoryKey; hits: number }>();

  let totalBlocked = 0;
  let unidentifiedHits = 0;

  for (const r of rows) {
    const reason = r.reason as BotReason;
    if (r.kind === 'summary') {
      totalBlocked += r.hitsCount;
      dayMap.set(r.dateYmd, (dayMap.get(r.dateYmd) ?? 0) + r.hitsCount);
      reasonMap.set(reason, (reasonMap.get(reason) ?? 0) + r.hitsCount);
    } else if (r.kind === 'ua') {
      const category = BOT_CATEGORY_BY_LABEL[r.label] ?? 'unidentified';
      categoryMap.set(category, (categoryMap.get(category) ?? 0) + r.hitsCount);
      if (category === 'unidentified') {
        unidentifiedHits += r.hitsCount;
      } else {
        const existing = namedBotsMap.get(r.label) ?? { label: r.label, category, hits: 0 };
        existing.hits += r.hitsCount;
        namedBotsMap.set(r.label, existing);
      }
    }
  }

  const series = enumerateDayBuckets(query.fromYmd, query.toYmd).map((d) => ({
    dateYmd: d.ymd,
    hits: dayMap.get(d.ymd) ?? 0,
  }));

  const byReason = Array.from(reasonMap.entries())
    .map(([reason, hits]) => ({
      reason,
      hits,
      sharePct: calcSharePct(hits, totalBlocked),
    }))
    .sort((a, b) => b.hits - a.hits);

  const byCategory = Array.from(categoryMap.entries())
    .map(([category, hits]) => ({
      category,
      hits,
      sharePct: calcSharePct(hits, totalBlocked),
    }))
    .sort((a, b) => b.hits - a.hits);

  const topBotsList: BotsResponse['topBots'] = Array.from(namedBotsMap.values()).map((item) => ({
    ...item,
    sharePct: calcSharePct(item.hits, totalBlocked),
  }));
  if (unidentifiedHits > 0) {
    topBotsList.push({
      label: 'Unidentified',
      category: 'unidentified',
      hits: unidentifiedHits,
      sharePct: calcSharePct(unidentifiedHits, totalBlocked),
      isUnidentified: true,
    });
  }
  const topBots = topBotsList.sort((a, b) => b.hits - a.hits).slice(0, 8);

  return {
    totalBlocked,
    humanPageviews,
    series,
    byReason,
    byCategory,
    topBots,
  };
}

interface VisitorProfileFields {
  externalId?: string | null;
  name?: string | null;
  email?: string | null;
}

function toSessionListItem(
  r: typeof sessions.$inferSelect,
  profile?: VisitorProfileFields | null,
  onlineCutoffSec = Math.floor(Date.now() / 1000) - 120,
): SessionListItem {
  const externalId = profile?.externalId ?? null;
  return {
    id: r.id,
    visitorId: r.visitorId,
    visitorAlias: getVisitorAlias(r.visitorId),
    externalId,
    name: profile?.name ?? null,
    email: profile?.email ?? null,
    isIdentified: Boolean(externalId),
    isOnline: r.endedAt >= onlineCutoffSec,
    startedAt: r.startedAt,
    endedAt: r.endedAt,
    durationSec: r.durationSec,
    entryPath: r.entryPath,
    exitPath: r.exitPath,
    hostname: r.hostname,
    pageviews: r.pageviews,
    eventsCount: r.eventsCount,
    isBounce: r.isBounce === 1,
    referrerDomain: r.referrerDomain,
    channel: r.channel,
    utmSource: r.utmSource,
    utmMedium: r.utmMedium,
    utmCampaign: r.utmCampaign,
    country: r.country,
    city: r.city,
    browser: r.browser,
    os: r.os,
    device: r.device,
  };
}

function parseEventRow(r: typeof events.$inferSelect): TimelineEventItem {
  let props: Record<string, string | number | boolean> | null = null;
  if (r.propsJson) {
    try {
      props = JSON.parse(r.propsJson) as Record<string, string | number | boolean>;
    } catch {
      props = null;
    }
  }
  return {
    id: r.id,
    type: r.type as EventKind,
    eventName: r.eventName,
    path: r.path,
    props,
    createdAt: r.createdAt,
  };
}

function buildSessionQuickFilterConditions(opts: {
  pageviews?: SessionPageviewsFilter;
  events?: SessionEventsFilter;
  duration?: SessionDurationFilter;
}): SQL[] {
  const extra: SQL[] = [];
  if (opts.pageviews === '1') extra.push(eq(sessions.pageviews, 1));
  else if (opts.pageviews === '2+') extra.push(gte(sessions.pageviews, 2));
  else if (opts.pageviews === '5+') extra.push(gte(sessions.pageviews, 5));

  if (opts.events === '0') extra.push(eq(sessions.eventsCount, 0));
  else if (opts.events === '1+') extra.push(gte(sessions.eventsCount, 1));
  else if (opts.events === '5+') extra.push(gte(sessions.eventsCount, 5));

  if (opts.duration === 'lt_10s') extra.push(lt(sessions.durationSec, 10));
  else if (opts.duration === '10s_1m') {
    extra.push(gte(sessions.durationSec, 10), lt(sessions.durationSec, 60));
  } else if (opts.duration === '1m_5m') {
    extra.push(gte(sessions.durationSec, 60), lt(sessions.durationSec, 300));
  } else if (opts.duration === 'gt_5m') {
    extra.push(gte(sessions.durationSec, 300));
  }

  return extra;
}

const IDENTIFIED_VISITOR_SQL = sql`(${visitors.externalId} IS NOT NULL AND ${visitors.externalId} != '')`;

async function querySessionAggregate(db: Database, conditions: SQL[]) {
  const [row] = await db
    .select({
      total: sql<number>`COUNT(*)`,
      durationSum: sql<number>`COALESCE(SUM(${sessions.durationSec}), 0)`,
      pageviewsSum: sql<number>`COALESCE(SUM(${sessions.pageviews}), 0)`,
      bounces: sql<number>`COALESCE(SUM(CASE WHEN ${sessions.isBounce} = 1 THEN 1 ELSE 0 END), 0)`,
      engaged: sql<number>`COALESCE(SUM(CASE WHEN ${sessions.isBounce} = 0 THEN 1 ELSE 0 END), 0)`,
      withEvents: sql<number>`COALESCE(SUM(CASE WHEN ${sessions.eventsCount} > 0 THEN 1 ELSE 0 END), 0)`,
      identified: sql<number>`COALESCE(SUM(CASE WHEN ${IDENTIFIED_VISITOR_SQL} THEN 1 ELSE 0 END), 0)`,
    })
    .from(sessions)
    .leftJoin(
      visitors,
      and(eq(visitors.siteId, sessions.siteId), eq(visitors.visitorId, sessions.visitorId)),
    )
    .where(and(...conditions));

  const total = Number(row?.total ?? 0);
  const durationSum = Number(row?.durationSum ?? 0);
  const pageviewsSum = Number(row?.pageviewsSum ?? 0);
  const bounces = Number(row?.bounces ?? 0);
  const engaged = Number(row?.engaged ?? 0);
  const withEvents = Number(row?.withEvents ?? 0);
  const identified = Number(row?.identified ?? 0);

  return {
    total,
    avgDurationSec: total > 0 ? Math.round(durationSum / total) : 0,
    pagesPerSession: total > 0 ? round2(pageviewsSum / total) : 0,
    bounceRate: total > 0 ? round1((bounces / total) * 100) : 0,
    bounces,
    engaged,
    withEvents,
    identified,
  };
}

export async function getSessionsList(
  db: Database,
  siteId: string,
  query: ParsedAnalyticsQuery,
  opts: {
    search: string;
    segment?: SessionSegmentFilter;
    pageviews?: SessionPageviewsFilter;
    events?: SessionEventsFilter;
    duration?: SessionDurationFilter;
    sortBy?: SessionSortKey;
    sortDir?: 'asc' | 'desc';
    page: number;
    pageSize: number;
  },
): Promise<SessionsResponse> {
  const quickFilters = buildSessionQuickFilterConditions(opts);
  const baseConditions = [
    ...buildSessionFilterConditions(db, siteId, query.fromSec, query.toSec, query.filters),
    ...quickFilters,
  ];

  const hasPrevPeriod = query.period !== 'all_time' && query.prevToSec > 0;
  const prevConditions = hasPrevPeriod
    ? [
        ...buildSessionFilterConditions(
          db,
          siteId,
          query.prevFromSec,
          query.prevToSec,
          query.filters,
        ),
        ...quickFilters,
      ]
    : null;

  const listConditions: SQL[] = [...baseConditions];
  if (opts.segment === 'identified') {
    listConditions.push(IDENTIFIED_VISITOR_SQL);
  } else if (opts.segment === 'with_events') {
    listConditions.push(gte(sessions.eventsCount, 1));
  } else if (opts.segment === 'engaged') {
    listConditions.push(eq(sessions.isBounce, 0));
  } else if (opts.segment === 'bounced') {
    listConditions.push(eq(sessions.isBounce, 1));
  }

  const cleanSearch = opts.search.trim();
  if (cleanSearch) {
    const pattern = `%${cleanSearch}%`;
    listConditions.push(
      or(
        sql`${sessions.entryPath} LIKE ${pattern}`,
        sql`${sessions.exitPath} LIKE ${pattern}`,
        sql`${sessions.referrerDomain} LIKE ${pattern}`,
        sql`${sessions.visitorId} LIKE ${pattern}`,
        sql`${sessions.utmSource} LIKE ${pattern}`,
        sql`${sessions.country} LIKE ${pattern}`,
        sql`${sessions.city} LIKE ${pattern}`,
        sql`COALESCE(${visitors.externalId}, '') LIKE ${pattern}`,
        sql`COALESCE(${visitors.name}, '') LIKE ${pattern}`,
        sql`COALESCE(${visitors.email}, '') LIKE ${pattern}`,
      )!,
    );
  }

  const whereClause = and(...listConditions);
  const offset = (opts.page - 1) * opts.pageSize;

  const sortCol =
    opts.sortBy === 'pageviews'
      ? sessions.pageviews
      : opts.sortBy === 'eventsCount'
        ? sessions.eventsCount
        : opts.sortBy === 'durationSec'
          ? sessions.durationSec
          : sessions.startedAt;
  const orderExpr = opts.sortDir === 'asc' ? asc(sortCol) : desc(sortCol);

  const [currAgg, prevAgg, countRows, rows] = await Promise.all([
    querySessionAggregate(db, baseConditions),
    prevConditions ? querySessionAggregate(db, prevConditions) : Promise.resolve(null),
    db
      .select({ cnt: sql<number>`COUNT(*)` })
      .from(sessions)
      .leftJoin(
        visitors,
        and(eq(visitors.siteId, sessions.siteId), eq(visitors.visitorId, sessions.visitorId)),
      )
      .where(whereClause),
    db
      .select({
        session: sessions,
        externalId: visitors.externalId,
        name: visitors.name,
        email: visitors.email,
      })
      .from(sessions)
      .leftJoin(
        visitors,
        and(eq(visitors.siteId, sessions.siteId), eq(visitors.visitorId, sessions.visitorId)),
      )
      .where(whereClause)
      .orderBy(orderExpr, desc(sessions.startedAt))
      .limit(opts.pageSize)
      .offset(offset),
  ]);

  const deltaOrNull = (curr: number, prev: number) =>
    prevAgg ? calcDeltaPct(curr, prev) : null;

  const summary: SessionsSummary = {
    sessions: {
      value: currAgg.total,
      previous: prevAgg?.total ?? 0,
      deltaPct: deltaOrNull(currAgg.total, prevAgg?.total ?? 0),
    },
    avgDurationSec: {
      value: currAgg.avgDurationSec,
      previous: prevAgg?.avgDurationSec ?? 0,
      deltaPct: deltaOrNull(currAgg.avgDurationSec, prevAgg?.avgDurationSec ?? 0),
    },
    pagesPerSession: {
      value: currAgg.pagesPerSession,
      previous: prevAgg?.pagesPerSession ?? 0,
      deltaPct: deltaOrNull(currAgg.pagesPerSession, prevAgg?.pagesPerSession ?? 0),
    },
    bounceRate: {
      value: currAgg.bounceRate,
      previous: prevAgg?.bounceRate ?? 0,
      deltaPct: deltaOrNull(currAgg.bounceRate, prevAgg?.bounceRate ?? 0),
    },
    withEvents: {
      value: currAgg.withEvents,
      previous: prevAgg?.withEvents ?? 0,
      deltaPct: deltaOrNull(currAgg.withEvents, prevAgg?.withEvents ?? 0),
    },
    identified: {
      value: currAgg.identified,
      previous: prevAgg?.identified ?? 0,
      deltaPct: deltaOrNull(currAgg.identified, prevAgg?.identified ?? 0),
    },
    counts: {
      all: currAgg.total,
      identified: currAgg.identified,
      withEvents: currAgg.withEvents,
      engaged: currAgg.engaged,
      bounced: currAgg.bounces,
    },
  };

  const onlineCutoffSec = Math.floor(Date.now() / 1000) - 120;

  return {
    total: Number(countRows[0]?.cnt ?? 0),
    page: opts.page,
    pageSize: opts.pageSize,
    retentionNotice: query.retentionNotice,
    summary,
    sessions: rows.map((r) =>
      toSessionListItem(
        r.session,
        { externalId: r.externalId, name: r.name, email: r.email },
        onlineCutoffSec,
      ),
    ),
  };
}

export async function getSessionTimeline(
  db: Database,
  siteId: string,
  sessionId: string,
): Promise<SessionDetailResponse | null> {
  const [row] = await db
    .select({
      session: sessions,
      externalId: visitors.externalId,
      name: visitors.name,
      email: visitors.email,
    })
    .from(sessions)
    .leftJoin(
      visitors,
      and(eq(visitors.siteId, sessions.siteId), eq(visitors.visitorId, sessions.visitorId)),
    )
    .where(and(eq(sessions.siteId, siteId), eq(sessions.id, sessionId)))
    .limit(1);

  if (!row) {
    return null;
  }

  const evRows = await db
    .select()
    .from(events)
    .where(and(eq(events.siteId, siteId), eq(events.sessionId, sessionId)))
    .orderBy(asc(events.createdAt), asc(events.id));

  return {
    session: toSessionListItem(row.session, {
      externalId: row.externalId,
      name: row.name,
      email: row.email,
    }),
    events: evRows.map(parseEventRow),
  };
}

function resolveSessionSource(s: typeof sessions.$inferSelect): string {
  return s.referrerDomain || s.utmSource || s.channel || 'Direct';
}

function parseVisitorTraits(
  raw: string | null | undefined,
): Record<string, string | number | boolean | null> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, string | number | boolean | null>)
      : null;
  } catch {
    return null;
  }
}

export async function getUsersList(
  db: Database,
  siteId: string,
  query: ParsedAnalyticsQuery,
  opts: {
    search: string;
    searchField?: UserSearchField;
    userType?: UserTypeFilter;
    sortBy?: UserSortKey;
    sortDir?: 'asc' | 'desc';
    page: number;
    pageSize: number;
  },
): Promise<UsersResponse> {
  const conditions = buildSessionFilterConditions(
    db,
    siteId,
    query.fromSec,
    query.toSec,
    query.filters,
  );
  const nowSec = Math.floor(Date.now() / 1000);
  const active5mCutoff = nowSec - 300;
  const hasPrevPeriod = query.period !== 'all_time' && query.prevToSec > 0;
  const prevConditions = hasPrevPeriod
    ? buildSessionFilterConditions(
        db,
        siteId,
        query.prevFromSec,
        query.prevToSec,
        query.filters,
      )
    : null;

  const [rows, visitorRows, sessionTotalsRows, prevAggRows, active5mRows] = await Promise.all([
    db
      .select()
      .from(sessions)
      .where(and(...conditions))
      .orderBy(desc(sessions.startedAt)),
    db.select().from(visitors).where(eq(visitors.siteId, siteId)),
    db
      .select({
        visitorId: sessions.visitorId,
        currTotal: sql<number>`SUM(CASE WHEN ${sessions.startedAt} <= ${query.toSec} THEN 1 ELSE 0 END)`,
        prevTotal: hasPrevPeriod
          ? sql<number>`SUM(CASE WHEN ${sessions.startedAt} <= ${query.prevToSec} THEN 1 ELSE 0 END)`
          : sql<number>`0`,
      })
      .from(sessions)
      .where(eq(sessions.siteId, siteId))
      .groupBy(sessions.visitorId),
    prevConditions
      ? db
          .select({
            visitorId: sessions.visitorId,
            sessionsCount: sql<number>`COUNT(*)`,
          })
          .from(sessions)
          .where(and(...prevConditions))
          .groupBy(sessions.visitorId)
      : Promise.resolve([]),
    db
      .select({ cnt: sql<number>`COUNT(DISTINCT ${sessions.visitorId})` })
      .from(sessions)
      .where(and(eq(sessions.siteId, siteId), gte(sessions.endedAt, active5mCutoff))),
  ]);

  const profileMap = new Map<string, typeof visitors.$inferSelect>();
  for (const v of visitorRows) {
    profileMap.set(v.visitorId, v);
  }

  const sessionTotalsMap = new Map<string, { currTotal: number; prevTotal: number }>();
  for (const r of sessionTotalsRows) {
    sessionTotalsMap.set(r.visitorId, {
      currTotal: Number(r.currTotal ?? 0),
      prevTotal: Number(r.prevTotal ?? 0),
    });
  }

  const isReturningInCurr = (visitorId: string, periodSessions: number): boolean =>
    Math.max(periodSessions, sessionTotalsMap.get(visitorId)?.currTotal ?? 0) >= 2;

  const onlineCutoffSec = nowSec - 120;
  const userMap = new Map<string, UserListItem>();
  for (const s of rows) {
    const existing = userMap.get(s.visitorId);
    if (!existing) {
      const profile = profileMap.get(s.visitorId);
      userMap.set(s.visitorId, {
        visitorId: s.visitorId,
        visitorAlias: getVisitorAlias(s.visitorId),
        externalId: profile?.externalId ?? null,
        name: profile?.name ?? null,
        email: profile?.email ?? null,
        traits: parseVisitorTraits(profile?.traitsJson),
        isIdentified: Boolean(profile?.externalId),
        country: s.country,
        city: s.city,
        device: s.device,
        browser: s.browser,
        os: s.os,
        firstSource: resolveSessionSource(s),
        isOnline: s.endedAt >= onlineCutoffSec,
        sessionsCount: 1,
        pageviewsCount: s.pageviews,
        eventsCount: s.eventsCount,
        firstSeen: s.startedAt,
        lastSeen: s.endedAt,
      });
    } else {
      existing.sessionsCount += 1;
      existing.pageviewsCount += s.pageviews;
      existing.eventsCount += s.eventsCount;
      if (s.startedAt <= existing.firstSeen) {
        existing.firstSeen = s.startedAt;
        existing.firstSource = resolveSessionSource(s);
      }
      if (s.endedAt > existing.lastSeen) {
        existing.lastSeen = s.endedAt;
        existing.isOnline = s.endedAt >= onlineCutoffSec;
      }
    }
  }

  const allUsers = Array.from(userMap.values());

  // Compute summary strip metrics across all matched users in the period
  let currIdentified = 0;
  let currReturning = 0;
  let currTotalSessions = 0;
  let currIdentifiedSessions = 0;
  for (const u of allUsers) {
    currTotalSessions += u.sessionsCount;
    if (u.isIdentified) {
      currIdentified += 1;
      currIdentifiedSessions += u.sessionsCount;
    }
    if (isReturningInCurr(u.visitorId, u.sessionsCount)) {
      currReturning += 1;
    }
  }
  const currUsersCount = allUsers.length;
  const currNew = currUsersCount - currReturning;
  const currSpu = currUsersCount > 0 ? round2(currTotalSessions / currUsersCount) : 0;
  const identifiedSpu =
    currIdentified > 0 ? round2(currIdentifiedSessions / currIdentified) : 0;

  let prevUsersCount = 0;
  let prevIdentified = 0;
  let prevReturning = 0;
  let prevTotalSessions = 0;
  for (const p of prevAggRows) {
    prevUsersCount += 1;
    const periodSessions = Number(p.sessionsCount ?? 0);
    prevTotalSessions += periodSessions;
    if (profileMap.get(p.visitorId)?.externalId) {
      prevIdentified += 1;
    }
    const prevTotal = Math.max(periodSessions, sessionTotalsMap.get(p.visitorId)?.prevTotal ?? 0);
    if (prevTotal >= 2) {
      prevReturning += 1;
    }
  }
  const prevNew = prevUsersCount - prevReturning;
  const prevSpu = prevUsersCount > 0 ? round2(prevTotalSessions / prevUsersCount) : 0;

  const deltaOrNull = (curr: number, prev: number) =>
    hasPrevPeriod ? calcDeltaPct(curr, prev) : null;

  const summary: UsersSummary = {
    retentionDays: query.retentionDays,
    users: {
      value: currUsersCount,
      previous: prevUsersCount,
      deltaPct: deltaOrNull(currUsersCount, prevUsersCount),
    },
    identified: {
      value: currIdentified,
      previous: prevIdentified,
      deltaPct: deltaOrNull(currIdentified, prevIdentified),
    },
    newUsers: {
      value: currNew,
      previous: prevNew,
      deltaPct: deltaOrNull(currNew, prevNew),
    },
    returningUsers: {
      value: currReturning,
      previous: prevReturning,
      deltaPct: deltaOrNull(currReturning, prevReturning),
    },
    sessionsPerUser: {
      value: currSpu,
      previous: prevSpu,
      deltaPct: deltaOrNull(currSpu, prevSpu),
    },
    identifiedSessionsPerUser: identifiedSpu,
    activeNow: Number(active5mRows[0]?.cnt ?? 0),
  };

  let users = allUsers;
  if (opts.userType === 'identified') {
    users = users.filter((u) => u.isIdentified);
  } else if (opts.userType === 'anonymous') {
    users = users.filter((u) => !u.isIdentified);
  } else if (opts.userType === 'returning') {
    users = users.filter((u) => isReturningInCurr(u.visitorId, u.sessionsCount));
  }

  const cleanSearch = opts.search.trim().toLowerCase();
  const field = opts.searchField ?? 'all';
  if (cleanSearch) {
    users = users.filter((u) => {
      const matchName =
        u.visitorAlias.toLowerCase().includes(cleanSearch) ||
        (u.name ?? '').toLowerCase().includes(cleanSearch) ||
        (u.email ?? '').toLowerCase().includes(cleanSearch);
      const matchId =
        u.visitorId.toLowerCase().includes(cleanSearch) ||
        (u.externalId ?? '').toLowerCase().includes(cleanSearch);
      const matchLocation =
        u.country.toLowerCase().includes(cleanSearch) ||
        u.city.toLowerCase().includes(cleanSearch);

      if (field === 'name') return matchName;
      if (field === 'id') return matchId;
      if (field === 'location') return matchLocation;

      return (
        matchName ||
        matchId ||
        matchLocation ||
        (u.firstSource ?? '').toLowerCase().includes(cleanSearch) ||
        (u.traits ? JSON.stringify(u.traits).toLowerCase().includes(cleanSearch) : false)
      );
    });
  }

  const sortBy = opts.sortBy ?? 'lastSeen';
  const dir = opts.sortDir === 'asc' ? 1 : -1;
  users.sort((a, b) => {
    const diff = a[sortBy] - b[sortBy];
    if (diff !== 0) return diff * dir;
    return b.lastSeen - a.lastSeen;
  });

  const total = users.length;
  const start = (opts.page - 1) * opts.pageSize;

  return {
    total,
    page: opts.page,
    pageSize: opts.pageSize,
    retentionNotice: query.retentionNotice,
    summary,
    users: users.slice(start, start + opts.pageSize),
  };
}

function toLocalYmd(tsSec: number, tzOffsetMin: number): string {
  return new Date((tsSec - tzOffsetMin * 60) * 1000).toISOString().slice(0, 10);
}

export async function getUserHistory(
  db: Database,
  siteId: string,
  visitorId: string,
  query: ParsedAnalyticsQuery,
): Promise<UserDetailResponse | null> {
  const nowSec = Math.floor(Date.now() / 1000);
  const hasPrevPeriod = query.period !== 'all_time' && query.prevToSec > 0;

  const [sessionRows, prevSessionRows, allUserSessions, profileRows] = await Promise.all([
    db
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.siteId, siteId),
          eq(sessions.visitorId, visitorId),
          gte(sessions.startedAt, query.fromSec),
          lte(sessions.startedAt, query.toSec),
        ),
      )
      .orderBy(desc(sessions.startedAt)),
    hasPrevPeriod
      ? db
          .select({
            startedAt: sessions.startedAt,
            durationSec: sessions.durationSec,
            pageviews: sessions.pageviews,
            eventsCount: sessions.eventsCount,
            isBounce: sessions.isBounce,
          })
          .from(sessions)
          .where(
            and(
              eq(sessions.siteId, siteId),
              eq(sessions.visitorId, visitorId),
              gte(sessions.startedAt, query.prevFromSec),
              lte(sessions.startedAt, query.prevToSec),
            ),
          )
      : Promise.resolve([]),
    db
      .select()
      .from(sessions)
      .where(and(eq(sessions.siteId, siteId), eq(sessions.visitorId, visitorId)))
      .orderBy(asc(sessions.startedAt)),
    db
      .select()
      .from(visitors)
      .where(and(eq(visitors.siteId, siteId), eq(visitors.visitorId, visitorId)))
      .limit(1),
  ]);

  const profile = profileRows[0];
  if (allUserSessions.length === 0 && !profile) {
    return null;
  }

  const sessionIds = sessionRows.map((s) => s.id);
  const eventsBySession = new Map<string, TimelineEventItem[]>();

  for (const idChunk of chunkArray(sessionIds, IN_ARRAY_CHUNK_SIZE)) {
    const evRows = await db
      .select()
      .from(events)
      .where(and(eq(events.siteId, siteId), inArray(events.sessionId, idChunk)))
      .orderBy(asc(events.createdAt), asc(events.id));

    for (const ev of evRows) {
      const list = eventsBySession.get(ev.sessionId) ?? [];
      list.push(parseEventRow(ev));
      eventsBySession.set(ev.sessionId, list);
    }
  }

  let pageviewsCount = 0;
  let eventsCount = 0;
  let durationSum = 0;
  let bouncesCount = 0;
  const activeDaySet = new Set<string>();
  const locMap = new Map<string, { country: string; city: string; sessions: number }>();

  for (const s of sessionRows) {
    pageviewsCount += s.pageviews;
    eventsCount += s.eventsCount;
    durationSum += s.durationSec;
    if (s.isBounce === 1) bouncesCount += 1;
    activeDaySet.add(toLocalYmd(s.startedAt, query.tzOffsetMin));

    const locKey = `${s.country}|${s.city}`;
    const locEntry = locMap.get(locKey) ?? { country: s.country, city: s.city, sessions: 0 };
    locEntry.sessions += 1;
    locMap.set(locKey, locEntry);
  }

  const pageMap = new Map<string, { sessions: Set<string>; pageviews: number }>();
  const eventMap = new Map<string, { eventName: string; type: EventKind; count: number }>();
  for (const [sessionId, evList] of eventsBySession) {
    for (const ev of evList) {
      if (ev.type === 'pageview') {
        const entry = pageMap.get(ev.path) ?? { sessions: new Set(), pageviews: 0 };
        entry.sessions.add(sessionId);
        entry.pageviews += 1;
        pageMap.set(ev.path, entry);
      } else {
        const name = ev.eventName ?? ev.type;
        const key = `${ev.type}|${name}`;
        const entry = eventMap.get(key) ?? { eventName: name, type: ev.type, count: 0 };
        entry.count += 1;
        eventMap.set(key, entry);
      }
    }
  }

  const topPages: UserPageStat[] = Array.from(pageMap.entries())
    .map(([path, v]) => ({ path, sessions: v.sessions.size, pageviews: v.pageviews }))
    .sort((a, b) => b.sessions - a.sessions || b.pageviews - a.pageviews)
    .slice(0, 12);

  const eventsBreakdown: UserEventStat[] = Array.from(eventMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const totalLocSessions = sessionRows.length;
  const locations: UserLocationBreakdown[] = Array.from(locMap.values())
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 6)
    .map((l) => ({
      country: l.country,
      city: l.city,
      sessions: l.sessions,
      pct: totalLocSessions > 0 ? Math.round((l.sessions / totalLocSessions) * 100) : 0,
    }));

  // 20-week activity heatmap across user's retained history
  const heatmapCutoff = nowSec - 150 * 86400;
  const activityMap = new Map<string, { sessions: number; pageviews: number }>();
  let overallFirstSeen = allUserSessions[0]?.startedAt ?? nowSec;
  let overallLastSeen = allUserSessions[0]?.endedAt ?? nowSec;

  for (const s of allUserSessions) {
    if (s.startedAt < overallFirstSeen) overallFirstSeen = s.startedAt;
    if (s.endedAt > overallLastSeen) overallLastSeen = s.endedAt;
    if (s.startedAt >= heatmapCutoff) {
      const ymd = toLocalYmd(s.startedAt, query.tzOffsetMin);
      const day = activityMap.get(ymd) ?? { sessions: 0, pageviews: 0 };
      day.sessions += 1;
      day.pageviews += s.pageviews;
      activityMap.set(ymd, day);
    }
  }

  const activityDays: UserActivityDay[] = Array.from(activityMap.entries())
    .map(([dateYmd, v]) => ({ dateYmd, sessions: v.sessions, pageviews: v.pageviews }))
    .sort((a, b) => a.dateYmd.localeCompare(b.dateYmd));

  // Previous period summary comparison
  let prevPageviews = 0;
  let prevEvents = 0;
  let prevDurationSum = 0;
  let prevBounces = 0;
  const prevActiveDays = new Set<string>();
  for (const p of prevSessionRows) {
    prevPageviews += p.pageviews;
    prevEvents += p.eventsCount;
    prevDurationSum += p.durationSec;
    if (p.isBounce === 1) prevBounces += 1;
    prevActiveDays.add(toLocalYmd(p.startedAt, query.tzOffsetMin));
  }

  const currSessionsCount = sessionRows.length;
  const prevSessionsCount = prevSessionRows.length;
  const currAvgDuration = currSessionsCount > 0 ? Math.round(durationSum / currSessionsCount) : 0;
  const prevAvgDuration = prevSessionsCount > 0 ? Math.round(prevDurationSum / prevSessionsCount) : 0;
  const currBounceRate = currSessionsCount > 0 ? round1((bouncesCount / currSessionsCount) * 100) : 0;
  const prevBounceRate = prevSessionsCount > 0 ? round1((prevBounces / prevSessionsCount) * 100) : 0;
  const currActiveDays = activeDaySet.size;
  const prevActiveDaysCount = prevActiveDays.size;

  const rangeStartSec = query.period === 'all_time' ? overallFirstSeen : query.fromSec;
  const totalDaysInRange = Math.max(1, Math.ceil((query.toSec - rangeStartSec + 1) / 86400));

  const deltaOrNull = (curr: number, prev: number) =>
    hasPrevPeriod ? calcDeltaPct(curr, prev) : null;

  const summary: UserDetailSummary = {
    sessions: {
      value: currSessionsCount,
      previous: prevSessionsCount,
      deltaPct: deltaOrNull(currSessionsCount, prevSessionsCount),
    },
    pageviews: {
      value: pageviewsCount,
      previous: prevPageviews,
      deltaPct: deltaOrNull(pageviewsCount, prevPageviews),
    },
    events: {
      value: eventsCount,
      previous: prevEvents,
      deltaPct: deltaOrNull(eventsCount, prevEvents),
    },
    avgDurationSec: {
      value: currAvgDuration,
      previous: prevAvgDuration,
      deltaPct: deltaOrNull(currAvgDuration, prevAvgDuration),
    },
    activeDays: {
      value: currActiveDays,
      previous: prevActiveDaysCount,
      deltaPct: deltaOrNull(currActiveDays, prevActiveDaysCount),
    },
    totalDaysInRange,
    bounceRate: {
      value: currBounceRate,
      previous: prevBounceRate,
      deltaPct: deltaOrNull(currBounceRate, prevBounceRate),
    },
  };

  const overallEarliest = allUserSessions[0];
  const overallLatest = allUserSessions[allUserSessions.length - 1];
  const latest = sessionRows[0] ?? overallLatest;

  const firstTouch: UserFirstTouch | null = overallEarliest
    ? {
        channel: overallEarliest.channel,
        referrerDomain: overallEarliest.referrerDomain,
        sourceLabel: resolveSessionSource(overallEarliest),
        landingPage: overallEarliest.entryPath,
        firstSeen: overallEarliest.startedAt,
      }
    : null;

  return {
    user: {
      visitorId,
      visitorAlias: getVisitorAlias(visitorId),
      externalId: profile?.externalId ?? null,
      name: profile?.name ?? null,
      email: profile?.email ?? null,
      traits: parseVisitorTraits(profile?.traitsJson),
      isIdentified: Boolean(profile?.externalId),
      country: latest?.country ?? '',
      city: latest?.city ?? '',
      device: latest?.device ?? '',
      browser: latest?.browser ?? '',
      os: latest?.os ?? '',
      firstSource: firstTouch?.sourceLabel ?? 'Direct',
      isOnline: allUserSessions.length > 0 && overallLastSeen >= nowSec - 120,
      sessionsCount: currSessionsCount,
      pageviewsCount,
      eventsCount,
      firstSeen: overallFirstSeen,
      lastSeen: overallLastSeen,
    },
    retentionNotice: query.retentionNotice,
    summary,
    firstTouch,
    locations,
    topPages,
    eventsBreakdown,
    activityDays,
    sessions: sessionRows.map((s) => ({
      session: toSessionListItem(s),
      events: eventsBySession.get(s.id) ?? [],
    })),
  };
}

function buildEventsSummaryStats(opts: {
  currTotalEvents: number;
  prevTotalEvents: number | null;
  currSessionsWithEvents: number;
  prevSessionsWithEvents: number | null;
  currTotalSessions: number;
  prevTotalSessions: number | null;
  items: EventSummaryItem[];
}): EventsSummaryStats {
  const {
    currTotalEvents,
    prevTotalEvents,
    currSessionsWithEvents,
    prevSessionsWithEvents,
    currTotalSessions,
    prevTotalSessions,
    items,
  } = opts;
  const hasPrev = prevTotalEvents !== null && prevTotalSessions !== null;
  const deltaOrNull = (c: number, p: number) => (hasPrev ? calcDeltaPct(c, p) : null);

  const currConv =
    currTotalSessions > 0 ? round1((currSessionsWithEvents / currTotalSessions) * 100) : 0;
  const prevConv =
    prevTotalSessions && prevSessionsWithEvents !== null && prevTotalSessions > 0
      ? round1((prevSessionsWithEvents / prevTotalSessions) * 100)
      : 0;

  const currEps = currTotalSessions > 0 ? round2(currTotalEvents / currTotalSessions) : 0;
  const prevEps =
    prevTotalSessions && prevTotalEvents !== null && prevTotalSessions > 0
      ? round2(prevTotalEvents / prevTotalSessions)
      : 0;

  let customEventNames = 0;
  let autotrackEventNames = 0;
  for (const item of items) {
    if (item.type === 'custom') customEventNames += 1;
    else autotrackEventNames += 1;
  }

  const top = items[0] ?? null;

  return {
    totalEvents: {
      value: currTotalEvents,
      previous: prevTotalEvents ?? 0,
      deltaPct: deltaOrNull(currTotalEvents, prevTotalEvents ?? 0),
    },
    sessionsWithEvents: {
      value: currSessionsWithEvents,
      previous: prevSessionsWithEvents ?? 0,
      deltaPct: deltaOrNull(currSessionsWithEvents, prevSessionsWithEvents ?? 0),
    },
    conversionRate: {
      value: currConv,
      previous: prevConv,
      deltaPct: deltaOrNull(currConv, prevConv),
    },
    eventsPerSession: {
      value: currEps,
      previous: prevEps,
      deltaPct: deltaOrNull(currEps, prevEps),
    },
    uniqueEventNames: items.length,
    customEventNames,
    autotrackEventNames,
    topEvent: top
      ? {
          eventName: top.eventName,
          type: top.type,
          count: top.count,
          conversionRate: top.conversionRate,
        }
      : null,
  };
}

export async function getEventsSummary(
  db: Database,
  siteId: string,
  query: ParsedAnalyticsQuery,
): Promise<EventsResponse> {
  const hasPrevPeriod = query.period !== 'all_time' && query.prevToSec > 0;

  if (!query.hasFilters && query.exceedsRetention) {
    const [metricRows, dimRows, prevMetricRows, prevDimRows] = await Promise.all([
      db
        .select({ totalSessions: sql<number>`COALESCE(SUM(${statsDailyMetrics.sessions}), 0)` })
        .from(statsDailyMetrics)
        .where(
          and(
            eq(statsDailyMetrics.siteId, siteId),
            gte(statsDailyMetrics.dateYmd, query.fromYmd),
            lte(statsDailyMetrics.dateYmd, query.toYmd),
          ),
        ),
      db
        .select({
          dimKey: statsDailyDimensions.dimKey,
          count: sql<number>`SUM(${statsDailyDimensions.pageviewsCount})`,
          visitors: sql<number>`SUM(${statsDailyDimensions.visitorsCount})`,
        })
        .from(statsDailyDimensions)
        .where(
          and(
            eq(statsDailyDimensions.siteId, siteId),
            gte(statsDailyDimensions.dateYmd, query.fromYmd),
            lte(statsDailyDimensions.dateYmd, query.toYmd),
            eq(statsDailyDimensions.dimType, 'event'),
          ),
        )
        .groupBy(statsDailyDimensions.dimKey),
      hasPrevPeriod
        ? db
            .select({ totalSessions: sql<number>`COALESCE(SUM(${statsDailyMetrics.sessions}), 0)` })
            .from(statsDailyMetrics)
            .where(
              and(
                eq(statsDailyMetrics.siteId, siteId),
                gte(statsDailyMetrics.dateYmd, query.prevFromYmd),
                lte(statsDailyMetrics.dateYmd, query.prevToYmd),
              ),
            )
        : Promise.resolve(null),
      hasPrevPeriod
        ? db
            .select({ count: sql<number>`COALESCE(SUM(${statsDailyDimensions.pageviewsCount}), 0)` })
            .from(statsDailyDimensions)
            .where(
              and(
                eq(statsDailyDimensions.siteId, siteId),
                gte(statsDailyDimensions.dateYmd, query.prevFromYmd),
                lte(statsDailyDimensions.dateYmd, query.prevToYmd),
                eq(statsDailyDimensions.dimType, 'event'),
              ),
            )
        : Promise.resolve(null),
    ]);

    const totalSessions = Number(metricRows[0]?.totalSessions ?? 0);
    let currTotalEvents = 0;
    const items: EventSummaryItem[] = dimRows
      .map((r) => {
        const count = Number(r.count ?? 0);
        const uniqueVisitors = Number(r.visitors ?? 0);
        currTotalEvents += count;
        return {
          eventName: r.dimKey,
          type: 'custom' as EventKind,
          count,
          uniqueVisitors,
          conversionRate:
            totalSessions > 0 ? Math.min(100, round1((uniqueVisitors / totalSessions) * 100)) : 0,
        };
      })
      .sort((a, b) => b.count - a.count);

    const prevTotalEvents = prevDimRows ? Number(prevDimRows[0]?.count ?? 0) : null;
    const prevTotalSessions = prevMetricRows ? Number(prevMetricRows[0]?.totalSessions ?? 0) : null;

    return {
      totalSessions,
      retentionNotice: query.retentionNotice,
      summary: buildEventsSummaryStats({
        currTotalEvents,
        prevTotalEvents,
        currSessionsWithEvents: 0,
        prevSessionsWithEvents: null,
        currTotalSessions: totalSessions,
        prevTotalSessions,
        items,
      }),
      events: items,
    };
  }

  const [sessionRows, prevAggRows] = await Promise.all([
    db
      .select({ id: sessions.id, eventsCount: sessions.eventsCount })
      .from(sessions)
      .where(and(...buildSessionFilterConditions(db, siteId, query.fromSec, query.toSec, query.filters))),
    hasPrevPeriod
      ? db
          .select({
            totalSessions: sql<number>`COUNT(*)`,
            sessionsWithEvents: sql<number>`COALESCE(SUM(CASE WHEN ${sessions.eventsCount} > 0 THEN 1 ELSE 0 END), 0)`,
            totalEvents: sql<number>`COALESCE(SUM(${sessions.eventsCount}), 0)`,
          })
          .from(sessions)
          .where(
            and(...buildSessionFilterConditions(db, siteId, query.prevFromSec, query.prevToSec, query.filters)),
          )
      : Promise.resolve(null),
  ]);

  const totalSessions = sessionRows.length;
  const prevTotalSessions = prevAggRows ? Number(prevAggRows[0]?.totalSessions ?? 0) : null;
  const prevSessionsWithEvents = prevAggRows ? Number(prevAggRows[0]?.sessionsWithEvents ?? 0) : null;
  const prevTotalEvents = prevAggRows ? Number(prevAggRows[0]?.totalEvents ?? 0) : null;

  if (totalSessions === 0 && query.hasFilters) {
    return {
      totalSessions: 0,
      retentionNotice: query.retentionNotice,
      summary: buildEventsSummaryStats({
        currTotalEvents: 0,
        prevTotalEvents,
        currSessionsWithEvents: 0,
        prevSessionsWithEvents,
        currTotalSessions: 0,
        prevTotalSessions,
        items: [],
      }),
      events: [],
    };
  }

  const sessionSet = new Set(sessionRows.map((s) => s.id));
  const evRows = await db
    .select({
      sessionId: events.sessionId,
      visitorId: events.visitorId,
      type: events.type,
      eventName: events.eventName,
    })
    .from(events)
    .where(
      and(
        eq(events.siteId, siteId),
        gte(events.createdAt, query.fromSec),
        lte(events.createdAt, query.toSec),
        ne(events.type, 'pageview'),
      ),
    );

  const summary = new Map<
    string,
    { type: EventKind; count: number; visitors: Set<string>; sessions: Set<string> }
  >();
  const allTriggeredSessions = new Set<string>();
  let currTotalEvents = 0;

  for (const ev of evRows) {
    const isServerOnly = !query.hasFilters && ev.sessionId === 'server';
    const hasMatchedSession = sessionSet.has(ev.sessionId);
    if (!hasMatchedSession && !isServerOnly) continue;

    currTotalEvents += 1;
    if (hasMatchedSession) {
      allTriggeredSessions.add(ev.sessionId);
    }
    const name = ev.eventName || ev.type;
    let entry = summary.get(name);
    if (!entry) {
      entry = {
        type: ev.type as EventKind,
        count: 0,
        visitors: new Set(),
        sessions: new Set(),
      };
      summary.set(name, entry);
    }
    entry.count += 1;
    entry.visitors.add(ev.visitorId);
    if (hasMatchedSession) {
      entry.sessions.add(ev.sessionId);
    }
  }

  const items: EventSummaryItem[] = Array.from(summary.entries())
    .map(([eventName, entry]) => ({
      eventName,
      type: entry.type,
      count: entry.count,
      uniqueVisitors: entry.visitors.size,
      conversionRate:
        totalSessions > 0 ? round1((entry.sessions.size / totalSessions) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    totalSessions,
    retentionNotice: query.hasFilters ? query.retentionNotice : null,
    summary: buildEventsSummaryStats({
      currTotalEvents,
      prevTotalEvents,
      currSessionsWithEvents: allTriggeredSessions.size,
      prevSessionsWithEvents,
      currTotalSessions: totalSessions,
      prevTotalSessions,
      items,
    }),
    events: items,
  };
}

export async function getEventProperties(
  db: Database,
  siteId: string,
  eventName: string,
  query: ParsedAnalyticsQuery,
): Promise<EventPropsResponse> {
  const sessionRows = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(...buildSessionFilterConditions(db, siteId, query.fromSec, query.toSec, query.filters)));

  const sessionSet = new Set(sessionRows.map((s) => s.id));
  const evRows = await db
    .select({
      sessionId: events.sessionId,
      visitorId: events.visitorId,
      path: events.path,
      propsJson: events.propsJson,
    })
    .from(events)
    .where(
      and(
        eq(events.siteId, siteId),
        gte(events.createdAt, query.fromSec),
        lte(events.createdAt, query.toSec),
        ne(events.type, 'pageview'),
        or(eq(events.eventName, eventName), eq(events.type, eventName)),
      ),
    );

  const propAcc = new Map<string, Map<string, number>>();
  const pageAcc = new Map<string, number>();
  const matchedVisitors = new Set<string>();
  const matchedSessions = new Set<string>();
  let totalMatches = 0;

  for (const ev of evRows) {
    const isServerOnly = !query.hasFilters && ev.sessionId === 'server';
    const hasMatchedSession = sessionSet.has(ev.sessionId);
    if (!hasMatchedSession && !isServerOnly) continue;
    totalMatches += 1;
    matchedVisitors.add(ev.visitorId);
    if (hasMatchedSession) {
      matchedSessions.add(ev.sessionId);
    }
    if (ev.path) {
      pageAcc.set(ev.path, (pageAcc.get(ev.path) ?? 0) + 1);
    }
    if (!ev.propsJson) continue;
    try {
      const parsed = JSON.parse(ev.propsJson) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        const valStr = String(v ?? '').trim();
        if (!valStr) continue;
        let valMap = propAcc.get(k);
        if (!valMap) {
          valMap = new Map();
          propAcc.set(k, valMap);
        }
        valMap.set(valStr, (valMap.get(valStr) ?? 0) + 1);
      }
    } catch {
      // Ignore malformed props JSON
    }
  }

  const properties: EventPropertyKeySummary[] = Array.from(propAcc.entries())
    .map(([key, valMap]) => ({
      key,
      values: Array.from(valMap.entries())
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 25),
    }))
    .sort((a, b) => a.key.localeCompare(b.key));

  const topPages: EventPageCountItem[] = Array.from(pageAcc.entries())
    .map(([path, count]) => ({ path, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return {
    eventName,
    totalMatches,
    uniqueVisitors: matchedVisitors.size,
    uniqueSessions: matchedSessions.size,
    topPages,
    retentionNotice: query.retentionNotice,
    properties,
  };
}
