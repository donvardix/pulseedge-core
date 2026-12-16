import type { VisitorMode } from '../../shared/types';

const textEncoder = new TextEncoder();

export interface ParsedPageUrl {
  hostname: string;
  path: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
}

function truncate(value: string, maxLen: number): string {
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

export function normalizeHostname(host: string): string {
  return host.trim().toLowerCase().replace(/\.+$/, '');
}

export interface ParsePageUrlOptions {
  keepQueryParams?: readonly string[];
}

export function parsePageUrl(
  rawUrl: string,
  options?: ParsePageUrlOptions,
): ParsedPageUrl | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  let path = parsed.pathname || '/';
  if (path.length > 1 && path.endsWith('/')) {
    path = path.slice(0, -1);
  }

  const keepParams = options?.keepQueryParams;
  if (keepParams && keepParams.length > 0 && parsed.search) {
    const kept = new URLSearchParams();
    const keys = keepParams.includes('*')
      ? Array.from(new Set(parsed.searchParams.keys())).sort()
      : [...new Set(keepParams)].sort();
    for (const key of keys) {
      for (const val of parsed.searchParams.getAll(key)) {
        kept.append(key, val);
      }
    }
    const qs = kept.toString();
    if (qs) {
      path = `${path}?${qs}`;
    }
  }

  return {
    hostname: truncate(normalizeHostname(parsed.hostname), 255),
    path: truncate(path, 512),
    utmSource: truncate((parsed.searchParams.get('utm_source') ?? '').trim(), 128),
    utmMedium: truncate((parsed.searchParams.get('utm_medium') ?? '').trim(), 128),
    utmCampaign: truncate((parsed.searchParams.get('utm_campaign') ?? '').trim(), 128),
  };
}

export interface UserAgentInfo {
  browser: string;
  os: string;
  device: 'Desktop' | 'Mobile' | 'Tablet';
}

export function parseUserAgent(ua: string): UserAgentInfo {
  const s = ua || '';

  let device: UserAgentInfo['device'] = 'Desktop';
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(s)) {
    device = 'Tablet';
  } else if (/Mobile|iPhone|iPod|Android.*Mobile|Windows Phone|BlackBerry|Opera Mini/i.test(s)) {
    device = 'Mobile';
  }

  let os = 'Other';
  if (/Windows NT/i.test(s)) {
    os = 'Windows';
  } else if (/iPhone|iPad|iPod/i.test(s)) {
    os = 'iOS';
  } else if (/Android/i.test(s)) {
    os = 'Android';
  } else if (/Mac OS X|Macintosh/i.test(s)) {
    os = 'macOS';
  } else if (/CrOS/i.test(s)) {
    os = 'ChromeOS';
  } else if (/Linux/i.test(s)) {
    os = 'Linux';
  }

  let browser = 'Other';
  if (/EdgA?\/|EdgiOS\//i.test(s)) {
    browser = 'Edge';
  } else if (/OPR\/|Opera/i.test(s)) {
    browser = 'Opera';
  } else if (/YaBrowser\//i.test(s)) {
    browser = 'Yandex';
  } else if (/SamsungBrowser\//i.test(s)) {
    browser = 'Samsung';
  } else if (/Firefox\/|FxiOS\//i.test(s)) {
    browser = 'Firefox';
  } else if (/Chrome\/|CriOS\//i.test(s)) {
    browser = 'Chrome';
  } else if (/Safari\//i.test(s)) {
    browser = 'Safari';
  }

  return { browser, os, device };
}

const SEARCH_ENGINES = [
  'google.',
  'bing.com',
  'duckduckgo.com',
  'yahoo.',
  'yandex.',
  'baidu.com',
  'ecosia.org',
  'search.brave.com',
  'qwant.com',
  'startpage.com',
  'kagi.com',
];

const SOCIAL_DOMAINS = [
  't.co',
  'twitter.com',
  'x.com',
  'facebook.com',
  'fb.com',
  'l.facebook.com',
  'instagram.com',
  'l.instagram.com',
  'linkedin.com',
  'lnkd.in',
  'reddit.com',
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'pinterest.',
  'threads.net',
  'bsky.app',
  'mastodon.',
  't.me',
  'telegram.me',
  'vk.com',
  'discord.com',
  'news.ycombinator.com',
];

function isSameSiteHost(refHost: string, siteDomain: string, includeSubdomains: boolean): boolean {
  const cleanRef = normalizeHostname(refHost).replace(/^www\./, '');
  const cleanSite = normalizeHostname(siteDomain).replace(/^www\./, '');
  if (!cleanRef || !cleanSite) {
    return false;
  }
  if (cleanRef === cleanSite) {
    return true;
  }
  return includeSubdomains && cleanRef.endsWith(`.${cleanSite}`);
}

