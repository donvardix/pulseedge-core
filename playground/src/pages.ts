export type PageRoute = '/' | '/features' | '/pricing' | '/docs' | '/contact';

interface PageMeta {
  title: string;
  description: string;
  route: PageRoute;
}

const PAGE_META: Record<PageRoute, PageMeta> = {
  '/': {
    route: '/',
    title: 'Home — PulseEdge Host Simulator',
    description: 'Overview, client & server event triggers, SPA navigation, and visitor identification.',
  },
  '/features': {
    route: '/features',
    title: 'Features — PulseEdge Host Simulator',
    description: 'Interactive feature tabs, auto-tracked outbound/messenger/contact links, and file downloads.',
  },
  '/pricing': {
    route: '/pricing',
    title: 'Pricing — PulseEdge Host Simulator',
    description: 'Billing cycle switch, plan cards, and server-side checkout simulation.',
  },
  '/docs': {
    route: '/docs',
    title: 'Docs & Sandbox — PulseEdge Host Simulator',
    description: 'Custom event builder, identify tester, SPA pushState routes, and server event API.',
  },
  '/contact': {
    route: '/contact',
    title: 'Contact — PulseEdge Host Simulator',
    description: 'Accessible contact form with client validation and server-side event tracking.',
  },
};

function navCurrent(current: PageRoute, target: PageRoute): string {
  return current === target ? ' aria-current="page"' : '';
}

