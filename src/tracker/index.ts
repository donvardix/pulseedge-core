import type { CollectorPayload, EventMap, EventProps } from '../shared/tracker';

export type { EventMap, EventProps, PropValue } from '../shared/tracker';

export interface PulseEdgeTrackerOptions {
  siteId?: string;
  basePath?: string;
  endpoint?: string;
}

export interface TypedPulseEdgeTracker<TEvents extends EventMap> {
  track: <K extends keyof TEvents & string>(
    name: K,
    ...args: undefined extends TEvents[K] ? [props?: TEvents[K]] : [props: TEvents[K]]
  ) => void;
  pageview: (url?: string, referrer?: string) => void;
  identify: (userId: string, traits?: EventProps) => void;
}

const VID_KEY = '_pe_vid';
const ID_HASH_KEY = '_pe_id_h';

function getOrCreateClientVid(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    let vid = localStorage.getItem(VID_KEY) || undefined;
    if (!vid && typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const arr = new Uint8Array(12);
      crypto.getRandomValues(arr);
      vid = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(VID_KEY, vid);
    }
    return vid;
  } catch {
    return undefined;
  }
}

function hashIdentityPayload(userId: string, traits?: EventProps): string {
  const ordered: EventProps = {};
  if (traits) {
    for (const key of Object.keys(traits).sort()) {
      ordered[key] = traits[key];
    }
  }
  const raw = `${userId}|${JSON.stringify(ordered)}`;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return String(hash >>> 0);
}

function resolveEndpoint(options?: PulseEdgeTrackerOptions): string {
  if (options?.endpoint) {
    return options.endpoint;
  }
  const base = (options?.basePath ?? '/pulseedge-analytics').replace(/\/+$/, '');
  return `${base}/e`;
}

function sendPayload(endpoint: string, payload: CollectorPayload): void {
  if (typeof window === 'undefined') {
    return;
  }
  const body = JSON.stringify(payload);
  if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
    const queued = navigator.sendBeacon(endpoint, body);
    if (queued) {
      return;
    }
  }
  fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body,
    keepalive: true,
  }).catch(() => undefined);
}

/**
 * Creates a strongly typed client-side tracker for host applications.
 */
export function createTracker<TEvents extends EventMap = EventMap>(
  options?: PulseEdgeTrackerOptions,
): TypedPulseEdgeTracker<TEvents> {
  const siteId = options?.siteId ?? 'pe_default';
  const endpoint = resolveEndpoint(options);

  return {
    track(name, ...args) {
      if (typeof window === 'undefined') {
        return;
      }
      const props = args[0] as EventProps | undefined;
      if (window.pulseedge?.track && !options?.endpoint && !options?.siteId) {
        window.pulseedge.track(name, props);
        return;
      }
      sendPayload(endpoint, {
        s: siteId,
        t: 'ev',
        u: window.location.href,
        n: name,
        k: 'custom',
        p: props,
        v: getOrCreateClientVid(),
      });
    },
    pageview(url, referrer) {
      if (typeof window === 'undefined') {
        return;
      }
      sendPayload(endpoint, {
        s: siteId,
        t: 'pv',
        u: url ?? window.location.href,
        r: referrer ?? document.referrer,
        v: getOrCreateClientVid(),
      });
    },
    identify(userId, traits) {
      if (typeof window === 'undefined') {
        return;
      }
      const cleanId = String(userId || '').trim().slice(0, 128);
      if (!cleanId) return;
      if (window.pulseedge?.identify && !options?.endpoint && !options?.siteId) {
        window.pulseedge.identify(cleanId, traits);
        return;
      }
      const sig = hashIdentityPayload(cleanId, traits);
      try {
        if (sessionStorage.getItem(ID_HASH_KEY) === sig) {
          return;
        }
        sessionStorage.setItem(ID_HASH_KEY, sig);
      } catch {
        // Ignore storage errors
      }
      sendPayload(endpoint, {
        s: siteId,
        t: 'id',
        u: window.location.href,
        uid: cleanId,
        p: traits,
        v: getOrCreateClientVid(),
      });
    },
  };
}
