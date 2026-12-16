import type { BotReason, EventKind } from './tracker';
import type { AuthMode, CoreAuthMode, PlanMode } from './types';

export type PeriodPreset =
  | '30m'
  | '24h'
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | '90d'
  | 'this_week'
  | 'this_month'
  | 'this_year'
  | 'all_time'
  | 'custom';

export type Granularity = 'hour' | 'day';

export type KpiMetricKey =
  | 'visitors'
  | 'sessions'
  | 'pageviews'
  | 'pagesPerSession'
  | 'bounceRate'
  | 'avgDurationSec';

export type FilterKey =
  | 'country'
  | 'city'
  | 'browser'
  | 'os'
  | 'device'
  | 'channel'
  | 'referrer'
  | 'utm_source'
  | 'utm_medium'
  | 'utm_campaign'
  | 'hostname'
  | 'entry'
  | 'exit'
  | 'page'
  | 'event';

export const FILTER_KEYS: readonly FilterKey[] = [
  'country',
  'city',
  'browser',
  'os',
  'device',
  'channel',
  'referrer',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'hostname',
  'entry',
  'exit',
  'page',
  'event',
] as const;

export type AnalyticsFilters = Partial<Record<FilterKey, string>>;

export interface KpiValue {
  value: number;
  previous: number;
  deltaPct: number | null;
  sparkline: number[];
}

export interface SeriesPoint {
  ts: number;
  label: string;
  visitors: number;
  prevVisitors: number;
  sessions: number;
  prevSessions: number;
  pageviews: number;
  prevPageviews: number;
  pagesPerSession: number;
  prevPagesPerSession: number;
  bounceRate: number;
  prevBounceRate: number;
  avgDurationSec: number;
  prevAvgDurationSec: number;
}

export interface DimensionRow {
  key: string;
  visitors: number;
  sessions: number;
  pageviews: number;
  bounceRate: number;
}

export type OverviewDimensionKey =
  | 'referrer'
  | 'channel'
  | 'utm_source'
  | 'utm_medium'
  | 'utm_campaign'
  | 'page'
  | 'entry'
  | 'exit'
  | 'hostname'
  | 'browser'
  | 'device'
  | 'os'
  | 'country'
  | 'city';

export interface OverviewResponse {
  granularity: Granularity;
  fromSec: number;
  toSec: number;
  retentionNotice: string | null;
  kpis: Record<KpiMetricKey, KpiValue>;
  series: SeriesPoint[];
  dimensions: Record<OverviewDimensionKey, DimensionRow[]>;
}

export interface PagesSummary {
  pageviews: SummaryDeltaValue;
  sessions: SummaryDeltaValue;
  viewsPerSession: SummaryDeltaValue;
  bounceRate: SummaryDeltaValue;
  uniquePages: number;
  topEntry: { key: string; sessions: number; bounceRate: number } | null;
  topExit: { key: string; sessions: number; bounceRate: number } | null;
}

export interface PagesResponse {
  fromSec: number;
  toSec: number;
  retentionNotice: string | null;
  summary?: PagesSummary;
  pages: DimensionRow[];
  entries: DimensionRow[];
  exits: DimensionRow[];
  hostnames: DimensionRow[];
}

export type BotCategoryKey =
  | 'search_crawler'
  | 'ai_scraper'
  | 'seo_social'
  | 'headless_automation'
  | 'http_client'
  | 'generic_bot'
  | 'unidentified';

export interface BotsResponse {
  totalBlocked: number;
  humanPageviews: number;
  series: Array<{ dateYmd: string; hits: number }>;
  byReason: Array<{ reason: BotReason; hits: number; sharePct: number }>;
  byCategory: Array<{ category: BotCategoryKey; hits: number; sharePct: number }>;
  topBots: Array<{
    label: string;
    category: BotCategoryKey;
    hits: number;
    sharePct: number;
    isUnidentified?: boolean;
  }>;
}