const STYLES = `
  :root {
    --bg: #0b0d10;
    --surface: #111318;
    --surface-2: #171a21;
    --border: #232834;
    --border-strong: #323949;
    --text: #e6edf3;
    --muted: #94a3b8;
    --primary: #10b981;
    --primary-hover: #34d399;
    --primary-ink: #04120c;
    --teal: #14b8a6;
    --amber: #f59e0b;
    --danger: #ef4444;
    --radius: 10px;
  }

  *, *::before, *::after { box-sizing: border-box; }

  html { color-scheme: dark; }

  body {
    margin: 0;
    font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.55;
    min-block-size: 100dvh;
    display: flex;
    flex-direction: column;
  }

  :focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }

  a { color: var(--primary); text-decoration-thickness: 1px; text-underline-offset: 3px; }
  a:hover { color: var(--primary-hover); }

  code, pre, .mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-variant-numeric: tabular-nums;
  }

  .container {
    inline-size: 100%;
    max-inline-size: 1080px;
    margin-inline: auto;
    padding-inline: 1.25rem;
  }

  /* Header & Responsive Navigation (Modern Web Guidance navbar pattern) */
  .site-header {
    position: sticky;
    inset-block-start: 0;
    z-index: 40;
    background: var(--surface);
    border-block-end: 1px solid var(--border);
  }

  .site-header.is-measuring * { transition: none !important; }

  .header-inner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    min-block-size: 4rem;
    max-inline-size: 1080px;
    margin-inline: auto;
    padding-inline: 1.25rem;
  }

  .header-inner > * {
    flex-shrink: 0;
    white-space: nowrap;
  }

  .site-logo {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    color: var(--text);
    font-weight: 700;
    font-size: 1rem;
    text-decoration: none;
    letter-spacing: -0.01em;
  }

  .logo-mark {
    inline-size: 26px;
    block-size: 26px;
    border-radius: 7px;
    background: var(--primary);
    color: var(--primary-ink);
    display: grid;
    place-items: center;
    font-weight: 800;
    font-size: 0.85rem;
  }

  .site-nav {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .menu-button {
    anchor-name: --menu-button;
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    min-block-size: 40px;
    padding: 0.45rem 0.85rem;
    border-radius: 8px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    font-size: 0.9rem;
    font-weight: 600;
    cursor: pointer;
  }
  .menu-button:hover { border-color: var(--primary); }

  .site-menu {
    list-style: none;
    margin: 0;
    padding: 0.6rem;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
    position: fixed;
    inset: auto;
    inset-block-start: 4.5rem;
    inset-block-start: anchor(--menu-button bottom);
    inset-inline-end: 1.25rem;
    inline-size: min(84dvw, 21rem);
    max-inline-size: calc(100dvw - 2.5rem);
    block-size: fit-content;
    max-block-size: calc(100dvh - 6rem);
    margin-block-start: 0.5rem;
    overflow: auto;
  }

  @supports not selector(:popover-open) {
    [popover]:not(.\:popover-open) { display: none; }
  }

  .site-menu:is(:popover-open, .\:popover-open) {
    display: grid;
    gap: 0.25rem;
  }

  .site-menu a,
  .dropdown-trigger {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
    inline-size: 100%;
    padding: 0.55rem 0.8rem;
    border-radius: 8px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: 0.92rem;
    font-weight: 500;
    text-decoration: none;
    cursor: pointer;
    text-align: start;
  }

  .site-menu a:hover,
  .dropdown-trigger:hover {
    color: var(--text);
    background: var(--surface-2);
  }

  .site-menu a[aria-current="page"],
  .dropdown-trigger[data-active="true"] {
    color: var(--text);
    background: var(--surface-2);
    border-color: var(--primary);
    font-weight: 600;
  }

  .dropdown-list {
    list-style: none;
    margin: 0.2rem 0 0.25rem 0.75rem;
    padding: 0.25rem 0 0.25rem 0.65rem;
    border-inline-start: 1px solid var(--border-strong);
    display: grid;
    gap: 0.2rem;
  }
  .dropdown-list[hidden] { display: none; }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .analytics-link {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-block-size: 38px;
    padding: 0.4rem 0.8rem;
    border-radius: 8px;
    border: 1px solid var(--primary);
    background: rgba(16, 185, 129, 0.12);
    color: var(--primary-hover);
    font-size: 0.88rem;
    font-weight: 600;
    text-decoration: none;
  }
  .analytics-link:hover {
    background: var(--primary);
    color: var(--primary-ink);
  }

  .site-header.is-wide {
    .menu-button { display: none; }

    .site-menu {
      position: static;
      display: flex;
      align-items: center;
      gap: 0.25rem;
      inline-size: auto;
      max-inline-size: none;
      block-size: auto;
      max-block-size: none;
      overflow: visible;
      margin: 0;
      padding: 0;
      border: 0;
      background: transparent;
      box-shadow: none;
    }

    .site-menu::backdrop { display: none; }

    .site-menu a,
    .dropdown-trigger {
      inline-size: auto;
      padding: 0.45rem 0.75rem;
    }

    .site-menu a[aria-current="page"],
    .dropdown-trigger[data-active="true"] {
      border-color: var(--primary);
      box-shadow: inset 0 -2px 0 var(--primary);
    }

    .dropdown-list[popover] {
      position: absolute;
      position-area: block-end span-inline-end;
      position-try-fallbacks: flip-block, flip-inline;
      inset: auto;
      height: auto;
      inline-size: max-content;
      min-inline-size: 13.5rem;
      margin: 0.5rem 0 0 0;
      padding: 0.45rem;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
      background: var(--surface);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
      overflow: visible;
    }

    .dropdown-list::before {
      content: "";
      position: absolute;
      inset-inline: 0;
      inset-block-end: 100%;
      block-size: 0.5rem;
    }

    .dropdown-list:not(:is(:popover-open, .\:popover-open)) { display: none; }
    .dropdown-list:is(:popover-open, .\:popover-open) { display: grid; gap: 0.2rem; }
  }

  @supports not (position-area: block-end) {
    .site-header.is-wide .dropdown-list[popover] {
      position: fixed;
      margin: 0;
    }
  }

  @media (forced-colors: active) {
    .site-menu a[aria-current="page"] {
      outline: 2px solid Highlight;
    }
  }

  /* Main layout */
  main { flex: 1; padding-block: 2rem 2.5rem; }

  .page-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
    margin-block-end: 1.75rem;
    padding-block-end: 1.25rem;
    border-block-end: 1px solid var(--border);
  }

  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    font-size: 0.78rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--teal);
    margin-block-end: 0.4rem;
  }

  h1 {
    margin: 0;
    font-size: clamp(1.5rem, 2.8vw, 2.15rem);
    line-height: 1.2;
    letter-spacing: -0.02em;
  }

  h2 {
    margin: 0 0 0.5rem;
    font-size: 1.15rem;
    letter-spacing: -0.01em;
  }

  h3 {
    margin: 0 0 0.4rem;
    font-size: 1rem;
  }

  .lead {
    margin: 0.45rem 0 0;
    color: var(--muted);
    max-inline-size: 62ch;
  }

  .grid {
    display: grid;
    gap: 1rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 290px), 1fr));
  }

  .grid-2 {
    display: grid;
    gap: 1rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
  }

  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 1.25rem;
  }

  .card-muted {
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 1rem;
  }

  .card p.desc {
    margin: 0 0 1rem;
    color: var(--muted);
    font-size: 0.92rem;
  }

  .btn-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    align-items: center;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
    min-block-size: 40px;
    padding: 0.5rem 0.95rem;
    border-radius: 8px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    font-size: 0.9rem;
    font-weight: 600;
    cursor: pointer;
    text-decoration: none;
  }
  .btn:hover { border-color: var(--muted); background: #1e232d; color: var(--text); }
  .btn:disabled { opacity: 0.55; cursor: not-allowed; }

  .btn-primary {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--primary-ink);
  }
  .btn-primary:hover { background: var(--primary-hover); border-color: var(--primary-hover); color: var(--primary-ink); }

  .btn-teal {
    background: rgba(20, 184, 166, 0.14);
    border-color: var(--teal);
    color: #5eead4;
  }
  .btn-teal:hover { background: rgba(20, 184, 166, 0.25); color: #99f6e4; }

  .btn-amber {
    background: rgba(245, 158, 11, 0.12);
    border-color: var(--amber);
    color: #fcd34d;
  }
  .btn-amber:hover { background: rgba(245, 158, 11, 0.22); }

  .btn-sm {
    min-block-size: 34px;
    padding: 0.35rem 0.7rem;
    font-size: 0.82rem;
  }

  .btn[aria-pressed="true"] {
    border-color: var(--primary);
    background: rgba(16, 185, 129, 0.16);
    color: var(--primary-hover);
  }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--muted);
    font-size: 0.78rem;
    font-weight: 600;
  }
  .pill-green { border-color: rgba(16, 185, 129, 0.45); color: var(--primary-hover); }

  /* Tabs / Segmented Controls */
  .tablist {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    padding: 0.25rem;
    border-radius: 10px;
    border: 1px solid var(--border);
    background: var(--surface-2);
    margin-block-end: 1rem;
  }
  .tab-btn {
    min-block-size: 36px;
    padding: 0.4rem 0.85rem;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: 0.88rem;
    font-weight: 600;
    cursor: pointer;
  }
  .tab-btn[aria-selected="true"],
  .tab-btn.is-active {
    background: var(--primary);
    color: var(--primary-ink);
  }

  /* Pricing */
  .price {
    font-size: 2rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    margin: 0.5rem 0 0.25rem;
  }
  .price small { font-size: 0.88rem; font-weight: 500; color: var(--muted); }
  .feature-list {
    list-style: none;
    padding: 0;
    margin: 1rem 0 1.25rem;
    display: grid;
    gap: 0.45rem;
    color: var(--muted);
    font-size: 0.9rem;
  }
  .feature-list li::before {
    content: "✓ ";
    color: var(--primary);
    font-weight: 700;
  }
  .card-featured {
    border-color: var(--primary);
    box-shadow: 0 0 0 1px rgba(16, 185, 129, 0.25);
  }

  /* Forms (Modern Web Guidance forms pattern) */
  .form-group {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.35rem;
    margin-block-end: 1.1rem;
  }

  label {
    font-size: 0.9rem;
    font-weight: 600;
    color: var(--text);
  }

  .hint {
    font-size: 0.8rem;
    color: var(--muted);
  }

  .error-text {
    font-size: 0.82rem;
    color: #fca5a5;
    min-block-size: 1.1em;
  }

  input[type="text"],
  input[type="email"],
  input[type="number"],
  select,
  textarea {
    font: inherit;
    font-size: max(1rem, 1em);
    color: var(--text);
    background: var(--surface-2);
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    padding: 0.65rem 0.8rem;
    min-block-size: 44px;
    inline-size: 100%;
  }

  textarea { min-block-size: 110px; resize: vertical; }

  input:user-invalid,
  textarea:user-invalid,
  [aria-invalid="true"] {
    border-color: var(--danger);
  }

  fieldset {
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    padding: 0.85rem 1rem;
    margin: 0 0 1.1rem;
  }
  legend {
    padding-inline: 0.4rem;
    font-size: 0.88rem;
    font-weight: 600;
    color: var(--text);
  }

  .radio-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 0.5rem;
    margin-block-start: 0.35rem;
  }

  .choice-label {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-2);
    font-weight: 500;
    font-size: 0.9rem;
    cursor: pointer;
    accent-color: var(--primary);
  }

  .form-status {
    margin-block-start: 0.85rem;
    padding: 0.75rem 0.9rem;
    border-radius: 8px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    font-size: 0.9rem;
  }
  .form-status[hidden] { display: none; }
  .form-status.is-ok { border-color: var(--primary); color: #a7f3d0; }
  .form-status.is-err { border-color: var(--danger); color: #fecaca; }

  /* Link test bench */
  .link-grid {
    display: grid;
    gap: 0.65rem;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  }

  .test-link {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.75rem 0.9rem;
    border-radius: 8px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    text-decoration: none;
    font-size: 0.9rem;
    font-weight: 500;
  }
  .test-link:hover { border-color: var(--primary); color: var(--primary-hover); }

  /* Live Telemetry Console */
  .console-wrap {
    margin-block-start: 2rem;
    border-block-start: 1px solid var(--border);
    padding-block: 1.5rem 2rem;
    background: #080a0d;
  }

  .console-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-block-end: 0.75rem;
  }

  .console-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.85rem;
    color: var(--muted);
  }

  pre#status-log {
    margin: 0;
    padding: 1rem;
    border-radius: var(--radius);
    border: 1px solid var(--border);
    background: #040608;
    color: #cbd5e1;
    font-size: 0.82rem;
    line-height: 1.5;
    max-block-size: 240px;
    overflow: auto;
  }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { transition: none !important; animation: none !important; }
  }
`;

