import { eq } from 'drizzle-orm';
import {
  DEFAULT_AUTOTRACK_CONFIG,
  PLAN_DEFAULTS,
  type AuthMode,
  type CoreAuthMode,
  type PlanMode,
} from '../../shared/types';
import { deriveFallbackJwtSecret, generateRandomHex } from '../auth/crypto';
import type { NormalizedPulseEdgeOptions, PulseEdgeDefaultSite, PulseEdgeEnv } from '../config';
import type { Database } from './client';
import { instanceSettings, sites } from './schema';

export const SETTING_KEYS = {
  SETUP_COMPLETED: 'setup_completed',
  PLAN_MODE: 'plan_mode',
  PASSWORD_HASH: 'password_hash',
  AUTH_MODE: 'auth_mode',
  JWT_SECRET: 'jwt_secret',
  DAILY_SALT: 'daily_salt',
  DAILY_SALT_UPDATED_AT: 'daily_salt_updated_at',
  RAW_RETENTION_DAYS: 'raw_retention_days',
  CF_ACCESS_TEAM_DOMAIN: 'cf_access_team_domain',
  CF_ACCESS_AUD: 'cf_access_aud',
} as const;

export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS];

export interface InstanceConfig {
  setupCompleted: boolean;
  planMode: PlanMode;
  passwordHash: string;
  authMode: AuthMode;
  jwtSecret: string;
  dailySalt: string;
  dailySaltUpdatedAt: number;
  rawRetentionDays: number;
  cfAccessTeamDomain: string;
  cfAccessAud: string;
}

export interface RuntimeConfig extends InstanceConfig {
  coreAuthMode: CoreAuthMode;
  adminUser: string;
  adminPassword: string;
  requiresUsername: boolean;
}

export async function getAllSettingsMap(db: Database): Promise<Map<string, string>> {
  const rows = await db.select().from(instanceSettings);
  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(row.key, row.value);
  }
  return map;
}

export async function getInstanceConfig(db: Database): Promise<InstanceConfig> {
  const map = await getAllSettingsMap(db);
  const rawPlan = map.get(SETTING_KEYS.PLAN_MODE);
  const planMode: PlanMode = rawPlan === 'paid' ? 'paid' : 'free';

  const rawAuth = map.get(SETTING_KEYS.AUTH_MODE);
  const authMode: AuthMode =
    rawAuth === 'cf_access' || rawAuth === 'both' ? rawAuth : 'password';

  const parsedRetention = Number.parseInt(
    map.get(SETTING_KEYS.RAW_RETENTION_DAYS) ?? '',
    10,
  );
  const rawRetentionDays =
    Number.isFinite(parsedRetention) && parsedRetention > 0
      ? parsedRetention
      : planMode === 'paid'
        ? 90
        : 7;

  const parsedSaltTs = Number.parseInt(
    map.get(SETTING_KEYS.DAILY_SALT_UPDATED_AT) ?? '0',
    10,
  );

  return {
    setupCompleted: map.get(SETTING_KEYS.SETUP_COMPLETED) === '1',
    planMode,
    passwordHash: map.get(SETTING_KEYS.PASSWORD_HASH) ?? '',
    authMode,
    jwtSecret: map.get(SETTING_KEYS.JWT_SECRET) ?? '',
    dailySalt: map.get(SETTING_KEYS.DAILY_SALT) ?? '',
    dailySaltUpdatedAt: Number.isFinite(parsedSaltTs) ? parsedSaltTs : 0,
    rawRetentionDays,
    cfAccessTeamDomain: map.get(SETTING_KEYS.CF_ACCESS_TEAM_DOMAIN) ?? '',
    cfAccessAud: map.get(SETTING_KEYS.CF_ACCESS_AUD) ?? '',
  };
}

export function buildSettingUpsert(
  db: Database,
  key: SettingKey,
  value: string,
  updatedAt: number,
) {
  return db
    .insert(instanceSettings)
    .values({ key, value, updatedAt })
    .onConflictDoUpdate({
      target: instanceSettings.key,
      set: { value, updatedAt },
    });
}

export async function getSetting(db: Database, key: SettingKey): Promise<string | null> {
  const rows = await db
    .select({ value: instanceSettings.value })
    .from(instanceSettings)
    .where(eq(instanceSettings.key, key))
    .limit(1);
  return rows[0]?.value ?? null;
}

