import type { EventMap } from 'pulseedge-core/shared';

export interface SiteEvents extends EventMap {
  cta_clicked: { location: string; label?: string };
  checkout_completed: { plan: string; amount: number; billing?: string };
  contact_submitted: { topic: string };
  newsletter_subscribed: { source: string };
  feature_explored: { feature: string; tab: string };
}