export interface SessionListItem {
  id: string;
  visitorId: string;
  visitorAlias: string;
  externalId?: string | null;
  name?: string | null;
  email?: string | null;
  isIdentified?: boolean;
  isOnline?: boolean;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  entryPath: string;
  exitPath: string;
  hostname: string;
  pageviews: number;
  eventsCount: number;
  isBounce: boolean;
  referrerDomain: string;
  channel: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  country: string;
  city: string;
  browser: string;
  os: string;
  device: string;
}

export interface TimelineEventItem {
  id: number;
  type: EventKind;
  eventName: string | null;
  path: string;
  props: Record<string, string | number | boolean> | null;
  createdAt: number;
}

export type SessionSegmentFilter = 'all' | 'identified' | 'with_events' | 'engaged' | 'bounced';
export type SessionPageviewsFilter = 'any' | '1' | '2+' | '5+';
export type SessionEventsFilter = 'any' | '0' | '1+' | '5+';
export type SessionDurationFilter = 'any' | 'lt_10s' | '10s_1m' | '1m_5m' | 'gt_5m';
export type SessionSortKey = 'startedAt' | 'pageviews' | 'eventsCount' | 'durationSec';

export interface SessionsSummary {
  sessions: SummaryDeltaValue;
  avgDurationSec: SummaryDeltaValue;
  pagesPerSession: SummaryDeltaValue;
  bounceRate: SummaryDeltaValue;
  withEvents: SummaryDeltaValue;
  identified: SummaryDeltaValue;
  counts: {
    all: number;
    identified: number;
    withEvents: number;
    engaged: number;
    bounced: number;
  };
}

export interface SessionsResponse {
  total: number;
  page: number;
  pageSize: number;
  retentionNotice: string | null;
  summary?: SessionsSummary;
  sessions: SessionListItem[];
}

export interface SessionDetailResponse {
  session: SessionListItem;
  events: TimelineEventItem[];
}

export type UserSortKey = 'lastSeen' | 'firstSeen' | 'sessionsCount' | 'pageviewsCount' | 'eventsCount';
export type UserSearchField = 'all' | 'name' | 'id' | 'location';
export type UserTypeFilter = 'all' | 'identified' | 'anonymous' | 'returning';

export interface UserListItem {
  visitorId: string;
  visitorAlias: string;
  externalId?: string | null;
  name?: string | null;
  email?: string | null;
  traits?: Record<string, string | number | boolean | null> | null;
  isIdentified?: boolean;
  country: string;
  city: string;
  device: string;
  browser: string;
  os: string;
  firstSource?: string;
  isOnline?: boolean;
  sessionsCount: number;
  pageviewsCount: number;
  eventsCount: number;
  firstSeen: number;
  lastSeen: number;
}

export interface SummaryDeltaValue {
  value: number;
  previous: number;
  deltaPct: number | null;
}

export interface UsersSummary {
  retentionDays: number;
  users: SummaryDeltaValue;
  identified: SummaryDeltaValue;
  newUsers: SummaryDeltaValue;
  returningUsers: SummaryDeltaValue;
  sessionsPerUser: SummaryDeltaValue;
  identifiedSessionsPerUser: number;
  activeNow: number;
}

export interface UsersResponse {
  total: number;
  page: number;
  pageSize: number;
  retentionNotice: string | null;
  summary?: UsersSummary;
  users: UserListItem[];
}

export interface UserDetailSummary {
  sessions: SummaryDeltaValue;
  pageviews: SummaryDeltaValue;
  events: SummaryDeltaValue;
  avgDurationSec: SummaryDeltaValue;
  activeDays: SummaryDeltaValue;
  totalDaysInRange: number;
  bounceRate: SummaryDeltaValue;
}

export interface UserFirstTouch {
  channel: string;
  referrerDomain: string;
  sourceLabel: string;
  landingPage: string;
  firstSeen: number;
}

export interface UserLocationBreakdown {
  country: string;
  city: string;
  sessions: number;
  pct: number;
}

export interface UserPageStat {
  path: string;
  sessions: number;
  pageviews: number;
}

export interface UserEventStat {
  eventName: string;
  type: EventKind;
  count: number;
}

export interface UserActivityDay {
  dateYmd: string;
  sessions: number;
  pageviews: number;
}

