import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    ctx: unknown;
    env: unknown;
    constructor(ctx: unknown, env: unknown) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));

import { runInNewContext } from 'node:vm';
import { Hono } from 'hono';
import { constantTimeStringEqual } from './auth/crypto';
import type { AppEnv } from './auth/middleware';
import { normalizeBasePath, normalizeOptions, resolveD1Database, resolveTrackerDO } from './config';
import { getBotsStats, getEventProperties, getEventsSummary, getUsersList } from './analytics/queries';
import { parseAnalyticsQuery } from './analytics/range';
import { createPulseEdge } from './index';
import { settingsRoutes } from './routes/settings';
import { siteRoutes } from './routes/sites';

describe('pulseedge-core config & router', () => {
  it('normalizes basePath consistently', () => {
    expect(normalizeBasePath()).toBe('/pulseedge-analytics');
    expect(normalizeBasePath('/pulseedge-analytics/')).toBe('/pulseedge-analytics');
    expect(normalizeBasePath('stats')).toBe('/stats');
    expect(normalizeBasePath('/')).toBe('');
  });

  it('resolves ANALYTICS_DB / ANALYTICS_DO with DB / SITE_TRACKER fallbacks', () => {
    const d1Primary = { __d1: 'analytics' } as unknown as D1Database;
    const d1Fallback = { __d1: 'fallback' } as unknown as D1Database;
    expect(resolveD1Database({ ANALYTICS_DB: d1Primary, DB: d1Fallback })).toBe(d1Primary);
    expect(resolveD1Database({ DB: d1Fallback })).toBe(d1Fallback);
    expect(() => resolveD1Database({})).toThrow(/ANALYTICS_DB/);

    const doPrimary = { __do: 'analytics' } as unknown as ReturnType<typeof resolveTrackerDO>;
    const doFallback = { __do: 'fallback' } as unknown as ReturnType<typeof resolveTrackerDO>;
    expect(resolveTrackerDO({ ANALYTICS_DO: doPrimary, SITE_TRACKER: doFallback })).toBe(doPrimary);
    expect(resolveTrackerDO({ SITE_TRACKER: doFallback })).toBe(doFallback);
    expect(() => resolveTrackerDO({})).toThrow(/ANALYTICS_DO/);

    // Explicit custom binding names must NOT silently fall back to host DB / SITE_TRACKER
    expect(() => resolveD1Database({ DB: d1Fallback }, { db: 'CUSTOM_ANALYTICS_DB' })).toThrow(
      /CUSTOM_ANALYTICS_DB/,
    );
    expect(() =>
      resolveTrackerDO({ SITE_TRACKER: doFallback }, { do: 'CUSTOM_ANALYTICS_DO' }),
    ).toThrow(/CUSTOM_ANALYTICS_DO/);

    const customEnv = {
      CUSTOM_ANALYTICS_DB: d1Primary,
      CUSTOM_ANALYTICS_DO: doPrimary,
    } as unknown as Parameters<typeof resolveD1Database>[0];
    expect(resolveD1Database(customEnv, { db: 'CUSTOM_ANALYTICS_DB' })).toBe(d1Primary);
    expect(resolveTrackerDO(customEnv, { do: 'CUSTOM_ANALYTICS_DO' })).toBe(doPrimary);
  });

  it('defaults allowClientIdentify to false and exposes pulseedge.cron', () => {
    expect(normalizeOptions({}).allowClientIdentify).toBe(false);
    expect(normalizeOptions({ allowClientIdentify: true }).allowClientIdentify).toBe(true);
    const pe = createPulseEdge({ basePath: '/pulseedge-analytics', planMode: 'paid' });
    expect(typeof pe.cron).toBe('function');
  });

  it('matches requests strictly under configured basePath', () => {
    const pe = createPulseEdge({ basePath: '/pulseedge-analytics' });
    expect(pe.matches('https://example.com/pulseedge-analytics')).toBe(true);
    expect(pe.matches('https://example.com/pulseedge-analytics/login')).toBe(true);
    expect(pe.matches('https://example.com/pulseedge-analytics/pe.js')).toBe(true);
    expect(pe.matches('https://example.com/pulseedge-analytics-other')).toBe(false);
    expect(pe.matches('https://example.com/')).toBe(false);
  });

  it('serves tracker script and embedded SPA HTML with injected runtime config', async () => {
    const pe = createPulseEdge({
      basePath: '/pulseedge-analytics',
      customStats: [
        {
          id: 'test',
          title: 'Test',
          query: async () => ({ kind: 'kpi', value: 1 }),
        },
      ],
    });

    const peRes = await pe.fetch(new Request('https://example.com/pulseedge-analytics/pe.js'), {});
    expect(peRes.status).toBe(200);
    expect(peRes.headers.get('Content-Type')).toContain('javascript');
    expect(peRes.headers.get('ETag')).toBeTruthy();
    const peJs = await peRes.text();
    expect(peJs).toContain('pulseedge');

    const spaRes = await pe.fetch(new Request('https://example.com/pulseedge-analytics'), {});
    expect(spaRes.status).toBe(200);
    expect(spaRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow, noarchive');
    const html = await spaRes.text();
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(html).toContain('"basePath":"/pulseedge-analytics"');
    expect(html).toContain('"hasCustomWidgets":true');
    expect(html).toContain('/pulseedge-analytics/_assets/');
  });

  it('compares strings in constant time regardless of length', async () => {
    expect(await constantTimeStringEqual('secret-123', 'secret-123')).toBe(true);
    expect(await constantTimeStringEqual('secret-123', 'secret-124')).toBe(false);
    expect(await constantTimeStringEqual('short', 'much-longer-string')).toBe(false);
  });

  it('includes event_only server events in getEventsSummary and getEventProperties', async () => {
    const serverEventRows = [
      {
        sessionId: 'server',
        visitorId: 'server',
        type: 'custom',
        eventName: 'checkout_completed',
        path: '/api/checkout',
        propsJson: JSON.stringify({ plan: 'pro' }),
      },
    ];

    const makeMockDb = (rows: unknown[]) => {
      const builder = {
        from: () => builder,
        where: () => builder,
        then: (resolve: (val: unknown) => void) => resolve(rows),
      };
      return builder;
    };

    let callIdx = 0;
    const mockDb = {
      select: () => {
        callIdx += 1;
        // getEventsSummary calls: 1=sessions, 2=prevAgg, 3=events
        if (callIdx === 1) return makeMockDb([]);
        if (callIdx === 2) return makeMockDb([{ totalSessions: 0, sessionsWithEvents: 0, totalEvents: 0 }]);
        return makeMockDb(serverEventRows);
      },
    } as unknown as Parameters<typeof getEventsSummary>[0];

    const query = parseAnalyticsQuery(
      new URL('https://example.com/api/sites/pe_default/events?period=7d'),
      7,
    );
    const summary = await getEventsSummary(mockDb, 'pe_default', query);
    expect(summary.summary.totalEvents.value).toBe(1);
    expect(summary.events).toHaveLength(1);
    expect(summary.events[0]?.eventName).toBe('checkout_completed');
    expect(summary.events[0]?.count).toBe(1);

    let propsCallIdx = 0;
    const mockPropsDb = {
      select: () => {
        propsCallIdx += 1;
        return makeMockDb(propsCallIdx === 1 ? [] : serverEventRows);
      },
    } as unknown as Parameters<typeof getEventProperties>[0];

    const propsRes = await getEventProperties(mockPropsDb, 'pe_default', 'checkout_completed', query);
    expect(propsRes.totalMatches).toBe(1);
    expect(propsRes.uniqueSessions).toBe(0);
    expect(propsRes.properties[0]?.key).toBe('plan');
    expect(propsRes.properties[0]?.values[0]).toEqual({ value: 'pro', count: 1 });
  });

  it('aggregates bot stats by categories and percentages without raw UA noise', async () => {
    const botRows = [
      { siteId: 'pe_default', dateYmd: '2026-12-16', kind: 'summary', reason: 'known_bot', label: 'known_bot', hitsCount: 80 },
      { siteId: 'pe_default', dateYmd: '2026-12-16', kind: 'summary', reason: 'datacenter_asn', label: 'datacenter_asn', hitsCount: 20 },
      { siteId: 'pe_default', dateYmd: '2026-12-16', kind: 'ua', reason: 'known_bot', label: 'Googlebot', hitsCount: 70 },
      { siteId: 'pe_default', dateYmd: '2026-12-16', kind: 'ua', reason: 'known_bot', label: 'GPTBot', hitsCount: 10 },
      { siteId: 'pe_default', dateYmd: '2026-12-16', kind: 'ua', reason: 'datacenter_asn', label: 'Mozilla/5.0 (Linux; Android 6.0.1)', hitsCount: 15 },
      { siteId: 'pe_default', dateYmd: '2026-12-16', kind: 'ua', reason: 'datacenter_asn', label: 'Mozilla/5.0 (Windows NT 10.0)', hitsCount: 5 },
      { siteId: 'pe_default', dateYmd: '2026-12-16', kind: 'path', reason: 'known_bot', label: '/game/123', hitsCount: 80 },
    ];

    const makeMockDb = (rows: unknown[]) => {
      const builder = {
        from: () => builder,
        where: () => builder,
        then: (resolve: (val: unknown) => void) => resolve(rows),
      };
      return builder;
    };

    let callIdx = 0;
    const mockDb = {
      select: () => {
        callIdx += 1;
        return makeMockDb(callIdx === 1 ? botRows : [{ pageviews: 300 }]);
      },
    } as unknown as Parameters<typeof getBotsStats>[0];

    const query = parseAnalyticsQuery(
      new URL('https://example.com/api/sites/pe_default/bots?period=7d'),
      7,
    );
    const res = await getBotsStats(mockDb, 'pe_default', query);
    expect(res.totalBlocked).toBe(100);
    expect(res.humanPageviews).toBe(300);
    expect(res.byReason).toEqual([
      { reason: 'known_bot', hits: 80, sharePct: 80 },
      { reason: 'datacenter_asn', hits: 20, sharePct: 20 },
    ]);
    expect(res.byCategory).toEqual([
      { category: 'search_crawler', hits: 70, sharePct: 70 },
      { category: 'unidentified', hits: 20, sharePct: 20 },
      { category: 'ai_scraper', hits: 10, sharePct: 10 },
    ]);
    expect(res.topBots).toEqual([
      { label: 'Googlebot', category: 'search_crawler', hits: 70, sharePct: 70 },
      { label: 'Unidentified', category: 'unidentified', hits: 20, sharePct: 20, isUnidentified: true },
      { label: 'GPTBot', category: 'ai_scraper', hits: 10, sharePct: 10 },
    ]);
  });

  it('counts users with 2+ sessions as returning and filters userType=returning', async () => {
    const query = parseAnalyticsQuery(
      new URL('https://example.com/api/sites/pe_default/users?period=7d'),
      7,
    );
    const nowSec = query.toSec;
    const sessionRows = [
      {
        id: 's1',
        siteId: 'pe_default',
        visitorId: 'v_returning',
        startedAt: nowSec - 100,
        endedAt: nowSec - 50,
        durationSec: 50,
        entryPath: '/',
        exitPath: '/',
        hostname: 'example.com',
        pageviews: 2,
        eventsCount: 0,
        isBounce: 0,
        referrerDomain: '',
        channel: 'Direct',
        utmSource: '',
        utmMedium: '',
        utmCampaign: '',
        country: 'UA',
        city: 'Kyiv',
        browser: 'Chrome',
        os: 'Windows',
        device: 'desktop',
      },
      {
        id: 's2',
        siteId: 'pe_default',
        visitorId: 'v_returning',
        startedAt: nowSec - 1000,
        endedAt: nowSec - 900,
        durationSec: 100,
        entryPath: '/about',
        exitPath: '/about',
        hostname: 'example.com',
        pageviews: 1,
        eventsCount: 0,
        isBounce: 1,
        referrerDomain: '',
        channel: 'Direct',
        utmSource: '',
        utmMedium: '',
        utmCampaign: '',
        country: 'UA',
        city: 'Kyiv',
        browser: 'Chrome',
        os: 'Windows',
        device: 'desktop',
      },
      {
        id: 's3',
        siteId: 'pe_default',
        visitorId: 'v_new',
        startedAt: nowSec - 200,
        endedAt: nowSec - 200,
        durationSec: 0,
        entryPath: '/',
        exitPath: '/',
        hostname: 'example.com',
        pageviews: 1,
        eventsCount: 0,
        isBounce: 1,
        referrerDomain: '',
        channel: 'Direct',
        utmSource: '',
        utmMedium: '',
        utmCampaign: '',
        country: 'US',
        city: 'NYC',
        browser: 'Chrome',
        os: 'macOS',
        device: 'desktop',
      },
    ];
    const totalsRows = [
      { visitorId: 'v_returning', currTotal: 2, prevTotal: 0 },
      { visitorId: 'v_new', currTotal: 1, prevTotal: 0 },
    ];

    const makeMockDb = (rows: unknown[]) => {
      const builder = {
        from: () => builder,
        where: () => builder,
        orderBy: () => builder,
        groupBy: () => builder,
        then: (resolve: (val: unknown) => void) => resolve(rows),
      };
      return builder;
    };

    let callIdx = 0;
    const mockDb = {
      select: () => {
        callIdx += 1;
        // 1=sessions, 2=visitors, 3=sessionTotalsRows, 4=prevAggRows, 5=active5mRows
        if (callIdx === 1) return makeMockDb(sessionRows);
        if (callIdx === 2) return makeMockDb([]);
        if (callIdx === 3) return makeMockDb(totalsRows);
        if (callIdx === 4) return makeMockDb([]);
        return makeMockDb([{ cnt: 0 }]);
      },
    } as unknown as Parameters<typeof getUsersList>[0];

    const res = await getUsersList(mockDb, 'pe_default', query, {
      search: '',
      userType: 'returning',
      page: 1,
      pageSize: 50,
    });

    expect(res.summary.users.value).toBe(2);
    expect(res.summary.newUsers.value).toBe(1);
    expect(res.summary.returningUsers.value).toBe(1);
    expect(res.total).toBe(1);
    expect(res.users.map((u) => u.visitorId)).toEqual(['v_returning']);
  });
});

interface MockElementHandler {
  element?: (el: {
    getAttribute: (name: string) => string | null;
    onEndTag: (
      fn: (tag: { before: (html: string, opts?: { html?: boolean }) => void }) => void | Promise<void>,
    ) => void;
  }) => void;
}

function installMockHtmlRewriter(): void {
  class MockHTMLRewriter {
    private handlers: Array<{ selector: string; handler: MockElementHandler }> = [];

    on(selector: string, handler: MockElementHandler): this {
      this.handlers.push({ selector, handler });
      return this;
    }

    transform(response: Response): Response {
      const transformedBody = (async () => {
        let html = await response.text();
        // Run script[src] handlers in document order before head end tags
        for (const { selector, handler } of this.handlers) {
          if (selector === 'script[src]' && handler.element) {
            const scriptRe = /<script\b[^>]*\bsrc\s*=\s*["']([^"']*)["'][^>]*>/gi;
            let match: RegExpExecArray | null;
            while ((match = scriptRe.exec(html)) !== null) {
              const src = match[1] ?? null;
              handler.element({
                getAttribute: (name) => (name === 'src' ? src : null),
                onEndTag: () => undefined,
              });
            }
          }
        }
        for (const { selector, handler } of this.handlers) {
          if (selector === 'head' && handler.element) {
            const endTagCallbacks: Array<
              (tag: { before: (chunk: string) => void }) => void | Promise<void>
            > = [];
            const headOpenRe = /<head\b[^>]*>/gi;
            while (headOpenRe.exec(html) !== null) {
              endTagCallbacks.length = 0;
              handler.element({
                getAttribute: () => null,
                onEndTag: (cb) => {
                  endTagCallbacks.push(cb);
                },
              });
              const closeIdx = html.indexOf('</head>', headOpenRe.lastIndex);
              if (closeIdx !== -1) {
                let inserted = '';
                for (const cb of endTagCallbacks) {
                  await cb({
                    before: (chunk: string) => {
                      inserted += chunk;
                    },
                  });
                }
                if (inserted) {
                  html = html.slice(0, closeIdx) + inserted + html.slice(closeIdx);
                  headOpenRe.lastIndex = closeIdx + inserted.length + '</head>'.length;
                }
              }
            }
          }
        }
        return html;
      })();

      const stream = new ReadableStream({
        async start(controller) {
          const text = await transformedBody;
          controller.enqueue(new TextEncoder().encode(text));
          controller.close();
        },
      });

      const headers = new Headers(response.headers);
      headers.delete('content-length');
      return new Response(stream, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }
  }

  vi.stubGlobal('HTMLRewriter', MockHTMLRewriter);
}

describe('pulseedge-core trackerAppend, inject, and wrap', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('appends custom JS to pe.js and folds it into ETag + 304 handling', async () => {
    const basePe = createPulseEdge({ basePath: '/pulseedge-analytics' });
    const baseRes = await basePe.fetch(new Request('https://example.com/pulseedge-analytics/pe.js'), {});
    const baseEtag = baseRes.headers.get('ETag');

    const bridgeCode = 'window.__peBridge = true;';
    const pe = createPulseEdge({
      basePath: '/pulseedge-analytics',
      trackerAppend: bridgeCode,
    });

    const res1 = await pe.fetch(new Request('https://example.com/pulseedge-analytics/pe.js'), {});
    expect(res1.status).toBe(200);
    expect(res1.headers.get('Cache-Control')).toBe('public, max-age=3600');
    const etag1 = res1.headers.get('ETag');
    expect(etag1).toBeTruthy();
    expect(etag1).not.toBe(baseEtag);
    const version1 = etag1!.replace(/^"|"$/g, '');
    const js1 = await res1.text();
    expect(js1).toContain(bridgeCode);
    expect(js1).toContain('pulseedge');

    const resVersioned = await pe.fetch(
      new Request(`https://example.com/pulseedge-analytics/pe.js?v=${version1}`),
      {},
    );
    expect(resVersioned.status).toBe(200);
    expect(resVersioned.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(resVersioned.headers.get('ETag')).toBe(etag1);

    const resVersioned304 = await pe.fetch(
      new Request(`https://example.com/pulseedge-analytics/pe.js?v=${version1}`, {
        headers: { 'If-None-Match': etag1! },
      }),
      {},
    );
    expect(resVersioned304.status).toBe(304);
    expect(resVersioned304.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(resVersioned304.headers.get('ETag')).toBe(etag1);

    const resWrongVersion = await pe.fetch(
      new Request('https://example.com/pulseedge-analytics/pe.js?v=stalehash'),
      {},
    );
    expect(resWrongVersion.status).toBe(200);
    expect(resWrongVersion.headers.get('Cache-Control')).toBe('public, max-age=3600');
    expect(resWrongVersion.headers.get('ETag')).toBe(etag1);

    const res304 = await pe.fetch(
      new Request('https://example.com/pulseedge-analytics/pe.js', {
        headers: { 'If-None-Match': etag1! },
      }),
      {},
    );
    expect(res304.status).toBe(304);
    expect(res304.headers.get('Cache-Control')).toBe('public, max-age=3600');
    expect(res304.headers.get('ETag')).toBe(etag1);

    const resStale = await pe.fetch(
      new Request('https://example.com/pulseedge-analytics/pe.js', {
        headers: { 'If-None-Match': baseEtag! },
      }),
      {},
    );
    expect(resStale.status).toBe(200);

    // Whitespace-only trackerAppend keeps default tracker + ETag
    const wsPe = createPulseEdge({ trackerAppend: '   \n  ' });
    const wsRes = await wsPe.fetch(new Request('https://example.com/pulseedge-analytics/pe.js'), {});
    expect(wsRes.headers.get('ETag')).toBe(baseEtag);
  });

  it('deduplicates SPA query changes by default and respects keepQueryParams in pe.js', async () => {
    const runTrackerScenario = async (
      keepQueryParams: string[] | undefined,
      initialUrl: string,
      steps: Array<{ fn: 'pushState' | 'replaceState' | 'popstate'; url: string }>,
    ) => {
      const pe = createPulseEdge({ basePath: '/pulseedge-analytics', keepQueryParams });
      const res = await pe.fetch(new Request('https://example.com/pulseedge-analytics/pe.js'), {});
      const script = await res.text();

      const sentUrls: string[] = [];
      const currentUrl = new URL(initialUrl);
      const listeners: Record<string, Array<() => void>> = {};
      const storage = new Map<string, string>();
      const historyObj = {
        pushState(_state: unknown, _title: string, url?: string | URL | null) {
          if (url != null) currentUrl.href = new URL(String(url), currentUrl.href).href;
        },
        replaceState(_state: unknown, _title: string, url?: string | URL | null) {
          if (url != null) currentUrl.href = new URL(String(url), currentUrl.href).href;
        },
      };
      const winObj: Record<string, unknown> = {
        outerWidth: 1280,
        outerHeight: 720,
        location: currentUrl,
        history: historyObj,
        setInterval: () => 1,
        clearInterval: () => undefined,
        addEventListener: (ev: string, cb: () => void) => {
          listeners[ev] = listeners[ev] ?? [];
          listeners[ev].push(cb);
        },
      };
      const docObj = {
        currentScript: { src: 'https://example.com/pulseedge-analytics/pe.js', getAttribute: () => null },
        referrer: 'https://google.com/',
        visibilityState: 'visible',
        addEventListener: () => undefined,
      };
      const fetchMock = (url: string, init?: { body?: string }) => {
        if (url.endsWith('/e') && init?.body) {
          const parsed = JSON.parse(init.body) as { t: string; u: string };
          if (parsed.t === 'pv') sentUrls.push(parsed.u);
        }
        return Promise.resolve({ status: 204, json: async () => null });
      };

      runInNewContext(script, {
        window: winObj,
        document: docObj,
        navigator: { webdriver: false },
        location: currentUrl,
        history: historyObj,
        localStorage: {
          getItem: (k: string) => storage.get(k) ?? null,
          setItem: (k: string, v: string) => void storage.set(k, v),
          removeItem: (k: string) => void storage.delete(k),
        },
        sessionStorage: {
          getItem: (k: string) => storage.get(`ss:${k}`) ?? null,
          setItem: (k: string, v: string) => void storage.set(`ss:${k}`, v),
        },
        fetch: fetchMock,
        URL,
        URLSearchParams,
        crypto,
      });

      for (const step of steps) {
        if (step.fn === 'popstate') {
          currentUrl.href = new URL(step.url, currentUrl.href).href;
          for (const cb of listeners.popstate ?? []) cb();
        } else {
          historyObj[step.fn](null, '', step.url);
        }
      }
      return { sentUrls, script, etag: res.headers.get('ETag') };
    };

    const defaultRun = await runTrackerScenario(undefined, 'https://example.com/catalog?utm_source=tg', [
      { fn: 'replaceState', url: '/catalog' },
      { fn: 'pushState', url: '/catalog?delivery=delivery' },
      { fn: 'pushState', url: '/catalog/' },
      { fn: 'pushState', url: '/product/42?ref=1' },
      { fn: 'popstate', url: '/catalog?delivery=delivery' },
    ]);
    expect(defaultRun.sentUrls).toEqual([
      'https://example.com/catalog?utm_source=tg',
      'https://example.com/product/42?ref=1',
      'https://example.com/catalog?delivery=delivery',
    ]);

    const keepRun = await runTrackerScenario(['promo', 'tab', 'promo'], 'https://example.com/catalog', [
      { fn: 'pushState', url: '/catalog?delivery=delivery' },
      { fn: 'pushState', url: '/catalog?delivery=delivery&promo=1' },
      { fn: 'replaceState', url: '/catalog?promo=1&sort=asc' },
      { fn: 'pushState', url: '/catalog?promo=2' },
    ]);
    expect(keepRun.script).toContain('window.__pe_kq=["promo","tab"];');
    expect(keepRun.etag).not.toBe(defaultRun.etag);
    expect(keepRun.sentUrls).toEqual([
      'https://example.com/catalog',
      'https://example.com/catalog?delivery=delivery&promo=1',
      'https://example.com/catalog?promo=2',
    ]);
  });

  it('inject skips non-2xx, non-HTML, HEAD, and matching basePath requests', () => {
    installMockHtmlRewriter();
    const pe = createPulseEdge({ basePath: '/pulseedge-analytics' });

    const jsonRes = Response.json({ ok: true });
    expect(pe.inject(jsonRes, new Request('https://example.com/api/test'))).toBe(jsonRes);

    const redirectRes = new Response('<html><head></head></html>', {
      status: 302,
      headers: { 'Content-Type': 'text/html', Location: '/login' },
    });
    expect(pe.inject(redirectRes, new Request('https://example.com/old'))).toBe(redirectRes);

    const errRes = new Response('<html><head></head></html>', {
      status: 404,
      headers: { 'Content-Type': 'text/html' },
    });
    expect(pe.inject(errRes, new Request('https://example.com/missing'))).toBe(errRes);

    const headHtmlRes = new Response('<html><head></head></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    });
    expect(pe.inject(headHtmlRes, new Request('https://example.com/', { method: 'HEAD' }))).toBe(
      headHtmlRes,
    );

    const analyticsHtmlRes = new Response('<html><head></head></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    });
    expect(
      pe.inject(analyticsHtmlRes, new Request('https://example.com/pulseedge-analytics/login')),
    ).toBe(analyticsHtmlRes);

    const noContentRes = new Response(null, {
      status: 204,
      headers: { 'Content-Type': 'text/html' },
    });
    expect(pe.inject(noContentRes, new Request('https://example.com/'))).toBe(noContentRes);
  });

  it('injects pe.js before </head> without duplicating or mutating immutable headers', async () => {
    installMockHtmlRewriter();
    const pe = createPulseEdge({ basePath: '/pulseedge-analytics' });

    // Immutable headers simulation (like caches.default.match()) + multiple Set-Cookie headers
    const immutableHeaders = new Headers([
      ['Content-Type', 'text/html; charset=utf-8'],
      ['Content-Length', '64'],
      ['X-Cache', 'HIT'],
      ['Set-Cookie', 'sid=abc; Path=/; HttpOnly'],
      ['Set-Cookie', 'theme=dark; Path=/'],
    ]);
    const throwImmutable = () => {
      throw new TypeError("Can't modify immutable headers.");
    };
    immutableHeaders.set = throwImmutable;
    immutableHeaders.append = throwImmutable;
    immutableHeaders.delete = throwImmutable;

    const cachedLikeResponse = {
      status: 201,
      statusText: 'Created',
      headers: immutableHeaders,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode('<!doctype html><html><head><title>App</title></head><body>Hi</body></html>'),
          );
          controller.close();
        },
      }),
    } as unknown as Response;

    const injectedRes = pe.inject(cachedLikeResponse, new Request('https://example.com/'));
    expect(injectedRes.status).toBe(201);
    expect(injectedRes.statusText).toBe('Created');
    expect(injectedRes.headers.get('X-Cache')).toBe('HIT');
    expect(injectedRes.headers.get('Content-Length')).toBeNull();
    expect(injectedRes.headers.getSetCookie()).toEqual([
      'sid=abc; Path=/; HttpOnly',
      'theme=dark; Path=/',
    ]);
    const trackerEtag = (
      await pe.fetch(new Request('https://example.com/pulseedge-analytics/pe.js'), {})
    ).headers.get('ETag')!;
    const trackerVersion = trackerEtag.replace(/^"|"$/g, '');

    const html = await injectedRes.text();
    expect(html).toBe(
      `<!doctype html><html><head><title>App</title><script defer src="/pulseedge-analytics/pe.js?v=${trackerVersion}"></script></head><body>Hi</body></html>`,
    );

    // Calling inject again on already-injected HTML must not duplicate script tag
    const twiceRes = pe.inject(
      new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } }),
      new Request('https://example.com/'),
    );
    const twiceHtml = await twiceRes.text();
    expect(twiceHtml.match(/\/pulseedge-analytics\/pe\.js/g)).toHaveLength(1);

    // Already present with query string / full URL is also skipped
    const existingAbsHtml =
      '<html><head><script src="https://example.com/pulseedge-analytics/pe.js?v=1"></script></head><body></body></html>';
    const absRes = await pe
      .inject(new Response(existingAbsHtml, { headers: { 'Content-Type': 'text/html' } }))
      .text();
    expect(absRes.match(/pe\.js/g)).toHaveLength(1);

    // Multiple <head> tags only get injected once
    const multiHead = '<html><head></head><head></head><body></body></html>';
    const multiRes = await pe
      .inject(new Response(multiHead, { headers: { 'Content-Type': 'text/html' } }))
      .text();
    expect(multiRes.match(/\/pulseedge-analytics\/pe\.js/g)).toHaveLength(1);

    // Root basePath '/' uses '/pe.js?v=<version>'
    const rootPe = createPulseEdge({ basePath: '/' });
    const rootHtml = await rootPe
      .inject(
        new Response('<html><head></head><body></body></html>', {
          headers: { 'Content-Type': 'text/html' },
        }),
      )
      .text();
    expect(rootHtml).toContain(`<script defer src="/pe.js?v=${trackerVersion}"></script></head>`);
  });

  it('wrap routes basePath requests to fetch and injects HTML responses from handler', async () => {
    installMockHtmlRewriter();
    const pe = createPulseEdge({
      basePath: '/pulseedge-analytics',
      trackerAppend: 'window.__wrapped = 1;',
    });

    const handlerSpy = vi.fn(() => new Response('<html><head></head><body>Host</body></html>', {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }));

    const analyticsRes = await pe.wrap(
      new Request('https://example.com/pulseedge-analytics/pe.js'),
      {},
      undefined,
      handlerSpy,
    );
    expect(handlerSpy).not.toHaveBeenCalled();
    expect(analyticsRes.status).toBe(200);
    expect(await analyticsRes.text()).toContain('window.__wrapped = 1;');

    const wrappedEtag = analyticsRes.headers.get('ETag')!;
    const wrappedVersion = wrappedEtag.replace(/^"|"$/g, '');
    const hostRes = await pe.wrap(
      new Request('https://example.com/pricing'),
      {},
      undefined,
      handlerSpy,
    );
    expect(handlerSpy).toHaveBeenCalledTimes(1);
    expect(await hostRes.text()).toContain(
      `<script defer src="/pulseedge-analytics/pe.js?v=${wrappedVersion}"></script></head>`,
    );

    const apiRes = await pe.wrap(
      new Request('https://example.com/api/ping'),
      {},
      undefined,
      async () => Response.json({ pong: true }),
    );
    expect(apiRes.headers.get('Content-Type')).toContain('application/json');
    expect(await apiRes.json()).toEqual({ pong: true });
  });

  it('returns diagnostics from GET /settings and protects defaultSite from delete while supporting purge', async () => {
    const batchCalls: unknown[][] = [];
    const mockDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ id: 'pe_default' }],
          }),
        }),
      }),
      delete: (table: unknown) => ({
        where: (cond: unknown) => ({ table, cond }),
      }),
      batch: async (stmts: unknown[]) => {
        batchCalls.push(stmts);
        return [];
      },
    };

    const options = normalizeOptions({
      basePath: '/pulseedge-analytics',
      planMode: 'paid',
      defaultSite: { name: 'SAG', domain: 'steamachievementguide.app' },
      customPages: [{ id: 'p1', title: 'P1', query: async () => [] }],
      customStats: [{ id: 'w1', title: 'W1', query: async () => ({ kind: 'kpi', value: 1 }) }],
    });

    const app = new Hono<AppEnv>();
    app.use('*', async (c, next) => {
      c.set('options', options);
      c.set('db', mockDb as unknown as AppEnv['Variables']['db']);
      c.set('runtimeConfig', {
        setupCompleted: true,
        planMode: 'paid',
        passwordHash: '',
        authMode: 'password',
        jwtSecret: 'test-secret',
        dailySalt: 'salt',
        dailySaltUpdatedAt: 1700000000,
        rawRetentionDays: 90,
        cfAccessTeamDomain: '',
        cfAccessAud: '',
        coreAuthMode: 'env-secret',
        adminUser: '',
        adminPassword: 'secret',
        requiresUsername: false,
      });
      await next();
    });
    app.route('/', settingsRoutes);
    app.route('/', siteRoutes);

    const env = { PE_DEV_AUTOLOGIN: '1' };

    const settingsRes = await app.request('http://localhost/settings', {}, env);
    expect(settingsRes.status).toBe(200);
    expect(await settingsRes.json()).toEqual({
      planMode: 'paid',
      rawRetentionDays: 90,
      authMode: 'password',
      cfAccessTeamDomain: '',
      cfAccessAud: '',
      coreAuthMode: 'env-secret',
      basePath: '/pulseedge-analytics',
      dailySaltUpdatedAt: 1700000000,
      defaultSiteId: 'pe_default',
      customPagesCount: 1,
      customWidgetsCount: 1,
    });

    const delDefaultRes = await app.request(
      'http://localhost/sites/pe_default',
      { method: 'DELETE' },
      env,
    );
    expect(delDefaultRes.status).toBe(400);
    expect(batchCalls).toHaveLength(0);

    const purgeRes = await app.request(
      'http://localhost/sites/pe_default/purge',
      { method: 'POST' },
      env,
    );
    expect(purgeRes.status).toBe(200);
    expect(await purgeRes.json()).toEqual({ ok: true });
    expect(batchCalls).toHaveLength(1);
    expect(batchCalls[0]).toHaveLength(7);

    const delCustomRes = await app.request(
      'http://localhost/sites/pe_other',
      { method: 'DELETE' },
      env,
    );
    expect(delCustomRes.status).toBe(200);
    expect(batchCalls).toHaveLength(2);
    expect(batchCalls[1]).toHaveLength(8);
  });
});
