import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  ChevronDown,
  FileText,
  History,
  Layers,
  LogOut,
  Menu,
  Plus,
  Settings,
  Shield,
  Sparkles,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router';
import type { FilterKey, PulseResponse } from '../shared/analytics';
import type { CustomPageMeta } from '../shared/custom-widgets';
import type { AuthMode, AuthStatusResponse, PlanMode, SiteRecord } from '../shared/types';
import { ModalDialog } from './components/Drawer';
import { FilterBar } from './components/FilterBar';
import { t } from './i18n';
import { ApiError, apiFetch } from './lib/api';
import { renderCustomIcon } from './lib/customIcons';
import type { QueryState } from './lib/format';
import { getBasePath, getRuntimeCustomPages, hasRuntimeCustomWidgets } from './lib/runtime';
import { BotsView } from './views/BotsView';
import { CustomPageView } from './views/CustomPageView';
import { CustomView } from './views/CustomView';
import { EventsView } from './views/EventsView';
import { OverviewView } from './views/OverviewView';
import { PagesView } from './views/PagesView';
import { SessionsView } from './views/SessionsView';
import { SettingsView } from './views/SettingsView';
import { UserDetailView } from './views/UserDetailView';
import { UsersView } from './views/UsersView';

function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-pe-bg text-sm text-zinc-400">
      <div className="flex items-center gap-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-pe-emerald" />
        <span>{t('common.loading')}</span>
      </div>
    </div>
  );
}

