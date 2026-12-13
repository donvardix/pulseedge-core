import { and, eq, sql } from 'drizzle-orm';
import { calcInsertChunkSize, chunkArray } from '../db/chunk';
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

export type SessionInsertRow = typeof sessions.$inferInsert;
export type EventInsertRow = typeof events.$inferInsert;
export type HourlyRollupRow = typeof statsHourly.$inferInsert;
export type DailyMetricRollupRow = typeof statsDailyMetrics.$inferInsert;
export type DailyDimensionRollupRow = typeof statsDailyDimensions.$inferInsert;
export type BotStatRollupRow = typeof botStatsDaily.$inferInsert;
export type VisitorInsertRow = typeof visitors.$inferInsert;

export interface VisitorMergeOp {
  siteId: string;
  fromVisitorId: string;
  toVisitorId: string;
}

export interface PendingFlushBatch {
  sessions: SessionInsertRow[];
  events: EventInsertRow[];
  hourly: HourlyRollupRow[];
  dailyMetrics: DailyMetricRollupRow[];
  dailyDimensions: DailyDimensionRollupRow[];
  botStats: BotStatRollupRow[];
  visitors: VisitorInsertRow[];
  visitorMerges: VisitorMergeOp[];
}

const MAX_BATCH_STATEMENTS = 100;

export async function flushBatchToD1(
  db: Database,
  batch: PendingFlushBatch,
): Promise<void> {
  // Build prepared statements sized safely under D1's 100 bound-parameter limit
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const statements: any[] = [];

  if (batch.sessions.length > 0) {
    const size = calcInsertChunkSize(22);
    for (const chunk of chunkArray(batch.sessions, size)) {
      statements.push(
        db
          .insert(sessions)
          .values(chunk)
          .onConflictDoUpdate({
            target: sessions.id,
            set: {
              endedAt: sql.raw('excluded.ended_at'),
              durationSec: sql.raw('excluded.duration_sec'),
              exitPath: sql.raw('excluded.exit_path'),
              pageviews: sql.raw('excluded.pageviews'),
              eventsCount: sql.raw('excluded.events_count'),
              isBounce: sql.raw('excluded.is_bounce'),
            },
          }),
      );
    }
  }

  if (batch.events.length > 0) {
    const size = calcInsertChunkSize(8);
    for (const chunk of chunkArray(batch.events, size)) {
      statements.push(db.insert(events).values(chunk));
    }
  }

  if (batch.hourly.length > 0) {
    const size = calcInsertChunkSize(7);
    for (const chunk of chunkArray(batch.hourly, size)) {
      statements.push(
        db
          .insert(statsHourly)
          .values(chunk)
          .onConflictDoUpdate({
            target: [statsHourly.siteId, statsHourly.hourTs],
            set: {
              visitors: sql`${statsHourly.visitors} + excluded.visitors`,
              sessions: sql`${statsHourly.sessions} + excluded.sessions`,
              pageviews: sql`${statsHourly.pageviews} + excluded.pageviews`,
              bounces: sql`MAX(0, ${statsHourly.bounces} + excluded.bounces)`,
              durationSum: sql`MAX(0, ${statsHourly.durationSum} + excluded.duration_sum)`,
            },
          }),
      );
    }
  }

  if (batch.dailyMetrics.length > 0) {
    const size = calcInsertChunkSize(7);
    for (const chunk of chunkArray(batch.dailyMetrics, size)) {
      statements.push(
        db
          .insert(statsDailyMetrics)
          .values(chunk)
          .onConflictDoUpdate({
            target: [statsDailyMetrics.siteId, statsDailyMetrics.dateYmd],
            set: {
              visitors: sql`${statsDailyMetrics.visitors} + excluded.visitors`,
              sessions: sql`${statsDailyMetrics.sessions} + excluded.sessions`,
              pageviews: sql`${statsDailyMetrics.pageviews} + excluded.pageviews`,
              bounces: sql`MAX(0, ${statsDailyMetrics.bounces} + excluded.bounces)`,
              durationSum: sql`MAX(0, ${statsDailyMetrics.durationSum} + excluded.duration_sum)`,
            },
          }),
      );
    }
  }

  if (batch.dailyDimensions.length > 0) {
    const size = calcInsertChunkSize(8);
    for (const chunk of chunkArray(batch.dailyDimensions, size)) {
      statements.push(
        db
          .insert(statsDailyDimensions)
          .values(chunk)
          .onConflictDoUpdate({
            target: [
              statsDailyDimensions.siteId,
              statsDailyDimensions.dateYmd,
              statsDailyDimensions.dimType,
              statsDailyDimensions.dimKey,
            ],
            set: {
              sessionsCount: sql`MAX(0, ${statsDailyDimensions.sessionsCount} + excluded.sessions_count)`,
              visitorsCount: sql`MAX(0, ${statsDailyDimensions.visitorsCount} + excluded.visitors_count)`,
              pageviewsCount: sql`MAX(0, ${statsDailyDimensions.pageviewsCount} + excluded.pageviews_count)`,
              bouncesCount: sql`MAX(0, ${statsDailyDimensions.bouncesCount} + excluded.bounces_count)`,
            },
          }),
      );
    }
  }

  if (batch.botStats.length > 0) {
    const size = calcInsertChunkSize(6);
    for (const chunk of chunkArray(batch.botStats, size)) {
      statements.push(
        db
          .insert(botStatsDaily)
          .values(chunk)
          .onConflictDoUpdate({
            target: [
              botStatsDaily.siteId,
              botStatsDaily.dateYmd,
              botStatsDaily.kind,
              botStatsDaily.reason,
              botStatsDaily.label,
            ],
            set: {
              hitsCount: sql`${botStatsDaily.hitsCount} + excluded.hits_count`,
            },
          }),
      );
    }
  }

  if (batch.visitors.length > 0) {
    const size = calcInsertChunkSize(8);
    for (const chunk of chunkArray(batch.visitors, size)) {
      statements.push(
        db
          .insert(visitors)
          .values(chunk)
          .onConflictDoUpdate({
            target: [visitors.siteId, visitors.visitorId],
            set: {
              externalId: sql.raw('excluded.external_id'),
              name: sql.raw('excluded.name'),
              email: sql.raw('excluded.email'),
              traitsJson: sql.raw('excluded.traits_json'),
              traitsHash: sql.raw('excluded.traits_hash'),
              updatedAt: sql.raw('excluded.updated_at'),
            },
          }),
      );
    }
  }

  for (const merge of batch.visitorMerges) {
    statements.push(
      db
        .update(sessions)
        .set({ visitorId: merge.toVisitorId })
        .where(and(eq(sessions.siteId, merge.siteId), eq(sessions.visitorId, merge.fromVisitorId))),
    );
    statements.push(
      db
        .update(events)
        .set({ visitorId: merge.toVisitorId })
        .where(and(eq(events.siteId, merge.siteId), eq(events.visitorId, merge.fromVisitorId))),
    );
  }

  if (statements.length === 0) {
    return;
  }

  for (const stmtChunk of chunkArray(statements, MAX_BATCH_STATEMENTS)) {
    const [first, ...rest] = stmtChunk;
    await db.batch([first, ...rest]);
  }
}
