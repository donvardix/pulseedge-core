# pulseedge-core

Privacy-first, stack-agnostic web analytics core for **Cloudflare Workers + D1 + SQLite Durable Objects**.

- **Zero host framework lock-in:** Prebuilt dark-only Dashboard SPA served directly by your Worker under `/pulseedge-analytics` (no React or Tailwind dependencies required in the host site).
- **Isolated Cloudflare bindings:** Dedicated `ANALYTICS_DB` (D1) and `ANALYTICS_DO` (`SiteTrackerDO`) so analytics never collides with your application database.
- **Tiny tracker:** `< 2.5 KB` gzip `pe.js` with SPA navigation (`pushState`/`replaceState`/`popstate`), `Page Visibility` heartbeats, and automatic tracking for outbound links, messengers, downloads, and `mailto:`/`tel:` clicks — plus typed `createTracker<SiteEvents>()` and server-side `trackServerEvent()`.
- **Dual auth modes:**
  - `env-secret` *(default for embedded sites)*: `PULSEEDGE_ADMIN_USER`, `PULSEEDGE_ADMIN_PASSWORD`, `PULSEEDGE_JWT_SECRET` (skips `/setup`).
  - `db-setup`: Built-in `/setup` wizard and Cloudflare Access for standalone deployments.
- **Extensible:** Declarative custom sidebar pages (`defineCustomPage`, `statStrip`, `dataTable`, `areaChart`, `barChart`, `kpiGrid`, `dimensionList`) and `resolveUser` identity hooks.

---

## Copy-Paste Prompt for Your AI Coding Agent

Give this prompt to your AI coding agent (Antigravity, Claude Code, Cursor, Codex, etc.) inside any Cloudflare Workers project:

```text
Install `pulseedge-core` (`npm install pulseedge-core`) and configure it for this site by following `node_modules/pulseedge-core/README.md` and `node_modules/pulseedge-core/ai/AGENT_GUIDE.md`.

Specifically:
1. Inspect the project's `wrangler.jsonc` / `wrangler.toml`, Worker entrypoint, framework/Static Assets setup, and root HTML layout.
2. Run `npx pulseedge-core init` and configure `modules/analytics/index.ts` (`defaultSite`, `basePath`, `planMode`, optional `trackerAppend`).
3. Add `ANALYTICS_DB`, `ANALYTICS_DO`, `SiteTrackerDO` SQLite migration, daily cron (`0 3 * * *`), and `assets.run_worker_first` (if Static Assets are used — set `true` or include HTML paths for zero-HTML-edit `pulseedge.wrap()` injection, or `["/pulseedge-analytics", "/pulseedge-analytics/*"]` if Static Assets serve HTML directly) to the Wrangler config without overwriting existing bindings or migrations.
4. Wire `SiteTrackerDO` re-export, `pulseedge.wrap(request, env, ctx, handler)` (recommended zero-HTML-edit option via `HTMLRewriter`), and `runAnalyticsCron(env, ctx)` into the Worker entrypoint.
5. Create local `.dev.vars` auth secrets (do not commit), apply local D1 migrations (`npx wrangler d1 migrations apply ANALYTICS_DB --local`), and reference `modules/analytics/AGENTS.md` from the repo's root `AGENTS.md` (or `CLAUDE.md`). (Only add `<script defer src="/pulseedge-analytics/pe.js"></script>` manually if Static Assets serve HTML directly without `run_worker_first`.)
6. Run typecheck and verify `/pulseedge-analytics/api/health`, `/pulseedge-analytics/pe.js`, `/pulseedge-analytics/login`, and `<script defer src="/pulseedge-analytics/pe.js"></script>` injection on an HTML page.
```

If you only say *"Install `npm install pulseedge-core` and set up analytics for this site"*, follow the **AI Agent Installation Playbook** below.

---

## AI Agent Installation Playbook

> **Audience:** AI coding agents integrating `pulseedge-core` into an existing Cloudflare Workers site. Follow every step in order; do not invent binding names or skip `run_worker_first` / `SiteTrackerDO` export checks.

