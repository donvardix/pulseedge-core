import { Hono } from 'hono';
import { z } from 'zod';
import type { InstanceSettingsResponse } from '../../shared/analytics';
import { PLAN_DEFAULTS } from '../../shared/types';
import { normalizeTeamDomain } from '../auth/cf-access';
import { hashPassword } from '../auth/crypto';
import { requireAdminAuth, type AppEnv } from '../auth/middleware';
import type { NormalizedPulseEdgeOptions } from '../config';
import { buildSettingUpsert, SETTING_KEYS, type RuntimeConfig } from '../db/settings';

function buildSettingsResponse(
  config: Pick<
    RuntimeConfig,
    | 'planMode'
    | 'rawRetentionDays'
    | 'authMode'
    | 'cfAccessTeamDomain'
    | 'cfAccessAud'
    | 'coreAuthMode'
    | 'dailySaltUpdatedAt'
  >,
  options: NormalizedPulseEdgeOptions,
): InstanceSettingsResponse {
  return {
    planMode: config.planMode,
    rawRetentionDays: config.rawRetentionDays,
    authMode: config.authMode,
    cfAccessTeamDomain: config.cfAccessTeamDomain,
    cfAccessAud: config.cfAccessAud,
    coreAuthMode: config.coreAuthMode,
    basePath: options.basePath || '/',
    dailySaltUpdatedAt: config.dailySaltUpdatedAt,
    defaultSiteId: options.defaultSite ? options.defaultSite.id?.trim() || 'pe_default' : null,
    customPagesCount: options.customPages.length,
    customWidgetsCount: options.customStats.length,
  };
}

const updateSettingsSchema = z.object({
  planMode: z.enum(['free', 'paid']).optional(),
  rawRetentionDays: z.number().int().min(3).max(365).optional(),
  authMode: z.enum(['password', 'cf_access', 'both']).optional(),
  newPassword: z.string().min(8).max(128).optional(),
  cfAccessTeamDomain: z.string().max(255).optional(),
  cfAccessAud: z.string().max(255).optional(),
});

export const settingsRoutes = new Hono<AppEnv>();

settingsRoutes.use('/settings', requireAdminAuth);

settingsRoutes.get('/settings', async (c) => {
  return c.json(buildSettingsResponse(c.get('runtimeConfig'), c.get('options')));
});

settingsRoutes.patch('/settings', async (c) => {
  const current = c.get('runtimeConfig');
  if (current.coreAuthMode === 'env-secret') {
    return c.json(
      { error: 'Instance settings are managed in code and Cloudflare Secrets in env-secret mode' },
      400,
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON payload' }, 400);
  }

  const parsed = updateSettingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      400,
    );
  }

  const db = c.get('db');
  const input = parsed.data;

  const nextPlan = input.planMode ?? current.planMode;
  const planChanged = input.planMode !== undefined && input.planMode !== current.planMode;
  const profile = PLAN_DEFAULTS[nextPlan];

  let nextRetention = input.rawRetentionDays ?? current.rawRetentionDays;
  if (planChanged && input.rawRetentionDays === undefined) {
    nextRetention = profile.defaultRetentionDays;
  }
  nextRetention = Math.min(profile.maxRetentionDays, Math.max(profile.minRetentionDays, nextRetention));

  const nextAuthMode = input.authMode ?? current.authMode;
  const nextTeamDomain =
    input.cfAccessTeamDomain !== undefined
      ? normalizeTeamDomain(input.cfAccessTeamDomain)
      : current.cfAccessTeamDomain;
  const nextAud =
    input.cfAccessAud !== undefined ? input.cfAccessAud.trim() : current.cfAccessAud;
  const nextPasswordHash = input.newPassword
    ? await hashPassword(input.newPassword)
    : current.passwordHash;

  if ((nextAuthMode === 'password' || nextAuthMode === 'both') && !nextPasswordHash) {
    return c.json({ error: 'A password is required for this authentication mode' }, 400);
  }
  if ((nextAuthMode === 'cf_access' || nextAuthMode === 'both') && (!nextTeamDomain || !nextAud)) {
    return c.json({ error: 'Cloudflare Access team domain and AUD tag are required' }, 400);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  await db.batch([
    buildSettingUpsert(db, SETTING_KEYS.PLAN_MODE, nextPlan, nowSec),
    buildSettingUpsert(db, SETTING_KEYS.RAW_RETENTION_DAYS, String(nextRetention), nowSec),
    buildSettingUpsert(db, SETTING_KEYS.AUTH_MODE, nextAuthMode, nowSec),
    buildSettingUpsert(db, SETTING_KEYS.PASSWORD_HASH, nextPasswordHash, nowSec),
    buildSettingUpsert(db, SETTING_KEYS.CF_ACCESS_TEAM_DOMAIN, nextTeamDomain, nowSec),
    buildSettingUpsert(db, SETTING_KEYS.CF_ACCESS_AUD, nextAud, nowSec),
  ]);

  return c.json(
    buildSettingsResponse(
      {
        ...current,
        planMode: nextPlan,
        rawRetentionDays: nextRetention,
        authMode: nextAuthMode,
        cfAccessTeamDomain: nextTeamDomain,
        cfAccessAud: nextAud,
      },
      c.get('options'),
    ),
  );
});
