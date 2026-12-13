import {
  calcDeltaPct,
  dataTable,
  defineCustomPage,
  statStrip,
  stripPathLocale,
} from 'pulseedge-core/worker';

const SITE_LOCALES = ['en', 'ru', 'es', 'de', 'fr', 'pt', 'uk'] as const;

export const popularPagesNormalized = defineCustomPage({
  id: 'popular-pages-normalized',
  title: 'Popular Pages (All Locales)',
  subtitle: 'Normalized pageviews & unique visitors ignoring locale prefix (/ru/, /es/, ...)',
  icon: 'globe',
  async query({ d1, siteId, fromSec, toSec, prevFromSec, prevToSec }) {
    const [currRes, prevRes] = await Promise.all([
      d1
        .prepare(
          `SELECT path, visitor_id, session_id
           FROM events
           WHERE site_id = ? AND type = 'pageview'
             AND created_at >= ? AND created_at <= ?`,
        )
        .bind(siteId, fromSec, toSec)
        .all<{ path: string; visitor_id: string; session_id: string }>(),
      d1
        .prepare(
          `SELECT COUNT(*) AS views, COUNT(DISTINCT visitor_id) AS visitors
           FROM events
           WHERE site_id = ? AND type = 'pageview'
             AND created_at >= ? AND created_at <= ?`,
        )
        .bind(siteId, prevFromSec, prevToSec)
        .first<{ views: number; visitors: number }>(),
    ]);

    const byPath = new Map<
      string,
      { views: number; visitors: Set<string>; sessions: Set<string>; locales: Set<string> }
    >();
    const totalVisitors = new Set<string>();
    let totalViews = 0;

    for (const row of currRes.results ?? []) {
      const normalized = stripPathLocale(row.path, SITE_LOCALES);
      const firstSeg = row.path.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
      const locale = (SITE_LOCALES as readonly string[]).includes(firstSeg) ? firstSeg : 'default';

      totalViews += 1;
      totalVisitors.add(row.visitor_id);

      let bucket = byPath.get(normalized);
      if (!bucket) {
        bucket = { views: 0, visitors: new Set(), sessions: new Set(), locales: new Set() };
        byPath.set(normalized, bucket);
      }
      bucket.views += 1;
      bucket.visitors.add(row.visitor_id);
      bucket.sessions.add(row.session_id);
      bucket.locales.add(locale);
    }

    const rows = Array.from(byPath.entries())
      .map(([path, b]) => ({
        path,
        views: b.views,
        visitors: b.visitors.size,
        sessions: b.sessions.size,
        sharePct: totalViews > 0 ? Math.round((b.views / totalViews) * 1000) / 10 : 0,
        localesCount: b.locales.size,
      }))
      .sort((a, b) => b.views - a.views);

    const prevViews = Number(prevRes?.views ?? 0);
    const prevVisitors = Number(prevRes?.visitors ?? 0);

    return [
      statStrip({
        items: [
          {
            id: 'total_views',
            label: 'Total Pageviews',
            icon: 'eye',
            value: totalViews,
            format: 'number',
            deltaPct: calcDeltaPct(totalViews, prevViews),
            subtext: `${prevViews} prev. period`,
          },
          {
            id: 'unique_visitors',
            label: 'Unique Visitors',
            icon: 'users',
            value: totalVisitors.size,
            format: 'number',
            deltaPct: calcDeltaPct(totalVisitors.size, prevVisitors),
            subtext: `${prevVisitors} prev. period`,
          },
          {
            id: 'unique_pages',
            label: 'Canonical Pages',
            icon: 'file-text',
            value: rows.length,
            format: 'number',
            subtext: 'Locales merged into one row',
          },
        ],
      }),
      dataTable({
        id: 'normalized_pages_table',
        title: 'Top Canonical Pages',
        caption: 'Popular pages aggregated across locales',
        rowKey: 'path',
        searchable: true,
        searchPlaceholder: 'Search canonical path...',
        defaultSort: { key: 'views', direction: 'desc' },
        itemLabel: { singular: 'page', plural: 'pages' },
        columns: [
          { id: 'path', label: 'Page', format: 'mono', hideable: false },
          { id: 'views', label: 'Pageviews', align: 'right', format: 'number' },
          { id: 'visitors', label: 'Visitors', align: 'right', format: 'number' },
          { id: 'sessions', label: 'Sessions', align: 'right', format: 'number' },
          { id: 'sharePct', label: 'Share', align: 'right', format: 'percent' },
          { id: 'localesCount', label: 'Locales', align: 'right', format: 'number' },
        ],
        rows,
      }),
    ];
  },
});

export const customPages = [popularPagesNormalized];
