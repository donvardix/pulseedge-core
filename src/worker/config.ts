import type { AnalyticsFilters, Granularity } from '../shared/analytics';
import type {
  CustomIconName,
  CustomPageMeta,
  CustomWidgetPayload,
  CustomWidgetSpec,
} from '../shared/custom-widgets';
import type {
  AutotrackConfig,
  BotProtection,
  PlanMode,
  VisitorMode,
} from '../shared/types';
import type { Database } from './db/client';
import type { SiteTrackerDO } from './durable/SiteTrackerDO';

export interface PulseEdgeEnv {
  ANALYTICS_DB?: D1Database;
  ANALYTICS_DO?: DurableObjectNamespace<SiteTrackerDO>;
  /** Fallback binding names for standalone pulseedge-analytics compatibility */
  DB?: D1Database;
  SITE_TRACKER?: DurableObjectNamespace<SiteTrackerDO>;
  PULSEEDGE_ADMIN_USER?: string;
  PULSEEDGE_ADMIN_PASSWORD?: string;
  PULSEEDGE_JWT_SECRET?: string;
  PE_DEV_AUTOLOGIN?: string;
}

export interface PulseEdgeDefaultSite {
  id?: string;
  name: string;
  domain: string;
  allowedOrigins?: string[];
  includeSubdomains?: boolean;
  allowLocalhost?: boolean;
  visitorMode?: VisitorMode;
  botProtection?: BotProtection;
  autotrackConfig?: Partial<AutotrackConfig>;
}

export interface PulseEdgeBindingsConfig {
  db?: string;
  do?: string;
}

