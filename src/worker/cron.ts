import { lt } from 'drizzle-orm';
import { PLAN_DEFAULTS, type PlanMode } from '../shared/types';
import { generateRandomHex } from './auth/crypto';
import { resolveD1Database, type PulseEdgeBindingsConfig, type PulseEdgeEnv } from './config';
import { createDb } from './db/client';
import { events, sessions, statsHourly } from './db/schema';
import { buildSettingUpsert, getInstanceConfig, SETTING_KEYS } from './db/settings';

const HOURLY_RETENTION_SEC = 60 * 24 * 60 * 60; // 60 days

export interface PulseEdgeCronOptions {
  bindings?: PulseEdgeBindingsConfig;
  planMode?: PlanMode;
  rawRetentionDays?: number;
  nowMs?: number;
}

export async function runDailyMaintenance(
  env: PulseEdgeEnv,
  options: PulseEdgeCronOptions = {},
): Promise<void> {
  const db = createDb(resolveD1Database(env, options.bindings));
  const config = await getInstanceConfig(db);
  const usesEnvSecret =
    typeof env.PULSEEDGE_ADMIN_PASSWORD === 'string' && env.PULSEEDGE_ADMIN_PASSWORD.length > 0;

  if (!usesEnvSecret && !config.setupCompleted) {
    return;
  }

  const nowMs = options.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const effectivePlan = options.planMode ?? config.planMode;
  const retentionDays =
    options.rawRetentionDays ??
    (usesEnvSecret ? PLAN_DEFAULTS[effectivePlan].defaultRetentionDays : config.rawRetentionDays);

  const rawCutoffSec = nowSec - retentionDays * 24 * 60 * 60;
  const hourlyCutoffSec = nowSec - HOURLY_RETENTION_SEC;
  const newSalt = generateRandomHex(32);

  await db.batch([
    buildSettingUpsert(db, SETTING_KEYS.DAILY_SALT, newSalt, nowSec),
    buildSettingUpsert(db, SETTING_KEYS.DAILY_SALT_UPDATED_AT, String(nowSec), nowSec),
    db.delete(events).where(lt(events.createdAt, rawCutoffSec)),
    db.delete(sessions).where(lt(sessions.startedAt, rawCutoffSec)),
    db.delete(statsHourly).where(lt(statsHourly.hourTs, hourlyCutoffSec)),
  ]);
}

export async function handlePulseEdgeCron(
  env: PulseEdgeEnv,
  ctx: ExecutionContext,
  options?: PulseEdgeCronOptions,
): Promise<void> {
  ctx.waitUntil(runDailyMaintenance(env, options));
}
