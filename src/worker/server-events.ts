import type { EnrichedEvent, EventMap, EventProps } from '../shared/tracker';
import type { PlanMode } from '../shared/types';
import {
  resolveD1Database,
  resolveTrackerDO,
  type PulseEdgeBindingsConfig,
  type PulseEdgeEnv,
} from './config';
import { createDb } from './db/client';
import { sites } from './db/schema';

export interface ServerEventInput<TProps extends EventProps | undefined = EventProps> {
  siteId?: string;
  name: string;
  path?: string;
  props?: TProps;
  visitorId?: string;
  country?: string;
  city?: string;
  referrerDomain?: string;
  channel?: string;
  timestamp?: number;
  /** When true, creates a new session if no active session exists for visitorId (default: false). */
  createSession?: boolean;
}

export interface TrackServerEventOptions {
  bindings?: PulseEdgeBindingsConfig;
  planMode?: PlanMode;
  defaultSiteId?: string;
}

function sanitizeServerProps(props: EventProps | undefined): string | null {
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

/**
 * Records a server-side business event directly into SiteTrackerDO (bypasses adblockers).
 */
export async function trackServerEvent<
  TEvents extends EventMap = EventMap,
  K extends keyof TEvents & string = keyof TEvents & string,
>(
  env: PulseEdgeEnv,
  input: Omit<ServerEventInput<TEvents[K]>, 'name'> & { name: K },
  options?: TrackServerEventOptions,
): Promise<void> {
  const trackerDo = resolveTrackerDO(env, options?.bindings);
  let siteId = input.siteId?.trim() || options?.defaultSiteId?.trim();

  if (!siteId) {
    const db = createDb(resolveD1Database(env, options?.bindings));
    const [firstSite] = await db.select({ id: sites.id }).from(sites).limit(1);
    siteId = firstSite?.id ?? 'pe_default';
  }

  const nowSec = input.timestamp ?? Math.floor(Date.now() / 1000);
  const visitorId = input.visitorId?.trim() || 'server';

  const enriched: EnrichedEvent = {
    siteId,
    type: 'ev',
    eventKind: 'custom',
    eventName: input.name.trim().slice(0, 128) || 'custom',
    propsJson: sanitizeServerProps(input.props as EventProps | undefined),
    visitorId,
    timestamp: nowSec,
    hostname: '',
    path: input.path?.trim().slice(0, 512) || '/',
    referrerDomain: input.referrerDomain?.trim() || '',
    channel: input.channel?.trim() || 'Server',
    utmSource: '',
    utmMedium: '',
    utmCampaign: '',
    country: (input.country ?? '').slice(0, 8),
    city: (input.city ?? '').slice(0, 128),
    browser: 'Server',
    os: 'Server',
    device: 'Server',
    skipRealtime: true,
    sessionMode: input.createSession ? 'attach' : 'event_only',
  };

  const stub = trackerDo.getByName(siteId);
  await stub.ingestEvent(enriched, options?.planMode ?? 'free', options?.bindings?.db);
}
