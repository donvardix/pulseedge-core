import { asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  DEFAULT_AUTOTRACK_CONFIG,
  type AutotrackConfig,
  type BotProtection,
  type SiteRecord,
  type VisitorMode,
} from '../../shared/types';
import { generatePublicId } from '../auth/crypto';
import { requireAdminAuth, type AppEnv } from '../auth/middleware';
import type { Database } from '../db/client';
import {
  botStatsDaily,
  events,
  sessions,
  sites,
  statsDailyDimensions,
  statsDailyMetrics,
  statsHourly,
  visitors,
} from '../db/schema';
import { normalizeDomain } from './auth';

function buildSiteDataDeleteStatements(db: Database, siteId: string) {
  return [
    db.delete(events).where(eq(events.siteId, siteId)),
    db.delete(sessions).where(eq(sessions.siteId, siteId)),
    db.delete(statsHourly).where(eq(statsHourly.siteId, siteId)),
    db.delete(statsDailyMetrics).where(eq(statsDailyMetrics.siteId, siteId)),
    db.delete(statsDailyDimensions).where(eq(statsDailyDimensions.siteId, siteId)),
    db.delete(botStatsDaily).where(eq(botStatsDaily.siteId, siteId)),
    db.delete(visitors).where(eq(visitors.siteId, siteId)),
  ] as const;
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toSiteRecord(row: typeof sites.$inferSelect): SiteRecord {
  return {
    id: row.id,
    name: row.name,
    domain: row.domain,
    allowedOrigins: safeJsonParse<string[]>(row.allowedOrigins, []),
    includeSubdomains: row.includeSubdomains === 1,
    allowLocalhost: row.allowLocalhost === 1,
    visitorMode: (row.visitorMode === 'extended_local' ? 'extended_local' : 'daily_hash') as VisitorMode,
    botProtection: (
      row.botProtection === 'strict' || row.botProtection === 'off'
        ? row.botProtection
        : 'balanced'
    ) as BotProtection,
    autotrackConfig: safeJsonParse<AutotrackConfig>(
      row.autotrackConfig,
      DEFAULT_AUTOTRACK_CONFIG,
    ),
    createdAt: row.createdAt,
  };
}

const createSiteSchema = z.object({
  name: z.string().trim().min(1).max(80),
  domain: z.string().trim().min(1).max(255),
  allowedOrigins: z.array(z.string().trim().min(1).max(255)).max(20).optional().default([]),
  includeSubdomains: z.boolean().optional().default(true),
  allowLocalhost: z.boolean().optional().default(false),
  visitorMode: z.enum(['daily_hash', 'extended_local']).optional().default('extended_local'),
  botProtection: z.enum(['strict', 'balanced', 'off']).optional().default('balanced'),
  autotrackConfig: z
    .object({
      outbound: z.boolean(),
      messengers: z.boolean(),
      downloads: z.boolean(),
      contacts: z.boolean(),
    })
    .optional()
    .default(DEFAULT_AUTOTRACK_CONFIG),
});

const updateSiteSchema = createSiteSchema.partial();

export const siteRoutes = new Hono<AppEnv>();

siteRoutes.use('/sites', requireAdminAuth);
siteRoutes.use('/sites/*', requireAdminAuth);

siteRoutes.get('/sites', async (c) => {
  const db = c.get('db');
  const rows = await db.select().from(sites).orderBy(asc(sites.createdAt));
  return c.json({ sites: rows.map(toSiteRecord) });
});

siteRoutes.post('/sites', async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON payload' }, 400);
  }

  const parsed = createSiteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      400,
    );
  }

  const input = parsed.data;
  const domain = normalizeDomain(input.domain);
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$|^localhost$/.test(domain)) {
    return c.json({ error: 'Invalid domain name' }, 400);
  }

  const db = c.get('db');
  const nowSec = Math.floor(Date.now() / 1000);
  const id = generatePublicId('pe_', 3);

  await db.insert(sites).values({
    id,
    name: input.name,
    domain,
    allowedOrigins: JSON.stringify(input.allowedOrigins),
    includeSubdomains: input.includeSubdomains ? 1 : 0,
    allowLocalhost: input.allowLocalhost ? 1 : 0,
    visitorMode: input.visitorMode,
    botProtection: input.botProtection,
    autotrackConfig: JSON.stringify(input.autotrackConfig),
    createdAt: nowSec,
  });

  const [created] = await db.select().from(sites).where(eq(sites.id, id)).limit(1);
  return c.json({ site: toSiteRecord(created) }, 201);
});

