import type { CustomPageMeta } from './custom-widgets';

export type PlanMode = 'free' | 'paid';

export type AuthMode = 'password' | 'cf_access' | 'both';

export type CoreAuthMode = 'env-secret' | 'db-setup';

export type VisitorMode = 'daily_hash' | 'extended_local';

export type BotProtection = 'strict' | 'balanced' | 'off';

export interface AutotrackConfig {
  outbound: boolean;
  messengers: boolean;
  downloads: boolean;
  contacts: boolean;
}

export const DEFAULT_AUTOTRACK_CONFIG: AutotrackConfig = {
  outbound: true,
  messengers: true,
  downloads: true,
  contacts: true,
};

export interface PlanProfile {
  doFlushIntervalSec: number;
  heartbeatIntervalSec: number;
  defaultRetentionDays: number;
  minRetentionDays: number;
  maxRetentionDays: number;
}

export const PLAN_DEFAULTS: Record<PlanMode, PlanProfile> = {
  free: {
    doFlushIntervalSec: 60,
    heartbeatIntervalSec: 60,
    defaultRetentionDays: 7,
    minRetentionDays: 3,
    maxRetentionDays: 14,
  },
  paid: {
    doFlushIntervalSec: 15,
    heartbeatIntervalSec: 15,
    defaultRetentionDays: 90,
    minRetentionDays: 30,
    maxRetentionDays: 365,
  },
};

export interface SiteRecord {
  id: string;
  name: string;
  domain: string;
  allowedOrigins: string[];
  includeSubdomains: boolean;
  allowLocalhost: boolean;
  visitorMode: VisitorMode;
  botProtection: BotProtection;
  autotrackConfig: AutotrackConfig;
  createdAt: number;
}

export interface AuthStatusResponse {
  coreAuthMode: CoreAuthMode;
  requiresUsername: boolean;
  setupCompleted: boolean;
  authMode: AuthMode;
  authenticated: boolean;
  planMode: PlanMode;
  hasCustomWidgets?: boolean;
  customPages?: CustomPageMeta[];
}
