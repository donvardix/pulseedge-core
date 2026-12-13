import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Plus, Trash2 } from 'lucide-react';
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
import { getBasePath } from '../lib/runtime';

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
  const [siteMsg, setSiteMsg] = useState<string | null>(null);
  const [savingSite, setSavingSite] = useState(false);
  const [confirmDeleteSite, setConfirmDeleteSite] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const [instance, setInstance] = useState<InstanceSettingsResponse | null>(null);
  const [planMode, setPlanMode] = useState<PlanMode>('free');
  const [retentionDays, setRetentionDays] = useState(7);
  const [authMode, setAuthMode] = useState<AuthMode>('password');
  const [newPassword, setNewPassword] = useState('');
  const [cfTeamDomain, setCfTeamDomain] = useState('');
  const [cfAud, setCfAud] = useState('');
  const [instanceMsg, setInstanceMsg] = useState<string | null>(null);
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
    setConfirmDeleteSite(false);
    setSiteMsg(null);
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

  async function handleSaveSite(e: FormEvent) {
    e.preventDefault();
    if (!activeSite) return;
    setSavingSite(true);
    setSiteMsg(null);
    try {
      const allowedOrigins = allowedOriginsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiFetch(`/api/sites/${activeSite.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: siteName,
          domain: siteDomain,
          allowedOrigins,
          includeSubdomains,
          allowLocalhost,
          visitorMode,
          botProtection,
          autotrackConfig: autotrack,
        }),
      });
      await onSitesChanged(activeSite.id);
      setSiteMsg(t('common.saved'));
    } catch (err) {
      setSiteMsg(err instanceof ApiError ? err.message : t('settings.saveSiteFailed'));
    } finally {
      setSavingSite(false);
    }
  }

  async function handleDeleteSite() {
    if (!activeSite) return;
    await apiFetch(`/api/sites/${activeSite.id}`, { method: 'DELETE' });
    setConfirmDeleteSite(false);
    await onSitesChanged();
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
      setInstanceMsg(t('common.saved'));
    } catch (err) {
      setInstanceMsg(err instanceof ApiError ? err.message : t('settings.saveInstanceFailed'));
    } finally {
      setSavingInstance(false);
    }
  }

  const profile = PLAN_DEFAULTS[planMode];
  const basePath = getBasePath();
  const snippet = activeSite
    ? `<script defer src="${window.location.origin}${basePath}/pe.js" data-site="${activeSite.id}"></script>`
    : '';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold text-zinc-100">{t('nav.settings')}</h1>
        <button
          type="button"
          onClick={onOpenAddSite}
          className="inline-flex items-center gap-1.5 rounded-lg bg-pe-emerald px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-pe-teal"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('common.addSite')}</span>
        </button>
      </div>

      {activeSite && (
        <>
          <section className="rounded-xl border border-pe-border bg-pe-surface p-5">
            <h2 className="mb-3 text-sm font-semibold text-zinc-100">
              {t('settings.snippet')}
            </h2>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-pe-border bg-pe-input p-3">
              <code className="break-all font-mono text-xs text-zinc-200">{snippet}</code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(snippet);
                  setCopiedSnippet(true);
                  setTimeout(() => setCopiedSnippet(false), 1500);
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-pe-border bg-pe-surface px-2.5 py-1 text-xs text-zinc-200 hover:border-pe-emerald"
              >
                {copiedSnippet ? <Check className="h-3.5 w-3.5 text-pe-emerald" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedSnippet ? t('common.copied') : t('common.copy')}</span>
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-pe-border bg-pe-surface p-5">
            <h2 className="mb-4 text-sm font-semibold text-zinc-100">
              {t('settings.siteSection')}
            </h2>
            <form onSubmit={handleSaveSite} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">{t('site.nameLabel')}</label>
                  <input
                    type="text"
                    required
                    value={siteName}
                    onChange={(e) => setSiteName(e.target.value)}
                    className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">
                    {t('settings.primaryDomainLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    value={siteDomain}
                    onChange={(e) => setSiteDomain(e.target.value)}
                    className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  {t('settings.allowedOriginsLabel')}
                </label>
                <input
                  type="text"
                  placeholder={t('settings.allowedOriginsPlaceholder')}
                  value={allowedOriginsText}
                  onChange={(e) => setAllowedOriginsText(e.target.value)}
                  className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">
                    {t('settings.visitorModeLabel')}
                  </label>
                  <select
                    value={visitorMode}
                    onChange={(e) => setVisitorMode(e.target.value as VisitorMode)}
                    className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                  >
                    <option value="daily_hash">{t('settings.visitorModeDailyHash')}</option>
                    <option value="extended_local">
                      {t('settings.visitorModeExtendedLocal')}
                    </option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">
                    {t('settings.botProtectionLabel')}
                  </label>
                  <select
                    value={botProtection}
                    onChange={(e) => setBotProtection(e.target.value as BotProtection)}
                    className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                  >
                    <option value="balanced">{t('settings.botProtectionBalanced')}</option>
                    <option value="strict">{t('settings.botProtectionStrict')}</option>
                    <option value="off">{t('settings.botProtectionOff')}</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs text-zinc-300">
                <label className="inline-flex items-center gap-2">
                  <input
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
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={allowLocalhost}
                    onChange={(e) => setAllowLocalhost(e.target.checked)}
                    className="accent-pe-emerald"
                  />
                  <span>{t('settings.allowLocalhost')}</span>
                </label>
              </div>

              <div>
                <div className="mb-2 text-xs text-zinc-400">{t('settings.autotrackLabel')}</div>
                <div className="grid grid-cols-2 gap-2 text-xs text-zinc-300 sm:grid-cols-4">
                  {(
                    [
                      ['outbound', 'settings.autotrack.outbound'],
                      ['messengers', 'settings.autotrack.messengers'],
                      ['downloads', 'settings.autotrack.downloads'],
                      ['contacts', 'settings.autotrack.contacts'],
                    ] as Array<[keyof typeof autotrack, TranslationKey]>
                  ).map(([key, labelKey]) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 rounded-lg border border-pe-border bg-pe-input px-3 py-2"
                    >
                      <input
                        type="checkbox"
                        checked={autotrack[key]}
                        onChange={(e) =>
                          setAutotrack((prev) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="accent-pe-emerald"
                      />
                      <span>{t(labelKey)}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={savingSite}
                    className="rounded-lg bg-pe-emerald px-4 py-2 text-xs font-medium text-zinc-950 hover:bg-pe-teal disabled:opacity-50"
                  >
                    {savingSite ? t('common.saving') : t('common.save')}
                  </button>
                  {siteMsg && <span className="text-xs text-pe-emerald">{siteMsg}</span>}
                </div>

                {confirmDeleteSite ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSite(false)}
                      className="rounded-lg border border-pe-border bg-pe-input px-3 py-1.5 text-xs text-zinc-300 hover:bg-pe-hover"
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSite()}
                      className="rounded-lg bg-pe-negative px-3 py-1.5 text-xs font-medium text-white"
                    >
                      {t('settings.confirmDelete')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSite(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-pe-negative/40 px-3 py-1.5 text-xs text-pe-negative hover:bg-pe-negative/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t('settings.deleteSite')}</span>
                  </button>
                )}
              </div>
            </form>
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
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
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
          </div>
        </section>
      )}

      {instance && coreAuthMode === 'db-setup' && (
        <section className="rounded-xl border border-pe-border bg-pe-surface p-5">
          <h2 className="mb-4 text-sm font-semibold text-zinc-100">
            {t('settings.instanceSection')}
          </h2>
          <form onSubmit={handleSaveInstance} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">{t('setup.planLabel')}</label>
                <select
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
                <label className="mb-1 block text-xs text-zinc-400">
                  {t('settings.retentionDaysRange', {
                    min: profile.minRetentionDays,
                    max: profile.maxRetentionDays,
                  })}
                </label>
                <input
                  type="number"
                  min={profile.minRetentionDays}
                  max={profile.maxRetentionDays}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value))}
                  className="w-full tabular-nums rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">{t('setup.authLabel')}</label>
                <select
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
                <label className="mb-1 block text-xs text-zinc-400">
                  {t('settings.changePasswordLabel')}
                </label>
                <input
                  type="password"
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
                  <label className="mb-1 block text-xs text-zinc-400">
                    {t('settings.cfDomainLabel')}
                  </label>
                  <input
                    type="text"
                    value={cfTeamDomain}
                    onChange={(e) => setCfTeamDomain(e.target.value)}
                    className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">{t('setup.cfAudLabel')}</label>
                  <input
                    type="text"
                    value={cfAud}
                    onChange={(e) => setCfAud(e.target.value)}
                    className="w-full rounded-lg border border-pe-border bg-pe-input px-3 py-2 text-xs text-zinc-100 outline-none focus:border-pe-emerald"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={savingInstance}
                className="rounded-lg bg-pe-emerald px-4 py-2 text-xs font-medium text-zinc-950 hover:bg-pe-teal disabled:opacity-50"
              >
                {savingInstance ? t('common.saving') : t('common.save')}
              </button>
              {instanceMsg && <span className="text-xs text-pe-emerald">{instanceMsg}</span>}
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
