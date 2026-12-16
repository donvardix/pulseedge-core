import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Cpu, Globe, Server, ShieldAlert, ShieldOff } from 'lucide-react';
import type { BotCategoryKey, BotsResponse } from '../../shared/analytics';
import type { BotReason } from '../../shared/tracker';
import { BarChart } from '../components/Charts';
import { StatStrip, type StatStripItem } from '../components/StatStrip';
import { t, type TranslationKey } from '../i18n';
import { apiFetch } from '../lib/api';
import {
  buildAnalyticsQueryString,
  formatCompact,
  formatNumber,
  formatPercent,
  type QueryState,
} from '../lib/format';

const REASON_CONFIG: Array<{
  reason: BotReason;
  labelKey: TranslationKey;
  icon: typeof Bot;
}> = [
  { reason: 'known_bot', labelKey: 'bots.reason.known_bot', icon: Bot },
  { reason: 'datacenter_asn', labelKey: 'bots.reason.datacenter_asn', icon: Server },
  { reason: 'missing_headers', labelKey: 'bots.reason.missing_headers', icon: Cpu },
  { reason: 'origin_mismatch', labelKey: 'bots.reason.origin_mismatch', icon: ShieldOff },
];

const CATEGORY_LABELS: Record<BotCategoryKey, TranslationKey> = {
  search_crawler: 'bots.category.search_crawler',
  ai_scraper: 'bots.category.ai_scraper',
  seo_social: 'bots.category.seo_social',
  headless_automation: 'bots.category.headless_automation',
  http_client: 'bots.category.http_client',
  generic_bot: 'bots.category.generic_bot',
  unidentified: 'bots.category.unidentified',
};

export function BotsView({
  apiBase,
  query,
  liveVersion = 0,
}: {
  apiBase: string;
  query: QueryState;
  liveVersion?: number;
}) {
  const [data, setData] = useState<BotsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const lastFetchKeyRef = useRef('');

  useEffect(() => {
    let cancelled = false;
    const qs = buildAnalyticsQueryString(query);
    const fetchKey = `${apiBase}/bots?${qs}`;
    const isSilent = lastFetchKeyRef.current === fetchKey;
    lastFetchKeyRef.current = fetchKey;
    if (!isSilent) {
      setLoading(true);
    }
    apiFetch<BotsResponse>(fetchKey)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .finally(() => {
        if (!cancelled && !isSilent) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase, query, liveVersion]);

  const summaryItems = useMemo<StatStripItem[] | null>(() => {
    if (!data) return null;
    const totalAll = data.totalBlocked + data.humanPageviews;
    const shareOfAll = totalAll > 0 ? (data.totalBlocked / totalAll) * 100 : 0;

    return [
      {
        id: 'totalBlocked',
        label: t('bots.totalBlocked'),
        icon: <ShieldAlert className="h-3.5 w-3.5 text-pe-warning" />,
        value: formatNumber(data.totalBlocked),
        subtext:
          totalAll > 0
            ? t('bots.trafficShare', { pct: formatPercent(shareOfAll) })
            : t('bots.hitsSubtext', { hits: formatNumber(data.totalBlocked) }),
      },
      ...REASON_CONFIG.map(({ reason, labelKey, icon: Icon }) => {
        const match = data.byReason.find((r) => r.reason === reason);
        const hits = match?.hits ?? 0;
        const sharePct = match?.sharePct ?? 0;
        return {
          id: reason,
          label: t(labelKey),
          icon: <Icon className="h-3.5 w-3.5" />,
          value: formatPercent(sharePct),
          subtext: t('bots.hitsSubtext', { hits: formatNumber(hits) }),
        };
      }),
    ];
  }, [data]);

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-pe-border bg-pe-surface p-8 text-center text-xs text-zinc-400">
        {t('common.loading')}
      </div>
    );
  }

  if (!data) return null;

  const maxCategoryHits = Math.max(...data.byCategory.map((c) => c.hits), 1);
  const maxBotHits = Math.max(...data.topBots.map((b) => b.hits), 1);

  return (
    <div className="space-y-4">
      {summaryItems && <StatStrip items={summaryItems} />}

      <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
        <h2 className="mb-3 text-xs font-semibold tracking-wider text-zinc-400 uppercase">
          {t('bots.dailyTrend')}
        </h2>
        <BarChart
          bars={data.series.map((s) => ({ label: s.dateYmd, value: s.hits }))}
          color="#f59e0b"
        />
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
          <h2 className="mb-3 text-xs font-semibold tracking-wider text-zinc-400 uppercase">
            {t('bots.categories')}
          </h2>
          {data.byCategory.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-500">{t('common.noData')}</div>
          ) : (
            <div className="space-y-2">
              {data.byCategory.map((item) => {
                const barPct = Math.max(2, Math.round((item.hits / maxCategoryHits) * 100));
                return (
                  <div
                    key={item.category}
                    className="relative flex items-center justify-between gap-3 overflow-hidden rounded-md px-2.5 py-2 text-xs"
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 rounded-md bg-pe-warning/15"
                      style={{ width: `${barPct}%` }}
                    />
                    <span className="relative z-10 flex min-w-0 items-center gap-2 font-medium text-zinc-100">
                      <Globe className="h-3.5 w-3.5 shrink-0 text-pe-warning" aria-hidden="true" />
                      <span className="truncate">{t(CATEGORY_LABELS[item.category])}</span>
                    </span>
                    <span className="relative z-10 flex shrink-0 items-center gap-2.5 tabular-nums">
                      <span className="font-semibold text-pe-warning">
                        {formatPercent(item.sharePct)}
                      </span>
                      <span
                        className="text-zinc-400"
                        title={formatNumber(item.hits)}
                      >
                        {formatCompact(item.hits)}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
          <h2 className="mb-3 text-xs font-semibold tracking-wider text-zinc-400 uppercase">
            {t('bots.topBots')}
          </h2>
          {data.topBots.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-500">{t('common.noData')}</div>
          ) : (
            <div className="space-y-2">
              {data.topBots.map((item) => {
                const barPct = Math.max(2, Math.round((item.hits / maxBotHits) * 100));
                const displayName = item.isUnidentified
                  ? t('bots.category.unidentified')
                  : item.label;
                return (
                  <div
                    key={`${item.category}-${item.label}`}
                    className="relative flex items-center justify-between gap-3 overflow-hidden rounded-md px-2.5 py-2 text-xs"
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 rounded-md bg-pe-warning/15"
                      style={{ width: `${barPct}%` }}
                    />
                    <span className="relative z-10 flex min-w-0 items-center gap-2">
                      <span className="truncate font-medium text-zinc-100" title={displayName}>
                        {displayName}
                      </span>
                      {!item.isUnidentified && (
                        <span className="hidden shrink-0 rounded bg-pe-input px-1.5 py-0.5 text-[11px] text-zinc-400 sm:inline">
                          {t(CATEGORY_LABELS[item.category])}
                        </span>
                      )}
                    </span>
                    <span className="relative z-10 flex shrink-0 items-center gap-2.5 tabular-nums">
                      <span className="font-semibold text-pe-warning">
                        {formatPercent(item.sharePct)}
                      </span>
                      <span
                        className="text-zinc-400"
                        title={formatNumber(item.hits)}
                      >
                        {formatCompact(item.hits)}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
