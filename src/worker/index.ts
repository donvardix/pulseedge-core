import { Hono, type Context } from 'hono';
import { createCoreContextMiddleware, type AppEnv } from './auth/middleware';
import {
  normalizeOptions,
  toCustomPageMetas,
  type CreatePulseEdgeOptions,
  type PulseEdgeEnv,
} from './config';
import { handlePulseEdgeCron } from './cron';
import { SiteTrackerDO } from './durable/SiteTrackerDO';
import { CLIENT_ASSETS, CLIENT_ENTRY_CSS, CLIENT_ENTRY_JS } from './generated/client-assets';
import { TRACKER_ETAG, TRACKER_JS } from './generated/tracker-asset';
import { renderSpaHtml } from './html';
import { analyticsRoutes } from './routes/analytics';
import { authRoutes } from './routes/auth';
import { collectorRoutes } from './routes/collector';
import { customRoutes } from './routes/custom';
import { settingsRoutes } from './routes/settings';
import { siteRoutes } from './routes/sites';

export { SiteTrackerDO };
export { handlePulseEdgeCron, runDailyMaintenance, type PulseEdgeCronOptions } from './cron';
export {
  trackServerEvent,
  type ServerEventInput,
  type TrackServerEventOptions,
} from './server-events';
export {
  areaChart,
  barChart,
  buildSessionFilterClauses,
  calcDeltaPct,
  dataTable,
  defineCustomPage,
  dimensionList,
  hasActiveFilters,
  kpiCard,
  kpiGrid,
  statStrip,
  stripPathLocale,
} from './custom-builders';
export { createDb, type Database } from './db/client';
export * as schema from './db/schema';
export type {
  CreatePulseEdgeOptions,
  CustomPageContext,
  CustomPageDefinition,
  CustomPageQueryResult,
  CustomTableQueryParams,
  CustomWidgetContext,
  CustomWidgetDefinition,
  EnrichUserContext,
  EnrichUserFn,
  PulseEdgeBindingsConfig,
  PulseEdgeDefaultSite,
  PulseEdgeEnv,
  ResolvedUser,
  ResolveUserContext,
  ResolveUserFn,
  UserTraitValue,
} from './config';

export interface PulseEdgeInstance {
  basePath: string;
  matches: (request: Request | string) => boolean;
  fetch: (
    request: Request,
    env: PulseEdgeEnv,
    executionCtx?: ExecutionContext,
  ) => Response | Promise<Response>;
  inject: (response: Response, request?: Request) => Response;
  wrap: (
    request: Request,
    env: PulseEdgeEnv,
    executionCtx: ExecutionContext | undefined,
    handler: () => Response | Promise<Response>,
  ) => Promise<Response>;
  cron: (env: PulseEdgeEnv, executionCtx: ExecutionContext) => Promise<void>;
  app: Hono<AppEnv>;
}

const textEncoder = new TextEncoder();

async function computeShortEtag(content: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(content));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < 8; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `"${hex}"`;
}

function isTrackerScriptSrc(src: string, trackerPath: string): boolean {
  const trimmed = src.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed === trackerPath) {
    return true;
  }
  try {
    return new URL(trimmed, 'http://localhost').pathname === trackerPath;
  } catch {
    return false;
  }
}

function buildApiRouter(): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  api.get('/health', (c) => {
    const config = c.get('runtimeConfig');
    return c.json({
      ok: true,
      service: 'pulseedge-core',
      authMode: config.coreAuthMode,
      planMode: config.planMode,
    });
  });

  api.route('/', collectorRoutes);
  api.route('/', authRoutes);
  api.route('/', siteRoutes);
  api.route('/', analyticsRoutes);
  api.route('/', settingsRoutes);
  api.route('/', customRoutes);

  return api;
}

