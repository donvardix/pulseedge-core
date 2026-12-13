import { DurableObject } from 'cloudflare:workers';
import type { PulseResponse } from '../../shared/analytics';
import type { BotHitInput, EnrichedEvent } from '../../shared/tracker';
import { PLAN_DEFAULTS, type PlanMode } from '../../shared/types';
import { generatePublicId } from '../auth/crypto';
import { resolveD1Database, type PulseEdgeEnv } from '../config';
import { createDb } from '../db/client';
import {
  flushBatchToD1,
  type BotStatRollupRow,
  type DailyDimensionRollupRow,
  type DailyMetricRollupRow,
  type EventInsertRow,
  type HourlyRollupRow,
  type PendingFlushBatch,
  type SessionInsertRow,
  type VisitorInsertRow,
  type VisitorMergeOp,
} from './flush';

const SESSION_WINDOW_SEC = 30 * 60;
const IMMEDIATE_FLUSH_EVENT_THRESHOLD = 200;
const FLUSH_EVENTS_BATCH_LIMIT = 250;
const MAX_DO_VISITOR_CACHE = 5000;
const LOGIN_RL_MAX_FAILURES = 10;
const LOGIN_RL_WINDOW_SEC = 15 * 60;

interface SessionBuffer {
  id: string;
  siteId: string;
  visitorId: string;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  entryPath: string;
  exitPath: string;
  hostname: string;
  pageviews: number;
  eventsCount: number;
  isBounce: number;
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
  startHourTs: number;
  startDateYmd: string;
  flushedDurationSec: number;
  flushedIsBounce: number;
  flushedExitPath: string;
  visitedPages: string[];
}

interface SerializedPendingRollups {
  sessions: Array<[string, SessionInsertRow]>;
  hourly: Array<[string, Required<HourlyRollupRow>]>;
  dailyMetrics: Array<[string, Required<DailyMetricRollupRow>]>;
  dailyDimensions: Array<[string, Required<DailyDimensionRollupRow>]>;
  bots: Array<[string, Required<BotStatRollupRow>]>;
  visitors?: Array<[string, VisitorInsertRow]>;
  visitorMerges?: Array<[string, VisitorMergeOp]>;
}

function toHourTs(tsSec: number): number {
  return Math.floor(tsSec / 3600) * 3600;
}

function toDateYmd(tsSec: number): string {
  return new Date(tsSec * 1000).toISOString().slice(0, 10);
}

function truncateLabel(value: string, maxLen = 128): string {
  const clean = value.trim();
  return clean.length > maxLen ? clean.slice(0, maxLen) : clean;
}

export class SiteTrackerDO extends DurableObject<PulseEdgeEnv> {
  private activeVisitors = new Map<string, number>();
  private activeSessions = new Map<string, SessionBuffer>();

  private pendingSessions = new Map<string, SessionInsertRow>();
  private pendingHourly = new Map<string, Required<HourlyRollupRow>>();
  private pendingDailyMetrics = new Map<string, Required<DailyMetricRollupRow>>();
  private pendingDimensions = new Map<string, Required<DailyDimensionRollupRow>>();
  private pendingBots = new Map<string, Required<BotStatRollupRow>>();
  private pendingVisitors = new Map<string, VisitorInsertRow>();
  private pendingVisitorMerges = new Map<string, VisitorMergeOp>();
  private knownVisitorHashes = new Map<string, string>();
  private mergedVisitorPairs = new Set<string>();
  private pendingEventCount = 0;

  private lastPlanMode: PlanMode = 'free';
  private dbBinding?: string;
  private alarmScheduled = false;
  private flushPromise: Promise<void> | null = null;
  private lastFlushAtMs = 0;
  private dataVersion = Date.now();
  private botsVersion = Date.now();