### Step 1: Inspect the Host Repository First

Before modifying files, check:
1. **Wrangler config** (`wrangler.jsonc`, `wrangler.json`, or `wrangler.toml`):
   - Note the `main` Worker entrypoint path.
   - Check existing `d1_databases`, `durable_objects`, `migrations` (note the highest existing migration `tag`, e.g. `v1`, `v2`), and `triggers.crons`.
   - Check if `assets` (Cloudflare Workers Static Assets) is configured.
2. **Framework & Worker entrypoint**:
   - **Plain Worker / Hono / Vite Cloudflare Plugin:** `main` points directly to e.g. `src/index.ts` or `src/worker.ts`.
   - **Full-stack frameworks (Astro, SvelteKit, React Router, TanStack Start, Nuxt, vinext/Next.js):** If `main` points to generated build output, configure the framework's custom Worker entrypoint so you can export `SiteTrackerDO`, intercept `pulseedge.matches(request)` before the framework handler, and export `scheduled`.
3. **Root HTML layout:** Locate where `<head>` is rendered (e.g. `index.html`, `src/layouts/Layout.astro`, `src/app.html`, `src/root.tsx`, `app/layout.tsx`, or HTML template function).
4. **Site domain & name:** Check `package.json`, Wrangler routes/custom domains, or `SITE_URL` / config constants to populate `defaultSite`.

### Step 2: Install and Scaffold

```bash
npm install pulseedge-core
npx pulseedge-core init
```

Optional CLI flags:
- `--dir modules/analytics` *(default)* — target directory for generated module files
- `--base-path /pulseedge-analytics` *(default)* — URL prefix for dashboard, collector, and `pe.js`
- `--force` — overwrite existing `index.ts`, `events.ts`, `custom-pages.ts`

`init` creates:
- `modules/analytics/index.ts` — `pulseedge` instance, `SiteTrackerDO` re-export, and `runAnalyticsCron`
- `modules/analytics/events.ts` — typed `SiteEvents` interface extending `EventMap`
- `modules/analytics/custom-pages.ts` — `customPages` array for custom dashboard pages
- `modules/analytics/drizzle/` — D1 SQL migrations and Drizzle meta
- `modules/analytics/AGENTS.md` — copied from `ai/AGENT_GUIDE.md` (rules + recipes for events, server tracking, custom pages, user identification)

> **Monorepos (e.g. `apps/web/wrangler.jsonc`):** Wrangler resolves `migrations_dir` relative to the `wrangler.jsonc` file's directory, not the monorepo root. Run `npx pulseedge-core init` from inside the Worker directory (`cd apps/web && npx pulseedge-core init`), or pass `--dir apps/web/modules/analytics` from the root and set `"migrations_dir": "modules/analytics/drizzle"` relative to `wrangler.jsonc`.

### Step 3: Update `wrangler.jsonc` (or `wrangler.toml`)

Merge the following into the host Wrangler config **without removing existing bindings, crons, or migrations**:

```jsonc
{
  "d1_databases": [
    // ...keep existing host D1 bindings (e.g. "DB")...
    {
      "binding": "ANALYTICS_DB",
      "database_name": "analytics-db",
      "migrations_dir": "modules/analytics/drizzle"
    }
  ],
  "durable_objects": {
    "bindings": [
      // ...keep existing DO bindings...
      {
        "name": "ANALYTICS_DO",
        "class_name": "SiteTrackerDO"
      }
    ]
  },
  "migrations": [
    // ...keep existing DO migrations; use the next tag (e.g. "v2") if "v1" already exists...
    {
      "tag": "v1",
      "new_sqlite_classes": ["SiteTrackerDO"]
    }
  ],
  "triggers": {
    "crons": ["0 3 * * *"]
  },
  "assets": {
    // REQUIRED if the host uses Workers Static Assets:
    // - Use `true` (or include HTML routes) when using `pulseedge.wrap()` for automatic <head> script injection on static HTML
    // - Or use ["/pulseedge-analytics", "/pulseedge-analytics/*"] if you manually include <script defer src="/pulseedge-analytics/pe.js"> in HTML
    "run_worker_first": ["/pulseedge-analytics", "/pulseedge-analytics/*"]
  }
}
```

