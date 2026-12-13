import { Hono } from 'hono';
import { z } from 'zod';
import { DEFAULT_AUTOTRACK_CONFIG, PLAN_DEFAULTS, type AuthStatusResponse } from '../../shared/types';
import { toCustomPageMetas } from '../config';
import { normalizeTeamDomain } from '../auth/cf-access';
import {
  ADMIN_SESSION_TTL_SEC,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
} from '../auth/cookies';
import {
  constantTimeStringEqual,
  generatePublicId,
  generateRandomHex,
  hashPassword,
  signSessionToken,
  verifyPassword,
} from '../auth/crypto';
import { resolveAdminAuth, type AppEnv } from '../auth/middleware';
import { sites } from '../db/schema';
import { buildSettingUpsert, SETTING_KEYS } from '../db/settings';

export function normalizeDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/\.+$/, '');
}

const setupSchema = z
  .object({
    planMode: z.enum(['free', 'paid']),
    authMode: z.enum(['password', 'cf_access', 'both']),
    password: z.string().min(8).max(128).optional(),
    cfAccessTeamDomain: z.string().max(255).optional(),
    cfAccessAud: z.string().max(255).optional(),
    siteName: z.string().trim().min(1).max(80),
    siteDomain: z.string().trim().min(1).max(255),
    includeSubdomains: z.boolean().optional().default(true),
    allowLocalhost: z.boolean().optional().default(false),
  })
  .superRefine((val, ctx) => {
    if ((val.authMode === 'password' || val.authMode === 'both') && !val.password) {
      ctx.addIssue({
        code: 'custom',
        path: ['password'],
        message: 'Password is required for password authentication',
      });
    }
    if (
      (val.authMode === 'cf_access' || val.authMode === 'both') &&
      (!val.cfAccessTeamDomain?.trim() || !val.cfAccessAud?.trim())
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['cfAccessTeamDomain'],
        message: 'Cloudflare Access team domain and AUD tag are required',
      });
    }
    const domain = normalizeDomain(val.siteDomain);
    if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$|^localhost$/.test(domain)) {
      ctx.addIssue({
        code: 'custom',
        path: ['siteDomain'],
        message: 'Enter a valid domain name (e.g. example.com)',
      });
    }
  });

const loginSchema = z.object({
  username: z.string().max(128).optional(),
  password: z.string().min(1).max(128),
});

export const authRoutes = new Hono<AppEnv>();

authRoutes.get('/auth/status', async (c) => {
  const config = c.get('runtimeConfig');
  const options = c.get('options');
  const auth = await resolveAdminAuth(c.req.raw, config, c.env);

  const body: AuthStatusResponse = {
    coreAuthMode: config.coreAuthMode,
    requiresUsername: config.requiresUsername,
    setupCompleted: config.setupCompleted,
    authMode: config.authMode,
    authenticated: Boolean(auth),
    planMode: config.planMode,
    hasCustomWidgets: options.customStats.length > 0,
    customPages: toCustomPageMetas(options.customPages),
  };
  return c.json(body);
});