  constructor(ctx: DurableObjectState, env: PulseEdgeEnv) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS seen_visitors (
          bucket_key TEXT NOT NULL,
          visitor_id TEXT NOT NULL,
          PRIMARY KEY (bucket_key, visitor_id)
        );
        CREATE TABLE IF NOT EXISTS active_sessions (
          visitor_id TEXT PRIMARY KEY,
          ended_at INTEGER NOT NULL,
          data_json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS pending_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          data_json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS do_kv (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS known_visitors (
          visitor_key TEXT PRIMARY KEY,
          traits_hash TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS merged_links (
          pair_key TEXT PRIMARY KEY
        );
        CREATE TABLE IF NOT EXISTS login_attempts (
          ip TEXT PRIMARY KEY,
          failures INTEGER NOT NULL,
          window_start INTEGER NOT NULL
        );
      `);
      this.hydrateFromSqlite();
      if (
        typeof this.ctx.setWebSocketAutoResponse === 'function' &&
        typeof WebSocketRequestResponsePair !== 'undefined'
      ) {
        this.ctx.setWebSocketAutoResponse(
          new WebSocketRequestResponsePair('ping', 'pong'),
        );
      }
    });
  }

  private hydrateFromSqlite(): void {
    const kvRows = this.ctx.storage.sql
      .exec<{ key: string; value: string }>('SELECT key, value FROM do_kv')
      .toArray();
    for (const row of kvRows) {
      if (row.key === 'plan_mode' && (row.value === 'free' || row.value === 'paid')) {
        this.lastPlanMode = row.value;
      } else if (row.key === 'db_binding' && row.value) {
        this.dbBinding = row.value;
      } else if (row.key === 'pending_rollups') {
        try {
          const parsed = JSON.parse(row.value) as Partial<SerializedPendingRollups>;
          this.pendingSessions = new Map(parsed.sessions ?? []);
          this.pendingHourly = new Map(parsed.hourly ?? []);
          this.pendingDailyMetrics = new Map(parsed.dailyMetrics ?? []);
          this.pendingDimensions = new Map(parsed.dailyDimensions ?? []);
          this.pendingBots = new Map(parsed.bots ?? []);
          this.pendingVisitors = new Map(parsed.visitors ?? []);
          this.pendingVisitorMerges = new Map(parsed.visitorMerges ?? []);
        } catch {
          // Ignore malformed persisted rollups
        }
      }
    }

    const knownRows = this.ctx.storage.sql
      .exec<{ visitor_key: string; traits_hash: string }>(
        'SELECT visitor_key, traits_hash FROM known_visitors',
      )
      .toArray();
    for (const row of knownRows) {
      this.knownVisitorHashes.set(row.visitor_key, row.traits_hash);
    }

    const mergedRows = this.ctx.storage.sql
      .exec<{ pair_key: string }>('SELECT pair_key FROM merged_links')
      .toArray();
    for (const row of mergedRows) {
      this.mergedVisitorPairs.add(row.pair_key);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const activeCutoffSec =
      nowSec - (this.lastPlanMode === 'paid' ? 45 : 90);
    const cutoffSec = nowSec - SESSION_WINDOW_SEC;
    const sessionRows = this.ctx.storage.sql
      .exec<{ visitor_id: string; data_json: string }>(
        'SELECT visitor_id, data_json FROM active_sessions WHERE ended_at >= ?',
        cutoffSec,
      )
      .toArray();
    for (const row of sessionRows) {
      try {
        const session = JSON.parse(row.data_json) as SessionBuffer;
        if (!Array.isArray(session.visitedPages)) {
          session.visitedPages = [];
        }
        this.activeSessions.set(row.visitor_id, session);
        if (session.endedAt >= activeCutoffSec) {
          this.activeVisitors.set(session.visitorId, session.endedAt);
        }
      } catch {
        // Ignore malformed session row
      }
    }

    this.pendingEventCount = this.countPendingEvents();
  }

  private countPendingEvents(): number {
    const row = this.ctx.storage.sql
      .exec<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM pending_events')
      .one();
    return Number(row.cnt ?? 0);
  }

  private savePlanMode(planMode: PlanMode): void {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO do_kv (key, value) VALUES ('plan_mode', ?)",
      planMode,
    );
  }

  private saveDbBinding(dbBinding?: string): void {
    if (!dbBinding || dbBinding === this.dbBinding) {
      return;
    }
    this.dbBinding = dbBinding;
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO do_kv (key, value) VALUES ('db_binding', ?)",
      dbBinding,
    );
  }

  private savePendingRollups(): void {
    const serialized: SerializedPendingRollups = {
      sessions: Array.from(this.pendingSessions.entries()),
      hourly: Array.from(this.pendingHourly.entries()),
      dailyMetrics: Array.from(this.pendingDailyMetrics.entries()),
      dailyDimensions: Array.from(this.pendingDimensions.entries()),
      bots: Array.from(this.pendingBots.entries()),
      visitors: Array.from(this.pendingVisitors.entries()),
      visitorMerges: Array.from(this.pendingVisitorMerges.entries()),
    };
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO do_kv (key, value) VALUES ('pending_rollups', ?)",
      JSON.stringify(serialized),
    );
  }

  private syncVisitorIdentity(event: EnrichedEvent): boolean {
    let changed = false;

    if (event.visitorProfile) {
      const key = `${event.siteId}|${event.visitorId}`;
      const knownHash = this.knownVisitorHashes.get(key);
      if (knownHash !== event.visitorProfile.traitsHash) {
        this.knownVisitorHashes.set(key, event.visitorProfile.traitsHash);
        this.ctx.storage.sql.exec(
          'INSERT OR REPLACE INTO known_visitors (visitor_key, traits_hash) VALUES (?, ?)',
          key,
          event.visitorProfile.traitsHash,
        );
        this.pendingVisitors.set(key, {
          siteId: event.siteId,
          visitorId: event.visitorId,
          externalId: event.visitorProfile.externalId,
          name: event.visitorProfile.name ?? null,
          email: event.visitorProfile.email ?? null,
          traitsJson: event.visitorProfile.traitsJson ?? null,
          traitsHash: event.visitorProfile.traitsHash,
          updatedAt: event.timestamp,
        });
        changed = true;
      }
    }

    if (event.anonVisitorId && event.anonVisitorId !== event.visitorId) {
      const pairKey = `${event.siteId}|${event.anonVisitorId}|${event.visitorId}`;
      if (!this.mergedVisitorPairs.has(pairKey)) {
        this.mergedVisitorPairs.add(pairKey);
        this.ctx.storage.sql.exec(
          'INSERT OR IGNORE INTO merged_links (pair_key) VALUES (?)',
          pairKey,
        );

        const anonSession = this.activeSessions.get(event.anonVisitorId);
        if (anonSession && event.timestamp - anonSession.endedAt <= SESSION_WINDOW_SEC) {
          this.activeSessions.delete(event.anonVisitorId);
          this.ctx.storage.sql.exec(
            'DELETE FROM active_sessions WHERE visitor_id = ?',
            event.anonVisitorId,
          );
          if (!this.activeSessions.has(event.visitorId)) {
            anonSession.visitorId = event.visitorId;
            this.activeSessions.set(event.visitorId, anonSession);
            this.saveActiveSession(anonSession);
            this.pendingSessions.set(anonSession.id, this.sessionToInsertRow(anonSession));
          }
        }

        this.pendingVisitorMerges.set(pairKey, {
          siteId: event.siteId,
          fromVisitorId: event.anonVisitorId,
          toVisitorId: event.visitorId,
        });
        changed = true;
      }
    }

    return changed;
  }

  private saveActiveSession(session: SessionBuffer): void {
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO active_sessions (visitor_id, ended_at, data_json) VALUES (?, ?, ?)',
      session.visitorId,
      session.endedAt,
      JSON.stringify(session),
    );
  }

  private appendPendingEvent(row: EventInsertRow): void {
    this.ctx.storage.sql.exec(
      'INSERT INTO pending_events (data_json) VALUES (?)',
      JSON.stringify(row),
    );
    this.pendingEventCount += 1;
  }

  private markSeenIfNew(bucketKey: string, visitorId: string): boolean {
    const cursor = this.ctx.storage.sql.exec(
      'INSERT OR IGNORE INTO seen_visitors (bucket_key, visitor_id) VALUES (?, ?)',
      bucketKey,
      visitorId,
    );
    return cursor.rowsWritten > 0;
  }

  private pruneOldSeenVisitors(nowSec: number): void {
    const twoDaysAgoYmd = toDateYmd(nowSec - 2 * 24 * 60 * 60);
    const twoDaysAgoHour = toHourTs(nowSec - 2 * 24 * 60 * 60);
    this.ctx.storage.sql.exec(
      "DELETE FROM seen_visitors WHERE (bucket_key LIKE 'd:%' AND substr(bucket_key, 3, 10) < ?) OR (bucket_key LIKE 'h:%' AND CAST(substr(bucket_key, 3) AS INTEGER) < ?)",
      twoDaysAgoYmd,
      twoDaysAgoHour,
    );
  }

  private addHourlyDelta(
    siteId: string,
    hourTs: number,
    delta: { visitors?: number; sessions?: number; pageviews?: number; bounces?: number; durationSum?: number },
  ): void {
    const key = `${siteId}|${hourTs}`;
    const current = this.pendingHourly.get(key) ?? {
      siteId,
      hourTs,
      visitors: 0,
      sessions: 0,
      pageviews: 0,
      bounces: 0,
      durationSum: 0,
    };
    current.visitors += delta.visitors ?? 0;
    current.sessions += delta.sessions ?? 0;
    current.pageviews += delta.pageviews ?? 0;
    current.bounces += delta.bounces ?? 0;
    current.durationSum += delta.durationSum ?? 0;
    this.pendingHourly.set(key, current);
  }

  private addDailyMetricDelta(
    siteId: string,
    dateYmd: string,
    delta: { visitors?: number; sessions?: number; pageviews?: number; bounces?: number; durationSum?: number },
  ): void {
    const key = `${siteId}|${dateYmd}`;
    const current = this.pendingDailyMetrics.get(key) ?? {
      siteId,
      dateYmd,
      visitors: 0,
      sessions: 0,
      pageviews: 0,
      bounces: 0,
      durationSum: 0,
    };
    current.visitors += delta.visitors ?? 0;
    current.sessions += delta.sessions ?? 0;
    current.pageviews += delta.pageviews ?? 0;
    current.bounces += delta.bounces ?? 0;
    current.durationSum += delta.durationSum ?? 0;
    this.pendingDailyMetrics.set(key, current);
  }

  private addDimensionDelta(
    siteId: string,
    dateYmd: string,
    dimType: string,
    dimKey: string,
    delta: { sessions?: number; visitors?: number; pageviews?: number; bounces?: number },
  ): void {
    if (!dimKey) {
      return;
    }
    const cleanKey = truncateLabel(dimKey, 255);
    const mapKey = `${siteId}|${dateYmd}|${dimType}|${cleanKey}`;
    const current = this.pendingDimensions.get(mapKey) ?? {
      siteId,
      dateYmd,
      dimType,
      dimKey: cleanKey,
      sessionsCount: 0,
      visitorsCount: 0,
      pageviewsCount: 0,
      bouncesCount: 0,
    };
    current.sessionsCount += delta.sessions ?? 0;
    current.visitorsCount += delta.visitors ?? 0;
    current.pageviewsCount += delta.pageviews ?? 0;
    current.bouncesCount += delta.bounces ?? 0;
    this.pendingDimensions.set(mapKey, current);
  }

  private getSessionDimPairs(session: SessionBuffer): Array<[string, string]> {
    const pairs: Array<[string, string]> = [
      ['entry', session.entryPath],
      ['hostname', session.hostname],
      ['channel', session.channel],
      ['browser', session.browser],
      ['os', session.os],
      ['device', session.device],
    ];
    if (session.referrerDomain) {
      pairs.push(['referrer', session.referrerDomain]);
    }
    if (session.utmSource) {
      pairs.push(['utm_source', session.utmSource]);
    }
    if (session.utmMedium) {
      pairs.push(['utm_medium', session.utmMedium]);
    }
    if (session.utmCampaign) {
      pairs.push(['utm_campaign', session.utmCampaign]);
    }
    if (session.country) {
      pairs.push(['country', session.country]);
    }
    if (session.city) {
      pairs.push(['city', session.city]);
    }
    return pairs;
  }

  private sessionToInsertRow(session: SessionBuffer): SessionInsertRow {
    return {
      id: session.id,
      siteId: session.siteId,
      visitorId: session.visitorId,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      durationSec: session.durationSec,
      entryPath: session.entryPath,
      exitPath: session.exitPath,
      hostname: session.hostname,
      pageviews: session.pageviews,
      eventsCount: session.eventsCount,
      isBounce: session.isBounce,
      referrerDomain: session.referrerDomain,
      channel: session.channel,
      utmSource: session.utmSource,
      utmMedium: session.utmMedium,
      utmCampaign: session.utmCampaign,
      country: session.country,
      city: session.city,
      browser: session.browser,
      os: session.os,
      device: session.device,
    };
  }

  private async ensureAlarm(planMode: PlanMode): Promise<void> {
    if (this.lastPlanMode !== planMode) {
      this.lastPlanMode = planMode;
      this.savePlanMode(planMode);
    }
    if (this.alarmScheduled) {
      return;
    }
    const existingAlarm = await this.ctx.storage.getAlarm();
    if (existingAlarm !== null && existingAlarm > Date.now()) {
      this.alarmScheduled = true;
      return;
    }
    const delayMs = PLAN_DEFAULTS[planMode].doFlushIntervalSec * 1000;
    await this.ctx.storage.setAlarm(Date.now() + delayMs);
    this.alarmScheduled = true;
  }

  private async ensureShortAlarm(delayMs: number): Promise<void> {
    const targetAt = Date.now() + delayMs;
    const existingAlarm = await this.ctx.storage.getAlarm();
    if (existingAlarm !== null && existingAlarm > Date.now() && existingAlarm <= targetAt) {
      return;
    }
    await this.ctx.storage.setAlarm(targetAt);
    this.alarmScheduled = true;
  }

  private getConnectedSockets(): WebSocket[] {
    return typeof this.ctx.getWebSockets === 'function' ? this.ctx.getWebSockets() : [];
  }

  private buildPulsePayload(): PulseResponse & { type: 'pulse' } {
    return {
      type: 'pulse',
      version: this.dataVersion,
      botsVersion: this.botsVersion,
      onlineCount: this.activeVisitors.size,
    };
  }

  private broadcastPulse(): void {
    const sockets = this.getConnectedSockets();
    if (sockets.length === 0) {
      return;
    }
    const payload = JSON.stringify(this.buildPulsePayload());
    for (const ws of sockets) {
      try {
        ws.send(payload);
      } catch {
        // Ignore closed/closing socket send errors
      }
    }
  }

  private async notifyLiveSubscribers(planMode: PlanMode): Promise<void> {
    const sockets = this.getConnectedSockets();
    if (sockets.length === 0) {
      if (this.pendingEventCount >= IMMEDIATE_FLUSH_EVENT_THRESHOLD) {
        await this.flushNow();
      } else {
        await this.ensureAlarm(planMode);
      }
      return;
    }

    const wantsFlush = sockets.some((ws) => {
      try {
        const attachment = ws.deserializeAttachment() as { flush?: boolean } | null;
        return attachment?.flush !== false;
      } catch {
        return true;
      }
    });

    if (wantsFlush && this.hasPendingWork()) {
      if (
        this.pendingEventCount >= IMMEDIATE_FLUSH_EVENT_THRESHOLD ||
        Date.now() - this.lastFlushAtMs >= 300
      ) {
        await this.flushNow();
        this.broadcastPulse();
        await this.scheduleExpiryAlarmIfNeeded(planMode);
        return;
      }
      this.broadcastPulse();
      await this.ensureShortAlarm(350);
      return;
    }

    this.broadcastPulse();
    await this.ensureAlarm(planMode);
  }

  private async scheduleExpiryAlarmIfNeeded(planMode: PlanMode): Promise<void> {
    if (this.activeVisitors.size === 0 || this.getConnectedSockets().length === 0) {
      return;
    }
    const activeWindowSec = planMode === 'paid' ? 45 : 90;
    let oldestSec = Number.POSITIVE_INFINITY;
    for (const lastSeen of this.activeVisitors.values()) {
      if (lastSeen < oldestSec) oldestSec = lastSeen;
    }
    if (!Number.isFinite(oldestSec)) return;
    const expireAtMs = (oldestSec + activeWindowSec + 1) * 1000;
    await this.ensureShortAlarm(Math.max(1000, expireAtMs - Date.now()));
  }

  private hasPendingWork(): boolean {
    return (
      this.pendingSessions.size > 0 ||
      this.pendingEventCount > 0 ||
      this.pendingHourly.size > 0 ||
      this.pendingDailyMetrics.size > 0 ||
      this.pendingDimensions.size > 0 ||
      this.pendingBots.size > 0 ||
      this.pendingVisitors.size > 0 ||
      this.pendingVisitorMerges.size > 0
    );
  }

  private restoreBatchOnError(batch: PendingFlushBatch): void {
    for (const s of batch.sessions) {
      if (!this.pendingSessions.has(s.id)) {
        this.pendingSessions.set(s.id, s);
      }
    }
    for (const v of batch.visitors) {
      const key = `${v.siteId}|${v.visitorId}`;
      if (!this.pendingVisitors.has(key)) {
        this.pendingVisitors.set(key, v);
      }
    }
    for (const m of batch.visitorMerges) {
      const pairKey = `${m.siteId}|${m.fromVisitorId}|${m.toVisitorId}`;
      if (!this.pendingVisitorMerges.has(pairKey)) {
        this.pendingVisitorMerges.set(pairKey, m);
      }
    }
    for (const h of batch.hourly) {
      this.addHourlyDelta(h.siteId, h.hourTs, {
        visitors: h.visitors,
        sessions: h.sessions,
        pageviews: h.pageviews,
        bounces: h.bounces,
        durationSum: h.durationSum,
      });
    }
    for (const d of batch.dailyMetrics) {
      this.addDailyMetricDelta(d.siteId, d.dateYmd, {
        visitors: d.visitors,
        sessions: d.sessions,
        pageviews: d.pageviews,
        bounces: d.bounces,
        durationSum: d.durationSum,
      });
    }
    for (const dim of batch.dailyDimensions) {
      this.addDimensionDelta(dim.siteId, dim.dateYmd, dim.dimType, dim.dimKey, {
        sessions: dim.sessionsCount,
        visitors: dim.visitorsCount,
        pageviews: dim.pageviewsCount,
        bounces: dim.bouncesCount,
      });
    }
    for (const b of batch.botStats) {
      const key = `${b.siteId}|${b.dateYmd}|${b.kind}|${b.reason}|${b.label}`;
      const current = this.pendingBots.get(key) ?? {
        siteId: b.siteId,
        dateYmd: b.dateYmd,
        kind: b.kind,
        reason: b.reason,
        label: b.label,
        hitsCount: 0,
      };
      current.hitsCount += b.hitsCount ?? 0;
      this.pendingBots.set(key, current);
    }
    this.savePendingRollups();
    this.pendingEventCount = this.countPendingEvents();
  }

  async ingestEvent(event: EnrichedEvent, planMode: PlanMode, dbBinding?: string): Promise<void> {
    this.saveDbBinding(dbBinding);
    if (this.lastPlanMode !== planMode) {
      this.lastPlanMode = planMode;
      this.savePlanMode(planMode);
    }

    const identityChanged = this.syncVisitorIdentity(event);

    if (event.type === 'leave') {
      this.activeVisitors.delete(event.visitorId);
    } else if (!event.skipRealtime) {
      this.activeVisitors.set(event.visitorId, event.timestamp);
    }

    if (event.type === 'id') {
      if (identityChanged) {
        this.dataVersion += 1;
        this.savePendingRollups();
        await this.notifyLiveSubscribers(planMode);
      }
      return;
    }

    const existingSession = this.activeSessions.get(event.visitorId);
    const isSessionActive =
      existingSession && event.timestamp - existingSession.endedAt <= SESSION_WINDOW_SEC;

    if (!isSessionActive && event.type === 'ev' && event.sessionMode === 'event_only') {
      const eventDateYmd = toDateYmd(event.timestamp);
      const eventDimKey = event.eventName || event.eventKind;
      const isNewEventVisitor = this.markSeenIfNew(
        `d:${eventDateYmd}:event:${eventDimKey}`,
        event.visitorId,
      );
      this.addDimensionDelta(event.siteId, eventDateYmd, 'event', eventDimKey, {
        pageviews: 1,
        visitors: isNewEventVisitor ? 1 : 0,
      });
      this.appendPendingEvent({
        siteId: event.siteId,
        sessionId: 'server',
        visitorId: event.visitorId,
        type: event.eventKind,
        eventName: event.eventName,
        path: event.path,
        propsJson: event.propsJson,
        createdAt: event.timestamp,
      });
      this.dataVersion += 1;
      this.savePendingRollups();
      await this.notifyLiveSubscribers(planMode);
      return;
    }

    if (!isSessionActive) {
      if (event.type === 'hb' || event.type === 'leave') {
        return;
      }

      const startHourTs = toHourTs(event.timestamp);
      const startDateYmd = toDateYmd(event.timestamp);
      const isPageview = event.type === 'pv';
      const initialBounce = isPageview ? 1 : 0;

      const session: SessionBuffer = {
        id: generatePublicId('ses_', 6),
        siteId: event.siteId,
        visitorId: event.visitorId,
        startedAt: event.timestamp,
        endedAt: event.timestamp,
        durationSec: 0,
        entryPath: event.path,
        exitPath: event.path,
        hostname: event.hostname,
        pageviews: isPageview ? 1 : 0,
        eventsCount: isPageview ? 0 : 1,
        isBounce: initialBounce,
        referrerDomain: event.referrerDomain,
        channel: event.channel,
        utmSource: event.utmSource,
        utmMedium: event.utmMedium,
        utmCampaign: event.utmCampaign,
        country: event.country,
        city: event.city,
        browser: event.browser,
        os: event.os,
        device: event.device,
        startHourTs,
        startDateYmd,
        flushedDurationSec: 0,
        flushedIsBounce: initialBounce,
        flushedExitPath: event.path,
        visitedPages: [],
      };

      this.activeSessions.set(event.visitorId, session);
      this.pendingSessions.set(session.id, this.sessionToInsertRow(session));

      const isNewHourVisitor = this.markSeenIfNew(`h:${startHourTs}`, event.visitorId);
      const isNewDayVisitor = this.markSeenIfNew(`d:${startDateYmd}`, event.visitorId);

      this.addHourlyDelta(event.siteId, startHourTs, {
        visitors: isNewHourVisitor ? 1 : 0,
        sessions: 1,
        pageviews: isPageview ? 1 : 0,
        bounces: initialBounce,
      });
      this.addDailyMetricDelta(event.siteId, startDateYmd, {
        visitors: isNewDayVisitor ? 1 : 0,
        sessions: 1,
        pageviews: isPageview ? 1 : 0,
        bounces: initialBounce,
      });

      const dimPairs = [
        ...this.getSessionDimPairs(session),
        ['exit', session.exitPath] as [string, string],
      ];
      for (const [dimType, dimKey] of dimPairs) {
        const isNewDimVisitor = this.markSeenIfNew(
          `d:${startDateYmd}:${dimType}:${dimKey}`,
          event.visitorId,
        );
        this.addDimensionDelta(event.siteId, startDateYmd, dimType, dimKey, {
          sessions: 1,
          visitors: isNewDimVisitor ? 1 : 0,
          bounces: initialBounce,
        });
      }
    } else {
      const session = existingSession;
      if (event.timestamp > session.endedAt) {
        session.endedAt = event.timestamp;
        session.durationSec = Math.max(0, session.endedAt - session.startedAt);
      }

      if (event.type === 'pv') {
        session.pageviews += 1;
        session.exitPath = event.path;
      } else if (event.type === 'ev') {
        session.eventsCount += 1;
      }

      session.isBounce = session.pageviews <= 1 && session.eventsCount === 0 ? 1 : 0;

      const durationDelta = session.durationSec - session.flushedDurationSec;
      const bounceDelta = session.isBounce - session.flushedIsBounce;
      const oldFlushedBounce = session.flushedIsBounce;
      session.flushedDurationSec = session.durationSec;
      session.flushedIsBounce = session.isBounce;

      const eventHourTs = toHourTs(event.timestamp);
      const eventDateYmd = toDateYmd(event.timestamp);

      if (durationDelta !== 0 || bounceDelta !== 0) {
        this.addHourlyDelta(event.siteId, session.startHourTs, {
          durationSum: durationDelta,
          bounces: bounceDelta,
        });
        this.addDailyMetricDelta(event.siteId, session.startDateYmd, {
          durationSum: durationDelta,
          bounces: bounceDelta,
        });
      }

      if (event.type === 'pv') {
        const isNewHourVisitor = this.markSeenIfNew(`h:${eventHourTs}`, event.visitorId);
        const isNewDayVisitor = this.markSeenIfNew(`d:${eventDateYmd}`, event.visitorId);
        this.addHourlyDelta(event.siteId, eventHourTs, {
          visitors: isNewHourVisitor ? 1 : 0,
          pageviews: 1,
        });
        this.addDailyMetricDelta(event.siteId, eventDateYmd, {
          visitors: isNewDayVisitor ? 1 : 0,
          pageviews: 1,
        });
      }

      if (bounceDelta !== 0) {
        for (const [dimType, dimKey] of this.getSessionDimPairs(session)) {
          this.addDimensionDelta(event.siteId, session.startDateYmd, dimType, dimKey, {
            bounces: bounceDelta,
          });
        }
      }

      if (session.exitPath !== session.flushedExitPath) {
        this.addDimensionDelta(event.siteId, session.startDateYmd, 'exit', session.flushedExitPath, {
          sessions: -1,
          bounces: -oldFlushedBounce,
        });
        const isNewExitVisitor = this.markSeenIfNew(
          `d:${session.startDateYmd}:exit:${session.exitPath}`,
          event.visitorId,
        );
        this.addDimensionDelta(event.siteId, session.startDateYmd, 'exit', session.exitPath, {
          sessions: 1,
          visitors: isNewExitVisitor ? 1 : 0,
          bounces: session.isBounce,
        });
        session.flushedExitPath = session.exitPath;
      } else if (bounceDelta !== 0) {
        this.addDimensionDelta(event.siteId, session.startDateYmd, 'exit', session.exitPath, {
          bounces: bounceDelta,
        });
      }

      this.pendingSessions.set(session.id, this.sessionToInsertRow(session));
    }

    const activeSession = this.activeSessions.get(event.visitorId);
    if (!activeSession) {
      return;
    }

    if (event.type === 'pv') {
      const eventDateYmd = toDateYmd(event.timestamp);
      const isNewPageVisitor = this.markSeenIfNew(
        `d:${eventDateYmd}:page:${event.path}`,
        event.visitorId,
      );
      const isNewSessionPage = !activeSession.visitedPages.includes(event.path);
      if (isNewSessionPage) {
        activeSession.visitedPages.push(event.path);
      }
      this.addDimensionDelta(event.siteId, eventDateYmd, 'page', event.path, {
        sessions: isNewSessionPage ? 1 : 0,
        pageviews: 1,
        visitors: isNewPageVisitor ? 1 : 0,
      });

      this.appendPendingEvent({
        siteId: event.siteId,
        sessionId: activeSession.id,
        visitorId: event.visitorId,
        type: 'pageview',
        eventName: null,
        path: event.path,
        propsJson: null,
        createdAt: event.timestamp,
      });
    } else if (event.type === 'ev') {
      const eventDateYmd = toDateYmd(event.timestamp);
      const eventDimKey = event.eventName || event.eventKind;
      const isNewEventVisitor = this.markSeenIfNew(
        `d:${eventDateYmd}:event:${eventDimKey}`,
        event.visitorId,
      );
      this.addDimensionDelta(event.siteId, eventDateYmd, 'event', eventDimKey, {
        pageviews: 1,
        visitors: isNewEventVisitor ? 1 : 0,
      });

      this.appendPendingEvent({
        siteId: event.siteId,
        sessionId: activeSession.id,
        visitorId: event.visitorId,
        type: event.eventKind,
        eventName: event.eventName,
        path: event.path,
        propsJson: event.propsJson,
        createdAt: event.timestamp,
      });
    }

    this.dataVersion += 1;
    this.saveActiveSession(activeSession);
    this.savePendingRollups();

    await this.notifyLiveSubscribers(planMode);
  }

  async ingestBotHit(hit: BotHitInput, planMode: PlanMode, dbBinding?: string): Promise<void> {
    this.saveDbBinding(dbBinding);
    if (this.lastPlanMode !== planMode) {
      this.lastPlanMode = planMode;
      this.savePlanMode(planMode);
    }
    const dateYmd = toDateYmd(hit.timestamp);

    const entries: Array<[BotStatRollupRow['kind'], string]> = [
      ['summary', hit.reason],
      ['ua', truncateLabel(hit.uaLabel || 'Unknown', 120)],
      ['path', truncateLabel(hit.path || '/', 255)],
    ];

    for (const [kind, label] of entries) {
      const key = `${hit.siteId}|${dateYmd}|${kind}|${hit.reason}|${label}`;
      const current = this.pendingBots.get(key) ?? {
        siteId: hit.siteId,
        dateYmd,
        kind,
        reason: hit.reason,
        label,
        hitsCount: 0,
      };
      current.hitsCount += 1;
      this.pendingBots.set(key, current);
    }

    this.botsVersion += 1;
    this.savePendingRollups();
    await this.notifyLiveSubscribers(planMode);
  }

  private pruneActiveVisitors(planMode: PlanMode = this.lastPlanMode): boolean {
    const nowSec = Math.floor(Date.now() / 1000);
    const activeWindowSec = planMode === 'paid' ? 45 : 90;
    let removed = false;
    for (const [visitorId, lastSeen] of this.activeVisitors) {
      if (nowSec - lastSeen > activeWindowSec) {
        this.activeVisitors.delete(visitorId);
        removed = true;
      }
    }
    return removed;
  }

  async getPulse(
    opts: { flushIfDirty?: boolean; planMode?: PlanMode; dbBinding?: string } = {},
  ): Promise<PulseResponse> {
    this.saveDbBinding(opts.dbBinding);
    const mode = opts.planMode ?? this.lastPlanMode;
    this.pruneActiveVisitors(mode);

    if (opts.flushIfDirty && this.hasPendingWork() && Date.now() - this.lastFlushAtMs >= 900) {
      await this.flushNow(opts.dbBinding);
    }

    return {
      version: this.dataVersion,
      botsVersion: this.botsVersion,
      onlineCount: this.activeVisitors.size,
    };
  }

  async flushNow(dbBinding?: string): Promise<void> {
    this.saveDbBinding(dbBinding);
    if (this.flushPromise) {
      return this.flushPromise;
    }
    this.flushPromise = this.runFlushNow().finally(() => {
      this.flushPromise = null;
      this.lastFlushAtMs = Date.now();
    });
    return this.flushPromise;
  }

  private pruneVisitorCaches(): void {
    if (this.knownVisitorHashes.size > MAX_DO_VISITOR_CACHE) {
      const excess = this.knownVisitorHashes.size - MAX_DO_VISITOR_CACHE;
      const stale = this.ctx.storage.sql
        .exec<{ visitor_key: string }>(
          'SELECT visitor_key FROM known_visitors ORDER BY rowid ASC LIMIT ?',
          excess,
        )
        .toArray();
      if (stale.length > 0) {
        this.ctx.storage.sql.exec(
          'DELETE FROM known_visitors WHERE rowid IN (SELECT rowid FROM known_visitors ORDER BY rowid ASC LIMIT ?)',
          excess,
        );
        for (const row of stale) {
          this.knownVisitorHashes.delete(row.visitor_key);
        }
      }
    }

    if (this.mergedVisitorPairs.size > MAX_DO_VISITOR_CACHE) {
      const excess = this.mergedVisitorPairs.size - MAX_DO_VISITOR_CACHE;
      const stale = this.ctx.storage.sql
        .exec<{ pair_key: string }>(
          'SELECT pair_key FROM merged_links ORDER BY rowid ASC LIMIT ?',
          excess,
        )
        .toArray();
      if (stale.length > 0) {
        this.ctx.storage.sql.exec(
          'DELETE FROM merged_links WHERE rowid IN (SELECT rowid FROM merged_links ORDER BY rowid ASC LIMIT ?)',
          excess,
        );
        for (const row of stale) {
          this.mergedVisitorPairs.delete(row.pair_key);
        }
      }
    }
  }

  private async runFlushNow(): Promise<void> {
    const eventRows = this.ctx.storage.sql
      .exec<{ id: number; data_json: string }>(
        'SELECT id, data_json FROM pending_events ORDER BY id ASC LIMIT ?',
        FLUSH_EVENTS_BATCH_LIMIT,
      )
      .toArray();

    let maxEventId = 0;
    const parsedEvents: EventInsertRow[] = [];
    for (const row of eventRows) {
      if (row.id > maxEventId) {
        maxEventId = row.id;
      }
      try {
        parsedEvents.push(JSON.parse(row.data_json) as EventInsertRow);
      } catch {
        // Skip malformed event
      }
    }

    const batch: PendingFlushBatch = {
      sessions: Array.from(this.pendingSessions.values()),
      events: parsedEvents,
      hourly: Array.from(this.pendingHourly.values()),
      dailyMetrics: Array.from(this.pendingDailyMetrics.values()),
      dailyDimensions: Array.from(this.pendingDimensions.values()),
      botStats: Array.from(this.pendingBots.values()),
      visitors: Array.from(this.pendingVisitors.values()),
      visitorMerges: Array.from(this.pendingVisitorMerges.values()),
    };

    this.pendingSessions = new Map();
    this.pendingHourly = new Map();
    this.pendingDailyMetrics = new Map();
    this.pendingDimensions = new Map();
    this.pendingBots = new Map();
    this.pendingVisitors = new Map();
    this.pendingVisitorMerges = new Map();
    this.savePendingRollups();

    try {
      const d1 = resolveD1Database(
        this.env,
        this.dbBinding ? { db: this.dbBinding } : undefined,
      );
      await flushBatchToD1(createDb(d1), batch);
    } catch (err) {
      this.restoreBatchOnError(batch);
      throw err;
    }

    if (maxEventId > 0) {
      this.ctx.storage.sql.exec('DELETE FROM pending_events WHERE id <= ?', maxEventId);
    }
    this.pendingEventCount = this.countPendingEvents();

    const nowSec = Math.floor(Date.now() / 1000);
    const cutoffSec = nowSec - SESSION_WINDOW_SEC;
    for (const [visitorId, session] of this.activeSessions) {
      if (session.endedAt < cutoffSec) {
        this.activeSessions.delete(visitorId);
      }
    }
    this.ctx.storage.sql.exec('DELETE FROM active_sessions WHERE ended_at < ?', cutoffSec);
    this.pruneOldSeenVisitors(nowSec);
    this.pruneVisitorCaches();

    if (this.pendingEventCount > 0) {
      await this.ensureShortAlarm(250);
    }
  }

  async checkLoginRateLimit(ip: string): Promise<{ allowed: boolean; retryAfterSec: number }> {
    const nowSec = Math.floor(Date.now() / 1000);
    this.ctx.storage.sql.exec(
      'DELETE FROM login_attempts WHERE window_start < ?',
      nowSec - LOGIN_RL_WINDOW_SEC,
    );
    const row = this.ctx.storage.sql
      .exec<{ failures: number; window_start: number }>(
        'SELECT failures, window_start FROM login_attempts WHERE ip = ?',
        ip,
      )
      .toArray()[0];

    if (!row || nowSec - row.window_start >= LOGIN_RL_WINDOW_SEC) {
      return { allowed: true, retryAfterSec: 0 };
    }
    if (row.failures >= LOGIN_RL_MAX_FAILURES) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, LOGIN_RL_WINDOW_SEC - (nowSec - row.window_start)),
      };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  async recordLoginAttempt(ip: string, success: boolean): Promise<void> {
    if (success) {
      this.ctx.storage.sql.exec('DELETE FROM login_attempts WHERE ip = ?', ip);
      return;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const existing = this.ctx.storage.sql
      .exec<{ failures: number; window_start: number }>(
        'SELECT failures, window_start FROM login_attempts WHERE ip = ?',
        ip,
      )
      .toArray()[0];
    if (!existing || nowSec - existing.window_start >= LOGIN_RL_WINDOW_SEC) {
      this.ctx.storage.sql.exec(
        'INSERT OR REPLACE INTO login_attempts (ip, failures, window_start) VALUES (?, 1, ?)',
        ip,
        nowSec,
      );
      return;
    }
    this.ctx.storage.sql.exec(
      'UPDATE login_attempts SET failures = failures + 1 WHERE ip = ?',
      ip,
    );
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const url = new URL(request.url);
    const flush = url.searchParams.get('flush') !== '0';

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ flush });

    this.pruneActiveVisitors(this.lastPlanMode);
    if (flush && this.hasPendingWork()) {
      await this.flushNow();
    }
    server.send(JSON.stringify(this.buildPulsePayload()));

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') {
      return;
    }
    try {
      const parsed = JSON.parse(message) as { type?: string; flush?: boolean };
      if (parsed.type === 'mode') {
        const flush = parsed.flush !== false;
        ws.serializeAttachment({ flush });
        if (flush && this.hasPendingWork()) {
          await this.flushNow();
          this.broadcastPulse();
        }
      } else if (parsed.type === 'sync') {
        this.pruneActiveVisitors(this.lastPlanMode);
        ws.send(JSON.stringify(this.buildPulsePayload()));
      }
    } catch {
      // Ignore malformed control frames
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) {
        ws.close(code, reason);
      } else {
        ws.close();
      }
    } catch {
      // Ignore already-closed sockets
    }
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    console.error('[SiteTrackerDO] WebSocket error:', error);
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // Ignore close errors
    }
  }

  async alarm(): Promise<void> {
    this.alarmScheduled = false;
    try {
      const hadPending = this.hasPendingWork();
      await this.flushNow();
      const pruned = this.pruneActiveVisitors(this.lastPlanMode);
      if (hadPending || pruned) {
        this.broadcastPulse();
      }
    } catch (err) {
      console.error('[SiteTrackerDO] alarm flush failed:', err);
      throw err;
    }
    if (this.hasPendingWork()) {
      await this.ensureAlarm(this.lastPlanMode);
    } else {
      await this.scheduleExpiryAlarmIfNeeded(this.lastPlanMode);
    }
  }
}