const PAGE_BODIES: Record<PageRoute, string> = {
  '/': `
    <section class="page-head">
      <div>
        <div class="eyebrow">Host Site Simulator • Zero React / Tailwind Deps</div>
        <h1>PulseEdge Core Playground</h1>
        <p class="lead">
          Independent multi-page host site mounting <code>pulseedge-core</code> at
          <a href="/pulseedge-analytics">/pulseedge-analytics</a>. Trigger client clicks, server events,
          visitor profiles, and SPA transitions.
        </p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-pe-event="cta_clicked" data-pe-location="hero_primary" data-pe-label="Start Demo">
          Track Hero CTA
        </button>
        <button type="button" class="btn btn-teal" id="btn-quick-checkout">
          Server Checkout ($49)
        </button>
        <a class="btn" href="/pricing">View Pricing</a>
      </div>
    </section>

    <div class="grid">
      <article class="card">
        <h2>Declarative Client Events</h2>
        <p class="desc">Buttons using <code>data-pe-event</code> and custom <code>data-pe-*</code> attributes captured automatically by <code>pe.js</code>.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" data-pe-event="cta_clicked" data-pe-location="card_signup" data-pe-label="Get Started">
            Signup CTA
          </button>
          <button type="button" class="btn" data-pe-event="cta_clicked" data-pe-location="card_video" data-pe-label="Watch Tour">
            Watch Tour
          </button>
          <button type="button" class="btn btn-amber" data-pe-event="feature_explored" data-pe-feature="realtime" data-pe-tab="home">
            Explore Realtime
          </button>
        </div>
      </article>

      <article class="card">
        <h2>SPA Navigation (pushState)</h2>
        <p class="desc">Simulate client-side route transitions without reloading the document. <code>pe.js</code> hooks <code>history.pushState</code>.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-sm" data-spa-path="/landing/spring-sale?utm_source=demo&utm_medium=cta&utm_campaign=spring">
            SPA: /landing/spring-sale (UTM)
          </button>
          <button type="button" class="btn btn-sm" data-spa-path="/blog/edge-analytics">
            SPA: /blog/edge-analytics
          </button>
          <button type="button" class="btn btn-sm" data-spa-path="/pricing">
            SPA: /pricing
          </button>
          <button type="button" class="btn btn-sm" data-spa-path="/">
            Reset to /
          </button>
        </div>
      </article>

      <article class="card">
        <h2>Visitor Identification</h2>
        <p class="desc">Test <code>window.pulseedge.identify(userId, traits)</code> to attach profile traits to the active visitor.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-sm btn-teal" id="btn-id-alice">
            Identify: Alice (Pro)
          </button>
          <button type="button" class="btn btn-sm" id="btn-id-bob">
            Identify: Bob (Starter)
          </button>
          <button type="button" class="btn btn-sm" id="btn-id-random">
            Identify: Random User
          </button>
        </div>
      </article>
    </div>

    <section class="card" style="margin-block-start: 1rem;">
      <h2>Quick Newsletter Opt-In (Server Event)</h2>
      <p class="desc">Submits to <code>POST /api/newsletter</code> and records <code>newsletter_subscribed</code> via <code>trackServerEvent()</code>.</p>
      <form id="newsletter-form" action="/api/newsletter" method="POST" class="btn-row" style="align-items: flex-start;">
        <div style="flex: 1 1 240px;">
          <label for="nl-email" class="hint" style="display:block; margin-block-end:0.25rem;">Work email</label>
          <input id="nl-email" name="email" type="email" autocomplete="email" placeholder="alex@company.com" required />
        </div>
        <div style="padding-block-start: 1.45rem;">
          <button type="submit" class="btn btn-primary">Subscribe</button>
        </div>
      </form>
      <div id="newsletter-status" class="form-status" role="status" aria-live="polite" hidden></div>
    </section>
  `,

  '/features': `
    <section class="page-head">
      <div>
        <div class="eyebrow">Capabilities & Auto-Tracking</div>
        <h1>Features & Link Bench</h1>
        <p class="lead">
          Switch interactive feature tabs, toggle telemetry states, and test automatic tracking for
          outbound links, downloads, messengers, and contact URIs.
        </p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn" id="btn-toggle-beta" aria-pressed="false">
          Beta Flags: Off
        </button>
        <button type="button" class="btn btn-primary" data-pe-event="cta_clicked" data-pe-location="features_top">
          Request Demo
        </button>
      </div>
    </section>

    <section class="card" style="margin-block-end: 1rem;">
      <div class="tablist" role="tablist" aria-label="Feature categories">
        <button type="button" class="tab-btn is-active" role="tab" aria-selected="true" data-feature-tab="all">All</button>
        <button type="button" class="tab-btn" role="tab" aria-selected="false" data-feature-tab="edge">Edge Pipeline</button>
        <button type="button" class="tab-btn" role="tab" aria-selected="false" data-feature-tab="privacy">Privacy & Bots</button>
        <button type="button" class="tab-btn" role="tab" aria-selected="false" data-feature-tab="dx">Developer DX</button>
      </div>

      <div class="grid" id="feature-cards">
        <article class="card-muted" data-category="edge">
          <span class="pill pill-green">Edge Pipeline</span>
          <h3 style="margin-block-start:0.5rem;">Durable Object Buffering</h3>
          <p class="desc">In-memory session aggregation with periodic D1 flushes to minimize write rows.</p>
          <button type="button" class="btn btn-sm" data-pe-event="feature_explored" data-pe-feature="do_buffering" data-pe-tab="edge">
            Inspect Metric
          </button>
        </article>

        <article class="card-muted" data-category="privacy">
          <span class="pill">Privacy & Bots</span>
          <h3 style="margin-block-start:0.5rem;">Cookieless Daily Salt</h3>
          <p class="desc">Rotates visitor hashing salts daily at 03:00 UTC via Worker Cron without invasive cookies.</p>
          <button type="button" class="btn btn-sm" data-pe-event="feature_explored" data-pe-feature="daily_salt" data-pe-tab="privacy">
            Test Hash Event
          </button>
        </article>

        <article class="card-muted" data-category="dx">
          <span class="pill pill-green">Developer DX</span>
          <h3 style="margin-block-start:0.5rem;">Typed EventMap & Custom Stats</h3>
          <p class="desc">Type-safe client & server events plus SQL custom widgets rendered inside the dashboard.</p>
          <button type="button" class="btn btn-sm" data-pe-event="feature_explored" data-pe-feature="typed_events" data-pe-tab="dx">
            Fire Typed Event
          </button>
        </article>
      </div>
    </section>

    <section class="card">
      <h2>Auto-Tracked Links Test Bench</h2>
      <p class="desc">Clicking these standard <code>&lt;a&gt;</code> elements automatically triggers <code>file_download</code>, <code>outbound_click</code>, <code>contact_click</code>, or <code>messenger_click</code> in <code>pe.js</code>.</p>
      <div class="link-grid">
        <a class="test-link" href="/assets/sample-report.pdf" download="pulseedge-sample-report.pdf">
          <span>Download Sample PDF</span>
          <span class="pill">download</span>
        </a>
        <a class="test-link" href="/assets/telemetry-export.csv" download="telemetry-export.csv">
          <span>Download CSV Export</span>
          <span class="pill">download</span>
        </a>
        <a class="test-link" href="https://developers.cloudflare.com/workers/" target="_blank" rel="noopener noreferrer">
          <span>Cloudflare Workers Docs ↗</span>
          <span class="pill">outbound</span>
        </a>
        <a class="test-link" href="https://github.com/" target="_blank" rel="noopener noreferrer">
          <span>GitHub Repository ↗</span>
          <span class="pill">outbound</span>
        </a>
        <a class="test-link" href="mailto:hello@example.com?subject=PulseEdge%20Demo">
          <span>mailto:hello@example.com</span>
          <span class="pill">contact</span>
        </a>
        <a class="test-link" href="tel:+15550109988">
          <span>tel:+1-555-010-9988</span>
          <span class="pill">contact</span>
        </a>
        <a class="test-link" href="https://t.me/pulseedge_demo" target="_blank" rel="noopener noreferrer">
          <span>Telegram Channel ↗</span>
          <span class="pill">messenger</span>
        </a>
        <a class="test-link" href="https://wa.me/15550109988" target="_blank" rel="noopener noreferrer">
          <span>WhatsApp Chat ↗</span>
          <span class="pill">messenger</span>
        </a>
      </div>
    </section>
  `,

  '/pricing': `
    <section class="page-head">
      <div>
        <div class="eyebrow">Checkout & Conversion Funnel</div>
        <h1>Plans & Server Checkout</h1>
        <p class="lead">
          Toggle billing intervals, compare tiers, and trigger real server-side
          <code>checkout_completed</code> events with plan & amount payloads.
        </p>
      </div>
      <div class="tablist" role="group" aria-label="Billing interval">
        <button type="button" class="tab-btn is-active" id="bill-monthly" aria-pressed="true">Monthly</button>
        <button type="button" class="tab-btn" id="bill-annual" aria-pressed="false">Annual (Save 20%)</button>
      </div>
    </section>

    <div class="grid">
      <article class="card">
        <span class="pill">Starter</span>
        <div class="price" data-monthly="$19" data-annual="$15">$19 <small>/mo</small></div>
        <p class="desc">For personal projects and lightweight landing pages.</p>
        <ul class="feature-list">
          <li>Up to 50k monthly events</li>
          <li>7-day raw event retention</li>
          <li>Standard pageviews & events</li>
        </ul>
        <div class="btn-row">
          <button type="button" class="btn" data-pe-event="cta_clicked" data-pe-location="pricing_starter">
            Select Starter
          </button>
          <button type="button" class="btn btn-teal js-checkout-btn" data-plan="starter" data-monthly="19" data-annual="15">
            Checkout ($19)
          </button>
        </div>
      </article>

      <article class="card card-featured">
        <span class="pill pill-green">Most Popular • Pro</span>
        <div class="price" data-monthly="$49" data-annual="$39">$49 <small>/mo</small></div>
        <p class="desc">Ideal for SaaS apps needing server events and custom SQL widgets.</p>
        <ul class="feature-list">
          <li>Up to 500k monthly events</li>
          <li>90-day raw event retention</li>
          <li>Server-side conversion tracking</li>
        </ul>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" data-pe-event="cta_clicked" data-pe-location="pricing_pro">
            Select Pro
          </button>
          <button type="button" class="btn btn-teal js-checkout-btn" data-plan="pro" data-monthly="49" data-annual="39">
            Checkout ($49)
          </button>
        </div>
      </article>

      <article class="card">
        <span class="pill">Enterprise</span>
        <div class="price" data-monthly="$149" data-annual="$119">$149 <small>/mo</small></div>
        <p class="desc">High-throughput edge analytics with dedicated Durable Object shards.</p>
        <ul class="feature-list">
          <li>Unlimited custom event keys</li>
          <li>365-day aggregate rollups</li>
          <li>Priority Cloudflare Workers SLA</li>
        </ul>
        <div class="btn-row">
          <button type="button" class="btn" data-pe-event="cta_clicked" data-pe-location="pricing_enterprise">
            Select Enterprise
          </button>
          <button type="button" class="btn btn-teal js-checkout-btn" data-plan="enterprise" data-monthly="149" data-annual="119">
            Checkout ($149)
          </button>
        </div>
      </article>
    </div>
  `,

  '/docs': `
    <section class="page-head">
      <div>
        <div class="eyebrow">Interactive Telemetry Sandbox</div>
        <h1>Docs & Event Playground</h1>
        <p class="lead">
          Construct arbitrary client events, identify visitors with traits, or dispatch custom server events
          to <code>ANALYTICS_DO</code>.
        </p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-amber" id="btn-burst-events">
          Fire 5 Mixed Events
        </button>
        <button type="button" class="btn" id="btn-replace-state">
          Test replaceState
        </button>
      </div>
    </section>

    <div class="grid-2">
      <section class="card">
        <h2>1. Client Event Builder (<code>window.pulseedge.track</code>)</h2>
        <form id="custom-event-form" aria-labelledby="custom-ev-heading">
          <div class="form-group">
            <label for="ev-name">Event name</label>
            <input id="ev-name" name="name" type="text" value="cta_clicked" required maxlength="64" />
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label for="ev-key">Property key</label>
              <input id="ev-key" name="key" type="text" value="location" maxlength="32" />
            </div>
            <div class="form-group">
              <label for="ev-val">Property value</label>
              <input id="ev-val" name="value" type="text" value="docs_sandbox" maxlength="64" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary">Send Client Event</button>
        </form>
      </section>

      <section class="card">
        <h2>2. Server Event Builder (<code>POST /api/server-event</code>)</h2>
        <form id="server-event-form">
          <div class="form-group">
            <label for="srv-plan">Plan name</label>
            <select id="srv-plan" name="plan">
              <option value="starter">starter</option>
              <option value="pro" selected>pro</option>
              <option value="enterprise">enterprise</option>
            </select>
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label for="srv-amount">Amount (USD)</label>
              <input id="srv-amount" name="amount" type="number" min="1" max="9999" value="49" required />
            </div>
            <div class="form-group">
              <label for="srv-path">Path</label>
              <input id="srv-path" name="path" type="text" value="/api/checkout" required />
            </div>
          </div>
          <button type="submit" class="btn btn-teal">Dispatch Server Event</button>
        </form>
      </section>
    </div>

    <section class="card" style="margin-block-start: 1rem;">
      <h2>3. Custom Visitor Identify (<code>window.pulseedge.identify</code>)</h2>
      <form id="identify-form" class="grid">
        <div class="form-group">
          <label for="id-uid">User ID</label>
          <input id="id-uid" name="userId" type="text" value="usr_demo_42" required />
        </div>
        <div class="form-group">
          <label for="id-name">Display Name</label>
          <input id="id-name" name="name" type="text" value="Alex Rivera" />
        </div>
        <div class="form-group">
          <label for="id-plan">Plan Trait</label>
          <input id="id-plan" name="plan" type="text" value="pro" />
        </div>
        <div class="form-group" style="justify-content: flex-end;">
          <button type="submit" class="btn btn-primary">Identify Visitor</button>
        </div>
      </form>
    </section>
  `,

  '/contact': `
    <section class="page-head">
      <div>
        <div class="eyebrow">Accessible Form & Server Event</div>
        <h1>Contact Us</h1>
        <p class="lead">
          Accessible form following semantic HTML validation rules. Submitting sends a real
          <code>POST /api/contact</code> request and records <code>contact_submitted</code>.
        </p>
      </div>
    </section>

    <section class="card" style="max-inline-size: 680px;">
      <form id="contact-form" action="/api/contact" method="POST" novalidate>
        <div class="form-group">
          <label for="c-name">Full name <span aria-hidden="true">*</span></label>
          <input id="c-name" name="name" type="text" autocomplete="name" required minlength="2" aria-describedby="c-name-err" />
          <span id="c-name-err" class="error-text" aria-live="polite"></span>
        </div>

        <div class="form-group">
          <label for="c-email">Email address <span aria-hidden="true">*</span></label>
          <input id="c-email" name="email" type="email" autocomplete="email" autocorrect="off" autocapitalize="none" spellcheck="false" required aria-describedby="c-email-err" />
          <span id="c-email-err" class="error-text" aria-live="polite"></span>
        </div>

        <fieldset>
          <legend>Topic</legend>
          <div class="radio-grid">
            <label class="choice-label"><input type="radio" name="topic" value="sales" checked /> Sales</label>
            <label class="choice-label"><input type="radio" name="topic" value="support" /> Support</label>
            <label class="choice-label"><input type="radio" name="topic" value="partnership" /> Partnership</label>
            <label class="choice-label"><input type="radio" name="topic" value="feedback" /> Feedback</label>
          </div>
        </fieldset>

        <div class="form-group">
          <label for="c-msg">Message <span aria-hidden="true">*</span></label>
          <textarea id="c-msg" name="message" required minlength="10" aria-describedby="c-msg-help c-msg-err"></textarea>
          <span id="c-msg-help" class="hint">At least 10 characters.</span>
          <span id="c-msg-err" class="error-text" aria-live="polite"></span>
        </div>

        <div class="form-group">
          <label class="choice-label" style="inline-size: fit-content;">
            <input type="checkbox" id="c-consent" name="consent" required />
            I agree to send this test payload to the local Worker
          </label>
        </div>

        <div class="btn-row">
          <button type="submit" class="btn btn-primary" id="c-submit">Send Message</button>
          <button type="reset" class="btn" id="c-reset">Reset Form</button>
        </div>

        <div id="contact-status" class="form-status" role="status" aria-live="polite" hidden></div>
      </form>
    </section>
  `,
};

