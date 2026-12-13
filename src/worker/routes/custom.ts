import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type {
  CustomPageResponse,
  CustomWidgetSpec,
  CustomWidgetsResponse,
} from '../../shared/custom-widgets';
import { parseAnalyticsQuery } from '../analytics/range';
import { requireAdminAuth, type AppEnv } from '../auth/middleware';
import type { CustomPageContext, CustomTableQueryParams } from '../config';
import type { Database } from '../db/client';
import { sites } from '../db/schema';

export const customRoutes = new Hono<AppEnv>();

customRoutes.use('/custom/*', requireAdminAuth);

async function resolveSiteId(
  db: Database,
  requestedSiteId: string | undefined,
): Promise<{ siteId: string } | { error: string; status: 404 }> {
  if (requestedSiteId) {
    const [existing] = await db
      .select({ id: sites.id })
      .from(sites)
      .where(eq(sites.id, requestedSiteId))
      .limit(1);
    if (!existing) {
      return { error: 'Site not found', status: 404 };
    }
    return { siteId: existing.id };
  }

  const [firstSite] = await db.select({ id: sites.id }).from(sites).limit(1);
  if (!firstSite) {
    return { error: 'No sites configured', status: 404 };
  }
  return { siteId: firstSite.id };
}

function parseTableParams(url: URL): CustomTableQueryParams {
  const search = url.searchParams.get('search')?.trim() ?? '';
  const sortBy = url.searchParams.get('sortBy')?.trim() ?? '';
  const sortDir = url.searchParams.get('sortDir') === 'asc' ? 'asc' : 'desc';
  const rawPage = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
  const rawPageSize = Number.parseInt(url.searchParams.get('pageSize') ?? '50', 10);

  return {
    search,
    sortBy,
    sortDir,
    page: Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1,
    pageSize: Number.isFinite(rawPageSize) ? Math.min(Math.max(rawPageSize, 1), 200) : 50,
  };
}

function buildCustomContext(
  db: Database,
  d1: D1Database,
  siteId: string,
  url: URL,
  rawRetentionDays: number,
): CustomPageContext {
  const query = parseAnalyticsQuery(url, rawRetentionDays);
  return {
    db,
    d1,
    siteId,
    fromSec: query.fromSec,
    toSec: query.toSec,
    prevFromSec: query.prevFromSec,
    prevToSec: query.prevToSec,
    fromYmd: query.fromYmd,
    toYmd: query.toYmd,
    prevFromYmd: query.prevFromYmd,
    prevToYmd: query.prevToYmd,
    granularity: query.granularity,
    filters: query.filters,
    retentionNotice: query.retentionNotice,
    table: parseTableParams(url),
  };
}

customRoutes.get('/custom/widgets', async (c) => {
  const options = c.get('options');
  const config = c.get('runtimeConfig');
  const db = c.get('db');
  const d1 = c.get('d1');

  const url = new URL(c.req.url);
  if (options.customStats.length === 0) {
    const query = parseAnalyticsQuery(url, config.rawRetentionDays);
    const empty: CustomWidgetsResponse = {
      fromSec: query.fromSec,
      toSec: query.toSec,
      widgets: [],
    };
    return c.json(empty);
  }

  const resolved = await resolveSiteId(db, url.searchParams.get('siteId')?.trim());
  if ('error' in resolved) {
    return c.json({ error: resolved.error }, resolved.status);
  }

  const ctx = buildCustomContext(db, d1, resolved.siteId, url, config.rawRetentionDays);

  const widgets: CustomWidgetSpec[] = await Promise.all(
    options.customStats.map(async (def) => {
      const payload = await def.query(ctx);
      return {
        id: def.id,
        title: def.title,
        subtitle: def.subtitle,
        ...payload,
      };
    }),
  );

  const response: CustomWidgetsResponse = {
    fromSec: ctx.fromSec,
    toSec: ctx.toSec,
    widgets,
  };
  return c.json(response);
});

customRoutes.get('/custom/pages/:pageId', async (c) => {
  const options = c.get('options');
  const config = c.get('runtimeConfig');
  const db = c.get('db');
  const d1 = c.get('d1');

  const pageId = c.req.param('pageId');
  const pageDef = options.customPages.find((p) => p.id === pageId);
  if (!pageDef) {
    return c.json({ error: 'Custom page not found' }, 404);
  }

  const url = new URL(c.req.url);
  const resolved = await resolveSiteId(db, url.searchParams.get('siteId')?.trim());
  if ('error' in resolved) {
    return c.json({ error: resolved.error }, resolved.status);
  }

  const ctx = buildCustomContext(db, d1, resolved.siteId, url, config.rawRetentionDays);
  const result = await pageDef.query(ctx);
  const blocks = Array.isArray(result) ? result : result.blocks;
  const retentionNotice = Array.isArray(result)
    ? ctx.retentionNotice
    : result.retentionNotice !== undefined
      ? result.retentionNotice
      : ctx.retentionNotice;

  const response: CustomPageResponse = {
    page: {
      id: pageDef.id,
      title: pageDef.title,
      subtitle: pageDef.subtitle,
      icon: pageDef.icon,
      section: pageDef.section,
    },
    fromSec: ctx.fromSec,
    toSec: ctx.toSec,
    retentionNotice,
    blocks,
  };
  return c.json(response);
});
