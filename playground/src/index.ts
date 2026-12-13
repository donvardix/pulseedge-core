import { trackServerEvent, type PulseEdgeEnv } from 'pulseedge-core/worker';
import { pulseedge, runAnalyticsCron, SiteTrackerDO } from '../modules/analytics';
import type { SiteEvents } from '../modules/analytics/events';
import { renderPage, type PageRoute } from './pages';

export { SiteTrackerDO };

interface HostEnv extends PulseEdgeEnv {
  DB: D1Database;
}

const PAGE_ROUTES = new Set<PageRoute>(['/', '/features', '/pricing', '/docs', '/contact']);

async function readJsonBody<T>(request: Request): Promise<Partial<T>> {
  try {
    const contentType = request.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {};
    }
    return (await request.json()) as Partial<T>;
  } catch {
    return {};
  }
}

export default {
  async fetch(request: Request, env: HostEnv, ctx: ExecutionContext): Promise<Response> {
    return pulseedge.wrap(request, env, ctx, async () => {
      const url = new URL(request.url);
      const { pathname } = url;

      if (request.method === 'GET' && pathname === '/redirect-test') {
        return new Response('Redirecting...', {
          status: 302,
          headers: {
            Location: '/pricing',
            'Content-Type': 'text/html; charset=utf-8',
          },
        });
      }

      if (request.method === 'GET' && pathname === '/cached-html') {
        const cache = caches.default;
        let cached = await cache.match(request);
        if (!cached) {
          const fresh = new Response(
            '<!doctype html><html><head><title>Cached</title></head><body><h1>Cached HTML</h1></body></html>',
            {
              status: 200,
              headers: [
                ['Content-Type', 'text/html; charset=utf-8'],
                ['Cache-Control', 'public, max-age=60'],
                ['X-Playground-Cache', 'seeded'],
              ],
            },
          );
          await cache.put(request, fresh);
          cached = (await cache.match(request)) ?? new Response('Cache miss', { status: 500 });
        }
        return cached;
      }

      if (request.method === 'GET' && pathname === '/cookie-html') {
        return new Response(
          '<!doctype html><html><head><title>Cookie</title></head><body><h1>Cookie HTML</h1></body></html>',
          {
            status: 200,
            headers: [
              ['Content-Type', 'text/html; charset=utf-8'],
              ['Set-Cookie', 'pe_test_a=1; Path=/'],
              ['Set-Cookie', 'pe_test_b=2; Path=/; HttpOnly'],
            ],
          },
        );
      }

    if (request.method === 'POST' && pathname === '/api/checkout') {
      const body = await readJsonBody<{ plan?: string; amount?: number; billing?: string }>(request);
      const plan = typeof body.plan === 'string' && body.plan.trim() ? body.plan.trim() : 'pro';
      const amount = typeof body.amount === 'number' && Number.isFinite(body.amount) ? body.amount : 49;
      const billing = body.billing === 'annual' ? 'annual' : 'monthly';

      ctx.waitUntil(
        trackServerEvent<SiteEvents>(
          env,
          {
            name: 'checkout_completed',
            path: '/api/checkout',
            props: { plan, amount, billing },
          },
          { planMode: 'free' },
        ),
      );
      return Response.json({ ok: true, tracked: 'checkout_completed', plan, amount, billing });
    }

    if (request.method === 'POST' && pathname === '/api/server-event') {
      const body = await readJsonBody<{ plan?: string; amount?: number; path?: string }>(request);
      const plan = typeof body.plan === 'string' && body.plan.trim() ? body.plan.trim() : 'pro';
      const amount = typeof body.amount === 'number' && Number.isFinite(body.amount) ? body.amount : 49;
      const eventPath = typeof body.path === 'string' && body.path.startsWith('/') ? body.path : '/api/checkout';

      ctx.waitUntil(
        trackServerEvent<SiteEvents>(
          env,
          {
            name: 'checkout_completed',
            path: eventPath,
            props: { plan, amount },
          },
          { planMode: 'free' },
        ),
      );
      return Response.json({ ok: true, tracked: 'checkout_completed', path: eventPath, plan, amount });
    }

    if (request.method === 'POST' && pathname === '/api/newsletter') {
      const body = await readJsonBody<{ email?: string; source?: string }>(request);
      const email = typeof body.email === 'string' ? body.email.trim() : '';
      if (!email || !email.includes('@')) {
        return Response.json({ ok: false, error: 'Please provide a valid email address.' }, { status: 400 });
      }
      const source = typeof body.source === 'string' && body.source.trim() ? body.source.trim() : 'home_banner';

      ctx.waitUntil(
        trackServerEvent<SiteEvents>(
          env,
          {
            name: 'newsletter_subscribed',
            path: '/api/newsletter',
            props: { source },
          },
          { planMode: 'free' },
        ),
      );
      return Response.json({ ok: true, tracked: 'newsletter_subscribed', source });
    }

    if (request.method === 'POST' && pathname === '/api/contact') {
      const body = await readJsonBody<{ name?: string; email?: string; topic?: string; message?: string }>(request);
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const email = typeof body.email === 'string' ? body.email.trim() : '';
      const topic = typeof body.topic === 'string' && body.topic.trim() ? body.topic.trim() : 'sales';
      const message = typeof body.message === 'string' ? body.message.trim() : '';

      if (name.length < 2 || !email.includes('@') || message.length < 10) {
        return Response.json({ ok: false, error: 'Please complete all required fields.' }, { status: 400 });
      }

      ctx.waitUntil(
        trackServerEvent<SiteEvents>(
          env,
          {
            name: 'contact_submitted',
            path: '/contact',
            props: { topic },
          },
          { planMode: 'free' },
        ),
      );
      return Response.json({ ok: true, tracked: 'contact_submitted', topic });
    }

    if (request.method === 'GET' && pathname === '/assets/sample-report.pdf') {
      const dummyPdf = '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n';
      return new Response(dummyPdf, {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="pulseedge-sample-report.pdf"',
        },
      });
    }

    if (request.method === 'GET' && pathname === '/assets/telemetry-export.csv') {
      const csv = 'event,path,count\npageview,/,42\ncta_clicked,/pricing,12\ncheckout_completed,/api/checkout,5\n';
      return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="telemetry-export.csv"',
        },
      });
    }

      const route: PageRoute = PAGE_ROUTES.has(pathname as PageRoute) ? (pathname as PageRoute) : '/';
      return new Response(renderPage(route, pathname + url.search), {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    });
  },

  async scheduled(_controller: ScheduledController, env: HostEnv, ctx: ExecutionContext): Promise<void> {
    await runAnalyticsCron(env, ctx);
  },
} satisfies ExportedHandler<HostEnv>;
