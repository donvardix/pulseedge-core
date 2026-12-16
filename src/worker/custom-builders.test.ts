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

import {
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
import { createPulseEdge } from './index';

describe('custom builders & utilities', () => {
  it('strips leading locale prefixes consistently', () => {
    expect(stripPathLocale('/game/5054480')).toBe('/game/5054480');
    expect(stripPathLocale('/ru/game/5054480')).toBe('/game/5054480');
    expect(stripPathLocale('/es/game/5054480')).toBe('/game/5054480');
    expect(stripPathLocale('/pt-br/game/5054480')).toBe('/game/5054480');
    expect(stripPathLocale('/ru')).toBe('/');
    expect(stripPathLocale('/')).toBe('/');
    expect(stripPathLocale('/uk/about', ['en', 'ru', 'es'])).toBe('/uk/about');
    expect(stripPathLocale('/ru/about', ['en', 'ru', 'es'])).toBe('/about');
    expect(stripPathLocale('/ru?promo=1')).toBe('/?promo=1');
    expect(stripPathLocale('/ru/about?promo=1', ['en', 'ru', 'es'])).toBe('/about?promo=1');
    expect(stripPathLocale('/?promo=1')).toBe('/?promo=1');
  });

  it('computes delta percentages safely', () => {
    expect(calcDeltaPct(150, 100)).toBe(50);
    expect(calcDeltaPct(75, 100)).toBe(-25);
    expect(calcDeltaPct(10, 0)).toBe(100);
    expect(calcDeltaPct(0, 0)).toBeNull();
  });

  it('builds structured custom UI blocks with typed defaults', () => {
    const strip = statStrip({
      items: [{ id: 'views', label: 'Views', value: 120, format: 'number', icon: 'eye' }],
    });
    expect(strip.kind).toBe('stat_strip');
    expect(strip.id).toBe('stat_strip');

    const table = dataTable({
      title: 'Top Pages',
      columns: [
        { id: 'path', label: 'Path', format: 'mono' },
        { id: 'views', label: 'Views', align: 'right', format: 'number' },
      ],
      rows: [{ path: '/game/5054480', views: 42 }],
    });
    expect(table.kind).toBe('data_table');
    expect(table.columns).toHaveLength(2);

    const area = areaChart({
      title: 'Daily Views',
      series: [{ label: '2026-12-10', value: 10, prevValue: 8 }],
    });
    expect(area.kind).toBe('area_chart');

    const bar = barChart({
      title: 'By Locale',
      bars: [{ label: 'en', value: 50 }],
    });
    expect(bar.kind).toBe('bar_chart');

    const grid = kpiGrid({
      items: [{ id: 'a', label: 'A', value: 5 }],
    });
    expect(grid.kind).toBe('kpi_grid');

    const kpi = kpiCard({ title: 'Single KPI', value: 99 });
    expect(kpi.kind).toBe('kpi');

    const dims = dimensionList({
      title: 'Top Locales',
      items: [{ key: 'ru', value: 10 }],
    });
    expect(dims.kind).toBe('dimension_list');
  });

  it('injects customPages metadata into SPA config and enforces auth on custom pages API', async () => {
    const popularGamesPage = defineCustomPage({
      id: 'popular-games',
      title: 'Popular Games',
      subtitle: 'Grouped across locales',
      icon: 'gamepad',
      section: 'Content',
      async query() {
        return [
          statStrip({
            items: [{ id: 'total', label: 'Total', value: 300 }],
          }),
          dataTable({
            columns: [{ id: 'path', label: 'Path' }],
            rows: [{ path: '/game/5054480' }],
          }),
        ];
      },
    });

    const pe = createPulseEdge({
      basePath: '/pulseedge-analytics',
      customPages: [popularGamesPage],
    });

    const spaRes = await pe.fetch(new Request('https://example.com/pulseedge-analytics'), {});
    expect(spaRes.status).toBe(200);
    const html = await spaRes.text();
    expect(html).toContain('"id":"popular-games"');
    expect(html).toContain('"title":"Popular Games"');
    expect(html).toContain('"icon":"gamepad"');
    expect(html).toContain('"section":"Content"');

    const fakeD1 = {
      prepare(sqlText: string) {
        const isSites = /from\s+[`"]?sites[`"]?/i.test(sqlText);
        const rows = isSites ? [['site_1']] : [];
        const objRows = isSites ? [{ id: 'site_1' }] : [];
        const stmt = {
          bind() {
            return stmt;
          },
          all: async () => ({ results: objRows, success: true, meta: {} }),
          first: async () => objRows[0] ?? null,
          raw: async () => rows,
          run: async () => ({ success: true, meta: {} }),
        };
        return stmt;
      },
      batch: async (stmts: unknown[]) => stmts.map(() => ({ results: [], success: true, meta: {} })),
    } as unknown as D1Database;

    const fakeDo = {
      idFromName: () => ({}),
      get: () => ({}),
    } as unknown as DurableObjectNamespace<never>;

    const unauthRes = await pe.fetch(
      new Request('https://example.com/pulseedge-analytics/api/custom/pages/popular-games'),
      {
        ANALYTICS_DB: fakeD1,
        ANALYTICS_DO: fakeDo,
        PULSEEDGE_ADMIN_PASSWORD: 'strong-password-123',
        PULSEEDGE_JWT_SECRET: 'jwt-secret-123',
      },
    );
    expect(unauthRes.status).toBe(401);

    const devEnv = {
      ANALYTICS_DB: fakeD1,
      ANALYTICS_DO: fakeDo,
      PULSEEDGE_ADMIN_PASSWORD: 'strong-password-123',
      PULSEEDGE_JWT_SECRET: 'jwt-secret-123',
      PE_DEV_AUTOLOGIN: '1',
    };

    const statusRes = await pe.fetch(
      new Request('http://localhost/pulseedge-analytics/api/auth/status'),
      devEnv,
    );
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as { customPages?: Array<{ id: string }> };
    expect(statusJson.customPages?.map((p) => p.id)).toEqual(['popular-games']);

    const pageRes = await pe.fetch(
      new Request('http://localhost/pulseedge-analytics/api/custom/pages/popular-games'),
      devEnv,
    );
    expect(pageRes.status).toBe(200);
    const pageJson = (await pageRes.json()) as {
      page: { id: string; title: string };
      blocks: Array<{ kind: string }>;
    };
    expect(pageJson.page.id).toBe('popular-games');
    expect(pageJson.blocks.map((b) => b.kind)).toEqual(['stat_strip', 'data_table']);

    const missingRes = await pe.fetch(
      new Request('http://localhost/pulseedge-analytics/api/custom/pages/does-not-exist'),
      devEnv,
    );
    expect(missingRes.status).toBe(404);
  });

  it('builds parameterized SQL filter clauses from ctx.filters', () => {
    expect(hasActiveFilters({})).toBe(false);
    expect(hasActiveFilters({ country: 'UA' })).toBe(true);

    const { clauses, params } = buildSessionFilterClauses({
      country: 'UA',
      page: '/game/5054480',
      event: 'guide_opened',
    });
    expect(clauses).toHaveLength(3);
    expect(clauses[0]).toBe('s.country = ?');
    expect(clauses[1]).toContain('e_f.path = ?');
    expect(clauses[2]).toContain('e_f.event_name = ?');
    expect(params).toEqual(['UA', '/game/5054480', 'guide_opened', 'guide_opened']);
  });
});
