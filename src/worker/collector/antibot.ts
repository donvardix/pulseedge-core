import type { BotReason } from '../../shared/tracker';
import type { BotProtection } from '../../shared/types';
import { normalizeHostname } from './enrich';

export interface SiteAntibotConfig {
  domain: string;
  allowedOrigins: string[];
  includeSubdomains: boolean;
  allowLocalhost: boolean;
  botProtection: BotProtection;
}

// Major cloud / hosting provider ASNs
const CLOUD_ASNS = new Set<number>([
  14618, 16509, // AWS
  15169, 396982, // Google Cloud
  8075, // Microsoft Azure
  14061, // DigitalOcean
  24940, // Hetzner
  16276, // OVH
  63949, // Linode / Akamai Cloud
  20473, // Vultr / Choopa
  51167, // Contabo
  13335, // Cloudflare (Worker/scanner traffic)
  31898, // Oracle Cloud
  45102, // Alibaba Cloud
  132203, // Tencent Cloud
]);

// Additional VPS / proxy / colocation ASNs flagged only in 'strict' mode
const STRICT_EXTRA_ASNS = new Set<number>([
  9009, // M247
  212238, // Datacamp
  60068, // CDN77 / Datacamp
  12876, // Scaleway
  36352, // ColoCrossing
  46562, // Performive / Total Server Solutions
  53667, // FranTech / BuyVM
  398101, // GoDaddy / Hosting
  26496, // GoDaddy
  197540, // Netcup
]);