Notes:
- **Never share `DB` with `ANALYTICS_DB`** unless you intentionally want analytics tables inside the host database. Keep `ANALYTICS_DB` isolated.
- If using `pulseedge.wrap(...)` for zero-HTML-edit injection and Workers Static Assets serve your HTML files, set `assets.run_worker_first` to `true` (or include the HTML paths in `run_worker_first`) so HTML responses pass through your Worker and `HTMLRewriter`. If your HTML is SSR-rendered by the Worker (e.g. React Router, Astro SSR, Hono), `["/pulseedge-analytics", "/pulseedge-analytics/*"]` is sufficient.
- If the host already has `assets.run_worker_first` set to `true`, leave it as `true` (all requests already hit the Worker first). If it is an array of paths, append `"/pulseedge-analytics"` and `"/pulseedge-analytics/*"`. If you changed `basePath`, use your custom prefix instead.
- If the host uses `database_id` for remote deployments, remind the user (or run if authorized) `npx wrangler d1 create analytics-db` and add `"database_id": "<id>"` before deploying to Cloudflare. Local development (`wrangler dev` / `--local`) works immediately without `database_id`.
- `pulseedge-core` uses Web Standard APIs only (`crypto.subtle`, `fetch`, `HTMLRewriter`, etc.) and does not require `nodejs_compat`.

### Step 4: Configure `modules/analytics/index.ts`

Update `defaultSite` to match the current site:

```ts
import {
  createPulseEdge,
  SiteTrackerDO,
  type PulseEdgeEnv,
} from 'pulseedge-core/worker';
import { customPages } from './custom-pages';

export { SiteTrackerDO };

export const pulseedge = createPulseEdge({
  basePath: '/pulseedge-analytics',
  planMode: 'free', // 'free' (60s flush, 7d raw retention) or 'paid' (15s flush, 90d raw retention)
  defaultSite: {
    name: 'My Site',
    domain: 'example.com',
    allowLocalhost: true,
  },
  customPages,
  // Optional: keep specific low-cardinality query params in SPA dedup & stored paths
  // keepQueryParams: ['promo'],
  // Optional: append host-specific DOM/cookie event bridge JS directly into /pe.js
  // trackerAppend: `...`,
});

export async function runAnalyticsCron(env: PulseEdgeEnv, ctx: ExecutionContext): Promise<void> {
  await pulseedge.cron(env, ctx);
}
```

`pulseedge.cron(env, ctx)` automatically uses the `planMode`, `rawRetentionDays`, and `bindings` configured in `createPulseEdge(...)`.

### Step 5: Wire the Host Worker Entrypoint

In the Worker `main` file referenced by Wrangler:

1. **Re-export `SiteTrackerDO`** at module top level (required by Cloudflare Durable Objects).
2. **Use `pulseedge.wrap(request, env, ctx, handler)`** (recommended, zero-HTML-edit) — it intercepts `pulseedge.matches(request)` routes before host middleware and automatically injects `<script defer src="/pulseedge-analytics/pe.js"></script>` before `</head>` on `2xx` `text/html` responses via `HTMLRewriter` (skipping `HEAD`, redirects, errors, JSON/binary responses, `basePath` routes, and pages that already include `pe.js`).
   - Alternatively, use `pulseedge.matches(request)` + `pulseedge.fetch(request, env, ctx)` (with optional `pulseedge.inject(response, request)`).
