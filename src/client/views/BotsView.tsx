import { useEffect, useRef, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import type { BotsResponse } from '../../shared/analytics';
import type { BotReason } from '../../shared/tracker';
import { BarChart } from '../components/Charts';
import { t, type TranslationKey } from '../i18n';
import { apiFetch } from '../lib/api';
import { buildAnalyticsQueryString, formatNumber, type QueryState } from '../lib/format';

const REASON_LABELS: Record<BotReason, TranslationKey> = {
  datacenter_asn: 'bots.reason.datacenter_asn',
  known_bot: 'bots.reason.known_bot',
  missing_headers: 'bots.reason.missing_headers',
  origin_mismatch: 'bots.reason.origin_mismatch',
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

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-pe-border bg-pe-surface p-8 text-center text-xs text-zinc-400">
        {t('common.loading')}
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-pe-warning/40 bg-pe-surface p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-pe-warning">
            <ShieldAlert className="h-4 w-4" />
            <span>{t('bots.totalBlocked')}</span>
          </div>
          <div className="mt-2 tabular-nums text-2xl font-semibold text-zinc-100">
            {formatNumber(data.totalBlocked)}
          </div>
        </div>

        {(Object.keys(REASON_LABELS) as BotReason[]).map((reason) => {
          const hits = data.byReason.find((r) => r.reason === reason)?.hits ?? 0;
          return (
            <div key={reason} className="rounded-xl border border-pe-border bg-pe-surface p-4">
              <div className="text-xs text-zinc-400">{t(REASON_LABELS[reason])}</div>
              <div className="mt-2 tabular-nums text-xl font-semibold text-zinc-100">
                {formatNumber(hits)}
              </div>
            </div>
          );
        })}
      </div>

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
            {t('bots.topUas')}
          </h2>
          {data.topUserAgents.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-500">{t('common.noData')}</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-pe-border text-zinc-500">
                  <th className="py-2 font-medium">{t('bots.col.userAgent')}</th>
                  <th className="py-2 font-medium">{t('bots.col.reason')}</th>
                  <th className="py-2 text-right font-medium">{t('bots.col.hits')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pe-border/80">
                {data.topUserAgents.map((item, idx) => (
                  <tr key={`${item.reason}-${item.label}-${idx}`}>
                    <td className="py-2 pr-2 font-mono text-zinc-200">{item.label}</td>
                    <td className="py-2 pr-2 text-zinc-400">{item.reason}</td>
                    <td className="py-2 text-right tabular-nums font-medium text-pe-warning">
                      {formatNumber(item.hits)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
          <h2 className="mb-3 text-xs font-semibold tracking-wider text-zinc-400 uppercase">
            {t('bots.topPaths')}
          </h2>
          {data.topPaths.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-500">{t('common.noData')}</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-pe-border text-zinc-500">
                  <th className="py-2 font-medium">{t('bots.col.path')}</th>
                  <th className="py-2 font-medium">{t('bots.col.reason')}</th>
                  <th className="py-2 text-right font-medium">{t('bots.col.hits')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pe-border/80">
                {data.topPaths.map((item, idx) => (
                  <tr key={`${item.reason}-${item.label}-${idx}`}>
                    <td className="py-2 pr-2 font-mono text-zinc-200">{item.label}</td>
                    <td className="py-2 pr-2 text-zinc-400">{item.reason}</td>
                    <td className="py-2 text-right tabular-nums font-medium text-pe-warning">
                      {formatNumber(item.hits)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
