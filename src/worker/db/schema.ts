import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const instanceSettings = sqliteTable('instance_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const sites = sqliteTable('sites', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  domain: text('domain').notNull(),
  allowedOrigins: text('allowed_origins').notNull().default('[]'),
  includeSubdomains: integer('include_subdomains').notNull().default(1),
  allowLocalhost: integer('allow_localhost').notNull().default(0),
  visitorMode: text('visitor_mode').notNull().default('extended_local'),
  botProtection: text('bot_protection').notNull().default('balanced'),
  autotrackConfig: text('autotrack_config')
    .notNull()
    .default('{"outbound":true,"messengers":true,"downloads":true,"contacts":true}'),
  createdAt: integer('created_at').notNull(),
});

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    siteId: text('site_id').notNull(),
    visitorId: text('visitor_id').notNull(),
    startedAt: integer('started_at').notNull(),
    endedAt: integer('ended_at').notNull(),
    durationSec: integer('duration_sec').notNull().default(0),
    entryPath: text('entry_path').notNull(),
    exitPath: text('exit_path').notNull(),
    hostname: text('hostname').notNull().default(''),
    pageviews: integer('pageviews').notNull().default(1),
    eventsCount: integer('events_count').notNull().default(0),
    isBounce: integer('is_bounce').notNull().default(1),
    referrerDomain: text('referrer_domain').notNull().default(''),
    channel: text('channel').notNull().default('Direct'),
    utmSource: text('utm_source').notNull().default(''),
    utmMedium: text('utm_medium').notNull().default(''),
    utmCampaign: text('utm_campaign').notNull().default(''),
    country: text('country').notNull().default(''),
    city: text('city').notNull().default(''),
    browser: text('browser').notNull().default(''),
    os: text('os').notNull().default(''),
    device: text('device').notNull().default(''),
  },
  (table) => [
    index('idx_sessions_site_started').on(table.siteId, table.startedAt),
    index('idx_sessions_site_visitor_started').on(table.siteId, table.visitorId, table.startedAt),
  ],
);

export const visitors = sqliteTable(
  'visitors',
  {
    siteId: text('site_id').notNull(),
    visitorId: text('visitor_id').notNull(),
    externalId: text('external_id'),
    name: text('name'),
    email: text('email'),
    traitsJson: text('traits_json'),
    traitsHash: text('traits_hash').notNull().default(''),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.visitorId] }),
    index('idx_visitors_site_external').on(table.siteId, table.externalId),
  ],
);

export const events = sqliteTable(
  'events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    siteId: text('site_id').notNull(),
    sessionId: text('session_id').notNull(),
    visitorId: text('visitor_id').notNull(),
    type: text('type').notNull(),
    eventName: text('event_name'),
    path: text('path').notNull(),
    propsJson: text('props_json'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('idx_events_site_created').on(table.siteId, table.createdAt),
    index('idx_events_session_created').on(table.sessionId, table.createdAt),
    index('idx_events_site_name_created').on(table.siteId, table.eventName, table.createdAt),
  ],
);

export const statsHourly = sqliteTable(
  'stats_hourly',
  {
    siteId: text('site_id').notNull(),
    hourTs: integer('hour_ts').notNull(),
    visitors: integer('visitors').notNull().default(0),
    sessions: integer('sessions').notNull().default(0),
    pageviews: integer('pageviews').notNull().default(0),
    bounces: integer('bounces').notNull().default(0),
    durationSum: integer('duration_sum').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.siteId, table.hourTs] })],
);

export const statsDailyMetrics = sqliteTable(
  'stats_daily_metrics',
  {
    siteId: text('site_id').notNull(),
    dateYmd: text('date_ymd').notNull(),
    visitors: integer('visitors').notNull().default(0),
    sessions: integer('sessions').notNull().default(0),
    pageviews: integer('pageviews').notNull().default(0),
    bounces: integer('bounces').notNull().default(0),
    durationSum: integer('duration_sum').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.siteId, table.dateYmd] })],
);

export const statsDailyDimensions = sqliteTable(
  'stats_daily_dimensions',
  {
    siteId: text('site_id').notNull(),
    dateYmd: text('date_ymd').notNull(),
    dimType: text('dim_type').notNull(),
    dimKey: text('dim_key').notNull(),
    sessionsCount: integer('sessions_count').notNull().default(0),
    visitorsCount: integer('visitors_count').notNull().default(0),
    pageviewsCount: integer('pageviews_count').notNull().default(0),
    bouncesCount: integer('bounces_count').notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.dateYmd, table.dimType, table.dimKey] }),
  ],
);

export const botStatsDaily = sqliteTable(
  'bot_stats_daily',
  {
    siteId: text('site_id').notNull(),
    dateYmd: text('date_ymd').notNull(),
    kind: text('kind').notNull(),
    reason: text('reason').notNull(),
    label: text('label').notNull(),
    hitsCount: integer('hits_count').notNull().default(0),
  },
  (table) => [
    primaryKey({
      columns: [table.siteId, table.dateYmd, table.kind, table.reason, table.label],
    }),
  ],
);
