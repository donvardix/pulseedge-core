import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import type {
  EnrichedEvent,
  EventKind,
  TrackerConfigResponse,
} from '../../shared/tracker';
import {
  DEFAULT_AUTOTRACK_CONFIG,
  PLAN_DEFAULTS,
  type AutotrackConfig,
  type BotProtection,
  type VisitorMode,
} from '../../shared/types';
import {
  buildNamedCookieHeader,
  parseCookies,
} from '../auth/cookies';
import {
  generateRandomHex,
  signVisitorHint,
  verifyVisitorHint,
} from '../auth/crypto';
import type { AppEnv } from '../auth/middleware';
import { checkAntibot, type SiteAntibotConfig } from '../collector/antibot';
import {
  classifyReferrer,
  CLIENT_VID_PATTERN,
  computeIdentifiedVisitorId,
  computeTraitsHash,
  computeVisitorId,
  parsePageUrl,
  parseUserAgent,
  sanitizeTraitsJson,
} from '../collector/enrich';
import { sites } from '../db/schema';

const MAX_PAYLOAD_BYTES = 8192;
const ANON_COOKIE_NAME = '_pe_vid';
const USER_HINT_COOKIE_NAME = '_pe_uid';
const ANON_COOKIE_TTL_SEC = 60 * 60 * 24 * 365;
const USER_HINT_TTL_SEC = 60 * 60 * 24 * 14;

const collectorPayloadSchema = z.object({
  s: z.string().min(3).max(32),
  t: z.enum(['pv', 'hb', 'leave', 'ev', 'id']),
  u: z.string().min(1).max(2048),
  r: z.string().max(2048).optional(),
  n: z.string().min(1).max(128).optional(),
  k: z
    .enum(['pageview', 'custom', 'outbound', 'messenger', 'download', 'contact'])
    .optional(),
  p: z.record(z.string().max(64), z.union([z.string().max(512), z.number(), z.boolean()])).optional(),
  v: z.string().max(64).optional(),
  uid: z.string().min(1).max(128).optional(),
});

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function setCorsHeaders(c: { header: (k: string, v: string) => void }, origin: string | null): void {
  if (!origin) {
    return;
  }
  c.header('Access-Control-Allow-Origin', origin);
  c.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
  c.header('Access-Control-Allow-Headers', 'Content-Type');
  c.header('Access-Control-Max-Age', '86400');
  c.header('Vary', 'Origin');
}

function sanitizePropsJson(
  props: Record<string, string | number | boolean> | undefined,
): string | null {
  if (!props) {
    return null;
  }
  const entries = Object.entries(props).slice(0, 16);
  if (entries.length === 0) {
    return null;
  }
  const json = JSON.stringify(Object.fromEntries(entries));
  return json.length <= 2048 ? json : json.slice(0, 2048);
}

function resolveEventKind(type: 'pv' | 'hb' | 'leave' | 'ev' | 'id', kind?: EventKind): EventKind {
  if (type !== 'ev') {
    return 'pageview';
  }
  return kind && kind !== 'pageview' ? kind : 'custom';
}

function buildVisitorProfile(
  externalId: string,
  name: string | null | undefined,
  email: string | null | undefined,
  traits: Record<string, string | number | boolean | null | undefined> | undefined,
) {
  const cleanId = externalId.trim().slice(0, 128);
  const cleanName = name?.trim().slice(0, 128) || null;
  const cleanEmail = email?.trim().slice(0, 160) || null;
  const traitsJson = sanitizeTraitsJson(traits);
  const traitsHash = computeTraitsHash({
    externalId: cleanId,
    name: cleanName,
    email: cleanEmail,
    traitsJson,
  });
  return {
    externalId: cleanId,
    name: cleanName,
    email: cleanEmail,
    traitsJson,
    traitsHash,
  };
}

export const collectorRoutes = new Hono<AppEnv>();

collectorRoutes.options('/e', (c) => {
  const origin = c.req.header('Origin') ?? '*';
  setCorsHeaders(c, origin);
  return c.body(null, 204);
});