export interface CustomTableQueryParams {
  search: string;
  sortBy: string;
  sortDir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export interface CustomWidgetContext {
  db: Database;
  d1: D1Database;
  siteId: string;
  fromSec: number;
  toSec: number;
  prevFromSec: number;
  prevToSec: number;
  fromYmd: string;
  toYmd: string;
  prevFromYmd: string;
  prevToYmd: string;
  granularity: Granularity;
  filters: AnalyticsFilters;
  retentionNotice: string | null;
  table: CustomTableQueryParams;
}

export type CustomPageContext = CustomWidgetContext;

export interface CustomWidgetDefinition {
  id: string;
  title: string;
  subtitle?: string;
  query: (ctx: CustomWidgetContext) => Promise<CustomWidgetPayload>;
}

export type CustomPageQueryResult =
  | CustomWidgetSpec[]
  | {
      blocks: CustomWidgetSpec[];
      retentionNotice?: string | null;
    };

export interface CustomPageDefinition {
  id: string;
  title: string;
  subtitle?: string;
  icon?: CustomIconName;
  section?: string;
  query: (ctx: CustomPageContext) => Promise<CustomPageQueryResult>;
}

export function toCustomPageMetas(pages: readonly CustomPageDefinition[]): CustomPageMeta[] {
  return pages.map((p) => ({
    id: p.id,
    title: p.title,
    subtitle: p.subtitle,
    icon: p.icon,
    section: p.section,
  }));
}

export type UserTraitValue = string | number | boolean | null;

export interface ResolvedUser {
  userId: string;
  name?: string | null;
  email?: string | null;
  traits?: Record<string, UserTraitValue>;
}

export interface ResolveUserContext {
  request: Request;
  env: PulseEdgeEnv;
  siteId: string;
}

export type ResolveUserFn = (
  ctx: ResolveUserContext,
) => ResolvedUser | null | Promise<ResolvedUser | null>;

export interface EnrichUserContext extends ResolveUserContext {
  userId: string;
}

export type EnrichUserFn = (
  ctx: EnrichUserContext,
) => Omit<ResolvedUser, 'userId'> | null | Promise<Omit<ResolvedUser, 'userId'> | null>;

export interface CreatePulseEdgeOptions {
  basePath?: string;
  authMode?: 'auto' | 'env-secret' | 'db-setup';
  planMode?: PlanMode;
  rawRetentionDays?: number;
  defaultSite?: PulseEdgeDefaultSite;
  bindings?: PulseEdgeBindingsConfig;
  customStats?: CustomWidgetDefinition[];
  customPages?: CustomPageDefinition[];
  resolveUser?: ResolveUserFn;
  enrichUser?: EnrichUserFn;
  enrichTtlSec?: number;
  allowClientIdentify?: boolean;
  trackerAppend?: string;
  keepQueryParams?: string[];
}

export interface NormalizedPulseEdgeOptions {
  basePath: string;
  authMode: 'auto' | 'env-secret' | 'db-setup';
  planMode: PlanMode;
  rawRetentionDays?: number;
  defaultSite?: PulseEdgeDefaultSite;
  bindings: Required<PulseEdgeBindingsConfig>;
  customStats: CustomWidgetDefinition[];
  customPages: CustomPageDefinition[];
  resolveUser?: ResolveUserFn;
  enrichUser?: EnrichUserFn;
  enrichTtlSec: number;
  allowClientIdentify: boolean;
  trackerAppend?: string;
  keepQueryParams: string[];
}

function normalizeKeepQueryParams(raw?: readonly string[]): string[] {
  if (!raw || raw.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = item.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.sort();
}

export function normalizeBasePath(raw = '/pulseedge-analytics'): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '/') {
    return '';
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.replace(/\/+$/, '');
}

export function normalizeOptions(options: CreatePulseEdgeOptions = {}): NormalizedPulseEdgeOptions {
  return {
    basePath: normalizeBasePath(options.basePath),
    authMode: options.authMode ?? 'auto',
    planMode: options.planMode ?? 'free',
    rawRetentionDays: options.rawRetentionDays,
    defaultSite: options.defaultSite,
    bindings: {
      db: options.bindings?.db ?? 'ANALYTICS_DB',
      do: options.bindings?.do ?? 'ANALYTICS_DO',
    },
    customStats: options.customStats ?? [],
    customPages: options.customPages ?? [],
    resolveUser: options.resolveUser,
    enrichUser: options.enrichUser,
    enrichTtlSec: options.enrichTtlSec ?? 3600,
    allowClientIdentify: options.allowClientIdentify ?? false,
    trackerAppend: options.trackerAppend?.trim() ? options.trackerAppend : undefined,
    keepQueryParams: normalizeKeepQueryParams(options.keepQueryParams),
  };
}

export function resolveD1Database(
  env: PulseEdgeEnv,
  bindings?: PulseEdgeBindingsConfig,
): D1Database {
  const preferred = bindings?.db ?? 'ANALYTICS_DB';
  const candidate = (
    preferred === 'ANALYTICS_DB'
      ? (env.ANALYTICS_DB ?? env.DB)
      : (env as unknown as Record<string, unknown>)[preferred]
  ) as D1Database | undefined;
  if (!candidate) {
    const suffix = preferred === 'ANALYTICS_DB' ? ' (or fallback "DB")' : '';
    throw new Error(
      `PulseEdge D1 database binding "${preferred}"${suffix} is missing in Worker env`,
    );
  }
  return candidate;
}

export function resolveTrackerDO(
  env: PulseEdgeEnv,
  bindings?: PulseEdgeBindingsConfig,
): DurableObjectNamespace<SiteTrackerDO> {
  const preferred = bindings?.do ?? 'ANALYTICS_DO';
  const candidate = (
    preferred === 'ANALYTICS_DO'
      ? (env.ANALYTICS_DO ?? env.SITE_TRACKER)
      : (env as unknown as Record<string, unknown>)[preferred]
  ) as DurableObjectNamespace<SiteTrackerDO> | undefined;
  if (!candidate) {
    const suffix = preferred === 'ANALYTICS_DO' ? ' (or fallback "SITE_TRACKER")' : '';
    throw new Error(
      `PulseEdge Durable Object binding "${preferred}"${suffix} is missing in Worker env`,
    );
  }
  return candidate;
}
