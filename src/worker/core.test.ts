import { describe, expect, it, vi } from 'vitest';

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