const CLIENT_SCRIPT = `
  (() => {
    if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
      import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js').catch(() => undefined);
    }

    const header = document.querySelector('.site-header');
    const inner = document.querySelector('.header-inner');
    const menu = document.getElementById('site-menu');
    const dropdown = document.querySelector('.nav-dropdown');
    const submenu = document.getElementById('resources-menu');
    const trigger = document.querySelector('.dropdown-trigger');

    let isWide = false;
    let lastCollapsedWidth = 0;
    let hoverPreview = false;

    function syncNavbar(force) {
      if (!header || !inner || !menu || !submenu || !trigger) return;
      const width = header.getBoundingClientRect().width;
      if (!force && !isWide && width <= lastCollapsedWidth) return;

      const wasMenuOpen = !isWide && menu.matches(':popover-open');
      header.classList.add('is-measuring');
      header.classList.add('is-wide');
      menu.removeAttribute('popover');
      submenu.setAttribute('popover', 'auto');
      submenu.hidden = false;

      const fits = inner.scrollWidth <= inner.clientWidth;
      isWide = fits;
      header.classList.toggle('is-wide', fits);

      if (fits) {
        menu.removeAttribute('popover');
        submenu.setAttribute('popover', 'auto');
        submenu.hidden = false;
        trigger.setAttribute('aria-expanded', submenu.matches(':popover-open') ? 'true' : 'false');
      } else {
        lastCollapsedWidth = width;
        menu.setAttribute('popover', 'auto');
        submenu.removeAttribute('popover');
        submenu.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        if (wasMenuOpen && typeof menu.showPopover === 'function') {
          try { menu.showPopover(); } catch {}
        }
      }

      requestAnimationFrame(() => header.classList.remove('is-measuring'));
    }

    if (header && menu && submenu && trigger) {
      const ro = new ResizeObserver(() => syncNavbar(false));
      ro.observe(header);
      ro.observe(menu);
      syncNavbar(true);

      trigger.addEventListener('click', (e) => {
        if (isWide) {
          if (hoverPreview && submenu.matches(':popover-open')) {
            hoverPreview = false;
            e.preventDefault();
          }
          return;
        }
        const open = submenu.hidden;
        submenu.hidden = !open;
        trigger.setAttribute('aria-expanded', String(open));
      });

      submenu.addEventListener('toggle', (e) => {
        if (!isWide) return;
        const open = e.newState === 'open';
        trigger.setAttribute('aria-expanded', String(open));
        if (!open) hoverPreview = false;

        if (open && !CSS.supports('position-area', 'block-end')) {
          const tRect = trigger.getBoundingClientRect();
          const sRect = submenu.getBoundingClientRect();
          let top = tRect.bottom + 8;
          if (top + sRect.height > window.innerHeight) {
            top = Math.max(8, tRect.top - sRect.height - 8);
          }
          const left = Math.min(Math.max(8, tRect.left), Math.max(8, window.innerWidth - sRect.width - 8));
          submenu.style.top = top + 'px';
          submenu.style.left = left + 'px';
        }
      });

      if (dropdown) {
        dropdown.addEventListener('pointerenter', (e) => {
          if (!isWide || e.pointerType === 'touch' || !matchMedia('(hover: hover)').matches) return;
          if (!submenu.matches(':popover-open') && typeof submenu.showPopover === 'function') {
            hoverPreview = true;
            try { submenu.showPopover({ source: trigger }); } catch {}
          }
        });
        dropdown.addEventListener('pointerleave', () => {
          if (isWide && hoverPreview && typeof submenu.hidePopover === 'function') {
            hoverPreview = false;
            try { submenu.hidePopover(); } catch {}
          }
        });
        dropdown.addEventListener('focusout', (e) => {
          if (isWide && e.relatedTarget && !dropdown.contains(e.relatedTarget) && submenu.matches(':popover-open')) {
            hoverPreview = false;
            try { submenu.hidePopover(); } catch {}
          }
        });
      }
    }

    // Telemetry Console Logger
    const statusLog = document.getElementById('status-log');
    const pathPill = document.getElementById('current-path-pill');

    function logLine(kind, detail) {
      if (!statusLog) return;
      const ts = new Date().toLocaleTimeString();
      const text = typeof detail === 'string' ? detail : JSON.stringify(detail);
      const next = '[' + ts + '] ' + kind + ': ' + text;
      statusLog.textContent = statusLog.textContent === 'Ready.'
        ? next
        : next + '\\n' + statusLog.textContent;
    }

    function updateCurrentPath(path) {
      if (pathPill) pathPill.textContent = path;
      document.querySelectorAll('.site-menu a[href]').forEach((a) => {
        const href = a.getAttribute('href');
        if (href === path) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
    }

    document.getElementById('btn-clear-log')?.addEventListener('click', () => {
      if (statusLog) statusLog.textContent = 'Ready.';
    });

    // Global click logging for [data-pe-event] and auto-tracked links
    document.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      const peBtn = target.closest('[data-pe-event]');
      if (peBtn) {
        logLine('CLIENT_EVENT', peBtn.getAttribute('data-pe-event') + ' (' + (peBtn.getAttribute('data-pe-location') || peBtn.getAttribute('data-pe-feature') || 'btn') + ')');
        return;
      }
      const link = target.closest('a.test-link');
      if (link) {
        logLine('AUTO_LINK', link.getAttribute('href'));
      }
    });

    // SPA navigation buttons
    document.querySelectorAll('[data-spa-path]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextPath = btn.getAttribute('data-spa-path');
        if (!nextPath) return;
        history.pushState({}, '', nextPath);
        updateCurrentPath(new URL(nextPath, location.origin).pathname);
        logLine('SPA_PUSHSTATE', nextPath);
      });
    });

    window.addEventListener('popstate', () => {
      updateCurrentPath(location.pathname);
      logLine('SPA_POPSTATE', location.pathname + location.search);
    });

    // Server checkout helper
    async function triggerCheckout(plan, amount, billing) {
      logLine('API_POST', '/api/checkout (' + plan + ' $' + amount + ')');
      try {
        const res = await fetch('/api/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ plan, amount, billing }),
        });
        const data = await res.json();
        logLine('SERVER_EVENT_OK', data);
      } catch (err) {
        logLine('SERVER_EVENT_ERR', String(err));
      }
    }

    document.getElementById('btn-quick-checkout')?.addEventListener('click', () => {
      triggerCheckout('pro', 49, 'monthly');
    });

    // Home: Identify presets
    function runIdentify(uid, name, plan) {
      if (!window.pulseedge) {
        logLine('WARN', 'window.pulseedge not loaded yet');
        return;
      }
      window.pulseedge.identify(uid, { name, plan });
      logLine('IDENTIFY', { userId: uid, name, plan });
    }
    document.getElementById('btn-id-alice')?.addEventListener('click', () => runIdentify('usr_alice', 'Alice Chen', 'pro'));
    document.getElementById('btn-id-bob')?.addEventListener('click', () => runIdentify('usr_bob', 'Bob Miller', 'starter'));
    document.getElementById('btn-id-random')?.addEventListener('click', () => {
      const id = 'usr_' + Math.random().toString(36).slice(2, 8);
      runIdentify(id, 'Guest ' + id.slice(-4), 'free');
    });

    // Home: Newsletter form
    const nlForm = document.getElementById('newsletter-form');
    nlForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const emailInput = document.getElementById('nl-email');
      const status = document.getElementById('newsletter-status');
      const submitBtn = nlForm.querySelector('button[type="submit"]');
      if (!emailInput?.checkValidity()) {
        emailInput?.reportValidity();
        return;
      }
      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await fetch('/api/newsletter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: emailInput.value.trim(), source: 'home_banner' }),
        });
        const data = await res.json();
        if (status) {
          status.hidden = false;
          status.className = 'form-status ' + (res.ok ? 'is-ok' : 'is-err');
          status.textContent = res.ok ? 'Subscribed! Server event newsletter_subscribed recorded.' : (data.error || 'Subscription failed.');
        }
        logLine('NEWSLETTER', data);
        if (res.ok) nlForm.reset();
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    // Features: Tabs & Beta toggle
    const tabBtns = document.querySelectorAll('[data-feature-tab]');
    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = btn.getAttribute('data-feature-tab');
        tabBtns.forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        document.querySelectorAll('#feature-cards [data-category]').forEach((card) => {
          card.hidden = cat !== 'all' && card.getAttribute('data-category') !== cat;
        });
        window.pulseedge?.track('feature_explored', { feature: 'tab_switch', tab: cat || 'all' });
        logLine('TAB_SWITCH', cat);
      });
    });

    const betaBtn = document.getElementById('btn-toggle-beta');
    betaBtn?.addEventListener('click', () => {
      const next = betaBtn.getAttribute('aria-pressed') !== 'true';
      betaBtn.setAttribute('aria-pressed', String(next));
      betaBtn.textContent = next ? 'Beta Flags: On' : 'Beta Flags: Off';
      window.pulseedge?.track('feature_explored', { feature: 'beta_toggle', tab: next ? 'on' : 'off' });
      logLine('BETA_TOGGLE', next);
    });

    // Pricing: Billing toggle & Checkout buttons
    let billing = 'monthly';
    const btnMonthly = document.getElementById('bill-monthly');
    const btnAnnual = document.getElementById('bill-annual');

    function setBilling(mode) {
      billing = mode;
      btnMonthly?.classList.toggle('is-active', mode === 'monthly');
      btnMonthly?.setAttribute('aria-pressed', String(mode === 'monthly'));
      btnAnnual?.classList.toggle('is-active', mode === 'annual');
      btnAnnual?.setAttribute('aria-pressed', String(mode === 'annual'));
      document.querySelectorAll('.price').forEach((el) => {
        const val = el.getAttribute('data-' + mode);
        if (val) {
          const small = document.createElement('small');
          small.textContent = ' /mo';
          el.replaceChildren(document.createTextNode(val), small);
        }
      });
      document.querySelectorAll('.js-checkout-btn').forEach((btn) => {
        const amount = btn.getAttribute('data-' + mode);
        if (amount) btn.textContent = 'Checkout ($' + amount + ')';
      });
      window.pulseedge?.track('cta_clicked', { location: 'billing_toggle', label: mode });
      logLine('BILLING_MODE', mode);
    }
    btnMonthly?.addEventListener('click', () => setBilling('monthly'));
    btnAnnual?.addEventListener('click', () => setBilling('annual'));

    document.querySelectorAll('.js-checkout-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const plan = btn.getAttribute('data-plan') || 'pro';
        const amount = Number(btn.getAttribute('data-' + billing) || 49);
        triggerCheckout(plan, amount, billing);
      });
    });

    // Docs Sandbox: Custom client & server builders
    document.getElementById('custom-event-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('ev-name')?.value.trim();
      const key = document.getElementById('ev-key')?.value.trim();
      const val = document.getElementById('ev-val')?.value.trim();
      if (!name) return;
      const props = key ? { [key]: val || '' } : undefined;
      window.pulseedge?.track(name, props);
      logLine('CUSTOM_TRACK', { name, props });
    });

    document.getElementById('server-event-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const plan = document.getElementById('srv-plan')?.value || 'pro';
      const amount = Number(document.getElementById('srv-amount')?.value || 49);
      const path = document.getElementById('srv-path')?.value.trim() || '/api/checkout';
      logLine('API_POST', '/api/server-event');
      const res = await fetch('/api/server-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan, amount, path }),
      });
      logLine('SERVER_EVENT_OK', await res.json());
    });

    document.getElementById('identify-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const uid = document.getElementById('id-uid')?.value.trim();
      const name = document.getElementById('id-name')?.value.trim();
      const plan = document.getElementById('id-plan')?.value.trim();
      if (!uid) return;
      runIdentify(uid, name || 'Demo User', plan || 'free');
    });

    document.getElementById('btn-burst-events')?.addEventListener('click', () => {
      const samples = [
        ['cta_clicked', { location: 'burst_1', label: 'Hero' }],
        ['cta_clicked', { location: 'burst_2', label: 'Banner' }],
        ['feature_explored', { feature: 'funnel', tab: 'docs' }],
        ['feature_explored', { feature: 'retention', tab: 'docs' }],
        ['cta_clicked', { location: 'burst_5', label: 'Footer' }],
      ];
      samples.forEach(([n, p]) => window.pulseedge?.track(n, p));
      logLine('BURST_TRACK', 'Dispatched 5 client events');
    });

    document.getElementById('btn-replace-state')?.addEventListener('click', () => {
      const next = '/docs?tab=api-reference&v=2';
      history.replaceState({}, '', next);
      logLine('SPA_REPLACESTATE', next);
    });

    // Contact Form: blur/submit validation + input clear
    const contactForm = document.getElementById('contact-form');
    if (contactForm) {
      const fields = [
        { input: document.getElementById('c-name'), err: document.getElementById('c-name-err'), msg: 'Please enter your name (min 2 characters).' },
        { input: document.getElementById('c-email'), err: document.getElementById('c-email-err'), msg: 'Please enter a valid email address.' },
        { input: document.getElementById('c-msg'), err: document.getElementById('c-msg-err'), msg: 'Please enter at least 10 characters.' },
      ];

      function validateField(item) {
        if (!item.input || !item.err) return true;
        const ok = item.input.checkValidity();
        item.input.setAttribute('aria-invalid', String(!ok));
        item.err.textContent = ok ? '' : item.msg;
        return ok;
      }

      fields.forEach((item) => {
        item.input?.addEventListener('blur', () => validateField(item));
        item.input?.addEventListener('input', () => {
          if (item.input.checkValidity()) {
            item.input.setAttribute('aria-invalid', 'false');
            if (item.err) item.err.textContent = '';
          }
        });
      });

      contactForm.addEventListener('reset', () => {
        fields.forEach((item) => {
          item.input?.removeAttribute('aria-invalid');
          if (item.err) item.err.textContent = '';
        });
        const status = document.getElementById('contact-status');
        if (status) status.hidden = true;
      });

      contactForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        let firstInvalid = null;
        for (const item of fields) {
          if (!validateField(item) && !firstInvalid) firstInvalid = item.input;
        }
        const consent = document.getElementById('c-consent');
        if (consent && !consent.checkValidity()) {
          consent.reportValidity();
          if (!firstInvalid) firstInvalid = consent;
        }
        if (firstInvalid) {
          firstInvalid.focus();
          return;
        }

        const submitBtn = document.getElementById('c-submit');
        const status = document.getElementById('contact-status');
        if (submitBtn) submitBtn.disabled = true;

        try {
          const formData = new FormData(contactForm);
          const payload = {
            name: String(formData.get('name') || ''),
            email: String(formData.get('email') || ''),
            topic: String(formData.get('topic') || 'sales'),
            message: String(formData.get('message') || ''),
          };
          const res = await fetch('/api/contact', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await res.json();
          if (status) {
            status.hidden = false;
            status.className = 'form-status ' + (res.ok ? 'is-ok' : 'is-err');
            status.textContent = res.ok
              ? 'Message received! Server event contact_submitted (' + payload.topic + ') recorded.'
              : (data.error || 'Submission failed.');
          }
          logLine('CONTACT_SUBMIT', data);
          if (res.ok) contactForm.reset();
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
  })();
`;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderPage(route: PageRoute, requestPath?: string): string {
  const meta = PAGE_META[route];
  const displayPath = escapeHtml(requestPath || route);
  const resourcesActive = route === '/docs' || route === '/contact';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${meta.title}</title>
    <meta name="description" content="${meta.description}" />
    <script defer src="/pulseedge-analytics/pe.js"></script>
    <style>${STYLES}</style>
  </head>
  <body>
    <header class="site-header">
      <div class="header-inner">
        <a class="site-logo" href="/">
          <span class="logo-mark" aria-hidden="true">PE</span>
          <span>Host Simulator</span>
        </a>

        <nav class="site-nav" aria-label="Primary">
          <button
            class="menu-button"
            type="button"
            popovertarget="site-menu"
            popovertargetaction="toggle"
            aria-controls="site-menu"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            <span>Menu</span>
          </button>

          <ul id="site-menu" class="site-menu" popover="auto">
            <li><a href="/"${navCurrent(route, '/')}>Home</a></li>
            <li><a href="/features"${navCurrent(route, '/features')}>Features</a></li>
            <li><a href="/pricing"${navCurrent(route, '/pricing')}>Pricing</a></li>
            <li class="nav-dropdown">
              <button
                class="dropdown-trigger"
                type="button"
                aria-expanded="false"
                aria-controls="resources-menu"
                popovertarget="resources-menu"
                ${resourcesActive ? 'data-active="true"' : ''}
              >
                <span>Resources</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              <ul id="resources-menu" class="dropdown-list">
                <li><a href="/docs"${navCurrent(route, '/docs')}>Docs &amp; Sandbox</a></li>
                <li><a href="/contact"${navCurrent(route, '/contact')}>Contact Form</a></li>
                <li><a href="/assets/sample-report.pdf" download="pulseedge-sample-report.pdf">Sample Report (PDF)</a></li>
              </ul>
            </li>
          </ul>
        </nav>

        <div class="header-actions">
          <button
            type="button"
            class="btn btn-sm"
            data-pe-event="cta_clicked"
            data-pe-location="header_cta"
          >
            Header CTA
          </button>
          <a class="analytics-link" href="/pulseedge-analytics">
            <span>Analytics</span>
            <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
    </header>

    <main class="container">
      ${PAGE_BODIES[route]}
    </main>

    <footer class="console-wrap">
      <div class="container">
        <div class="console-head">
          <div class="console-meta">
            <strong>Telemetry Event Log</strong>
            <span>Current Path: <code id="current-path-pill" class="pill">${displayPath}</code></span>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-sm" id="btn-clear-log">Clear Log</button>
            <a class="btn btn-sm btn-primary" href="/pulseedge-analytics">Open Dashboard</a>
          </div>
        </div>
        <pre id="status-log">Ready.</pre>
      </div>
    </footer>

    <script>${CLIENT_SCRIPT}</script>
  </body>
</html>`;
}
