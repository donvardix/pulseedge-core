import type { VisitorMode } from './types';

export type CollectorEventType = 'pv' | 'hb' | 'leave' | 'ev' | 'id';

export type EventKind =
  | 'pageview'
  | 'custom'
  | 'outbound'
  | 'messenger'
  | 'download'
  | 'contact';

export type BotReason =
  | 'origin_mismatch'
  | 'datacenter_asn'
  | 'known_bot'
  | 'missing_headers';

export type PropValue = string | number | boolean;

export type EventProps = Record<string, PropValue>;

export type EventMap = Record<string, EventProps | undefined>;

export interface CollectorPayload {
  s: string;
  t: CollectorEventType;
  u: string;
  r?: string;
  n?: string;
  k?: EventKind;
  p?: EventProps;
  v?: string;
  uid?: string;
}

export interface VisitorProfileInput {
  externalId: string;
  name?: string | null;
  email?: string | null;
  traitsJson?: string | null;
  traitsHash: string;
}

export interface TrackerAutotrackFlags {
  o: 0 | 1;
  m: 0 | 1;
  d: 0 | 1;
  c: 0 | 1;
}

export interface TrackerConfigResponse {
  hb: number;
  vm: VisitorMode;
  at: TrackerAutotrackFlags;
}

export interface EnrichedEvent {
  siteId: string;
  type: CollectorEventType;
  eventKind: EventKind;
  eventName: string | null;
  propsJson: string | null;
  visitorId: string;
  timestamp: number;
  hostname: string;
  path: string;
  referrerDomain: string;
  channel: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  country: string;
  city: string;
  browser: string;
  os: string;
  device: string;
  /** When true, skips updating activeVisitors (e.g. backend webhook events). */
  skipRealtime?: boolean;
  /** When 'event_only', skips creating a synthetic session if no active session exists. */
  sessionMode?: 'attach' | 'event_only';
  /** Pre-login anonymous visitorId to merge into visitorId when identifying. */
  anonVisitorId?: string;
  /** Identified user profile to sync to D1 if traitsHash changed. */
  visitorProfile?: VisitorProfileInput;
}

export interface BotHitInput {
  siteId: string;
  timestamp: number;
  reason: BotReason;
  uaLabel: string;
  path: string;
}
