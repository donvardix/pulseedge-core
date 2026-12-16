interface TrackerConfig {
  hb: number;
  vm: 'daily_hash' | 'extended_local';
  at: { o: 0 | 1; m: 0 | 1; d: 0 | 1; c: 0 | 1 };
}

type PropValue = string | number | boolean;

declare global {
  interface Window {
    __pe_kq?: string[];
    pulseedge?: {
      track: (name: string, props?: Record<string, PropValue>) => void;
      identify: (userId: string, traits?: Record<string, PropValue>) => void;
    };
  }
}

(() => {
  const win = window;
  const doc = document;
  const nav = navigator;
  const loc = location;

  if (
    nav.webdriver ||
    (win.outerWidth === 0 && win.outerHeight === 0) ||
    (loc.protocol !== 'http:' && loc.protocol !== 'https:')
  ) {
    return;
  }

  const scriptEl = doc.currentScript as HTMLScriptElement | null;
  const siteId = scriptEl?.getAttribute('data-site')?.trim() || 'pe_default';

  const customEndpoint = scriptEl?.getAttribute('data-api')?.trim();
  let endpoint = '/pulseedge-analytics/e';
  if (customEndpoint) {
    endpoint = customEndpoint;
  } else if (scriptEl?.src) {
    try {
      const srcUrl = new URL(scriptEl.src);
      const basePath = srcUrl.pathname.replace(/\/pe\.js$/, '');
      endpoint = `${srcUrl.origin}${basePath}/e`;
    } catch {
      endpoint = '/pulseedge-analytics/e';
    }
  }

  const STORAGE_KEY = '_pe_vid';
  const IGNORE_KEY = '_pe_ignore';
  const ID_HASH_KEY = '_pe_id_h';
  const DOWNLOAD_EXT_RE = /\.(pdf|zip|rar|dmg|exe|apk|csv|xlsx|docx)$/i;
  const MESSENGER_RE = /^(tg:|viber:|https?:\/\/(t\.me|telegram\.me|wa\.me|api\.whatsapp\.com)\/)/i;

  let cfg: TrackerConfig = {
    hb: 60,
    vm: 'extended_local',
    at: { o: 1, m: 1, d: 1, c: 1 },
  };
  const keepQuery = Array.isArray(win.__pe_kq) ? win.__pe_kq.slice().sort() : [];
  const keepAllQuery = keepQuery.includes('*');
  let hbTimer: number | undefined;
  let lastPath = '';
  let hiddenAt = 0;
  let cachedVid: string | undefined;

  function genId(): string {
    const arr = new Uint8Array(12);
    crypto.getRandomValues(arr);
    let out = '';
    for (let i = 0; i < arr.length; i++) {
      out += arr[i].toString(16).padStart(2, '0');
    }
    return out;
  }

  try {
    if (localStorage.getItem(IGNORE_KEY) === '1') {
      return;
    }
    cachedVid = localStorage.getItem(STORAGE_KEY) || undefined;
    if (!cachedVid) {
      cachedVid = genId();
      localStorage.setItem(STORAGE_KEY, cachedVid);
    }
  } catch {
    // Ignore storage access errors
  }

  function applyConfig(next?: Partial<TrackerConfig>): void {
    if (!next || typeof next.hb !== 'number') {
      return;
    }
    cfg = {
      hb: next.hb > 0 ? next.hb : 60,
      vm: next.vm === 'extended_local' ? 'extended_local' : 'daily_hash',
      at: next.at ?? cfg.at,
    };
    try {
      if (cfg.vm === 'extended_local') {
        if (!cachedVid) {
          cachedVid = genId();
          localStorage.setItem(STORAGE_KEY, cachedVid);
        }
      } else if (cachedVid) {
        cachedVid = undefined;
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors
    }
    restartHeartbeat();
  }

  function send(
    type: 'pv' | 'hb' | 'leave' | 'ev' | 'id',
    extra?: {
      n?: string;
      k?: string;
      p?: Record<string, PropValue>;
      r?: string;
      uid?: string;
      beacon?: boolean;
    },
  ): void {
    const bodyObj: Record<string, unknown> = {
      s: siteId,
      t: type,
      u: loc.href,
    };
    if (extra?.r) bodyObj.r = extra.r;
    if (extra?.n) bodyObj.n = extra.n;
    if (extra?.k) bodyObj.k = extra.k;
    if (extra?.p) bodyObj.p = extra.p;
    if (extra?.uid) bodyObj.uid = extra.uid;
    if (cachedVid) bodyObj.v = cachedVid;

    const payload = JSON.stringify(bodyObj);

    if (extra?.beacon && nav.sendBeacon) {
      nav.sendBeacon(endpoint, payload);
      return;
    }

    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: payload,
      keepalive: true,
    })
      .then((res) => (type === 'pv' && res.status === 200 ? res.json() : null))
      .then((data) => {
        if (data) {
          applyConfig(data as Partial<TrackerConfig>);
        }
      })
      .catch(() => undefined);
  }

  function restartHeartbeat(): void {
    if (hbTimer !== undefined) {
      clearInterval(hbTimer);
      hbTimer = undefined;
    }
    if (doc.visibilityState === 'visible') {
      hbTimer = win.setInterval(() => {
        if (doc.visibilityState === 'visible') {
          send('hb');
        }
      }, cfg.hb * 1000);
    }
  }

  function getPageKey(): string {
    let p = loc.pathname || '/';
    if (p.length > 1 && p.endsWith('/')) {
      p = p.slice(0, -1);
    }
    if (!keepQuery.length || !loc.search) {
      return p;
    }
    const sp = new URLSearchParams(loc.search);
    const kept = new URLSearchParams();
    const keys = keepAllQuery ? Array.from(new Set(sp.keys())).sort() : keepQuery;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!keepAllQuery && i > 0 && k === keys[i - 1]) continue;
      const vals = sp.getAll(k);
      for (let j = 0; j < vals.length; j++) {
        kept.append(k, vals[j]);
      }
    }
    const qs = kept.toString();
    return qs ? `${p}?${qs}` : p;
  }

  function trackPageview(isInitial = false): void {
    const current = getPageKey();
    if (!isInitial && current === lastPath) {
      return;
    }
    lastPath = current;
    send('pv', { r: isInitial ? doc.referrer : undefined });
  }

  function trackCustom(name: string, props?: Record<string, PropValue>): void {
    if (!name) return;
    send('ev', { n: name, k: 'custom', p: props });
  }

  function identifyUser(userId: string, traits?: Record<string, PropValue>): void {
    const cleanId = String(userId || '').trim().slice(0, 128);
    if (!cleanId) return;
    const ordered: Record<string, PropValue> = {};
    if (traits) {
      for (const key of Object.keys(traits).sort()) {
        ordered[key] = traits[key];
      }
    }
    const raw = `${cleanId}|${JSON.stringify(ordered)}`;
    let hash = 2166136261;
    for (let i = 0; i < raw.length; i++) {
      hash ^= raw.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const sig = String(hash >>> 0);
    try {
      if (sessionStorage.getItem(ID_HASH_KEY) === sig) {
        return;
      }
      sessionStorage.setItem(ID_HASH_KEY, sig);
    } catch {
      // Ignore storage access errors
    }
    send('id', { uid: cleanId, p: traits });
  }

  win.pulseedge = { track: trackCustom, identify: identifyUser };

  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      if (hbTimer !== undefined) {
        clearInterval(hbTimer);
        hbTimer = undefined;
      }
    } else {
      if (hiddenAt && Date.now() - hiddenAt >= 10_000) {
        send('hb');
      }
      hiddenAt = 0;
      restartHeartbeat();
    }
  });

  win.addEventListener('pagehide', () => {
    send('leave', { beacon: true });
  });

  const origPush = history.pushState;
  const origReplace = history.replaceState;
  history.pushState = function (...args) {
    origPush.apply(this, args);
    trackPageview(false);
  };
  history.replaceState = function (...args) {
    origReplace.apply(this, args);
    trackPageview(false);
  };
  win.addEventListener('popstate', () => trackPageview(false));

  doc.addEventListener(
    'click',
    (e) => {
      const target = e.target as Element | null;
      if (!target || !target.closest) return;

      const peEl = target.closest('[data-pe-event]');
      if (peEl) {
        const name = peEl.getAttribute('data-pe-event');
        if (name) {
          const props: Record<string, PropValue> = {};
          for (let i = 0; i < peEl.attributes.length; i++) {
            const attr = peEl.attributes[i];
            if (attr.name.startsWith('data-pe-') && attr.name !== 'data-pe-event') {
              props[attr.name.slice(8)] = attr.value;
            }
          }
          trackCustom(name, Object.keys(props).length > 0 ? props : undefined);
          return;
        }
      }

      const link = target.closest('a[href]') as HTMLAnchorElement | null;
      if (!link) return;
      const href = link.getAttribute('href') || '';
      if (!href || href.startsWith('#')) return;

      const lower = href.toLowerCase();
      if (cfg.at.c && (lower.startsWith('mailto:') || lower.startsWith('tel:'))) {
        send('ev', {
          n: 'contact_click',
          k: 'contact',
          p: { target_url: href.slice(0, 200) },
          beacon: true,
        });
        return;
      }

      if (cfg.at.m && MESSENGER_RE.test(href)) {
        send('ev', {
          n: 'messenger_click',
          k: 'messenger',
          p: { target_url: href.slice(0, 200) },
          beacon: true,
        });
        return;
      }

      let parsedLink: URL;
      try {
        parsedLink = new URL(href, loc.href);
      } catch {
        return;
      }

      if (cfg.at.d && DOWNLOAD_EXT_RE.test(parsedLink.pathname)) {
        send('ev', {
          n: 'file_download',
          k: 'download',
          p: { target_url: parsedLink.href.slice(0, 200) },
          beacon: true,
        });
        return;
      }

      if (
        cfg.at.o &&
        (parsedLink.protocol === 'http:' || parsedLink.protocol === 'https:') &&
        parsedLink.hostname !== loc.hostname
      ) {
        send('ev', {
          n: 'outbound_click',
          k: 'outbound',
          p: { target_url: parsedLink.href.slice(0, 200) },
          beacon: true,
        });
      }
    },
    true,
  );

  trackPageview(true);
  restartHeartbeat();
})();

export {};