export async function ensureDailySalt(db: Database, existingSalt?: string): Promise<string> {
  if (existingSalt) {
    return existingSalt;
  }
  const salt = generateRandomHex(32);
  const nowSec = Math.floor(Date.now() / 1000);
  await db
    .insert(instanceSettings)
    .values({ key: SETTING_KEYS.DAILY_SALT, value: salt, updatedAt: nowSec })
    .onConflictDoNothing();
  const stored = await getSetting(db, SETTING_KEYS.DAILY_SALT);
  if (stored) {
    return stored;
  }
  await db.batch([
    buildSettingUpsert(db, SETTING_KEYS.DAILY_SALT, salt, nowSec),
    buildSettingUpsert(db, SETTING_KEYS.DAILY_SALT_UPDATED_AT, String(nowSec), nowSec),
  ]);
  return salt;
}

async function ensureDefaultSite(db: Database, defaultSite: PulseEdgeDefaultSite): Promise<void> {
  const siteId = defaultSite.id?.trim() || 'pe_default';
  const existing = await db
    .select({ id: sites.id })
    .from(sites)
    .where(eq(sites.id, siteId))
    .limit(1);
  if (existing.length > 0) {
    return;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const cleanDomain = defaultSite.domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/\.+$/, '');

  const autotrack = {
    ...DEFAULT_AUTOTRACK_CONFIG,
    ...defaultSite.autotrackConfig,
  };

  await db
    .insert(sites)
    .values({
      id: siteId,
      name: defaultSite.name.trim() || 'Default Site',
      domain: cleanDomain || 'localhost',
      allowedOrigins: JSON.stringify(defaultSite.allowedOrigins ?? []),
      includeSubdomains: defaultSite.includeSubdomains === false ? 0 : 1,
      allowLocalhost: defaultSite.allowLocalhost ? 1 : 0,
      visitorMode: defaultSite.visitorMode ?? 'extended_local',
      botProtection: defaultSite.botProtection ?? 'balanced',
      autotrackConfig: JSON.stringify(autotrack),
      createdAt: nowSec,
    })
    .onConflictDoNothing();
}

export async function resolveRuntimeConfig(
  db: Database,
  env: PulseEdgeEnv,
  options: NormalizedPulseEdgeOptions,
): Promise<RuntimeConfig> {
  const adminPassword = typeof env.PULSEEDGE_ADMIN_PASSWORD === 'string'
    ? env.PULSEEDGE_ADMIN_PASSWORD
    : '';
  const adminUser = typeof env.PULSEEDGE_ADMIN_USER === 'string'
    ? env.PULSEEDGE_ADMIN_USER.trim()
    : '';
  const envJwtSecret = typeof env.PULSEEDGE_JWT_SECRET === 'string'
    ? env.PULSEEDGE_JWT_SECRET.trim()
    : '';

  const coreAuthMode: CoreAuthMode =
    options.authMode === 'env-secret'
      ? 'env-secret'
      : options.authMode === 'db-setup'
        ? 'db-setup'
        : adminPassword.length > 0
          ? 'env-secret'
          : 'db-setup';

  const dbConfig = await getInstanceConfig(db);

  if (coreAuthMode === 'env-secret') {
    const planMode = options.planMode;
    const rawRetentionDays =
      options.rawRetentionDays ?? PLAN_DEFAULTS[planMode].defaultRetentionDays;
    const jwtSecret = envJwtSecret || (await deriveFallbackJwtSecret(adminPassword || 'pulseedge-dev'));
    const dailySalt = await ensureDailySalt(db, dbConfig.dailySalt);

    if (options.defaultSite) {
      await ensureDefaultSite(db, options.defaultSite);
    }

    return {
      ...dbConfig,
      coreAuthMode: 'env-secret',
      setupCompleted: true,
      planMode,
      rawRetentionDays,
      authMode: 'password',
      jwtSecret,
      dailySalt,
      adminUser,
      adminPassword,
      requiresUsername: adminUser.length > 0,
    };
  }

  return {
    ...dbConfig,
    coreAuthMode: 'db-setup',
    adminUser: '',
    adminPassword: '',
    requiresUsername: false,
  };
}