authRoutes.post('/setup', async (c) => {
  const db = c.get('db');
  const existing = c.get('runtimeConfig');
  if (existing.coreAuthMode === 'env-secret') {
    return c.json({ error: 'Setup is managed via environment secrets' }, 403);
  }
  if (existing.setupCompleted) {
    return c.json({ error: 'Setup is already completed and locked' }, 403);
  }

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON payload' }, 400);
  }

  const parsed = setupSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      400,
    );
  }

  const input = parsed.data;
  const nowSec = Math.floor(Date.now() / 1000);
  const jwtSecret = generateRandomHex(32);
  const dailySalt = generateRandomHex(32);
  const passwordHash = input.password ? await hashPassword(input.password) : '';
  const retentionDays = PLAN_DEFAULTS[input.planMode].defaultRetentionDays;
  const siteId = generatePublicId('pe_', 3);
  const normalizedDomain = normalizeDomain(input.siteDomain);
  const teamDomain = input.cfAccessTeamDomain
    ? normalizeTeamDomain(input.cfAccessTeamDomain)
    : '';
  const aud = input.cfAccessAud?.trim() ?? '';

  await db.batch([
    buildSettingUpsert(db, SETTING_KEYS.SETUP_COMPLETED, '1', nowSec),
    buildSettingUpsert(db, SETTING_KEYS.PLAN_MODE, input.planMode, nowSec),
    buildSettingUpsert(db, SETTING_KEYS.AUTH_MODE, input.authMode, nowSec),
    buildSettingUpsert(db, SETTING_KEYS.PASSWORD_HASH, passwordHash, nowSec),
    buildSettingUpsert(db, SETTING_KEYS.JWT_SECRET, jwtSecret, nowSec),
    buildSettingUpsert(db, SETTING_KEYS.DAILY_SALT, dailySalt, nowSec),
    buildSettingUpsert(db, SETTING_KEYS.DAILY_SALT_UPDATED_AT, String(nowSec), nowSec),
    buildSettingUpsert(db, SETTING_KEYS.RAW_RETENTION_DAYS, String(retentionDays), nowSec),
    buildSettingUpsert(db, SETTING_KEYS.CF_ACCESS_TEAM_DOMAIN, teamDomain, nowSec),
    buildSettingUpsert(db, SETTING_KEYS.CF_ACCESS_AUD, aud, nowSec),
    db.insert(sites).values({
      id: siteId,
      name: input.siteName,
      domain: normalizedDomain,
      allowedOrigins: JSON.stringify([]),
      includeSubdomains: input.includeSubdomains ? 1 : 0,
      allowLocalhost: input.allowLocalhost ? 1 : 0,
      visitorMode: 'daily_hash',
      botProtection: 'balanced',
      autotrackConfig: JSON.stringify(DEFAULT_AUTOTRACK_CONFIG),
      createdAt: nowSec,
    }),
  ]);

  if (input.authMode !== 'cf_access') {
    const token = await signSessionToken(
      {
        sub: 'admin',
        iat: nowSec,
        exp: nowSec + ADMIN_SESSION_TTL_SEC,
      },
      jwtSecret,
    );
    c.header('Set-Cookie', buildSessionCookieHeader(token, c.req.url));
  }

  return c.json({ ok: true, siteId }, 201);
});

authRoutes.post('/auth/login', async (c) => {
  const config = c.get('runtimeConfig');

  if (!config.setupCompleted) {
    return c.json({ error: 'Setup is not completed yet' }, 409);
  }
  if (config.coreAuthMode === 'db-setup' && config.authMode === 'cf_access') {
    return c.json({ error: 'Password login is disabled (Cloudflare Access only)' }, 403);
  }

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON payload' }, 400);
  }

  const parsed = loginSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Password is required' }, 400);
  }

  const clientIp =
    c.req.header('CF-Connecting-IP') ??
    c.req.header('X-Forwarded-For')?.split(',')[0]?.trim() ??
    'unknown';
  const rlStub = c.get('trackerDo').getByName('__auth_rl__');
  if (typeof rlStub.checkLoginRateLimit === 'function') {
    const rl = await rlStub.checkLoginRateLimit(clientIp);
    if (!rl.allowed) {
      c.header('Retry-After', String(rl.retryAfterSec));
      return c.json(
        { error: 'Too many failed login attempts. Please try again later.' },
        429,
      );
    }
  }

  if (config.coreAuthMode === 'env-secret') {
    if (!config.adminPassword) {
      return c.json({ error: 'PULSEEDGE_ADMIN_PASSWORD is not configured' }, 500);
    }
    if (config.requiresUsername) {
      const providedUser = (parsed.data.username ?? '').trim();
      const userOk = await constantTimeStringEqual(providedUser, config.adminUser);
      if (!userOk) {
        if (typeof rlStub.recordLoginAttempt === 'function') {
          await rlStub.recordLoginAttempt(clientIp, false);
        }
        return c.json({ error: 'Invalid credentials' }, 401);
      }
    }
    const passOk = await constantTimeStringEqual(parsed.data.password, config.adminPassword);
    if (!passOk) {
      if (typeof rlStub.recordLoginAttempt === 'function') {
        await rlStub.recordLoginAttempt(clientIp, false);
      }
      return c.json({ error: 'Invalid credentials' }, 401);
    }
  } else if (!config.passwordHash || !(await verifyPassword(parsed.data.password, config.passwordHash))) {
    if (typeof rlStub.recordLoginAttempt === 'function') {
      await rlStub.recordLoginAttempt(clientIp, false);
    }
    return c.json({ error: 'Invalid password' }, 401);
  }

  if (typeof rlStub.recordLoginAttempt === 'function') {
    await rlStub.recordLoginAttempt(clientIp, true);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const token = await signSessionToken(
    {
      sub: 'admin',
      iat: nowSec,
      exp: nowSec + ADMIN_SESSION_TTL_SEC,
    },
    config.jwtSecret,
  );
  c.header('Set-Cookie', buildSessionCookieHeader(token, c.req.url));
  return c.json({ ok: true });
});

authRoutes.post('/auth/logout', (c) => {
  c.header('Set-Cookie', buildClearSessionCookieHeader(c.req.url));
  return c.json({ ok: true });
});
