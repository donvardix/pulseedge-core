import { useEffect, useId, useState, type FormEvent } from 'react';
import { AlertCircle, Check, Copy, Database, EyeOff, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { InstanceSettingsResponse } from '../../shared/analytics';
import {
  PLAN_DEFAULTS,
  type AuthMode,
  type BotProtection,
  type CoreAuthMode,
  type PlanMode,
  type SiteRecord,
  type VisitorMode,
} from '../../shared/types';
import { t, type TranslationKey } from '../i18n';
import { ApiError, apiFetch } from '../lib/api';
import { formatDateTimeLocal, formatRelativeTime } from '../lib/format';
import { getBasePath } from '../lib/runtime';

const IGNORE_STORAGE_KEY = '_pe_ignore';

interface FeedbackMessage {
  kind: 'success' | 'error';
  text: string;
}

function StatusNotice({ message }: { message: FeedbackMessage | null }) {
  if (!message) {
    return null;
  }
  const isError = message.kind === 'error';
  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-1.5 text-xs ${
        isError ? 'text-pe-negative' : 'text-pe-emerald'
      }`}
    >
      {isError ? <AlertCircle className="h-3.5 w-3.5 shrink-0" /> : <Check className="h-3.5 w-3.5 shrink-0" />}
      <span>{message.text}</span>
    </span>
  );
}

function readBrowserIgnored(): boolean {
  try {
    return localStorage.getItem(IGNORE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function SettingsView({
  activeSite,
  coreAuthMode = 'db-setup',
  onSitesChanged,
  onInstanceUpdated,
  onOpenAddSite,
}: {
  activeSite: SiteRecord | null;
  coreAuthMode?: CoreAuthMode;
  onSitesChanged: (selectSiteId?: string) => Promise<void>;
  onInstanceUpdated: () => Promise<void>;
  onOpenAddSite: () => void;
}) {
  const formIdPrefix = useId();

  const [siteName, setSiteName] = useState('');
  const [siteDomain, setSiteDomain] = useState('');
  const [allowedOriginsText, setAllowedOriginsText] = useState('');
  const [includeSubdomains, setIncludeSubdomains] = useState(true);
  const [allowLocalhost, setAllowLocalhost] = useState(false);
  const [visitorMode, setVisitorMode] = useState<VisitorMode>('daily_hash');
  const [botProtection, setBotProtection] = useState<BotProtection>('balanced');
  const [autotrack, setAutotrack] = useState({
    outbound: true,
    messengers: true,
    downloads: true,
    contacts: true,
  });
  const [siteMsg, setSiteMsg] = useState<FeedbackMessage | null>(null);
  const [savingSite, setSavingSite] = useState(false);

  const [copiedKey, setCopiedKey] = useState<'snippet' | 'siteId' | null>(null);
  const [browserIgnored, setBrowserIgnored] = useState<boolean>(() => readBrowserIgnored());

  const [flushingSite, setFlushingSite] = useState(false);
  const [confirmDestructive, setConfirmDestructive] = useState(false);
  const [runningDestructive, setRunningDestructive] = useState(false);
  const [maintenanceMsg, setMaintenanceMsg] = useState<FeedbackMessage | null>(null);

  const [instance, setInstance] = useState<InstanceSettingsResponse | null>(null);
  const [planMode, setPlanMode] = useState<PlanMode>('free');
  const [retentionDays, setRetentionDays] = useState(7);
  const [authMode, setAuthMode] = useState<AuthMode>('password');
  const [newPassword, setNewPassword] = useState('');
  const [cfTeamDomain, setCfTeamDomain] = useState('');
  const [cfAud, setCfAud] = useState('');
  const [instanceMsg, setInstanceMsg] = useState<FeedbackMessage | null>(null);
  const [savingInstance, setSavingInstance] = useState(false);

  useEffect(() => {
    if (!activeSite) return;
    setSiteName(activeSite.name);
    setSiteDomain(activeSite.domain);
    setAllowedOriginsText(activeSite.allowedOrigins.join(', '));
    setIncludeSubdomains(activeSite.includeSubdomains);
    setAllowLocalhost(activeSite.allowLocalhost);
    setVisitorMode(activeSite.visitorMode);
    setBotProtection(activeSite.botProtection);
    setAutotrack(activeSite.autotrackConfig);
    setConfirmDestructive(false);
    setSiteMsg(null);
    setMaintenanceMsg(null);
  }, [activeSite]);

  useEffect(() => {
    apiFetch<InstanceSettingsResponse>('/api/settings').then((res) => {
      setInstance(res);
      setPlanMode(res.planMode);
      setRetentionDays(res.rawRetentionDays);
      setAuthMode(res.authMode);
      setCfTeamDomain(res.cfAccessTeamDomain);
      setCfAud(res.cfAccessAud);
    });
  }, []);

  function copyText(key: 'snippet' | 'siteId', value: string) {
    void navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
  }

  function toggleBrowserIgnore() {
    const next = !browserIgnored;
    try {
      if (next) {
        localStorage.setItem(IGNORE_STORAGE_KEY, '1');
      } else {
        localStorage.removeItem(IGNORE_STORAGE_KEY);
      }
      setBrowserIgnored(next);
    } catch {
      // Ignore storage access errors
    }
  }

  const parsedOrigins = allowedOriginsText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const isSiteDirty = activeSite
    ? siteName !== activeSite.name ||
      siteDomain !== activeSite.domain ||
      parsedOrigins.join(',') !== activeSite.allowedOrigins.join(',') ||
      includeSubdomains !== activeSite.includeSubdomains ||
      allowLocalhost !== activeSite.allowLocalhost ||
      visitorMode !== activeSite.visitorMode ||
      botProtection !== activeSite.botProtection ||
      autotrack.outbound !== activeSite.autotrackConfig.outbound ||
      autotrack.messengers !== activeSite.autotrackConfig.messengers ||
      autotrack.downloads !== activeSite.autotrackConfig.downloads ||
      autotrack.contacts !== activeSite.autotrackConfig.contacts
    : false;

  async function handleSaveSite(e: FormEvent) {
    e.preventDefault();
    if (!activeSite) return;
    setSavingSite(true);
    setSiteMsg(null);
    try {
      await apiFetch(`/api/sites/${activeSite.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: siteName,
          domain: siteDomain,
          allowedOrigins: parsedOrigins,
          includeSubdomains,
          allowLocalhost,
          visitorMode,
          botProtection,
          autotrackConfig: autotrack,
        }),
      });
      await onSitesChanged(activeSite.id);
      setSiteMsg({ kind: 'success', text: t('common.saved') });
    } catch (err) {
      setSiteMsg({
        kind: 'error',
        text: err instanceof ApiError ? err.message : t('settings.saveSiteFailed'),
      });
    } finally {
      setSavingSite(false);
    }
  }

  async function handleFlushSite() {
    if (!activeSite) return;
    setFlushingSite(true);
    setMaintenanceMsg(null);
    try {
      await apiFetch(`/api/sites/${activeSite.id}/flush`, { method: 'POST' });
      setMaintenanceMsg({ kind: 'success', text: t('settings.flushed') });
    } catch (err) {
      setMaintenanceMsg({
        kind: 'error',
        text: err instanceof ApiError ? err.message : t('settings.flushFailed'),
      });
    } finally {
      setFlushingSite(false);
    }
  }

  const isDefaultCodeSite =
    Boolean(activeSite) && Boolean(instance?.defaultSiteId) && activeSite?.id === instance?.defaultSiteId;

  async function handleDestructiveAction() {
    if (!activeSite) return;
    setRunningDestructive(true);
    setMaintenanceMsg(null);
    try {
      if (isDefaultCodeSite) {
        await apiFetch(`/api/sites/${activeSite.id}/purge`, { method: 'POST' });
        setConfirmDestructive(false);
        setMaintenanceMsg({ kind: 'success', text: t('settings.purged') });
        await onSitesChanged(activeSite.id);
      } else {
        await apiFetch(`/api/sites/${activeSite.id}`, { method: 'DELETE' });
        setConfirmDestructive(false);
        await onSitesChanged();
      }
    } catch (err) {
      setMaintenanceMsg({
        kind: 'error',
        text:
          err instanceof ApiError
            ? err.message
            : t(isDefaultCodeSite ? 'settings.purgeFailed' : 'settings.deleteSiteFailed'),
      });
    } finally {
      setRunningDestructive(false);
    }
  }

  async function handleSaveInstance(e: FormEvent) {
    e.preventDefault();
    setSavingInstance(true);
    setInstanceMsg(null);
    try {
      const updated = await apiFetch<InstanceSettingsResponse>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          planMode,
          rawRetentionDays: retentionDays,
          authMode,
          newPassword: newPassword.trim() || undefined,
          cfAccessTeamDomain: cfTeamDomain,
          cfAccessAud: cfAud,
        }),
      });
      setInstance(updated);
      setRetentionDays(updated.rawRetentionDays);
      setNewPassword('');
      await onInstanceUpdated();
      setInstanceMsg({ kind: 'success', text: t('common.saved') });
    } catch (err) {
      setInstanceMsg({
        kind: 'error',
        text: err instanceof ApiError ? err.message : t('settings.saveInstanceFailed'),
      });
    } finally {
      setSavingInstance(false);
    }
  }

  const profile = PLAN_DEFAULTS[planMode];
  const basePath = getBasePath();
  const snippet = activeSite
    ? `<script defer src="${window.location.origin}${basePath}/pe.js" data-site="${activeSite.id}"></script>`
    : '';

  const saltDisplay =
    instance?.dailySaltUpdatedAt && instance.dailySaltUpdatedAt > 0
      ? `${formatRelativeTime(instance.dailySaltUpdatedAt)} (${formatDateTimeLocal(instance.dailySaltUpdatedAt)})`
      : t('settings.saltNotRotated');

  const siteFormHeadingId = `${formIdPrefix}-site-heading`;
  const instanceFormHeadingId = `${formIdPrefix}-instance-heading`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-zinc-100">{t('nav.settings')}</h1>
          <p className="mt-0.5 text-xs text-zinc-400">{t('settings.subtitle')}</p>
        </div>
        {!activeSite && (
          <button
            type="button"
            onClick={onOpenAddSite}
            className="inline-flex items-center gap-1.5 rounded-lg bg-pe-emerald px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-pe-teal"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('common.addSite')}</span>
          </button>
        )}
      </div>

      {activeSite && (
        <>
          <section className="rounded-xl border border-pe-border bg-pe-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-100">{t('settings.snippet')}</h2>
              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-400">{t('settings.siteIdLabel')}:</span>
                <code className="rounded border border-pe-border bg-pe-input px-2 py-0.5 font-mono text-xs text-pe-emerald">
                  {activeSite.id}
                </code>
                <button
                  type="button"
                  onClick={() => copyText('siteId', activeSite.id)}
                  aria-label={t('settings.copySiteId')}
                  className="inline-flex items-center gap-1 rounded border border-pe-border bg-pe-input px-2 py-0.5 text-xs text-zinc-300 hover:border-pe-emerald"
                >
                  {copiedKey === 'siteId' ? (
                    <Check className="h-3 w-3 text-pe-emerald" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedKey === 'siteId' ? t('common.copied') : t('common.copy')}</span>
                </button>
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-pe-border bg-pe-input p-3">
                <code className="break-all font-mono text-xs text-zinc-200">{snippet}</code>
                <button
                  type="button"
                  onClick={() => copyText('snippet', snippet)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-pe-border bg-pe-surface px-2.5 py-1 text-xs text-zinc-200 hover:border-pe-emerald"
                >
                  {copiedKey === 'snippet' ? (
                    <Check className="h-3.5 w-3.5 text-pe-emerald" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedKey === 'snippet' ? t('common.copied') : t('common.copy')}</span>
                </button>
              </div>
              <p className="mt-2 text-xs text-zinc-400">{t('settings.snippetAutoInjectHint')}</p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-pe-border bg-pe-input px-3.5 py-3">
              <div className="flex items-start gap-2.5">
                <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                <div>
                  <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
                    <span>{t('settings.browserIgnoreTitle')}</span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                        browserIgnored
                          ? 'border-pe-warning/40 bg-pe-warning/10 text-pe-warning'
                          : 'border-pe-emerald/40 bg-pe-emerald/10 text-pe-emerald'
                      }`}
                    >
                      {browserIgnored
                        ? t('settings.browserIgnoreActive')
                        : t('settings.browserIgnoreInactive')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-zinc-400">{t('settings.browserIgnoreDesc')}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleBrowserIgnore}
                className="shrink-0 rounded-lg border border-pe-border bg-pe-surface px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-pe-emerald"
              >
                {browserIgnored
                  ? t('settings.browserIgnoreDisable')
                  : t('settings.browserIgnoreEnable')}
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-pe-border bg-pe-surface p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 id={siteFormHeadingId} className="text-sm font-semibold text-zinc-100">
                {t('settings.siteSection')}
              </h2>
              <span className="font-mono text-xs text-zinc-400">{activeSite.domain}</span>
            </div>

            <form
              aria-labelledby={siteFormHeadingId}
              onSubmit={handleSaveSite}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={`${formIdPrefix}-site-name`}
                    className="mb-1 block text-xs text-zinc-400"
                  >
                    {t('site.nameLabel')}
                  </label>
                  <input
                    id={`${formIdPrefix}-site-name`}
                    name="name"
                    type="text"
                    required
                    value={siteName}
                    onChange={(e) => setSiteName(e.target.value)}
                    className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${formIdPrefix}-site-domain`}
                    className="mb-1 block text-xs text-zinc-400"
                  >
                    {t('settings.primaryDomainLabel')}
                  </label>
                  <input
                    id={`${formIdPrefix}-site-domain`}
                    name="domain"
                    type="text"
                    required
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={siteDomain}
                    onChange={(e) => setSiteDomain(e.target.value)}
                    className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={`${formIdPrefix}-allowed-origins`}
                  className="mb-1 block text-xs text-zinc-400"
                >
                  {t('settings.allowedOriginsLabel')}
                </label>
                <input
                  id={`${formIdPrefix}-allowed-origins`}
                  name="allowedOrigins"
                  type="text"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-describedby={`${formIdPrefix}-allowed-origins-hint`}
                  placeholder={t('settings.allowedOriginsPlaceholder')}
                  value={allowedOriginsText}
                  onChange={(e) => setAllowedOriginsText(e.target.value)}
                  className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                />
                <p id={`${formIdPrefix}-allowed-origins-hint`} className="mt-1 text-xs text-zinc-500">
                  {t('settings.allowedOriginsHint')}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={`${formIdPrefix}-visitor-mode`}
                    className="mb-1 block text-xs text-zinc-400"
                  >
                    {t('settings.visitorModeLabel')}
                  </label>
                  <select
                    id={`${formIdPrefix}-visitor-mode`}
                    name="visitorMode"
                    aria-describedby={`${formIdPrefix}-visitor-mode-hint`}
                    value={visitorMode}
                    onChange={(e) => setVisitorMode(e.target.value as VisitorMode)}
                    className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                  >
                    <option value="daily_hash">{t('settings.visitorModeDailyHash')}</option>
                    <option value="extended_local">
                      {t('settings.visitorModeExtendedLocal')}
                    </option>
                  </select>
                  <p id={`${formIdPrefix}-visitor-mode-hint`} className="mt-1 text-xs text-zinc-500">
                    {t('settings.visitorModeHint')}
                  </p>
                </div>
                <div>
                  <label
                    htmlFor={`${formIdPrefix}-bot-protection`}
                    className="mb-1 block text-xs text-zinc-400"
                  >
                    {t('settings.botProtectionLabel')}
                  </label>
                  <select
                    id={`${formIdPrefix}-bot-protection`}
                    name="botProtection"
                    aria-describedby={`${formIdPrefix}-bot-protection-hint`}
                    value={botProtection}
                    onChange={(e) => setBotProtection(e.target.value as BotProtection)}
                    className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                  >
                    <option value="balanced">{t('settings.botProtectionBalanced')}</option>
                    <option value="strict">{t('settings.botProtectionStrict')}</option>
                    <option value="off">{t('settings.botProtectionOff')}</option>
                  </select>
                  <p id={`${formIdPrefix}-bot-protection-hint`} className="mt-1 text-xs text-zinc-500">
                    {t('settings.botProtectionHint')}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs text-zinc-300">
                <label
                  htmlFor={`${formIdPrefix}-include-subdomains`}
                  className="inline-flex items-center gap-2"
                >
                  <input
                    id={`${formIdPrefix}-include-subdomains`}
                    name="includeSubdomains"
                    type="checkbox"
                    checked={includeSubdomains}
                    onChange={(e) => setIncludeSubdomains(e.target.checked)}
                    className="accent-pe-emerald"
                  />
                  <span>
                    {t('settings.includeSubdomains', {
                      domain: siteDomain || t('settings.domainFallbackWord'),
                    })}
                  </span>
                </label>
                <label
                  htmlFor={`${formIdPrefix}-allow-localhost`}
                  className="inline-flex items-center gap-2"
                >
                  <input
                    id={`${formIdPrefix}-allow-localhost`}
                    name="allowLocalhost"
                    type="checkbox"
                    checked={allowLocalhost}
                    onChange={(e) => setAllowLocalhost(e.target.checked)}
                    className="accent-pe-emerald"
                  />
                  <span>{t('settings.allowLocalhost')}</span>
                </label>
              </div>

              <fieldset>
                <legend className="mb-2 text-xs text-zinc-400">{t('settings.autotrackLabel')}</legend>
                <div className="grid grid-cols-2 gap-2 text-xs text-zinc-300 sm:grid-cols-4">
                  {(
                    [
                      ['outbound', 'settings.autotrack.outbound'],
                      ['messengers', 'settings.autotrack.messengers'],
                      ['downloads', 'settings.autotrack.downloads'],
                      ['contacts', 'settings.autotrack.contacts'],
                    ] as Array<[keyof typeof autotrack, TranslationKey]>
                  ).map(([key, labelKey]) => {
                    const inputId = `${formIdPrefix}-autotrack-${key}`;
                    return (
                      <label
                        key={key}
                        htmlFor={inputId}
                        className="flex items-center gap-2 rounded-lg border border-pe-border bg-pe-input px-3 py-2"
                      >
                        <input
                          id={inputId}
                          name={`autotrack_${key}`}
                          type="checkbox"
                          checked={autotrack[key]}
                          onChange={(e) =>
                            setAutotrack((prev) => ({ ...prev, [key]: e.target.checked }))
                          }
                          className="accent-pe-emerald"
                        />
                        <span>{t(labelKey)}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={savingSite || !isSiteDirty}
                  className="rounded-lg bg-pe-emerald px-4 py-2 text-xs font-medium text-zinc-950 hover:bg-pe-teal disabled:opacity-50"
                >
                  {savingSite ? t('common.saving') : t('common.save')}
                </button>
                <StatusNotice message={siteMsg} />
              </div>
            </form>
          </section>

          <section className="rounded-xl border border-pe-border bg-pe-surface p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-100">{t('settings.dataSection')}</h2>
              <StatusNotice message={maintenanceMsg} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-pe-border bg-pe-input px-3.5 py-3">
              <div className="flex items-start gap-2.5">
                <Database className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                <div>
                  <div className="text-xs font-medium text-zinc-200">{t('settings.flushTitle')}</div>
                  <p className="mt-0.5 text-xs text-zinc-400">{t('settings.flushDesc')}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={flushingSite}
                onClick={() => void handleFlushSite()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-pe-border bg-pe-surface px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-pe-emerald disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${flushingSite ? 'animate-spin' : ''}`} />
                <span>{flushingSite ? t('settings.flushing') : t('settings.flushAction')}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-pe-negative/30 bg-pe-input px-3.5 py-3">
              <div>
                <div className="text-xs font-medium text-zinc-200">
                  {t(isDefaultCodeSite ? 'settings.purgeTitle' : 'settings.deleteSiteTitle')}
                </div>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {t(isDefaultCodeSite ? 'settings.purgeDesc' : 'settings.deleteSiteDesc', {
                    name: activeSite.name,
                  })}
                </p>
              </div>
              {confirmDestructive ? (
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={runningDestructive}
                    onClick={() => setConfirmDestructive(false)}
                    className="rounded-lg border border-pe-border bg-pe-surface px-3 py-1.5 text-xs text-zinc-300 hover:bg-pe-hover disabled:opacity-50"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={runningDestructive}
                    onClick={() => void handleDestructiveAction()}
                    className="rounded-lg bg-pe-negative px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                  >
                    {runningDestructive
                      ? t('settings.purging')
                      : t(isDefaultCodeSite ? 'settings.confirmPurge' : 'settings.confirmDelete')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDestructive(true)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-pe-negative/40 px-3 py-1.5 text-xs text-pe-negative hover:bg-pe-negative/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>
                    {t(isDefaultCodeSite ? 'settings.purgeAction' : 'settings.deleteSite')}
                  </span>
                </button>
              )}
            </div>
          </section>
        </>
      )}

      {instance && coreAuthMode === 'env-secret' && (
        <section className="rounded-xl border border-pe-border bg-pe-surface p-5">
          <h2 className="mb-2 text-sm font-semibold text-zinc-100">
            {t('settings.instanceSection')}
          </h2>
          <p className="mb-4 text-xs text-zinc-400">
            {t('settings.envSecretHintBefore')}{' '}
            <span className="font-mono text-pe-emerald">env-secret</span>{' '}
            {t('settings.envSecretHintAfter')}
          </p>
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-lg border border-pe-border bg-pe-input p-3">
              <div className="text-zinc-400">{t('setup.planLabel')}</div>
              <div className="mt-1 font-semibold uppercase text-pe-emerald">{instance.planMode}</div>
            </div>
            <div className="rounded-lg border border-pe-border bg-pe-input p-3">
              <div className="text-zinc-400">{t('settings.retentionDaysLabel')}</div>
              <div className="mt-1 font-semibold tabular-nums text-zinc-100">
                {t('settings.daysCount', { count: instance.rawRetentionDays })}
              </div>
            </div>
            <div className="rounded-lg border border-pe-border bg-pe-input p-3">
              <div className="text-zinc-400">{t('settings.basePathLabel')}</div>
              <div className="mt-1 font-mono text-zinc-100">{instance.basePath ?? basePath}</div>
            </div>
            <div className="rounded-lg border border-pe-border bg-pe-input p-3">
              <div className="text-zinc-400">{t('settings.extensionsLabel')}</div>
              <div className="mt-1 font-semibold tabular-nums text-zinc-100">
                {t('settings.extensionsValue', {
                  pages: instance.customPagesCount ?? 0,
                  widgets: instance.customWidgetsCount ?? 0,
                })}
              </div>
            </div>
            <div className="rounded-lg border border-pe-border bg-pe-input p-3 sm:col-span-2">
              <div className="text-zinc-400">{t('settings.saltRotatedLabel')}</div>
              <div className="mt-1 font-medium tabular-nums text-zinc-100">{saltDisplay}</div>
            </div>
          </div>
        </section>
      )}

      {instance && coreAuthMode === 'db-setup' && (
        <section className="rounded-xl border border-pe-border bg-pe-surface p-5">
          <h2 id={instanceFormHeadingId} className="mb-4 text-sm font-semibold text-zinc-100">
            {t('settings.instanceSection')}
          </h2>
          <form
            aria-labelledby={instanceFormHeadingId}
            onSubmit={handleSaveInstance}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor={`${formIdPrefix}-plan-mode`}
                  className="mb-1 block text-xs text-zinc-400"
                >
                  {t('setup.planLabel')}
                </label>
                <select
                  id={`${formIdPrefix}-plan-mode`}
                  name="planMode"
                  value={planMode}
                  onChange={(e) => {
                    const next = e.target.value as PlanMode;
                    setPlanMode(next);
                    setRetentionDays(PLAN_DEFAULTS[next].defaultRetentionDays);
                  }}
                  className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                >
                  <option value="free">{t('settings.planFreeShort')}</option>
                  <option value="paid">{t('settings.planPaidShort')}</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor={`${formIdPrefix}-retention-days`}
                  className="mb-1 block text-xs text-zinc-400"
                >
                  {t('settings.retentionDaysRange', {
                    min: profile.minRetentionDays,
                    max: profile.maxRetentionDays,
                  })}
                </label>
                <input
                  id={`${formIdPrefix}-retention-days`}
                  name="rawRetentionDays"
                  type="number"
                  min={profile.minRetentionDays}
                  max={profile.maxRetentionDays}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value))}
                  className="w-full tabular-nums rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                />
              </div>
              <div>
                <label
                  htmlFor={`${formIdPrefix}-auth-mode`}
                  className="mb-1 block text-xs text-zinc-400"
                >
                  {t('setup.authLabel')}
                </label>
                <select
                  id={`${formIdPrefix}-auth-mode`}
                  name="authMode"
                  value={authMode}
                  onChange={(e) => setAuthMode(e.target.value as AuthMode)}
                  className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                >
                  <option value="password">{t('setup.authPassword')}</option>
                  <option value="cf_access">{t('setup.authCfAccess')}</option>
                  <option value="both">{t('setup.authBoth')}</option>
                </select>
              </div>
            </div>

            {authMode !== 'cf_access' && (
              <div>
                <label
                  htmlFor={`${formIdPrefix}-new-password`}
                  className="mb-1 block text-xs text-zinc-400"
                >
                  {t('settings.changePasswordLabel')}
                </label>
                <input
                  id={`${formIdPrefix}-new-password`}
                  name="newPassword"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full max-w-sm rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                />
              </div>
            )}

            {authMode !== 'password' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={`${formIdPrefix}-cf-domain`}
                    className="mb-1 block text-xs text-zinc-400"
                  >
                    {t('settings.cfDomainLabel')}
                  </label>
                  <input
                    id={`${formIdPrefix}-cf-domain`}
                    name="cfAccessTeamDomain"
                    type="text"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={cfTeamDomain}
                    onChange={(e) => setCfTeamDomain(e.target.value)}
                    className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${formIdPrefix}-cf-aud`}
                    className="mb-1 block text-xs text-zinc-400"
                  >
                    {t('setup.cfAudLabel')}
                  </label>
                  <input
                    id={`${formIdPrefix}-cf-aud`}
                    name="cfAccessAud"
                    type="text"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={cfAud}
                    onChange={(e) => setCfAud(e.target.value)}
                    className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 pt-1 text-xs sm:grid-cols-3">
              <div className="rounded-lg border border-pe-border bg-pe-input p-3">
                <div className="text-zinc-400">{t('settings.basePathLabel')}</div>
                <div className="mt-1 font-mono text-zinc-100">{instance.basePath ?? basePath}</div>
              </div>
              <div className="rounded-lg border border-pe-border bg-pe-input p-3">
                <div className="text-zinc-400">{t('settings.extensionsLabel')}</div>
                <div className="mt-1 font-semibold tabular-nums text-zinc-100">
                  {t('settings.extensionsValue', {
                    pages: instance.customPagesCount ?? 0,
                    widgets: instance.customWidgetsCount ?? 0,
                  })}
                </div>
              </div>
              <div className="rounded-lg border border-pe-border bg-pe-input p-3">
                <div className="text-zinc-400">{t('settings.saltRotatedLabel')}</div>
                <div className="mt-1 font-medium tabular-nums text-zinc-100">{saltDisplay}</div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={savingInstance}
                className="rounded-lg bg-pe-emerald px-4 py-2 text-xs font-medium text-zinc-950 hover:bg-pe-teal disabled:opacity-50"
              >
                {savingInstance ? t('common.saving') : t('common.save')}
              </button>
              <StatusNotice message={instanceMsg} />
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