3. **Call `runAnalyticsCron(env, ctx)`** in `scheduled` (or create `scheduled` if the host doesn't have one). If the host already has its own cron schedule(s), branch on `controller.cron` so each schedule runs only its own handler.

#### Example A: Plain Cloudflare Worker (`src/index.ts`) — Zero-HTML-Edit `wrap()`

```ts
import { pulseedge, runAnalyticsCron, SiteTrackerDO } from '../modules/analytics';
import type { PulseEdgeEnv } from 'pulseedge-core/worker';

export { SiteTrackerDO };

interface HostEnv extends PulseEdgeEnv {
  // existing host bindings...
}

export default {
  async fetch(request: Request, env: HostEnv, ctx: ExecutionContext): Promise<Response> {
    return pulseedge.wrap(request, env, ctx, async () => {
      // ...existing host routing / framework handler...
      return new Response('<!doctype html><html><head></head><body>OK</body></html>', {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    });
  },

  async scheduled(controller: ScheduledController, env: HostEnv, ctx: ExecutionContext): Promise<void> {
    if (controller.cron === '0 3 * * *') {
      await runAnalyticsCron(env, ctx);
      return;
    }
    // ...existing host cron logic for other schedules (remove the `if` guard if `0 3 * * *` is the only cron)...
  },
};
```

#### Example B: Hono Host App (`src/index.ts`)

```ts
import { Hono } from 'hono';
import type { PulseEdgeEnv } from 'pulseedge-core/worker';
import { pulseedge, runAnalyticsCron, SiteTrackerDO } from '../modules/analytics';

export { SiteTrackerDO };

const app = new Hono<{ Bindings: PulseEdgeEnv }>();

app.all('/pulseedge-analytics', (c) => pulseedge.fetch(c.req.raw, c.env, c.executionCtx));
app.all('/pulseedge-analytics/*', (c) => pulseedge.fetch(c.req.raw, c.env, c.executionCtx));
app.use('*', async (c, next) => {
  await next();
  c.res = pulseedge.inject(c.res, c.req.raw);
});

// ...host routes...

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: PulseEdgeEnv, ctx: ExecutionContext) {
    if (controller.cron === '0 3 * * *') {
      await runAnalyticsCron(env, ctx);
      return;
    }
    // ...existing host cron logic for other schedules...
  },
};
```

*(Note: Ensure the host's TypeScript `Env` interface extends `PulseEdgeEnv` or includes `ANALYTICS_DB`, `ANALYTICS_DO`, `PULSEEDGE_ADMIN_USER`, `PULSEEDGE_ADMIN_PASSWORD`, `PULSEEDGE_JWT_SECRET`.)*

### Step 6: Configure Auth Secrets

For `env-secret` mode (recommended for embedded sites; skips `/setup`):

1. Ensure `.dev.vars` is listed in `.gitignore`.
2. Add or append to `.dev.vars` for local development (generate a strong random `PULSEEDGE_JWT_SECRET`, e.g. 32+ hex chars):

```ini
PULSEEDGE_ADMIN_USER=admin
PULSEEDGE_ADMIN_PASSWORD=change-me-strong-password
PULSEEDGE_JWT_SECRET=replace-with-64-char-random-hex-secret
```

3. For production, remind the user to set Cloudflare Secrets before deploying:

```bash
npx wrangler secret put PULSEEDGE_ADMIN_USER
npx wrangler secret put PULSEEDGE_ADMIN_PASSWORD
npx wrangler secret put PULSEEDGE_JWT_SECRET
```

*(If `PULSEEDGE_ADMIN_PASSWORD` is omitted, PulseEdge automatically falls back to `db-setup` mode with `/pulseedge-analytics/setup`.)*

### Step 7: Apply Local D1 Migrations

```bash
npx wrangler d1 migrations apply ANALYTICS_DB --local
```

For production deployment (once remote `ANALYTICS_DB` is created and `database_id` is in Wrangler config):

```bash
npx wrangler d1 migrations apply ANALYTICS_DB --remote
```

### Step 8: Client Tracker Script (Automatic via `wrap()` / `inject()`, or Manual Fallback)

If you wired `pulseedge.wrap(...)` (or `pulseedge.inject(response, request)`) in Step 5, `<script defer src="/pulseedge-analytics/pe.js"></script>` is automatically injected before `</head>` on `2xx` `text/html` responses — **no edits to your site's HTML layouts are needed**.

*(Note: If your site serves static HTML via Workers Static Assets without `run_worker_first` covering HTML routes, add `<script defer src="/pulseedge-analytics/pe.js"></script>` to your root HTML `<head>` manually instead.)*

Once loaded, `pe.js` automatically tracks pageviews, SPA navigation (`pushState`, `replaceState`, `popstate`), engagement heartbeats, and link clicks (`outbound_click`, `messenger_click`, `file_download`, `contact_click`). If you need site-specific DOM or cookie triggers, pass `trackerAppend` in `createPulseEdge(...)` so they ship inside the same cached `/pe.js` bundle without extra `<script>` tags.

### Step 9: Register `modules/analytics/AGENTS.md` in Root Agent Docs

If the host repository has a root `AGENTS.md` or `CLAUDE.md`, add a short reference so future AI sessions follow PulseEdge rules when adding events or custom analytics pages:

```markdown
## Analytics (`pulseedge-core`)
- Mounted at `/pulseedge-analytics` via `modules/analytics/index.ts` (`ANALYTICS_DB`, `ANALYTICS_DO`).
- Before adding custom events, server tracking, user identification, or custom dashboard pages, read `modules/analytics/AGENTS.md`.
```

### Step 10: Verify the Integration

Run these checks before reporting completion:
1. **Typecheck** the host project (e.g. `npx tsc --noEmit`).
2. **Start local dev server** (e.g. `npx wrangler dev` or the project's `dev` script) and verify:
   - `GET /pulseedge-analytics/api/health` returns `200` with `{"ok":true,"service":"pulseedge-core",...}`.
   - `GET /pulseedge-analytics/pe.js` returns `200` with `Content-Type: application/javascript`.
   - `GET /pulseedge-analytics/login` renders the dark dashboard login page (and accepts `.dev.vars` credentials).
   - Opening a host HTML page sends `POST /pulseedge-analytics/e` with HTTP `204` and records a pageview visible in the dashboard.

---

## Package Exports & CLI Reference

### Exports (`package.json`)
- `pulseedge-core` / `pulseedge-core/worker` — `createPulseEdge`, `SiteTrackerDO`, `handlePulseEdgeCron`, `trackServerEvent`, `createDb`, `schema`, and custom page builders (`defineCustomPage`, `statStrip`, `dataTable`, `areaChart`, `barChart`, `kpiCard`, `kpiGrid`, `dimensionList`, `calcDeltaPct`, `stripPathLocale`, `hasActiveFilters`, `buildSessionFilterClauses`)
- `pulseedge-core/tracker` — `createTracker<SiteEvents>()` typed browser tracker
- `pulseedge-core/shared` — shared TypeScript contracts (`EventMap`, `EventProps`, `AnalyticsFilters`, `CustomWidgetSpec`, etc.)
- `pulseedge-core/ai` — points to `ai/AGENT_GUIDE.md`

### CLI Commands
```bash
npx pulseedge-core init [--dir modules/analytics] [--base-path /pulseedge-analytics] [--force]
npx pulseedge-core sync [--dir modules/analytics]
```

Use `npx pulseedge-core sync` after `npm update pulseedge-core` to refresh `modules/analytics/drizzle/` migrations and `modules/analytics/AGENTS.md`, then run `npx wrangler d1 migrations apply ANALYTICS_DB --local` (and `--remote` for production).

---

## Further Customization

See `modules/analytics/AGENTS.md` (or `node_modules/pulseedge-core/ai/AGENT_GUIDE.md`) for full recipes on:
- **Typed client events** (`modules/analytics/events.ts`, `createTracker<SiteEvents>()`, `data-pe-*` attributes)
- **Server-side events** (`trackServerEvent(env, ...)` for forms, checkouts, and webhooks)
- **Custom sidebar pages** (`defineCustomPage`, `statStrip`, `dataTable`, `areaChart`, `barChart`, `kpiGrid`, `dimensionList`)
- **Logged-in user identification** (`resolveUser` hook in `createPulseEdge`)
- **Updating or uninstalling** `pulseedge-core` cleanly
