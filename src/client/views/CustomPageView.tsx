import { useCallback, useEffect, useRef, useState } from 'react';
import type { FilterKey } from '../../shared/analytics';
import type { CustomPageMeta, CustomPageResponse } from '../../shared/custom-widgets';
import { CustomBlocksRenderer, type CustomTableState } from '../components/CustomBlocks';
import { t } from '../i18n';
import { ApiError, apiFetch } from '../lib/api';
import { renderCustomIcon } from '../lib/customIcons';
import { buildAnalyticsQueryString, type QueryState } from '../lib/format';

const DEFAULT_TABLE_STATE: CustomTableState = {
  search: '',
  sort: null,
  page: 1,
  pageSize: 50,
};

export function CustomPageView({
  pageMeta,
  siteId,
  query,
  onToggleFilter,
  onRetentionNotice,
  liveVersion = 0,
}: {
  pageMeta: CustomPageMeta;
  siteId: string;
  query: QueryState;
  onToggleFilter?: (key: FilterKey, value: string) => void;
  onRetentionNotice: (msg: string | null) => void;
  liveVersion?: number;
}) {
  const [data, setData] = useState<CustomPageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tableState, setTableState] = useState<CustomTableState>(DEFAULT_TABLE_STATE);
  const lastFetchKeyRef = useRef('');

  useEffect(() => {
    setTableState(DEFAULT_TABLE_STATE);
    setData(null);
    lastFetchKeyRef.current = '';
  }, [pageMeta.id]);

  useEffect(() => {
    setTableState((prev) => (prev.page === 1 ? prev : { ...prev, page: 1 }));
  }, [siteId, query]);

  const handleTableStateChange = useCallback((next: Partial<CustomTableState>) => {
    setTableState((prev) => ({ ...prev, ...next }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const qs = buildAnalyticsQueryString(query, {
      siteId,
      search: tableState.search.trim() || undefined,
      sortBy: tableState.sort?.key,
      sortDir: tableState.sort?.direction,
      page: tableState.page > 1 ? tableState.page : undefined,
      pageSize: tableState.pageSize !== 50 ? tableState.pageSize : undefined,
    });
    const fetchKey = `/api/custom/pages/${encodeURIComponent(pageMeta.id)}?${qs}`;
    const isSilent = lastFetchKeyRef.current === fetchKey;
    lastFetchKeyRef.current = fetchKey;

    if (!isSilent) {
      setLoading(true);
      setError(null);
    }

    apiFetch<CustomPageResponse>(fetchKey)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
        onRetentionNotice(res.retentionNotice);
      })
      .catch((err) => {
        if (cancelled || isSilent) return;
        setError(err instanceof ApiError ? err.message : t('custom.pageLoadFailed'));
      })
      .finally(() => {
        if (!cancelled && !isSilent) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pageMeta.id, siteId, query, tableState, liveVersion, onRetentionNotice]);

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-pe-border bg-pe-surface p-8 text-center text-xs text-zinc-400">
        {t('common.loading')}
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-pe-negative/40 bg-pe-negative/10 p-4 text-xs text-pe-negative">
        {error}
      </div>
    );
  }

  const page = data?.page ?? pageMeta;
  const blocks = data?.blocks ?? [];

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-pe-border bg-pe-surface text-pe-emerald">
          {renderCustomIcon(page.icon, 'h-4 w-4')}
        </div>
        <div>
          <h1 className="text-lg font-semibold text-zinc-100">{page.title}</h1>
          {page.subtitle && <p className="text-xs text-zinc-400">{page.subtitle}</p>}
        </div>
      </div>

      {blocks.length === 0 ? (
        <div className="rounded-xl border border-pe-border bg-pe-surface p-8 text-center text-xs text-zinc-400">
          {t('custom.pageEmpty')}
        </div>
      ) : (
        <CustomBlocksRenderer
          blocks={blocks}
          scopeKey={pageMeta.id}
          filters={query.filters}
          onToggleFilter={onToggleFilter}
          tableState={tableState}
          onTableStateChange={handleTableStateChange}
        />
      )}
    </div>
  );
}
