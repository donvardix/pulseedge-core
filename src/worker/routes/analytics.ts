import { eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import type {
  SessionDurationFilter,
  SessionEventsFilter,
  SessionPageviewsFilter,
  SessionSegmentFilter,
  SessionSortKey,
  UserSearchField,
  UserSortKey,
  UserTypeFilter,
} from '../../shared/analytics';
import {
  getBotsStats,
  getEventProperties,
  getEventsSummary,
  getOverviewStats,
  getPagesStats,
  getSessionsList,
  getSessionTimeline,
  getUserHistory,
  getUsersList,
} from '../analytics/queries';
import { parseAnalyticsQuery } from '../analytics/range';
import { requireAdminAuth, type AppEnv } from '../auth/middleware';
import { sites } from '../db/schema';

export function parsePagination(url: URL) {
  const rawPage = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
  const rawSize = Number.parseInt(url.searchParams.get('pageSize') ?? '25', 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const pageSize = Number.isFinite(rawSize) && rawSize > 0 && rawSize <= 100 ? rawSize : 25;
  const search = url.searchParams.get('search') ?? '';
  return { page, pageSize, search };
}

async function resolveSiteAndQuery(c: Context<AppEnv>, siteId: string) {
  const db = c.get('db');
  const [site] = await db
    .select({ id: sites.id })
    .from(sites)
    .where(eq(sites.id, siteId))
    .limit(1);
  if (!site) {
    return null;
  }
  const config = c.get('runtimeConfig');
  const query = parseAnalyticsQuery(new URL(c.req.url), config.rawRetentionDays);
  return { db, query };
}

export const analyticsRoutes = new Hono<AppEnv>();

analyticsRoutes.use('/sites/:id/overview', requireAdminAuth);
analyticsRoutes.use('/sites/:id/pages', requireAdminAuth);
analyticsRoutes.use('/sites/:id/bots', requireAdminAuth);
analyticsRoutes.use('/sites/:id/sessions', requireAdminAuth);
analyticsRoutes.use('/sites/:id/sessions/*', requireAdminAuth);
analyticsRoutes.use('/sites/:id/users', requireAdminAuth);
analyticsRoutes.use('/sites/:id/users/*', requireAdminAuth);
analyticsRoutes.use('/sites/:id/events', requireAdminAuth);
analyticsRoutes.use('/sites/:id/events/*', requireAdminAuth);
analyticsRoutes.use('/sites/:id/pulse', requireAdminAuth);
analyticsRoutes.use('/sites/:id/ws', requireAdminAuth);

analyticsRoutes.get('/sites/:id/ws', async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') {
    return c.json({ error: 'Expected WebSocket upgrade' }, 426);
  }
  const siteId = c.req.param('id');
  const db = c.get('db');
  const [site] = await db
    .select({ id: sites.id })
    .from(sites)
    .where(eq(sites.id, siteId))
    .limit(1);
  if (!site) return c.json({ error: 'Site not found' }, 404);

  const stub = c.get('trackerDo').getByName(siteId);
  return stub.fetch(c.req.raw);
});

analyticsRoutes.get('/sites/:id/pulse', async (c) => {
  const siteId = c.req.param('id');
  const db = c.get('db');
  const [site] = await db
    .select({ id: sites.id })
    .from(sites)
    .where(eq(sites.id, siteId))
    .limit(1);
  if (!site) return c.json({ error: 'Site not found' }, 404);

  const config = c.get('runtimeConfig');
  const options = c.get('options');
  const flush = new URL(c.req.url).searchParams.get('flush') !== '0';
  const stub = c.get('trackerDo').getByName(siteId);
  const pulse = await stub.getPulse({
    flushIfDirty: flush,
    planMode: config.planMode,
    dbBinding: options.bindings.db,
  });
  return c.json(pulse, 200, { 'Cache-Control': 'no-store' });
});

analyticsRoutes.get('/sites/:id/overview', async (c) => {
  const resolved = await resolveSiteAndQuery(c, c.req.param('id'));
  if (!resolved) return c.json({ error: 'Site not found' }, 404);
  return c.json(await getOverviewStats(resolved.db, c.req.param('id'), resolved.query));
});

analyticsRoutes.get('/sites/:id/pages', async (c) => {
  const resolved = await resolveSiteAndQuery(c, c.req.param('id'));
  if (!resolved) return c.json({ error: 'Site not found' }, 404);
  const search = new URL(c.req.url).searchParams.get('search') ?? '';
  return c.json(await getPagesStats(resolved.db, c.req.param('id'), resolved.query, search));
});

analyticsRoutes.get('/sites/:id/bots', async (c) => {
  const resolved = await resolveSiteAndQuery(c, c.req.param('id'));
  if (!resolved) return c.json({ error: 'Site not found' }, 404);
  return c.json(await getBotsStats(resolved.db, c.req.param('id'), resolved.query));
});

const SESSION_SEGMENTS = new Set<SessionSegmentFilter>([
  'all',
  'identified',
  'with_events',
  'engaged',
  'bounced',
]);
const SESSION_PAGEVIEWS = new Set<SessionPageviewsFilter>(['any', '1', '2+', '5+']);
const SESSION_EVENTS = new Set<SessionEventsFilter>(['any', '0', '1+', '5+']);
const SESSION_DURATIONS = new Set<SessionDurationFilter>([
  'any',
  'lt_10s',
  '10s_1m',
  '1m_5m',
  'gt_5m',
]);
const SESSION_SORT_KEYS = new Set<SessionSortKey>([
  'startedAt',
  'pageviews',
  'eventsCount',
  'durationSec',
]);

