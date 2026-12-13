import { useEffect, useRef, useState } from 'react';
import type { FilterKey } from '../../shared/analytics';
import type { CustomWidgetsResponse } from '../../shared/custom-widgets';
import { CustomBlocksRenderer } from '../components/CustomBlocks';
import { t } from '../i18n';
import { ApiError, apiFetch } from '../lib/api';
import { buildAnalyticsQueryString, type QueryState } from '../lib/format';

export function CustomView({
  siteId,
  query,
  onToggleFilter,
  liveVersion = 0,
}: {
  siteId: string;
  query: QueryState;
  onToggleFilter?: (key: FilterKey, value: string) => void;
  liveVersion?: number;
}) {
  const [data, setData] = useState<CustomWidgetsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const lastFetchKeyRef = useRef('');

  useEffect(() => {
    let cancelled = false;
    const qs = buildAnalyticsQueryString(query, { siteId });
    const fetchKey = `/api/custom/widgets?${qs}`;
    const isSilent = lastFetchKeyRef.current === fetchKey;
    lastFetchKeyRef.current = fetchKey;
    if (!isSilent) {
      setLoading(true);
      setError(null);
    }
    apiFetch<CustomWidgetsResponse>(fetchKey)
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled && !isSilent) {
          setError(err instanceof ApiError ? err.message : t('custom.loadFailed'));
        }
      })
      .finally(() => {
        if (!cancelled && !isSilent) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [siteId, query, liveVersion]);

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-pe-border bg-pe-surface p-8 text-center text-xs text-zinc-400">
        {t('common.loading')}
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-pe-negative/40 bg-pe-negative/10 p-4 text-xs text-pe-negative">
        {error}
      </div>
    );
  }

  const widgets = data?.widgets ?? [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-semibold text-zinc-100">{t('custom.title')}</h1>
        <p className="text-xs text-zinc-400">{t('custom.subtitle')}</p>
      </div>

      {widgets.length === 0 ? (
        <div className="rounded-xl border border-pe-border bg-pe-surface p-8 text-center text-xs text-zinc-400">
          {t('custom.empty')}
        </div>
      ) : (
        <CustomBlocksRenderer
          blocks={widgets}
          filters={query.filters}
          onToggleFilter={onToggleFilter}
        />
      )}
    </div>
  );
}