const BOT_UA_RULES: Array<[RegExp, string]> = [
  [/GPTBot/i, 'GPTBot'],
  [/OAI-SearchBot/i, 'OAI-SearchBot'],
  [/ChatGPT-User/i, 'ChatGPT-User'],
  [/ClaudeBot|Claude-Web|Anthropic/i, 'ClaudeBot'],
  [/PerplexityBot/i, 'PerplexityBot'],
  [/Bytespider/i, 'Bytespider'],
  [/Googlebot|Google-InspectionTool|AdsBot-Google/i, 'Googlebot'],
  [/bingbot|msnbot/i, 'Bingbot'],
  [/YandexBot|YandexRenderResourcesBot/i, 'YandexBot'],
  [/Applebot/i, 'Applebot'],
  [/Baiduspider/i, 'Baiduspider'],
  [/DuckDuckBot/i, 'DuckDuckBot'],
  [/AhrefsBot/i, 'AhrefsBot'],
  [/SemrushBot/i, 'SemrushBot'],
  [/MJ12bot/i, 'MJ12bot'],
  [/DotBot/i, 'DotBot'],
  [/CCBot/i, 'CCBot'],
  [/Meta-ExternalAgent|facebookexternalhit/i, 'MetaBot'],
  [/Twitterbot/i, 'Twitterbot'],
  [/LinkedInBot/i, 'LinkedInBot'],
  [/TelegramBot/i, 'TelegramBot'],
  [/Slackbot/i, 'Slackbot'],
  [/Discordbot/i, 'Discordbot'],
  [/HeadlessChrome/i, 'HeadlessChrome'],
  [/Playwright/i, 'Playwright'],
  [/Puppeteer/i, 'Puppeteer'],
  [/Selenium|WebDriver/i, 'Selenium'],
  [/PhantomJS/i, 'PhantomJS'],
  [/curl\//i, 'curl'],
  [/wget\//i, 'wget'],
  [/python-requests|python-httpx|aiohttp|urllib/i, 'Python-HTTP'],
  [/Go-http-client/i, 'Go-http-client'],
  [/axios\//i, 'axios'],
  [/node-fetch|undici/i, 'Node-fetch'],
  [/Scrapy/i, 'Scrapy'],
  [/bot|crawler|spider|scraper/i, 'GenericBot'],
];

function extractOriginHostname(rawHeader: string | null | undefined): string | null {
  if (!rawHeader) {
    return null;
  }
  try {
    return normalizeHostname(new URL(rawHeader).hostname);
  } catch {
    return null;
  }
}

function normalizeAllowedEntry(entry: string): string {
  const trimmed = entry.trim().toLowerCase();
  if (!trimmed) {
    return '';
  }
  if (trimmed.includes('://')) {
    try {
      return normalizeHostname(new URL(trimmed).hostname);
    } catch {
      return '';
    }
  }
  return normalizeHostname(trimmed.split('/')[0].split(':')[0]);
}

function isLocalhostHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost')
  );
}

export function isHostAllowed(hostname: string, site: SiteAntibotConfig): boolean {
  const cleanHost = normalizeHostname(hostname);
  if (!cleanHost) {
    return false;
  }

  if (site.allowLocalhost && isLocalhostHost(cleanHost)) {
    return true;
  }

  const siteDomain = normalizeHostname(site.domain).replace(/^www\./, '');
  if (siteDomain) {
    if (cleanHost === siteDomain || cleanHost === `www.${siteDomain}`) {
      return true;
    }
    if (site.includeSubdomains && cleanHost.endsWith(`.${siteDomain}`)) {
      return true;
    }
  }

  for (const rawEntry of site.allowedOrigins) {
    const allowed = normalizeAllowedEntry(rawEntry);
    if (!allowed) {
      continue;
    }
    if (allowed.startsWith('*.')) {
      const suffix = allowed.slice(1); // '.example.com'
      if (cleanHost === allowed.slice(2) || cleanHost.endsWith(suffix)) {
        return true;
      }
    } else if (cleanHost === allowed) {
      return true;
    }
  }

  return false;
}

export function detectBotUserAgent(ua: string): string | null {
  const trimmed = ua.trim();
  if (!trimmed) {
    return 'Empty-UA';
  }
  for (const [pattern, label] of BOT_UA_RULES) {
    if (pattern.test(trimmed)) {
      return label;
    }
  }
  return null;
}

export interface AntibotCheckInput {
  site: SiteAntibotConfig;
  pageHostname: string;
  originHeader: string | null;
  refererHeader: string | null;
  userAgent: string;
  acceptLanguage: string | null;
  secFetchMode: string | null;
  secFetchSite: string | null;
  asn: number | null;
}

export type AntibotResult =
  | { blocked: false }
  | { blocked: true; reason: BotReason; uaLabel: string };

export function checkAntibot(input: AntibotCheckInput): AntibotResult {
  const uaLabel = detectBotUserAgent(input.userAgent) ?? (input.userAgent.trim().slice(0, 48) || 'Unknown');

  const requestHost =
    extractOriginHostname(input.originHeader) ?? extractOriginHostname(input.refererHeader);

  if (
    !isHostAllowed(input.pageHostname, input.site) ||
    !requestHost ||
    !isHostAllowed(requestHost, input.site)
  ) {
    return { blocked: true, reason: 'origin_mismatch', uaLabel };
  }

  if (input.site.botProtection === 'off') {
    return { blocked: false };
  }

  const matchedBotUa = detectBotUserAgent(input.userAgent);
  if (matchedBotUa) {
    return { blocked: true, reason: 'known_bot', uaLabel: matchedBotUa };
  }

  if (!input.acceptLanguage?.trim()) {
    return { blocked: true, reason: 'missing_headers', uaLabel };
  }

  if (
    input.site.botProtection === 'strict' &&
    !isLocalhostHost(requestHost) &&
    (!input.secFetchMode || !input.secFetchSite)
  ) {
    return { blocked: true, reason: 'missing_headers', uaLabel };
  }

  if (typeof input.asn === 'number') {
    if (CLOUD_ASNS.has(input.asn)) {
      return { blocked: true, reason: 'datacenter_asn', uaLabel };
    }
    if (input.site.botProtection === 'strict' && STRICT_EXTRA_ASNS.has(input.asn)) {
      return { blocked: true, reason: 'datacenter_asn', uaLabel };
    }
  }

  return { blocked: false };
}