collectorRoutes.post('/e', async (c) => {
  const originHeader = c.req.header('Origin') ?? null;
  const refererHeader = c.req.header('Referer') ?? null;
  setCorsHeaders(c, originHeader);

  let rawText: string;
  try {
    rawText = await c.req.text();
  } catch {
    return c.body(null, 204);
  }

  if (!rawText || rawText.length > MAX_PAYLOAD_BYTES) {
    return c.body(null, 204);
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(rawText);
  } catch {
    return c.body(null, 204);
  }

  const parsed = collectorPayloadSchema.safeParse(rawJson);
  if (!parsed.success) {
    return c.body(null, 204);
  }

  const payload = parsed.data;
  const options = c.get('options');
  const parsedUrl = parsePageUrl(payload.u, {
    keepQueryParams: options.keepQueryParams,
  });
  if (!parsedUrl) {
    return c.body(null, 204);
  }

  const db = c.get('db');
  const [siteRow] = await db
    .select()
    .from(sites)
    .where(eq(sites.id, payload.s))
    .limit(1);

  if (!siteRow) {
    return c.body(null, 204);
  }

  const instanceConfig = c.get('runtimeConfig');
  if (!instanceConfig.setupCompleted) {
    return c.body(null, 204);
  }

  const allowedOrigins = safeJsonParse<string[]>(siteRow.allowedOrigins, []);
  const siteAntibot: SiteAntibotConfig = {
    domain: siteRow.domain,
    allowedOrigins,
    includeSubdomains: siteRow.includeSubdomains === 1,
    allowLocalhost: siteRow.allowLocalhost === 1,
    botProtection: (
      siteRow.botProtection === 'strict' || siteRow.botProtection === 'off'
        ? siteRow.botProtection
        : 'balanced'
    ) as BotProtection,
  };

  const userAgent = c.req.header('User-Agent') ?? '';
  const cf = c.req.raw.cf as
    | { asn?: number; country?: string; city?: string }
    | undefined;
  const nowSec = Math.floor(Date.now() / 1000);

  const antibotResult = checkAntibot({
    site: siteAntibot,
    pageHostname: parsedUrl.hostname,
    originHeader,
    refererHeader,
    userAgent,
    acceptLanguage: c.req.header('Accept-Language') ?? null,
    secFetchMode: c.req.header('Sec-Fetch-Mode') ?? null,
    secFetchSite: c.req.header('Sec-Fetch-Site') ?? null,
    asn: typeof cf?.asn === 'number' ? cf.asn : null,
  });

  const stub = c.get('trackerDo').getByName(siteRow.id);

  if (antibotResult.blocked) {
    c.executionCtx.waitUntil(
      stub.ingestBotHit(
        {
          siteId: siteRow.id,
          timestamp: nowSec,
          reason: antibotResult.reason,
          uaLabel: antibotResult.uaLabel,
          path: parsedUrl.path,
        },
        instanceConfig.planMode,
        options.bindings.db,
      ),
    );
    return c.body(null, 204);
  }

  const visitorMode: VisitorMode =
    siteRow.visitorMode === 'extended_local' ? 'extended_local' : 'daily_hash';
  const clientIp =
    c.req.header('CF-Connecting-IP') ??
    c.req.header('X-Forwarded-For')?.split(',')[0]?.trim() ??
    '0.0.0.0';

  const cookies = parseCookies(c.req.header('Cookie') ?? undefined);
  const cookieVid =
    cookies[ANON_COOKIE_NAME] && CLIENT_VID_PATTERN.test(cookies[ANON_COOKIE_NAME])
      ? cookies[ANON_COOKIE_NAME]
      : undefined;
  const payloadVid =
    payload.v && CLIENT_VID_PATTERN.test(payload.v) ? payload.v : undefined;

  let effectiveRawVid: string | undefined;
  if (visitorMode === 'extended_local') {
    effectiveRawVid = cookieVid || payloadVid || generateRandomHex(12);
    if (!cookieVid || cookieVid !== effectiveRawVid) {
      c.header(
        'Set-Cookie',
        buildNamedCookieHeader(
          ANON_COOKIE_NAME,
          effectiveRawVid,
          c.req.url,
          ANON_COOKIE_TTL_SEC,
        ),
        { append: true },
      );
    }
  }

  const anonVisitorId = await computeVisitorId({
    siteId: siteRow.id,
    ip: clientIp,
    ua: userAgent,
    dailySalt: instanceConfig.dailySalt,
    jwtSecret: instanceConfig.jwtSecret,
    visitorMode,
    clientVid: effectiveRawVid,
  });

  const hintSecret = instanceConfig.jwtSecret || instanceConfig.dailySalt || 'pulseedge-fallback';
  const existingHint = cookies[USER_HINT_COOKIE_NAME]
    ? await verifyVisitorHint(cookies[USER_HINT_COOKIE_NAME], hintSecret)
    : null;

  let visitorId = anonVisitorId;
  let mergeAnonId: string | undefined;
  let visitorProfile: EnrichedEvent['visitorProfile'];

  if (options.resolveUser) {
    if (payload.t === 'pv' || payload.t === 'id') {
      let resolved = null;
      try {
        resolved = await options.resolveUser({
          request: c.req.raw,
          env: c.env,
          siteId: siteRow.id,
        });
      } catch (err) {
        console.error('[pulseedge] resolveUser failed:', err);
      }

      if (resolved?.userId?.trim()) {
        const cleanUserId = resolved.userId.trim();
        const userVisitorId = await computeIdentifiedVisitorId({
          siteId: siteRow.id,
          userId: cleanUserId,
          jwtSecret: instanceConfig.jwtSecret,
          dailySalt: instanceConfig.dailySalt,
        });

        let name = resolved.name;
        let email = resolved.email;
        let traits = resolved.traits;
        let enrichedAt =
          existingHint && existingHint.v === userVisitorId ? existingHint.e : 0;

        const needsEnrich =
          Boolean(options.enrichUser) &&
          (!existingHint ||
            existingHint.v !== userVisitorId ||
            nowSec - existingHint.e >= options.enrichTtlSec);

        if (needsEnrich && options.enrichUser) {
          try {
            const extra = await options.enrichUser({
              userId: cleanUserId,
              request: c.req.raw,
              env: c.env,
              siteId: siteRow.id,
            });
            if (extra) {
              name = extra.name !== undefined ? extra.name : name;
              email = extra.email !== undefined ? extra.email : email;
              traits = { ...(traits ?? {}), ...(extra.traits ?? {}) };
            }
          } catch (err) {
            console.error('[pulseedge] enrichUser failed:', err);
          }
          enrichedAt = nowSec;
        }

        visitorId = userVisitorId;
        mergeAnonId = anonVisitorId;
        visitorProfile = buildVisitorProfile(cleanUserId, name, email, traits);

        const nextEnrichedAt = enrichedAt || nowSec;
        if (!existingHint || existingHint.v !== userVisitorId || nextEnrichedAt !== existingHint.e) {
          const signedHint = await signVisitorHint(
            { v: userVisitorId, e: nextEnrichedAt },
            hintSecret,
          );
          c.header(
            'Set-Cookie',
            buildNamedCookieHeader(
              USER_HINT_COOKIE_NAME,
              signedHint,
              c.req.url,
              USER_HINT_TTL_SEC,
            ),
            { append: true },
          );
        }
      } else if (existingHint) {
        c.header(
          'Set-Cookie',
          buildNamedCookieHeader(USER_HINT_COOKIE_NAME, '', c.req.url, 0),
          { append: true },
        );
      }
    } else if (existingHint) {
      visitorId = existingHint.v;
    }
  } else if (payload.t === 'id' && options.allowClientIdentify && payload.uid?.trim()) {
    const cleanUserId = payload.uid.trim();
    const userVisitorId = await computeIdentifiedVisitorId({
      siteId: siteRow.id,
      userId: cleanUserId,
      jwtSecret: instanceConfig.jwtSecret,
      dailySalt: instanceConfig.dailySalt,
    });

    const rawProps = payload.p;
    const name = typeof rawProps?.name === 'string' ? rawProps.name : null;
    const email = typeof rawProps?.email === 'string' ? rawProps.email : null;
    const restTraits: Record<string, string | number | boolean> = {};
    if (rawProps) {
      for (const [k, val] of Object.entries(rawProps)) {
        if (k !== 'name' && k !== 'email') {
          restTraits[k] = val;
        }
      }
    }

    visitorId = userVisitorId;
    mergeAnonId = anonVisitorId;
    visitorProfile = buildVisitorProfile(cleanUserId, name, email, restTraits);

    const signedHint = await signVisitorHint(
      { v: userVisitorId, e: nowSec },
      hintSecret,
    );
    c.header(
      'Set-Cookie',
      buildNamedCookieHeader(
        USER_HINT_COOKIE_NAME,
        signedHint,
        c.req.url,
        USER_HINT_TTL_SEC,
      ),
      { append: true },
    );
  } else if (existingHint) {
    visitorId = existingHint.v;
  }

  const uaInfo = parseUserAgent(userAgent);
  const refInfo = classifyReferrer(
    payload.r,
    siteRow.domain,
    siteRow.includeSubdomains === 1,
    parsedUrl.utmSource,
    parsedUrl.utmMedium,
  );

  const eventKind = resolveEventKind(payload.t, payload.k);
  const eventName =
    payload.t === 'ev'
      ? (payload.n?.trim().slice(0, 128) || eventKind)
      : null;

  const enriched: EnrichedEvent = {
    siteId: siteRow.id,
    type: payload.t,
    eventKind,
    eventName,
    propsJson: payload.t === 'ev' ? sanitizePropsJson(payload.p) : null,
    visitorId,
    anonVisitorId: mergeAnonId,
    visitorProfile,
    timestamp: nowSec,
    hostname: parsedUrl.hostname,
    path: parsedUrl.path,
    referrerDomain: refInfo.referrerDomain,
    channel: refInfo.channel,
    utmSource: parsedUrl.utmSource,
    utmMedium: parsedUrl.utmMedium,
    utmCampaign: parsedUrl.utmCampaign,
    country: (cf?.country ?? '').slice(0, 8),
    city: (cf?.city ?? '').slice(0, 128),
    browser: uaInfo.browser,
    os: uaInfo.os,
    device: uaInfo.device,
  };

  await stub.ingestEvent(enriched, instanceConfig.planMode, options.bindings.db);

  if (payload.t === 'pv') {
    const autotrack = safeJsonParse<AutotrackConfig>(
      siteRow.autotrackConfig,
      DEFAULT_AUTOTRACK_CONFIG,
    );
    const responseConfig: TrackerConfigResponse = {
      hb: PLAN_DEFAULTS[instanceConfig.planMode].heartbeatIntervalSec,
      vm: visitorMode,
      at: {
        o: autotrack.outbound ? 1 : 0,
        m: autotrack.messengers ? 1 : 0,
        d: autotrack.downloads ? 1 : 0,
        c: autotrack.contacts ? 1 : 0,
      },
    };
    return c.json(responseConfig, 200);
  }

  return c.body(null, 204);
});