export interface UserDetailResponse {
  user: UserListItem;
  retentionNotice?: string | null;
  summary?: UserDetailSummary;
  firstTouch?: UserFirstTouch | null;
  locations?: UserLocationBreakdown[];
  topPages?: UserPageStat[];
  eventsBreakdown?: UserEventStat[];
  activityDays?: UserActivityDay[];
  sessions: Array<{
    session: SessionListItem;
    events: TimelineEventItem[];
  }>;
}

export interface EventSummaryItem {
  eventName: string;
  type: EventKind;
  count: number;
  uniqueVisitors: number;
  conversionRate: number;
}

export interface EventsSummaryStats {
  totalEvents: SummaryDeltaValue;
  sessionsWithEvents: SummaryDeltaValue;
  conversionRate: SummaryDeltaValue;
  eventsPerSession: SummaryDeltaValue;
  uniqueEventNames: number;
  customEventNames: number;
  autotrackEventNames: number;
  topEvent: {
    eventName: string;
    type: EventKind;
    count: number;
    conversionRate: number;
  } | null;
}

export interface EventsResponse {
  totalSessions: number;
  retentionNotice: string | null;
  summary?: EventsSummaryStats;
  events: EventSummaryItem[];
}

export interface EventPropertyValueItem {
  value: string;
  count: number;
}

export interface EventPropertyKeySummary {
  key: string;
  values: EventPropertyValueItem[];
}

export interface EventPageCountItem {
  path: string;
  count: number;
}

export interface EventPropsResponse {
  eventName: string;
  totalMatches: number;
  uniqueVisitors?: number;
  uniqueSessions?: number;
  topPages?: EventPageCountItem[];
  retentionNotice: string | null;
  properties: EventPropertyKeySummary[];
}

export interface InstanceSettingsResponse {
  planMode: PlanMode;
  rawRetentionDays: number;
  authMode: AuthMode;
  cfAccessTeamDomain: string;
  cfAccessAud: string;
  coreAuthMode?: CoreAuthMode;
  basePath?: string;
  dailySaltUpdatedAt?: number;
  defaultSiteId?: string | null;
  customPagesCount?: number;
  customWidgetsCount?: number;
}

export interface PulseResponse {
  version: number;
  botsVersion: number;
  onlineCount: number;
}

const ALIAS_ADJECTIVES = [
  'Amber',
  'Azure',
  'Brisk',
  'Calm',
  'Cedar',
  'Cobalt',
  'Coral',
  'Crisp',
  'Dusk',
  'Emerald',
  'Flint',
  'Frost',
  'Gold',
  'Jade',
  'Keen',
  'Lively',
  'Misty',
  'Moss',
  'Navy',
  'Noble',
  'Onyx',
  'Pine',
  'Quartz',
  'Rapid',
  'Ruby',
  'Sage',
  'Silver',
  'Solar',
  'Swift',
  'Teal',
  'Velvet',
  'Vivid',
] as const;

const ALIAS_ANIMALS = [
  'Badger',
  'Crane',
  'Deer',
  'Eagle',
  'Falcon',
  'Finch',
  'Fox',
  'Gecko',
  'Hawk',
  'Heron',
  'Ibex',
  'Jay',
  'Kestrel',
  'Kiwi',
  'Lemur',
  'Lynx',
  'Marten',
  'Mink',
  'Newt',
  'Ocelot',
  'Oriole',
  'Otter',
  'Owl',
  'Panda',
  'Puma',
  'Quail',
  'Raven',
  'Robin',
  'Seal',
  'Shrike',
  'Swan',
  'Wolf',
] as const;

export function getVisitorAlias(visitorId: string): string {
  if (!visitorId) {
    return 'Unknown Visitor';
  }
  let hash = 2166136261;
  for (let i = 0; i < visitorId.length; i++) {
    hash ^= visitorId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unsigned = hash >>> 0;
  const adj = ALIAS_ADJECTIVES[unsigned % ALIAS_ADJECTIVES.length];
  const animal = ALIAS_ANIMALS[(unsigned >>> 8) % ALIAS_ANIMALS.length];
  const suffix = visitorId.slice(-4);
  return `${adj} ${animal} #${suffix}`;
}