export function createPulseEdge(userOptions: CreatePulseEdgeOptions = {}): PulseEdgeInstance {
  const options = normalizeOptions(userOptions);
  const prefix = options.basePath;
  const app = new Hono<AppEnv>();

  const attachContext = createCoreContextMiddleware(options);
  const apiRouter = buildApiRouter();

  // Collector endpoints (zero UI overhead)
  app.use(`${prefix}/e`, attachContext);
  app.route(prefix || '/', collectorRoutes);

  // JSON API endpoints (includes backwards-compatible /api/e)
  app.use(`${prefix}/api/*`, attachContext);
  app.route(`${prefix}/api`, apiRouter);

  // Tracker script (<2.5 KB gzip + optional keepQueryParams config & host trackerAppend)
  const trackerPrefix =
    options.keepQueryParams.length > 0
      ? `window.__pe_kq=${JSON.stringify(options.keepQueryParams)};`
      : '';
  const trackerBody = [trackerPrefix, TRACKER_JS, options.trackerAppend ?? '']
    .filter(Boolean)
    .join('\n');
  let trackerEtagPromise: Promise<string> | null =
    trackerPrefix || options.trackerAppend ? null : Promise.resolve(TRACKER_ETAG);
  const trackerPath = `${prefix}/pe.js`;
  const DEFAULT_TRACKER_CACHE_CONTROL = 'public, max-age=3600';
  const IMMUTABLE_TRACKER_CACHE_CONTROL = 'public, max-age=31536000, immutable';

  function getTrackerEtag(): Promise<string> {
    if (!trackerEtagPromise) {
      trackerEtagPromise = computeShortEtag(trackerBody);
    }
    return trackerEtagPromise;
  }

  function getTrackerVersion(etag: string): string {
    return etag.replace(/^W\//, '').replace(/^"|"$/g, '');
  }

  app.get(trackerPath, async (c) => {
    const etag = await getTrackerEtag();
    const version = getTrackerVersion(etag);
    const cacheControl =
      c.req.query('v') === version
        ? IMMUTABLE_TRACKER_CACHE_CONTROL
        : DEFAULT_TRACKER_CACHE_CONTROL;

    if (c.req.header('If-None-Match') === etag) {
      return c.body(null, 304, {
        'Cache-Control': cacheControl,
        ETag: etag,
      });
    }
    return c.body(trackerBody, 200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': cacheControl,
      ETag: etag,
    });
  });

  // Embedded SPA static assets (immutable cache)
  app.get(`${prefix}/_assets/:file`, (c) => {
    const file = c.req.param('file');
    const asset = CLIENT_ASSETS.get(file);
    if (!asset) {
      return c.text('Not Found', 404);
    }
    if (c.req.header('If-None-Match') === asset.etag) {
      return c.body(null, 304);
    }
    return c.body(asset.content, 200, {
      'Content-Type': asset.contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      ETag: asset.etag,
    });
  });

  // Self-contained SPA shell
  const html = renderSpaHtml({
    basePath: prefix,
    entryJs: CLIENT_ENTRY_JS,
    entryCss: CLIENT_ENTRY_CSS,
    hasCustomWidgets: options.customStats.length > 0,
    customPages: toCustomPageMetas(options.customPages),
  });

  const serveSpa = (c: Context<AppEnv>) => {
    c.header('Cache-Control', 'no-cache');
    c.header('X-Robots-Tag', 'noindex, nofollow, noarchive');
    return c.html(html);
  };

  if (prefix) {
    app.get(prefix, serveSpa);
    app.get(`${prefix}/*`, serveSpa);
  } else {
    app.get('*', serveSpa);
  }

  const matches = (requestOrUrl: Request | string): boolean => {
    if (!prefix) {
      return true;
    }
    const rawUrl = typeof requestOrUrl === 'string' ? requestOrUrl : requestOrUrl.url;
    try {
      const { pathname } = new URL(rawUrl, 'http://localhost');
      return pathname === prefix || pathname.startsWith(`${prefix}/`);
    } catch {
      return false;
    }
  };

  const inject = (response: Response, request?: Request): Response => {
    if (request && (request.method.toUpperCase() === 'HEAD' || matches(request))) {
      return response;
    }
    if (
      response.status < 200 ||
      response.status >= 300 ||
      response.status === 204 ||
      response.status === 205 ||
      !response.body
    ) {
      return response;
    }
    const contentType = response.headers.get('Content-Type') ?? '';
    if (!contentType.toLowerCase().includes('text/html')) {
      return response;
    }
    if (typeof HTMLRewriter === 'undefined') {
      return response;
    }

    let hasTrackerScript = false;
    let injected = false;

    const rewriter = new HTMLRewriter()
      .on('script[src]', {
        element(el) {
          const src = el.getAttribute('src');
          if (src && isTrackerScriptSrc(src, trackerPath)) {
            hasTrackerScript = true;
          }
        },
      })
      .on('head', {
        element(el) {
          el.onEndTag(async (endTag) => {
            if (!hasTrackerScript && !injected) {
              injected = true;
              const version = getTrackerVersion(await getTrackerEtag());
              endTag.before(`<script defer src="${trackerPath}?v=${version}"></script>`, {
                html: true,
              });
            }
          });
        },
      });

    // Clone into a fresh Response with mutable Headers so immutable cache/fetch
    // responses do not throw and multiple Set-Cookie headers stay intact.
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    const rewritable = new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });

    return rewriter.transform(rewritable);
  };

  return {
    basePath: prefix,
    matches,
    fetch(request: Request, env: PulseEdgeEnv, executionCtx?: ExecutionContext) {
      return app.fetch(request, env, executionCtx);
    },
    inject,
    async wrap(
      request: Request,
      env: PulseEdgeEnv,
      executionCtx: ExecutionContext | undefined,
      handler: () => Response | Promise<Response>,
    ): Promise<Response> {
      if (matches(request)) {
        return app.fetch(request, env, executionCtx);
      }
      const response = await handler();
      return inject(response, request);
    },
    cron(env: PulseEdgeEnv, executionCtx: ExecutionContext) {
      return handlePulseEdgeCron(env, executionCtx, {
        bindings: options.bindings,
        planMode: options.planMode,
        rawRetentionDays: options.rawRetentionDays,
      });
    },
    app,
  };
}
