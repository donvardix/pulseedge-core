import { createMiddleware } from 'hono/factory';
import {
  resolveD1Database,
  resolveTrackerDO,
  type NormalizedPulseEdgeOptions,
  type PulseEdgeEnv,
} from '../config';
import { createDb, type Database } from '../db/client';
import { resolveRuntimeConfig, type RuntimeConfig } from '../db/settings';
import type { SiteTrackerDO } from '../durable/SiteTrackerDO';
import { verifyCfAccessJwt } from './cf-access';
import { ADMIN_COOKIE_NAME, parseCookies } from './cookies';
import { verifySessionToken } from './crypto';

export interface AuthContext {
  method: 'password' | 'cf_access';
  email?: string;
}

export type AppEnv = {
  Bindings: PulseEdgeEnv;
  Variables: {
    d1: D1Database;
    db: Database;
    trackerDo: DurableObjectNamespace<SiteTrackerDO>;
    options: NormalizedPulseEdgeOptions;
    runtimeConfig: RuntimeConfig;
    auth: AuthContext;
  };
};

export function createCoreContextMiddleware(options: NormalizedPulseEdgeOptions) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const d1 = resolveD1Database(c.env, options.bindings);
    const db = createDb(d1);
    const trackerDo = resolveTrackerDO(c.env, options.bindings);
    const runtimeConfig = await resolveRuntimeConfig(db, c.env, options);

    c.set('options', options);
    c.set('d1', d1);
    c.set('db', db);
    c.set('trackerDo', trackerDo);
    c.set('runtimeConfig', runtimeConfig);
    await next();
  });
}

function isLocalDevAutologin(req: Request, env?: PulseEdgeEnv): boolean {
  if (env?.PE_DEV_AUTOLOGIN !== '1') {
    return false;
  }
  try {
    const { hostname } = new URL(req.url);
    return hostname === 'localhost' || hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

export async function resolveAdminAuth(
  req: Request,
  config: RuntimeConfig,
  env?: PulseEdgeEnv,
): Promise<AuthContext | null> {
  if (!config.setupCompleted) {
    return null;
  }

  if (isLocalDevAutologin(req, env)) {
    return { method: 'password' };
  }

  if (config.coreAuthMode === 'env-secret') {
    const cookies = parseCookies(req.headers.get('Cookie') ?? undefined);
    const token = cookies[ADMIN_COOKIE_NAME];
    if (token && config.jwtSecret) {
      const verified = await verifySessionToken(token, config.jwtSecret);
      if (verified) {
        return { method: 'password' };
      }
    }
    return null;
  }

  if (config.authMode === 'password' || config.authMode === 'both') {
    const cookies = parseCookies(req.headers.get('Cookie') ?? undefined);
    const token = cookies[ADMIN_COOKIE_NAME];
    if (token && config.jwtSecret) {
      const verified = await verifySessionToken(token, config.jwtSecret);
      if (verified) {
        return { method: 'password' };
      }
    }
  }

  if (config.authMode === 'cf_access' || config.authMode === 'both') {
    const cfJwt = req.headers.get('Cf-Access-Jwt-Assertion');
    if (cfJwt && config.cfAccessTeamDomain && config.cfAccessAud) {
      const identity = await verifyCfAccessJwt(
        cfJwt,
        config.cfAccessTeamDomain,
        config.cfAccessAud,
      );
      if (identity) {
        return { method: 'cf_access', email: identity.email };
      }
    }
  }

  return null;
}

export const requireAdminAuth = createMiddleware<AppEnv>(async (c, next) => {
  const config = c.get('runtimeConfig');

  if (!config.setupCompleted) {
    return c.json({ error: 'Instance setup is not completed' }, 409);
  }

  const auth = await resolveAdminAuth(c.req.raw, config, c.env);
  if (!auth) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  c.set('auth', auth);
  await next();
});