function SetupPage({
  authStatus,
  onCompleted,
}: {
  authStatus: AuthStatusResponse;
  onCompleted: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const [planMode, setPlanMode] = useState<PlanMode>('free');
  const [authMode, setAuthMode] = useState<AuthMode>('password');
  const [password, setPassword] = useState('');
  const [cfAccessTeamDomain, setCfAccessTeamDomain] = useState('');
  const [cfAccessAud, setCfAccessAud] = useState('');
  const [siteName, setSiteName] = useState('');
  const [siteDomain, setSiteDomain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (authStatus.coreAuthMode === 'env-secret' || authStatus.setupCompleted) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/setup', {
        method: 'POST',
        body: JSON.stringify({
          planMode,
          authMode,
          password: authMode !== 'cf_access' ? password : undefined,
          cfAccessTeamDomain: authMode !== 'password' ? cfAccessTeamDomain : undefined,
          cfAccessAud: authMode !== 'password' ? cfAccessAud : undefined,
          siteName,
          siteDomain,
        }),
      });
      await onCompleted();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('setup.failed'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-pe-bg px-4 py-10">
      <div className="w-full max-w-lg rounded-xl border border-pe-border bg-pe-surface p-6">
        <div className="mb-6 flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-pe-emerald/15 text-pe-emerald">
            <Activity className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-zinc-100">{t('setup.title')}</h1>
            <p className="text-xs text-zinc-400">{t('setup.subtitle')}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              {t('setup.planLabel')}
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(['free', 'paid'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPlanMode(mode)}
                  className={`rounded-lg border px-3 py-2.5 text-left text-xs transition-colors ${
                    planMode === mode
                      ? 'border-pe-emerald bg-pe-emerald/10 text-zinc-100'
                      : 'border-pe-border bg-pe-input text-zinc-400 hover:border-pe-border-hover'
                  }`}
                >
                  <div className="font-semibold uppercase text-pe-emerald">{mode}</div>
                  <div className="mt-0.5 text-[13px] text-zinc-400">
                    {mode === 'free' ? t('setup.planFree') : t('setup.planPaid')}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              {t('setup.authLabel')}
            </label>
            <select
              value={authMode}
              onChange={(e) => setAuthMode(e.target.value as AuthMode)}
              className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-sm text-zinc-100 outline-none focus:border-pe-emerald"
            >
              <option value="password">{t('setup.authPassword')}</option>
              <option value="cf_access">{t('setup.authCfAccess')}</option>
              <option value="both">{t('setup.authBoth')}</option>
            </select>
          </div>

          {authMode !== 'cf_access' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                {t('setup.passwordLabel')}
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-sm text-zinc-100 outline-none focus:border-pe-emerald"
              />
            </div>
          )}

          {authMode !== 'password' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  {t('setup.cfDomainLabel')}
                </label>
                <input
                  type="text"
                  required
                  placeholder={t('setup.cfDomainPlaceholder')}
                  value={cfAccessTeamDomain}
                  onChange={(e) => setCfAccessTeamDomain(e.target.value)}
                  className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-sm text-zinc-100 outline-none focus:border-pe-emerald"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  {t('setup.cfAudLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={cfAccessAud}
                  onChange={(e) => setCfAccessAud(e.target.value)}
                  className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-sm text-zinc-100 outline-none focus:border-pe-emerald"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                {t('setup.siteNameLabel')}
              </label>
              <input
                type="text"
                required
                placeholder={t('setup.siteNamePlaceholder')}
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-sm text-zinc-100 outline-none focus:border-pe-emerald"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                {t('setup.siteDomainLabel')}
              </label>
              <input
                type="text"
                required
                placeholder={t('setup.siteDomainPlaceholder')}
                value={siteDomain}
                onChange={(e) => setSiteDomain(e.target.value)}
                className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-sm text-zinc-100 outline-none focus:border-pe-emerald"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-pe-negative/40 bg-pe-negative/10 px-3 py-2 text-xs text-pe-negative">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-pe-emerald px-4 py-2.5 text-sm font-medium text-zinc-950 transition-colors hover:bg-pe-teal disabled:opacity-50"
          >
            {submitting ? t('setup.submitting') : t('setup.submit')}
          </button>
        </form>
      </div>
    </div>
  );
}

function LoginPage({
  authStatus,
  onLoggedIn,
}: {
  authStatus: AuthStatusResponse;
  onLoggedIn: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!authStatus.setupCompleted) {
    return <Navigate to="/setup" replace />;
  }
  if (authStatus.authenticated) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: authStatus.requiresUsername ? username : undefined,
          password,
        }),
      });
      await onLoggedIn();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('login.failed'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-pe-bg px-4">
      <div className="w-full max-w-sm rounded-xl border border-pe-border bg-pe-surface p-6">
        <div className="mb-5 flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-pe-emerald/15 text-pe-emerald">
            <Shield className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-zinc-100">{t('login.title')}</h1>
            <p className="text-xs text-zinc-400">{t('login.subtitle')}</p>
          </div>
        </div>

        {authStatus.authMode === 'cf_access' ? (
          <div className="rounded-lg border border-pe-border bg-pe-input p-3 text-xs text-zinc-300">
            {t('login.cfAccessHint')}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {authStatus.requiresUsername && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  {t('login.usernameLabel')}
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-sm text-zinc-100 outline-none focus:border-pe-emerald"
                />
              </div>
            )}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                {t('login.passwordLabel')}
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-sm text-zinc-100 outline-none focus:border-pe-emerald"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-pe-negative/40 bg-pe-negative/10 px-3 py-2 text-xs text-pe-negative">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-pe-emerald px-4 py-2 text-sm font-medium text-zinc-950 transition-colors hover:bg-pe-teal disabled:opacity-50"
            >
              {submitting ? t('login.submitting') : t('login.submit')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

const TRAFFIC_NAV = [
  { to: '/', key: 'nav.overview' as const, icon: BarChart3 },
  { to: '/pages', key: 'nav.pages' as const, icon: FileText },
  { to: '/bots', key: 'nav.bots' as const, icon: Bot },
];

const BEHAVIOR_NAV = [
  { to: '/sessions', key: 'nav.sessions' as const, icon: History },
  { to: '/users', key: 'nav.users' as const, icon: Users },
  { to: '/events', key: 'nav.events' as const, icon: Sparkles },
];

function UserDetailRoute({
  apiBase,
  query,
  onRetentionNotice,
  liveVersion,
}: {
  apiBase: string;
  query: QueryState;
  onRetentionNotice: (msg: string | null) => void;
  liveVersion: number;
}) {
  const { visitorId = '' } = useParams();
  const navigate = useNavigate();
  return (
    <UserDetailView
      visitorId={decodeURIComponent(visitorId)}
      apiBase={apiBase}
      query={query}
      onRetentionNotice={onRetentionNotice}
      onBack={() => navigate('/users')}
      liveVersion={liveVersion}
    />
  );
}

function CustomPageRoute({
  customPages,
  siteId,
  query,
  onToggleFilter,
  onRetentionNotice,
  liveVersion,
}: {
  customPages: CustomPageMeta[];
  siteId: string;
  query: QueryState;
  onToggleFilter: (key: FilterKey, value: string) => void;
  onRetentionNotice: (msg: string | null) => void;
  liveVersion: number;
}) {
  const { pageId = '' } = useParams();
  const decodedId = decodeURIComponent(pageId);
  const pageMeta = customPages.find((p) => p.id === decodedId);
  if (!pageMeta) {
    return (
      <div className="rounded-xl border border-pe-border bg-pe-surface p-8 text-center text-xs text-zinc-400">
        {t('custom.pageNotFound')}
      </div>
    );
  }
  return (
    <CustomPageView
      pageMeta={pageMeta}
      siteId={siteId}
      query={query}
      onToggleFilter={onToggleFilter}
      onRetentionNotice={onRetentionNotice}
      liveVersion={liveVersion}
    />
  );
}

function DashboardShell({
  authStatus,
  onAuthRefresh,
}: {
  authStatus: AuthStatusResponse;
  onAuthRefresh: () => Promise<void>;
}) {
  const location = useLocation();
  const [sites, setSites] = useState<SiteRecord[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>('');
  const [loadingSites, setLoadingSites] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [addSiteOpen, setAddSiteOpen] = useState(false);
  const [newSiteName, setNewSiteName] = useState('');
  const [newSiteDomain, setNewSiteDomain] = useState('');
  const [newSiteError, setNewSiteError] = useState<string | null>(null);

  const [onlineCount, setOnlineCount] = useState(0);
  const [dataVersion, setDataVersion] = useState(0);
  const [botsVersion, setBotsVersion] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const shouldFlushRef = useRef(true);
  const lastPulseRef = useRef<{
    siteId: string;
    version: number;
    botsVersion: number;
  } | null>(null);
  const [retentionNotice, setRetentionNotice] = useState<string | null>(null);
  const [query, setQuery] = useState<QueryState>({
    period: '7d',
    offset: 0,
    granularity: 'day',
    customFrom: '',
    customTo: '',
    filters: {},
  });

  const loadSites = useCallback(async (preferSiteId?: string) => {
    setLoadingSites(true);
    try {
      const data = await apiFetch<{ sites: SiteRecord[] }>('/api/sites');
      setSites(data.sites);
      setSelectedSiteId((prev) => {
        if (preferSiteId && data.sites.some((s) => s.id === preferSiteId)) {
          return preferSiteId;
        }
        return prev && data.sites.some((s) => s.id === prev) ? prev : (data.sites[0]?.id ?? '');
      });
    } finally {
      setLoadingSites(false);
    }
  }, []);

  useEffect(() => {
    if (authStatus.setupCompleted && authStatus.authenticated) {
      void loadSites();
    }
  }, [authStatus.authenticated, authStatus.setupCompleted, loadSites]);

  useEffect(() => {
    const shouldFlush = location.pathname !== '/settings';
    shouldFlushRef.current = shouldFlush;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'mode', flush: shouldFlush }));
    }
  }, [location.pathname]);

  useEffect(() => {
    if (!selectedSiteId || !authStatus.authenticated) return;
    lastPulseRef.current = null;

    const applyPulse = (res: PulseResponse) => {
      setOnlineCount((prev) => (prev === res.onlineCount ? prev : res.onlineCount));
      const prev = lastPulseRef.current;
      if (!prev || prev.siteId !== selectedSiteId) {
        lastPulseRef.current = {
          siteId: selectedSiteId,
          version: res.version,
          botsVersion: res.botsVersion,
        };
        return;
      }
      if (res.version !== prev.version) {
        prev.version = res.version;
        setDataVersion((v) => v + 1);
      }
      if (res.botsVersion !== prev.botsVersion) {
        prev.botsVersion = res.botsVersion;
        setBotsVersion((v) => v + 1);
      }
    };

    let cancelled = false;
    let reconnectTimer: number | undefined;
    let pingTimer: number | undefined;
    let fallbackTimer: number | undefined;
    let backoffMs = 1000;

    const stopPing = () => {
      if (pingTimer !== undefined) {
        window.clearInterval(pingTimer);
        pingTimer = undefined;
      }
    };

    const stopFallbackPoll = () => {
      if (fallbackTimer !== undefined) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
      }
    };

    const scheduleFallbackPoll = () => {
      if (cancelled || fallbackTimer !== undefined) return;
      const runPoll = async () => {
        fallbackTimer = undefined;
        if (cancelled || wsRef.current?.readyState === WebSocket.OPEN) return;
        if (document.visibilityState === 'visible') {
          try {
            const res = await apiFetch<PulseResponse>(
              `/api/sites/${selectedSiteId}/pulse?flush=${shouldFlushRef.current ? '1' : '0'}`,
            );
            if (!cancelled) applyPulse(res);
          } catch {
            // Ignore transient poll errors
          }
        }
        if (!cancelled && wsRef.current?.readyState !== WebSocket.OPEN) {
          fallbackTimer = window.setTimeout(() => void runPoll(), 2000);
        }
      };
      fallbackTimer = window.setTimeout(() => void runPoll(), 2000);
    };

    const connectWs = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const base = getBasePath();
      const wsUrl = `${proto}//${window.location.host}${base}/api/sites/${encodeURIComponent(selectedSiteId)}/ws?flush=${shouldFlushRef.current ? '1' : '0'}`;

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        scheduleFallbackPoll();
        return;
      }

      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) {
          ws.close(1000, 'Unmounted');
          return;
        }
        backoffMs = 1000;
        stopFallbackPoll();
        stopPing();
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN && document.visibilityState === 'visible') {
            ws.send('ping');
          }
        }, 30_000);
      };

      ws.onmessage = (ev) => {
        if (cancelled || typeof ev.data !== 'string' || ev.data === 'pong') return;
        try {
          const parsed = JSON.parse(ev.data) as Partial<PulseResponse> & { type?: string };
          if (
            parsed.type === 'pulse' &&
            typeof parsed.version === 'number' &&
            typeof parsed.botsVersion === 'number' &&
            typeof parsed.onlineCount === 'number'
          ) {
            applyPulse({
              version: parsed.version,
              botsVersion: parsed.botsVersion,
              onlineCount: parsed.onlineCount,
            });
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      ws.onerror = () => {
        // Close handler handles backoff + fallback polling
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        stopPing();
        if (cancelled) return;
        scheduleFallbackPoll();
        const delay = backoffMs;
        backoffMs = Math.min(backoffMs * 2, 10_000);
        reconnectTimer = window.setTimeout(connectWs, delay);
      };
    };

    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'sync' }));
      }
    };

    connectWs();
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      stopPing();
      stopFallbackPoll();
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      document.removeEventListener('visibilitychange', onVis);
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close(1000, 'Cleanup');
      }
    };
  }, [selectedSiteId, authStatus.authenticated]);

  useEffect(() => {
    setRetentionNotice(null);
  }, [location.pathname, selectedSiteId]);

  if (!authStatus.setupCompleted) {
    return <Navigate to="/setup" replace />;
  }
  if (!authStatus.authenticated) {
    return <Navigate to="/login" replace />;
  }

  const activeSite = sites.find((s) => s.id === selectedSiteId) ?? null;
  const apiBase = activeSite ? `/api/sites/${activeSite.id}` : '';

  function handleToggleFilter(key: FilterKey, value: string) {
    setQuery((prev) => {
      const next = { ...prev.filters };
      if (next[key] === value) delete next[key];
      else next[key] = value;
      return { ...prev, filters: next };
    });
  }

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    await onAuthRefresh();
  }

  async function handleCreateSite(e: FormEvent) {
    e.preventDefault();
    setNewSiteError(null);
    try {
      const res = await apiFetch<{ site: SiteRecord }>('/api/sites', {
        method: 'POST',
        body: JSON.stringify({ name: newSiteName, domain: newSiteDomain }),
      });
      setNewSiteName('');
      setNewSiteDomain('');
      setAddSiteOpen(false);
      await loadSites(res.site.id);
    } catch (err) {
      setNewSiteError(err instanceof ApiError ? err.message : t('site.createFailed'));
    }
  }

  const showCustomTab = Boolean(authStatus.hasCustomWidgets || hasRuntimeCustomWidgets());
  const runtimeCustomPages = getRuntimeCustomPages();
  const customPages =
    authStatus.customPages && authStatus.customPages.length > 0
      ? authStatus.customPages
      : runtimeCustomPages;

  const defaultExtSection = t('nav.section.extensions');
  const customNavSections: Array<{
    title: string;
    items: Array<{ to: string; label: string; icon: ReactNode }>;
  }> = [];

  for (const page of customPages) {
    const sectionTitle = page.section?.trim() || defaultExtSection;
    let group = customNavSections.find((s) => s.title === sectionTitle);
    if (!group) {
      group = { title: sectionTitle, items: [] };
      customNavSections.push(group);
    }
    group.items.push({
      to: `/custom/${encodeURIComponent(page.id)}`,
      label: page.title,
      icon: renderCustomIcon(page.icon),
    });
  }

  if (showCustomTab) {
    let extGroup = customNavSections.find((s) => s.title === defaultExtSection);
    if (!extGroup) {
      extGroup = { title: defaultExtSection, items: [] };
      customNavSections.push(extGroup);
    }
    extGroup.items.push({
      to: '/custom',
      label: t('nav.custom'),
      icon: <Layers className="h-3.5 w-3.5" />,
    });
  }

  const showFilterBar =
    Boolean(activeSite) && location.pathname !== '/settings';

  return (
    <div className="flex min-h-screen flex-col bg-pe-bg text-zinc-100 md:flex-row">
      <div className="flex items-center justify-between border-b border-pe-border bg-pe-surface px-4 py-2.5 md:hidden">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-pe-emerald text-zinc-950">
            <Zap className="h-3.5 w-3.5" />
          </span>
          <span className="text-sm font-semibold">{t('app.name')}</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-label={t('nav.toggleMenu')}
          className="rounded-lg border border-pe-border bg-pe-input p-1.5 text-zinc-300 hover:bg-pe-hover"
        >
          {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      <aside
        className={`${
          mobileMenuOpen ? 'flex' : 'hidden'
        } w-full shrink-0 flex-col border-b border-pe-border bg-pe-surface md:sticky md:top-0 md:flex md:h-screen md:w-60 md:border-r md:border-b-0`}
      >
        <div className="border-b border-pe-border p-3">
          <div className="mb-3 hidden items-center justify-between px-1 md:flex">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-pe-emerald text-zinc-950">
                <Zap className="h-3.5 w-3.5" />
              </span>
              <span className="text-sm font-semibold tracking-tight">{t('app.name')}</span>
            </div>
            <span className="rounded border border-pe-border bg-pe-input px-1.5 py-0.5 text-[12px] font-medium uppercase text-pe-emerald">
              {authStatus.planMode}
            </span>
          </div>

          <div className="relative">
            <select
              value={selectedSiteId}
              disabled={loadingSites || sites.length === 0}
              onChange={(e) => {
                setSelectedSiteId(e.target.value);
                setQuery((prev) => ({ ...prev, filters: {} }));
              }}
              className="w-full appearance-none rounded-lg border border-pe-border bg-pe-input py-1.5 pr-8 pl-2.5 text-xs font-medium text-zinc-200 outline-none focus:border-pe-emerald"
            >
              {sites.map((site) => (
                <option key={site.id} value={site.id} className="bg-pe-surface text-zinc-100">
                  {site.name} ({site.domain})
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute top-2 right-2.5 h-3.5 w-3.5 text-zinc-400" />
          </div>

          <button
            type="button"
            onClick={() => setAddSiteOpen(true)}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-pe-border-hover py-1.5 text-xs text-zinc-400 transition-colors hover:border-pe-emerald/60 hover:bg-pe-hover hover:text-zinc-100"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('common.addSite')}</span>
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto p-3">
          <div>
            <div className="mb-1.5 px-2 text-[13px] font-medium tracking-wider text-zinc-500 uppercase">
              {t('nav.section.traffic')}
            </div>
            <div className="space-y-0.5">
              {TRAFFIC_NAV.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-pe-emerald/15 text-pe-emerald'
                        : 'text-zinc-400 hover:bg-pe-hover hover:text-zinc-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{t(item.key)}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1.5 px-2 text-[13px] font-medium tracking-wider text-zinc-500 uppercase">
              {t('nav.section.behavior')}
            </div>
            <div className="space-y-0.5">
              {BEHAVIOR_NAV.map((item) => {
                const Icon = item.icon;
                const active =
                  location.pathname === item.to ||
                  location.pathname.startsWith(`${item.to}/`);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-pe-emerald/15 text-pe-emerald'
                        : 'text-zinc-400 hover:bg-pe-hover hover:text-zinc-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{t(item.key)}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          {customNavSections.map((section) => (
            <div key={section.title}>
              <div className="mb-1.5 px-2 text-[13px] font-medium tracking-wider text-zinc-500 uppercase">
                {section.title}
              </div>
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const active = location.pathname === item.to;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-pe-emerald/15 text-pe-emerald'
                          : 'text-zinc-400 hover:bg-pe-hover hover:text-zinc-100'
                      }`}
                    >
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="space-y-1 border-t border-pe-border p-3">
          <Link
            to="/settings"
            onClick={() => setMobileMenuOpen(false)}
            className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              location.pathname === '/settings'
                ? 'bg-pe-emerald/15 text-pe-emerald'
                : 'text-zinc-400 hover:bg-pe-hover hover:text-zinc-100'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            <span>{t('nav.settings')}</span>
          </Link>
          {authStatus.authMode !== 'cf_access' && (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-400 transition-colors hover:bg-pe-hover hover:text-zinc-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{t('common.logout')}</span>
            </button>
          )}
        </div>
      </aside>

      <main className="min-w-0 flex-1 p-4 sm:p-6">
        <div className="mx-auto w-full max-w-7xl space-y-5">
          {showFilterBar && (
            <FilterBar
              query={query}
              onChangeQuery={setQuery}
              onlineCount={onlineCount}
              retentionNotice={retentionNotice}
            />
          )}

          {!activeSite && location.pathname !== '/settings' ? (
            <div className="rounded-xl border border-pe-border bg-pe-surface p-8 text-center text-sm text-zinc-400">
              {t('common.noSites')}
            </div>
          ) : (
            <Routes>
            <Route
              path="/"
              element={
                <OverviewView
                  apiBase={apiBase}
                  query={query}
                  onChangeQuery={setQuery}
                  onRetentionNotice={setRetentionNotice}
                  liveVersion={dataVersion}
                />
              }
            />
            <Route
              path="/pages"
              element={
                <PagesView
                  apiBase={apiBase}
                  query={query}
                  onToggleFilter={handleToggleFilter}
                  onRetentionNotice={setRetentionNotice}
                  liveVersion={dataVersion}
                />
              }
            />
            <Route
              path="/bots"
              element={<BotsView apiBase={apiBase} query={query} liveVersion={botsVersion} />}
            />
            <Route
              path="/sessions"
              element={
                <SessionsView
                  apiBase={apiBase}
                  query={query}
                  onRetentionNotice={setRetentionNotice}
                  liveVersion={dataVersion}
                />
              }
            />
            <Route
              path="/users"
              element={
                <UsersView
                  apiBase={apiBase}
                  query={query}
                  onRetentionNotice={setRetentionNotice}
                  liveVersion={dataVersion}
                />
              }
            />
            <Route
              path="/users/:visitorId"
              element={
                <UserDetailRoute
                  apiBase={apiBase}
                  query={query}
                  onRetentionNotice={setRetentionNotice}
                  liveVersion={dataVersion}
                />
              }
            />
            <Route
              path="/events"
              element={
                <EventsView
                  apiBase={apiBase}
                  query={query}
                  onToggleFilter={handleToggleFilter}
                  onRetentionNotice={setRetentionNotice}
                  liveVersion={dataVersion}
                />
              }
            />
            {showCustomTab && activeSite && (
              <Route
                path="/custom"
                element={
                  <CustomView
                    siteId={activeSite.id}
                    query={query}
                    onToggleFilter={handleToggleFilter}
                    liveVersion={dataVersion}
                  />
                }
              />
            )}
            {customPages.length > 0 && activeSite && (
              <Route
                path="/custom/:pageId"
                element={
                  <CustomPageRoute
                    customPages={customPages}
                    siteId={activeSite.id}
                    query={query}
                    onToggleFilter={handleToggleFilter}
                    onRetentionNotice={setRetentionNotice}
                    liveVersion={dataVersion}
                  />
                }
              />
            )}
            <Route
              path="/settings"
              element={
                <SettingsView
                  activeSite={activeSite}
                  coreAuthMode={authStatus.coreAuthMode}
                  onSitesChanged={loadSites}
                  onInstanceUpdated={onAuthRefresh}
                  onOpenAddSite={() => setAddSiteOpen(true)}
                />
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          )}
        </div>
      </main>

      <ModalDialog
        open={addSiteOpen}
        onClose={() => setAddSiteOpen(false)}
        title={t('common.addSite')}
      >
        <form onSubmit={handleCreateSite} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs text-zinc-400">{t('site.nameLabel')}</label>
            <input
              type="text"
              required
              autoFocus
              placeholder={t('site.namePlaceholder')}
              value={newSiteName}
              onChange={(e) => setNewSiteName(e.target.value)}
              className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">{t('site.domainLabel')}</label>
            <input
              type="text"
              required
              placeholder={t('site.domainPlaceholder')}
              value={newSiteDomain}
              onChange={(e) => setNewSiteDomain(e.target.value)}
              className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
            />
          </div>
          {newSiteError && (
            <div className="rounded border border-pe-negative/40 bg-pe-negative/10 px-3 py-1.5 text-xs text-pe-negative">
              {newSiteError}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddSiteOpen(false)}
              className="rounded-lg border border-pe-border bg-pe-input px-3 py-1.5 text-xs text-zinc-300 hover:bg-pe-hover"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              className="rounded-lg bg-pe-emerald px-4 py-1.5 text-xs font-medium text-zinc-950 hover:bg-pe-teal"
            >
              {t('common.create')}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

export function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const refreshAuthStatus = useCallback(async () => {
    setAuthError(null);
    try {
      const status = await apiFetch<AuthStatusResponse>('/api/auth/status');
      setAuthStatus(status);
    } catch (err) {
      setAuthError(err instanceof ApiError ? err.message : t('auth.statusLoadFailed'));
    }
  }, []);

  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  if (authError && !authStatus) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-pe-bg px-4">
        <div className="w-full max-w-sm rounded-xl border border-pe-border bg-pe-surface p-6 text-center">
          <p className="text-xs text-pe-negative">{authError}</p>
          <button
            type="button"
            onClick={() => void refreshAuthStatus()}
            className="mt-4 rounded-lg bg-pe-emerald px-4 py-2 text-xs font-medium text-zinc-950 hover:bg-pe-teal"
          >
            {t('common.retry')}
          </button>
        </div>
      </div>
    );
  }

  if (!authStatus) {
    return <LoadingScreen />;
  }

  return (
    <BrowserRouter basename={getBasePath() || '/'}>
      <Routes>
        <Route
          path="/setup"
          element={<SetupPage authStatus={authStatus} onCompleted={refreshAuthStatus} />}
        />
        <Route
          path="/login"
          element={<LoginPage authStatus={authStatus} onLoggedIn={refreshAuthStatus} />}
        />
        <Route
          path="/*"
          element={<DashboardShell authStatus={authStatus} onAuthRefresh={refreshAuthStatus} />}
        />
      </Routes>
    </BrowserRouter>
  );
}
