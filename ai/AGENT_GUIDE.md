# PulseEdge Analytics Module — AI Agent Guide

This site embeds **PulseEdge Analytics** via the `pulseedge-core` package inside `modules/analytics/`.

## Architecture Contract

- **Mount path:** `/pulseedge-analytics` (configurable via `basePath` in `modules/analytics/index.ts`)
  - `<basePath>/pe.js` — Client tracker script (`< 2.5 KB` gzip)
  - `<basePath>/e` — Event collector (`POST`)
  - `<basePath>/api/*` — Dashboard, custom pages, and custom stats JSON API
  - `<basePath>/login` — Admin login page
  - `<basePath>/*` — Prebuilt Dashboard SPA (zero React/Tailwind deps needed in host site)
- **Isolated Cloudflare bindings (do not mix with the site's primary `DB`):**
  - `ANALYTICS_DB` — Dedicated D1 database (`migrations_dir: "modules/analytics/drizzle"`)
  - `ANALYTICS_DO` — Durable Object binding for `SiteTrackerDO` (re-exported from host Worker entrypoint)
- **Auth mode:** By default uses Cloudflare Secrets (`PULSEEDGE_ADMIN_USER`, `PULSEEDGE_ADMIN_PASSWORD`, `PULSEEDGE_JWT_SECRET`). Never commit `.dev.vars` or real credentials.
- **Root agent discovery:** On a host site, reference `modules/analytics/AGENTS.md` from the repo's root `AGENTS.md` / `CLAUDE.md` so AI agents read these conventions before instrumenting events or building custom analytics pages.

---

## Mandatory Cloudflare Workers & D1 Rules

1. **D1 100-parameter limit:** Never pass unbounded arrays to `.values(rows)` or `inArray(col, ids)`. Chunk inserts using `CHUNK_SIZE = Math.floor(85 / columnCount)` and `inArray` using `CHUNK_SIZE = 80`.
2. **No interactive transactions:** D1 does **not** support `db.transaction()`. Use `await db.batch([...statements])`.
3. **Background promises:** Always wrap deferred `trackServerEvent(...)` or async side-effects in `ctx.waitUntil(promise)`.
4. **Request state isolation:** Never store request-scoped data (`user`, `siteId`, `db`, session) in module-level globals.
5. **Outbound fetch pool:** Limit concurrent external `fetch()` calls (<= 3-4) and cancel unread error bodies (`await res.body?.cancel().catch(() => undefined)`).

---

## ANALYTICS_DB Schema Quick Reference (For Custom Queries)

Use `d1` (raw D1 `prepare(...).bind(...).all()`) or `db` (Drizzle) inside custom pages and widgets. Always filter by `site_id = ?`.

1. **`events`** *(raw rows, retained for `rawRetentionDays`: 7d in `free`, 90d in `paid`)*
   - Columns: `id`, `site_id`, `session_id`, `visitor_id`, `type` (`'pageview'` or event kind), `event_name`, `path`, `props_json`, `created_at` (unix seconds)
   - Best for: `COUNT(DISTINCT visitor_id)`, `COUNT(DISTINCT session_id)`, `json_extract(props_json, '$.key')`, path normalization across locales, exact `created_at >= ? AND created_at <= ?` time windows.
2. **`sessions`** *(retained for `rawRetentionDays`)*
   - Columns: `id`, `site_id`, `visitor_id`, `started_at`, `ended_at`, `duration_sec`, `entry_path`, `exit_path`, `hostname`, `pageviews`, `events_count`, `is_bounce`, `referrer_domain`, `channel`, `utm_source`, `utm_medium`, `utm_campaign`, `country`, `city`, `browser`, `os`, `device`
3. **`visitors`** *(identified & anonymous visitor profiles)*
   - Columns: `site_id`, `visitor_id`, `external_id`, `name`, `email`, `traits_json`, `updated_at`
4. **`stats_daily_dimensions`** *(long-term aggregated rollups, survives beyond `rawRetentionDays`)*
   - Columns: `site_id`, `date_ymd` (`'YYYY-MM-DD'`), `dim_type` (`'page' | 'entry' | 'exit' | 'hostname' | 'referrer' | 'channel' | 'utm_source' | 'utm_medium' | 'utm_campaign' | 'country' | 'city' | 'browser' | 'os' | 'device' | 'event'`), `dim_key`, `sessions_count`, `visitors_count`, `pageviews_count`, `bounces_count`
   - Best for: long-term historical trends (`date_ymd >= ? AND date_ymd <= ?` using `fromYmd` / `toYmd`).
5. **`stats_daily_metrics`** & **`stats_hourly`** *(long-term site totals)*
   - Columns: `site_id`, `date_ymd` / `hour_ts`, `visitors`, `sessions`, `pageviews`, `bounces`, `duration_sum`

---

## Script Setup & Built-In Autotrack

**Recommended (Zero-HTML-Edit):** Wrap the host Worker `fetch` handler with `pulseedge.wrap(request, env, ctx, handler)` (or call `pulseedge.inject(response, request)` in middleware). PulseEdge routes `<basePath>/*` requests to `pulseedge.fetch(...)` and uses Cloudflare `HTMLRewriter` to automatically inject `<script defer src="/pulseedge-analytics/pe.js"></script>` before `</head>` on `2xx` `text/html` responses:
- Skips `HEAD`, non-`2xx` (`3xx`/`4xx`/`5xx`), non-HTML (`application/json`, binary, etc.), `<basePath>` routes, and pages where `pe.js` is already present.
- Safe on immutable `Headers` (e.g. `caches.default` hits) and preserves `Set-Cookie` and status codes.
- If the site serves HTML through **Workers Static Assets**, set `assets.run_worker_first: true` (or include HTML routes in `run_worker_first`) so HTML responses pass through the Worker for injection.

**Manual HTML fallback** (when Static Assets serve HTML directly without `run_worker_first`):

```html
<script defer src="/pulseedge-analytics/pe.js"></script>
```

**Custom site event bridges (`trackerAppend`):** To attach decoupled DOM/cookie triggers without extra `<script>` tags in site templates, pass `trackerAppend?: string` to `createPulseEdge(...)` in `modules/analytics/index.ts`. It is appended to `pe.js` in a single response and folded into the `ETag` hash.

Once loaded, `pe.js` automatically tracks (no manual code needed):
- **Pageviews & SPA navigation:** initial load plus `history.pushState`, `history.replaceState`, and `popstate`. By default, SPA pageview deduplication compares normalized `pathname` (ignoring query-string-only filter/search changes like `?q=...` or `?utm_...`), matching server-side `path` normalization. To include specific low-cardinality query params in both pageview deduplication and stored `path`s (e.g. `/catalog?promo=1`), pass `keepQueryParams: ['promo']` to `createPulseEdge(...)`.
- **Engagement:** `Page Visibility` heartbeats (`hb`) and `pagehide` (`leave`).
- **Link clicks (`a[href]`):** `outbound_click` (external domains), `messenger_click` (`tg:`, `viber:`, `t.me`, `wa.me`), `file_download` (`.pdf`, `.zip`, `.csv`, `.xlsx`, `.docx`, etc.), and `contact_click` (`mailto:`, `tel:`).

---

## Recipe 1: Add Typed Client Events (Buttons & Forms)

1. Define the event name and properties in `modules/analytics/events.ts`:

```ts
import type { EventMap } from 'pulseedge-core/shared';

export interface SiteEvents extends EventMap {
  signup_clicked: { plan: string };
  pricing_viewed: { currency: 'USD' | 'EUR' };
  contact_submitted: { topic: string };
}
```

2. Track from browser TypeScript/JS using `createTracker` (or `window.pulseedge?.track(...)` in plain HTML/inline scripts without a bundler):

```ts
import { createTracker } from 'pulseedge-core/tracker';
import type { SiteEvents } from '../../modules/analytics/events';

const analytics = createTracker<SiteEvents>({
  basePath: '/pulseedge-analytics',
});

analytics.track('signup_clicked', { plan: 'pro' });
```

3. For non-submit buttons or interactive elements without JS, use HTML `data-pe-*` attributes (captured globally by `pe.js`; every `data-pe-*` attribute other than `data-pe-event` becomes a property key — use `snake_case` since HTML lowercases attribute names):

```html
<button type="button" data-pe-event="signup_clicked" data-pe-plan="pro">
  Get Started
</button>
```

4. **Form submissions (`<form>`):** `pe.js` does **not** auto-listen to `submit` events.
   - **Never** put `data-pe-event` on `<button type="submit">` when the form has validation or async submission—it fires on click even if validation or the request fails.
   - **Preferred:** Track form submissions server-side via `trackServerEvent` in the API handler after validation succeeds (Recipe 2, immune to adblockers).
   - **Client-only alternative:** Call `analytics.track(...)` (or `window.pulseedge?.track(...)`) inside the `submit` handler **after** validation/submission succeeds.

5. **Payload limits:** `eventName` max 128 chars; `props` supports flat primitive values (`string | number | boolean`), up to 16 keys and 2048 bytes JSON.

---

## Recipe 2: Track Server-Side Events (Forms, Checkouts, Webhooks)

Use `trackServerEvent` in backend API routes, form handlers, or webhooks (Stripe, Telegram, etc.), wrapped in `ctx.waitUntil(...)`:

```ts
import { trackServerEvent } from 'pulseedge-core/worker';
import type { SiteEvents } from '../../modules/analytics/events';

ctx.waitUntil(
  trackServerEvent<SiteEvents>(
    env,
    {
      name: 'contact_submitted',
      path: '/contact',
      props: { topic: 'sales' },
    },
    { planMode: 'free' },
  ),
);
```

- Pass `visitorId` if known; pass `createSession: true` only when an offline webhook should create a session if none is active (default `false` records `event_only` without inflating session counts).

---

## Recipe 3: Custom Sidebar Pages & Prebuilt UI Blocks (Recommended)

> **CRITICAL UI RULE:** Never build custom HTML, JSX, CSS, or React layouts from scratch for analytics pages. PulseEdge renders all custom pages inside its prebuilt dark SPA using **builder functions** imported from `pulseedge-core/worker`. Your TypeScript code only queries `ANALYTICS_DB` and returns composed UI blocks (`statStrip`, `dataTable`, `areaChart`, `barChart`, `kpiGrid`, `dimensionList`).

### Step 1: Register `customPages` in `modules/analytics/index.ts`

```ts
import { createPulseEdge, SiteTrackerDO } from 'pulseedge-core/worker';
import { customPages } from './custom-pages';

export { SiteTrackerDO };

export const pulseedge = createPulseEdge({
  basePath: '/pulseedge-analytics',
  planMode: 'free',
  defaultSite: { name: 'My Site', domain: 'example.com', allowLocalhost: true },
  customPages,
});

// In your Worker scheduled() handler, call pulseedge.cron(env, ctx) so planMode/retention/bindings stay in sync.
```

Every item in `customPages` automatically appears in the **Dashboard Sidebar** (under `Extensions`, or under a custom `section` name if specified), gets its own route (`/custom/<id>`), and inherits the top **FilterBar** (date range picker, presets, online counter, retention notice).

### Step 2: Available UI Block Builders (`pulseedge-core/worker`)

Import builders directly from `'pulseedge-core/worker'`:

- **`defineCustomPage({ id, title, subtitle?, icon?, section?, query })`**
  - `id`: URL slug (e.g. `'popular-pages'`)
  - `title`: Sidebar & page heading label
  - `icon`: `'layers' | 'bar-chart' | 'file-text' | 'globe' | 'gamepad' | 'sparkles' | 'users' | 'user' | 'eye' | 'zap' | 'trending-up' | 'clock' | 'tag' | 'shopping-cart' | 'compass' | 'activity' | 'database' | 'shield' | 'filter' | 'hash'`
  - `section`: Optional sidebar group heading (defaults to `Extensions`)
  - `query(ctx)` receives `{ d1, db, siteId, fromSec, toSec, prevFromSec, prevToSec, fromYmd, toYmd, prevFromYmd, prevToYmd, granularity, filters, retentionNotice, table }` and returns `CustomWidgetSpec[]` (or `{ blocks, retentionNotice }`).

- **`statStrip({ items, title?, subtitle? })`** — Renders PulseEdge's compact KPI strip (`StatStrip`):
  - `items`: `{ id, label, value, format?, deltaPct?, subtext?, icon? }[]`
  - `format`: `'text' | 'mono' | 'number' | 'compact' | 'decimal' | 'percent' | 'duration' | 'badge' | 'delta'`

- **`dataTable({ id?, title?, subtitle?, caption?, columns, rows, rowKey?, searchable?, searchPlaceholder?, showColumnsToggle?, defaultSort?, pageSize?, hidePagination?, emptyText?, itemLabel?, total?, rowFilterKey?, rowFilterField? })`** — Renders PulseEdge's full `DataTable` (live search, column visibility toggle, sorting, pagination):
  - `columns`: `{ id, label, align?: 'left' | 'right', format?, sortable?, hideable?, defaultVisible?, muted? }[]`
  - `rows`: `Record<string, string | number | boolean | null | undefined>[]`
  - By default (when `total` is omitted), search, sorting, and pagination run automatically on the client over `rows`.
  - For large server-paginated datasets, read `ctx.table` (`search`, `sortBy`, `sortDir`, `page`, `pageSize`) in SQL and pass `total`.

- **`areaChart({ title, subtitle?, series, valueLabel?, prevLabel?, format? })`** — Renders an SVG area chart matching PulseEdge's Overview chart:
  - `series`: `{ label: string; value: number; prevValue?: number }[]` (when `prevValue` is provided, renders the dashed previous-period comparison line automatically).

- **`barChart({ title, subtitle?, bars, color?, emptyText? })`** — Renders PulseEdge's SVG `BarChart`:
  - `bars`: `{ label: string; value: number }[]`

- **`kpiGrid({ items, title?, subtitle? })`** — Renders a 4-column grid of KPI cards with optional `deltaPct`, `invertDelta`, `unit`, `subtext`, `sparkline: number[]`.

- **`dimensionList({ title, subtitle?, items, keyLabel?, valueLabel?, limit?, format?, filterKey? })`** — Renders a ranked horizontal progress-bar card matching Overview's `DimensionCard`.

- **Utilities:**
  - `calcDeltaPct(current, previous)` — Computes percentage delta (`number | null`) for `statStrip` / `kpiGrid`.
  - `stripPathLocale(path, locales?)` — Strips leading locale prefix (e.g. `/ru/game/5054480` -> `/game/5054480`, `/ru` -> `/`).
  - `hasActiveFilters(filters)` & `buildSessionFilterClauses(filters, alias?)` — Translates active top-bar `ctx.filters` into parameterized SQL `WHERE` clauses for custom `sessions` queries.
  - Always set a unique `id` on `dataTable({ id: '...' })` so column visibility preferences in `localStorage` do not collide across custom pages.

### Step 3: Complete Example — Popular Pages Ignoring Locale Prefix (`/game/5054480`, `/ru/game/5054480`, `/es/game/5054480`)

Create `modules/analytics/custom-pages.ts`:

```ts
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
  subtitle: 'Pageviews & unique visitors grouped without locale prefix (/ru/, /es/, ...)',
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
            label: 'Normalized Pages',
            icon: 'file-text',
            value: rows.length,
            format: 'number',
            subtext: 'Locales merged into canonical paths',
          },
        ],
      }),
      dataTable({
        id: 'normalized_pages_table',
        title: 'Top Canonical Pages',
        caption: 'Popular pages aggregated across locales',
        rowKey: 'path',
        searchable: true,
        searchPlaceholder: 'Search path (e.g. /game/5054480)...',
        defaultSort: { key: 'views', direction: 'desc' },
        itemLabel: { singular: 'page', plural: 'pages' },
        columns: [
          { id: 'path', label: 'Canonical Path', format: 'mono', hideable: false },
          { id: 'views', label: 'Pageviews', align: 'right', format: 'number' },
          { id: 'visitors', label: 'Unique Visitors', align: 'right', format: 'number' },
          { id: 'sessions', label: 'Sessions', align: 'right', format: 'number' },
          { id: 'sharePct', label: 'Traffic Share', align: 'right', format: 'percent' },
          { id: 'localesCount', label: 'Locales', align: 'right', format: 'number' },
        ],
        rows,
      }),
    ];
  },
});

export const customPages = [popularPagesNormalized];
```

> **Performance tip for high-traffic sites:** If `events` has tens of thousands of pageviews in the selected range, pre-aggregate in SQL with `GROUP BY path, visitor_id` or query `stats_daily_dimensions WHERE dim_type = 'page'` (when exact cross-locale visitor deduplication isn't required) so you don't scan unbounded raw rows into Worker memory.

- **Built-in Events tab:** Every event sent via `data-pe-event`, `createTracker().track()`, `window.pulseedge.track()`, or `trackServerEvent()` automatically appears in the **Events** tab without any custom page code.

---

## Recipe 4: Identify Logged-In Users (Zero Host-Page Code)

Mount a server-side `resolveUser` hook inside `modules/analytics/index.ts`. Because `/pulseedge-analytics` sits on the same domain, auth cookies are automatically included on pageview requests; `SiteTrackerDO` deduplicates profile writes via `traitsHash` and merges pre-login anonymous sessions:

```ts
export const pulseedge = createPulseEdge({
  basePath: '/pulseedge-analytics',
  resolveUser: async ({ request, env }) => {
    const user = await readHostSession(request, env);
    if (!user) return null;
    return {
      userId: String(user.id),
      name: user.name,
      email: user.email,
      traits: { plan: user.plan },
    };
  },
});
```

For SPAs without auth cookies (when `resolveUser` is not configured), explicitly enable `allowClientIdentify: true` in `createPulseEdge(...)` and call `analytics.identify(userId, traits)` (also deduplicated per session; `allowClientIdentify` defaults to `false` to prevent anonymous profile spoofing).

---

## Recipe 5: Updating or Removing PulseEdge

- **Update core:**
  ```bash
  npm update pulseedge-core
  npx pulseedge-core sync
  npx wrangler d1 migrations apply ANALYTICS_DB --remote
  ```
- **Remove from site:**
  1. Delete `modules/analytics/`
  2. Remove the `pulseedge.wrap(...)` / `pulseedge.matches(...)` / `pulseedge.cron(env, ctx)` wiring in your Worker entrypoint (and any manual `pe.js` `<script>` tag if used)
  3. Remove `ANALYTICS_DB`, `ANALYTICS_DO`, and `/pulseedge-analytics` `run_worker_first` entries from `wrangler.jsonc`
  4. Run `npm uninstall pulseedge-core`
