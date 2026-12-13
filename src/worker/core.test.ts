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

import { constantTimeStringEqual } from './auth/crypto';
import { normalizeBasePath, normalizeOptions, resolveD1Database, resolveTrackerDO } from './config';
import { getEventProperties, getEventsSummary } from './analytics/queries';
import { parseAnalyticsQuery } from './analytics/range';
import { createPulseEdge } from './index';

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
    const html = await spaRes.text();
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
});

interface MockElementHandler {
  element?: (el: {
    getAttribute: (name: string) => string | null;
    onEndTag: (fn: (tag: { before: (html: string, opts?: { html?: boolean }) => void }) => void) => void;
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
            const endTagCallbacks: Array<(tag: { before: (chunk: string) => void }) => void> = [];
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
                  cb({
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
    const etag1 = res1.headers.get('ETag');
    expect(etag1).toBeTruthy();
    expect(etag1).not.toBe(baseEtag);
    const js1 = await res1.text();
    expect(js1).toContain(bridgeCode);
    expect(js1).toContain('pulseedge');

    const res304 = await pe.fetch(
      new Request('https://example.com/pulseedge-analytics/pe.js', {
        headers: { 'If-None-Match': etag1! },
      }),
      {},
    );
    expect(res304.status).toBe(304);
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
    const html = await injectedRes.text();
    expect(html).toBe(
      '<!doctype html><html><head><title>App</title><script defer src="/pulseedge-analytics/pe.js"></script></head><body>Hi</body></html>',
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

    // Root basePath '/' uses '/pe.js'
    const rootPe = createPulseEdge({ basePath: '/' });
    const rootHtml = await rootPe
      .inject(
        new Response('<html><head></head><body></body></html>', {
          headers: { 'Content-Type': 'text/html' },
        }),
      )
      .text();
    expect(rootHtml).toContain('<script defer src="/pe.js"></script></head>');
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

    const hostRes = await pe.wrap(
      new Request('https://example.com/pricing'),
      {},
      undefined,
      handlerSpy,
    );
    expect(handlerSpy).toHaveBeenCalledTimes(1);
    expect(await hostRes.text()).toContain(
      '<script defer src="/pulseedge-analytics/pe.js"></script></head>',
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
});