export interface ReferrerResult {
  referrerDomain: string;
  channel: string;
}

export function classifyReferrer(
  rawReferrer: string | undefined,
  siteDomain: string,
  includeSubdomains: boolean,
  utmSource: string,
  utmMedium: string,
): ReferrerResult {
  let referrerDomain = '';
  if (rawReferrer) {
    try {
      const refUrl = new URL(rawReferrer);
      if (refUrl.protocol === 'http:' || refUrl.protocol === 'https:') {
        const host = normalizeHostname(refUrl.hostname);
        if (!isSameSiteHost(host, siteDomain, includeSubdomains)) {
          referrerDomain = truncate(host.replace(/^www\./, ''), 255);
        }
      }
    } catch {
      // Ignore malformed referrer
    }
  }

  const medium = utmMedium.toLowerCase();
  if (/^(cpc|ppc|paid|paid_social|display|banner|cpm|affiliate)$/.test(medium)) {
    return { referrerDomain, channel: 'Paid' };
  }
  if (medium === 'email' || medium === 'newsletter') {
    return { referrerDomain, channel: 'Email' };
  }
  if (medium === 'social' || medium === 'social-media') {
    return { referrerDomain, channel: 'Social' };
  }

  if (referrerDomain) {
    if (SEARCH_ENGINES.some((s) => referrerDomain === s || referrerDomain.includes(s))) {
      return { referrerDomain, channel: 'Search' };
    }
    if (SOCIAL_DOMAINS.some((s) => referrerDomain === s || referrerDomain.endsWith(`.${s}`) || referrerDomain.includes(s))) {
      return { referrerDomain, channel: 'Social' };
    }
    return { referrerDomain, channel: 'Referral' };
  }

  if (utmSource || utmMedium) {
    return { referrerDomain: '', channel: 'Campaign' };
  }

  return { referrerDomain: '', channel: 'Direct' };
}

export const CLIENT_VID_PATTERN = /^[a-zA-Z0-9_-]{12,64}$/;

async function hmacHex24(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, textEncoder.encode(message)),
  );

  let hex = '';
  for (let i = 0; i < 12; i++) {
    hex += sig[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function computeVisitorId(opts: {
  siteId: string;
  ip: string;
  ua: string;
  dailySalt: string;
  jwtSecret: string;
  visitorMode: VisitorMode;
  clientVid?: string;
}): Promise<string> {
  if (
    opts.visitorMode === 'extended_local' &&
    opts.clientVid &&
    CLIENT_VID_PATTERN.test(opts.clientVid)
  ) {
    return opts.clientVid;
  }

  const secret = opts.dailySalt || opts.jwtSecret || 'pulseedge-fallback';
  const message = `day:${opts.siteId}:${opts.ip}:${opts.ua}`;
  return hmacHex24(secret, message);
}

export async function computeIdentifiedVisitorId(opts: {
  siteId: string;
  userId: string;
  jwtSecret: string;
  dailySalt?: string;
}): Promise<string> {
  const secret = opts.jwtSecret || opts.dailySalt || 'pulseedge-fallback';
  return hmacHex24(secret, `usr:${opts.siteId}:${opts.userId}`);
}

export function sanitizeTraitsJson(
  traits: Record<string, string | number | boolean | null | undefined> | undefined,
): string | null {
  if (!traits) {
    return null;
  }
  const cleanEntries: Array<[string, string | number | boolean | null]> = [];
  const sortedKeys = Object.keys(traits).sort();
  for (const rawKey of sortedKeys) {
    if (cleanEntries.length >= 24) break;
    const key = rawKey.trim().slice(0, 64);
    if (!key) continue;
    const val = traits[rawKey];
    if (val === undefined) continue;
    if (typeof val === 'string') {
      cleanEntries.push([key, val.slice(0, 512)]);
    } else if (typeof val === 'number' || typeof val === 'boolean' || val === null) {
      cleanEntries.push([key, val]);
    }
  }
  if (cleanEntries.length === 0) {
    return null;
  }
  const json = JSON.stringify(Object.fromEntries(cleanEntries));
  return json.length <= 2048 ? json : json.slice(0, 2048);
}

export function computeTraitsHash(input: {
  externalId: string;
  name?: string | null;
  email?: string | null;
  traitsJson?: string | null;
}): string {
  const payload = `${input.externalId}\0${input.name ?? ''}\0${input.email ?? ''}\0${input.traitsJson ?? ''}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const code = payload.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}