siteRoutes.patch('/sites/:id', async (c) => {
  const id = c.req.param('id');
  const db = c.get('db');

  const [existing] = await db.select().from(sites).where(eq(sites.id, id)).limit(1);
  if (!existing) {
    return c.json({ error: 'Site not found' }, 404);
  }

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON payload' }, 400);
  }

  const parsed = updateSiteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      400,
    );
  }

  const input = parsed.data;
  let nextDomain = existing.domain;
  if (input.domain !== undefined) {
    nextDomain = normalizeDomain(input.domain);
    if (!nextDomain || !/^[a-z0-9.-]+\.[a-z]{2,}$|^localhost$/.test(nextDomain)) {
      return c.json({ error: 'Invalid domain name' }, 400);
    }
  }

  await db
    .update(sites)
    .set({
      name: input.name ?? existing.name,
      domain: nextDomain,
      allowedOrigins:
        input.allowedOrigins !== undefined
          ? JSON.stringify(input.allowedOrigins)
          : existing.allowedOrigins,
      includeSubdomains:
        input.includeSubdomains !== undefined
          ? input.includeSubdomains
            ? 1
            : 0
          : existing.includeSubdomains,
      allowLocalhost:
        input.allowLocalhost !== undefined
          ? input.allowLocalhost
            ? 1
            : 0
          : existing.allowLocalhost,
      visitorMode: input.visitorMode ?? existing.visitorMode,
      botProtection: input.botProtection ?? existing.botProtection,
      autotrackConfig:
        input.autotrackConfig !== undefined
          ? JSON.stringify(input.autotrackConfig)
          : existing.autotrackConfig,
    })
    .where(eq(sites.id, id));

  const [updated] = await db.select().from(sites).where(eq(sites.id, id)).limit(1);
  return c.json({ site: toSiteRecord(updated) });
});

siteRoutes.delete('/sites/:id', async (c) => {
  const id = c.req.param('id');
  const db = c.get('db');
  const options = c.get('options');
  const defaultSiteId = options.defaultSite ? options.defaultSite.id?.trim() || 'pe_default' : null;
  if (defaultSiteId && id === defaultSiteId) {
    return c.json(
      { error: 'Code-configured default site cannot be deleted; purge its data instead' },
      400,
    );
  }

  const [existing] = await db.select({ id: sites.id }).from(sites).where(eq(sites.id, id)).limit(1);
  if (!existing) {
    return c.json({ error: 'Site not found' }, 404);
  }

  await db.batch([
    ...buildSiteDataDeleteStatements(db, id),
    db.delete(sites).where(eq(sites.id, id)),
  ]);

  return c.json({ ok: true });
});

siteRoutes.post('/sites/:id/purge', async (c) => {
  const id = c.req.param('id');
  const db = c.get('db');

  const [existing] = await db.select({ id: sites.id }).from(sites).where(eq(sites.id, id)).limit(1);
  if (!existing) {
    return c.json({ error: 'Site not found' }, 404);
  }

  await db.batch([...buildSiteDataDeleteStatements(db, id)]);
  return c.json({ ok: true });
});

siteRoutes.post('/sites/:id/flush', async (c) => {
  const id = c.req.param('id');
  const db = c.get('db');

  const [existing] = await db
    .select({ id: sites.id })
    .from(sites)
    .where(eq(sites.id, id))
    .limit(1);
  if (!existing) {
    return c.json({ error: 'Site not found' }, 404);
  }

  const options = c.get('options');
  const stub = c.get('trackerDo').getByName(id);
  await stub.flushNow(options.bindings.db);
  return c.json({ ok: true });
});
