import {
  createPulseEdge,
  SiteTrackerDO,
  type PulseEdgeEnv,
} from 'pulseedge-core/worker';
import { customPages } from './custom-pages';

export { SiteTrackerDO };

export const pulseedge = createPulseEdge({
  basePath: '/pulseedge-analytics',
  planMode: 'free',
  defaultSite: {
    name: 'My Site',
    domain: 'example.com',
    allowLocalhost: true,
  },
  customPages,
  trackerAppend: '/* playground bridge */\nwindow.__pePlaygroundBridge = true;',
});

export async function runAnalyticsCron(env: PulseEdgeEnv, ctx: ExecutionContext): Promise<void> {
  await pulseedge.cron(env, ctx);
}