export function parseSessionQueryOpts(url: URL) {
  const { page, pageSize, search } = parsePagination(url);
  const rawSeg = url.searchParams.get('segment') as SessionSegmentFilter | null;
  const segment = rawSeg && SESSION_SEGMENTS.has(rawSeg) ? rawSeg : 'all';
  const rawPv = url.searchParams.get('pageviews') as SessionPageviewsFilter | null;
  const pageviews = rawPv && SESSION_PAGEVIEWS.has(rawPv) ? rawPv : 'any';
  const rawEv = url.searchParams.get('events') as SessionEventsFilter | null;
  const events = rawEv && SESSION_EVENTS.has(rawEv) ? rawEv : 'any';
  const rawDur = url.searchParams.get('duration') as SessionDurationFilter | null;
  const duration = rawDur && SESSION_DURATIONS.has(rawDur) ? rawDur : 'any';
  const rawSortBy = url.searchParams.get('sortBy') as SessionSortKey | null;
  const sortBy = rawSortBy && SESSION_SORT_KEYS.has(rawSortBy) ? rawSortBy : 'startedAt';
  const sortDir = url.searchParams.get('sortDir') === 'asc' ? 'asc' : 'desc';
  return { page, pageSize, search, segment, pageviews, events, duration, sortBy, sortDir } as const;
}

analyticsRoutes.get('/sites/:id/sessions', async (c) => {
  const resolved = await resolveSiteAndQuery(c, c.req.param('id'));
  if (!resolved) return c.json({ error: 'Site not found' }, 404);
  const opts = parseSessionQueryOpts(new URL(c.req.url));
  return c.json(
    await getSessionsList(resolved.db, c.req.param('id'), resolved.query, opts),
  );
});

analyticsRoutes.get('/sites/:id/sessions/:sessionId', async (c) => {
  const resolved = await resolveSiteAndQuery(c, c.req.param('id'));
  if (!resolved) return c.json({ error: 'Site not found' }, 404);
  const detail = await getSessionTimeline(
    resolved.db,
    c.req.param('id'),
    c.req.param('sessionId'),
  );
  if (!detail) return c.json({ error: 'Session not found' }, 404);
  return c.json(detail);
});

const USER_SORT_KEYS = new Set<UserSortKey>([
  'lastSeen',
  'firstSeen',
  'sessionsCount',
  'pageviewsCount',
  'eventsCount',
]);
const USER_SEARCH_FIELDS = new Set<UserSearchField>(['all', 'name', 'id', 'location']);
const USER_TYPES = new Set<UserTypeFilter>(['all', 'identified', 'anonymous', 'returning']);

export function parseUserQueryOpts(url: URL) {
  const { page, pageSize, search } = parsePagination(url);
  const rawSortBy = url.searchParams.get('sortBy') as UserSortKey | null;
  const sortBy = rawSortBy && USER_SORT_KEYS.has(rawSortBy) ? rawSortBy : 'lastSeen';
  const sortDir = url.searchParams.get('sortDir') === 'asc' ? 'asc' : 'desc';
  const rawField = url.searchParams.get('searchField') as UserSearchField | null;
  const searchField = rawField && USER_SEARCH_FIELDS.has(rawField) ? rawField : 'all';
  const rawType = url.searchParams.get('userType') as UserTypeFilter | null;
  const userType = rawType && USER_TYPES.has(rawType) ? rawType : 'all';
  return { page, pageSize, search, searchField, userType, sortBy, sortDir } as const;
}

analyticsRoutes.get('/sites/:id/users', async (c) => {
  const resolved = await resolveSiteAndQuery(c, c.req.param('id'));
  if (!resolved) return c.json({ error: 'Site not found' }, 404);
  const opts = parseUserQueryOpts(new URL(c.req.url));
  return c.json(
    await getUsersList(resolved.db, c.req.param('id'), resolved.query, opts),
  );
});

analyticsRoutes.get('/sites/:id/users/:visitorId', async (c) => {
  const resolved = await resolveSiteAndQuery(c, c.req.param('id'));
  if (!resolved) return c.json({ error: 'Site not found' }, 404);
  const detail = await getUserHistory(
    resolved.db,
    c.req.param('id'),
    c.req.param('visitorId'),
    resolved.query,
  );
  if (!detail) return c.json({ error: 'User not found' }, 404);
  return c.json(detail);
});

analyticsRoutes.get('/sites/:id/events', async (c) => {
  const resolved = await resolveSiteAndQuery(c, c.req.param('id'));
  if (!resolved) return c.json({ error: 'Site not found' }, 404);
  return c.json(await getEventsSummary(resolved.db, c.req.param('id'), resolved.query));
});

analyticsRoutes.get('/sites/:id/events/:name/properties', async (c) => {
  const resolved = await resolveSiteAndQuery(c, c.req.param('id'));
  if (!resolved) return c.json({ error: 'Site not found' }, 404);
  const name = decodeURIComponent(c.req.param('name'));
  return c.json(
    await getEventProperties(resolved.db, c.req.param('id'), name, resolved.query),
  );
});
