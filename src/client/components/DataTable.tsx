import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronsUpDown,
  ChevronUp,
  Columns3,
  Search,
} from 'lucide-react';
import { t } from '../i18n';
import { formatNumber } from '../lib/format';

export interface DataTableColumn<T> {
  id: string;
  label: string;
  align?: 'left' | 'right';
  sortable?: boolean;
  /** Used for client-side sorting when `onSortChange` is not provided */
  sortValue?: (row: T) => string | number;
  hideable?: boolean;
  defaultVisible?: boolean;
  headerClassName?: string;
  cellClassName?: string;
  render: (row: T) => ReactNode;
}

export interface DataTableSearchField {
  id: string;
  label: string;
  placeholder?: string;
}

export interface DataTableSortState {
  key: string;
  direction: 'asc' | 'desc';
}

export interface DataTableProps<T> {
  rows: T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T) => string;
  caption: string;
  loading?: boolean;
  emptyText?: string;
  onRowClick?: (row: T) => void;
  isRowActive?: (row: T) => boolean;
  storageKey?: string;
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  searchFields?: DataTableSearchField[];
  searchField?: string;
  onSearchFieldChange?: (fieldId: string) => void;
  itemLabel?: { singular: string; plural: string };
  showColumnsToggle?: boolean;
  toolbarExtra?: ReactNode;
  sort?: DataTableSortState | null;
  defaultSort?: DataTableSortState | null;
  onSortChange?: (next: DataTableSortState) => void;
  page?: number;
  pageSize?: number;
  total?: number;
  pageSizeOptions?: number[];
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  hidePagination?: boolean;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function readHiddenColumns(storageKey: string | undefined, columns: DataTableColumn<never>[]): Set<string> {
  const defaultHidden = new Set(
    columns.filter((c) => c.defaultVisible === false).map((c) => c.id),
  );
  if (!storageKey || typeof window === 'undefined') {
    return defaultHidden;
  }
  try {
    const raw = localStorage.getItem(`_pe_cols_${storageKey}`);
    if (!raw) return defaultHidden;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === 'string'));
    }
  } catch {
    // Ignore storage read errors
  }
  return defaultHidden;
}

export function DataTable<T>({
  rows,
  columns,
  getRowKey,
  caption,
  loading = false,
  emptyText,
  onRowClick,
  isRowActive,
  storageKey,
  search,
  onSearchChange,
  searchPlaceholder,
  searchFields,
  searchField,
  onSearchFieldChange,
  itemLabel,
  showColumnsToggle = true,
  toolbarExtra,
  sort: controlledSort,
  defaultSort = null,
  onSortChange,
  page: controlledPage,
  pageSize: controlledPageSize,
  total: controlledTotal,
  pageSizeOptions = [10, 25, 50, 100],
  onPageChange,
  onPageSizeChange,
  hidePagination = false,
}: DataTableProps<T>) {
  const captionId = useId();
  const columnsMenuRef = useRef<HTMLDivElement | null>(null);

  const [columnsOpen, setColumnsOpen] = useState(false);
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(() =>
    readHiddenColumns(storageKey, columns as DataTableColumn<never>[]),
  );
  const [internalSort, setInternalSort] = useState<DataTableSortState | null>(defaultSort);
  const [internalPage, setInternalPage] = useState(1);
  const [internalPageSize, setInternalPageSize] = useState(pageSizeOptions.includes(50) ? 50 : pageSizeOptions[0] ?? 25);
  const [sortAnnouncement, setSortAnnouncement] = useState('');

  const activeSort = controlledSort !== undefined ? controlledSort : internalSort;
  const page = controlledPage ?? internalPage;
  const pageSize = controlledPageSize ?? internalPageSize;

  useEffect(() => {
    if (!columnsOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (columnsMenuRef.current && !columnsMenuRef.current.contains(e.target as Node)) {
        setColumnsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setColumnsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [columnsOpen]);

  const visibleColumns = useMemo(
    () => columns.filter((c) => c.hideable === false || !hiddenCols.has(c.id)),
    [columns, hiddenCols],
  );

  const sortedRows = useMemo(() => {
    if (onSortChange || !activeSort) {
      return rows;
    }
    const col = columns.find((c) => c.id === activeSort.key);
    if (!col?.sortValue) {
      return rows;
    }
    const factor = activeSort.direction === 'asc' ? 1 : -1;
    const getValue = col.sortValue;
    return [...rows].sort((a, b) => {
      const va = getValue(a);
      const vb = getValue(b);
      if (typeof va === 'number' && typeof vb === 'number') {
        return factor * (va - vb);
      }
      return factor * collator.compare(String(va), String(vb));
    });
  }, [rows, columns, activeSort, onSortChange]);

  const isServerPaginated = controlledTotal !== undefined;
  const totalCount = controlledTotal ?? sortedRows.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  const displayRows = useMemo(() => {
    if (hidePagination || isServerPaginated) {
      return sortedRows;
    }
    const start = (safePage - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, hidePagination, isServerPaginated, safePage, pageSize]);

  function toggleColumn(colId: string) {
    setHiddenCols((prev) => {
      const next = new Set(prev);
      if (next.has(colId)) {
        next.delete(colId);
      } else {
        const remainingVisible = columns.filter(
          (c) => c.id !== colId && (c.hideable === false || !next.has(c.id)),
        ).length;
        if (remainingVisible === 0) return prev;
        next.add(colId);
      }
      if (storageKey && typeof window !== 'undefined') {
        try {
          localStorage.setItem(`_pe_cols_${storageKey}`, JSON.stringify(Array.from(next)));
        } catch {
          // Ignore storage write errors
        }
      }
      return next;
    });
  }

  function handleSort(col: DataTableColumn<T>) {
    if (!col.sortable) return;
    const nextDir: 'asc' | 'desc' =
      activeSort?.key === col.id && activeSort.direction === 'desc' ? 'asc' : 'desc';
    const next: DataTableSortState = { key: col.id, direction: nextDir };
    if (onSortChange) {
      onSortChange(next);
    } else {
      setInternalSort(next);
    }
    setSortAnnouncement(
      t('table.sortedBy', {
        column: col.label,
        direction: nextDir === 'asc' ? t('table.sortAsc') : t('table.sortDesc'),
      }),
    );
  }

  function handlePageChange(nextPage: number) {
    const clamped = Math.min(Math.max(1, nextPage), totalPages);
    if (onPageChange) {
      onPageChange(clamped);
    } else {
      setInternalPage(clamped);
    }
  }

  function handlePageSizeChange(nextSize: number) {
    if (onPageSizeChange) {
      onPageSizeChange(nextSize);
    } else {
      setInternalPageSize(nextSize);
      setInternalPage(1);
    }
  }

  const activeField = searchFields?.find((f) => f.id === searchField) ?? searchFields?.[0];
  const resolvedPlaceholder = activeField?.placeholder ?? searchPlaceholder ?? t('common.search');
  const showToolbar =
    onSearchChange !== undefined || showColumnsToggle || toolbarExtra !== undefined;

  const fromIdx = totalCount === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const toIdx = Math.min(totalCount, safePage * pageSize);
  const resolvedItemLabel = itemLabel ?? {
    singular: t('table.itemSingular'),
    plural: t('table.itemPlural'),
  };
  const countWord = totalCount === 1 ? resolvedItemLabel.singular : resolvedItemLabel.plural;

  return (
    <div className="rounded-xl border border-pe-border bg-pe-surface">
      {showToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-pe-border px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {onSearchChange !== undefined && (
              <div className="flex w-full items-center rounded-lg border border-pe-border bg-pe-input focus-within:border-pe-emerald sm:w-auto sm:min-w-[290px]">
                {searchFields && searchFields.length > 0 && onSearchFieldChange ? (
                  <select
                    aria-label={t('table.searchField')}
                    value={activeField?.id ?? searchFields[0].id}
                    onChange={(e) => onSearchFieldChange(e.target.value)}
                    className="shrink-0 border-r border-pe-border bg-transparent py-1.5 pr-2 pl-3 text-xs font-medium text-zinc-200 outline-none"
                  >
                    {searchFields.map((f) => (
                      <option key={f.id} value={f.id} className="bg-pe-surface text-zinc-100">
                        {f.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Search className="ml-2.5 h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
                )}
                <input
                  type="search"
                  value={search ?? ''}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={resolvedPlaceholder}
                  aria-label={resolvedPlaceholder}
                  className="w-full bg-transparent px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
                />
              </div>
            )}
            {toolbarExtra}
          </div>

          <div className="ml-auto flex items-center gap-3">
            <span className="text-xs tabular-nums text-zinc-400">
              {formatNumber(totalCount)} {countWord}
            </span>

            {showColumnsToggle && (
              <div ref={columnsMenuRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={columnsOpen}
                  onClick={() => setColumnsOpen((o) => !o)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    columnsOpen
                      ? 'border-pe-emerald/60 bg-pe-input text-zinc-100'
                      : 'border-pe-border bg-pe-input text-zinc-200 hover:border-pe-border-hover hover:text-zinc-100'
                  }`}
                >
                  <Columns3 className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                  <span>{t('table.columns')}</span>
                  <span className="rounded bg-pe-border px-1.5 py-0.5 text-[12px] tabular-nums text-zinc-300">
                    {visibleColumns.length}
                  </span>
                </button>

                {columnsOpen && (
                  <div
                    role="menu"
                    aria-label={t('table.toggleColumns')}
                    className="absolute right-0 top-full z-30 mt-1.5 w-52 rounded-lg border border-pe-border-hover bg-pe-input p-1.5 shadow-xl"
                  >
                    <div className="px-2 py-1 text-[12px] font-medium tracking-wider text-zinc-500 uppercase">
                      {t('table.visibleColumns')}
                    </div>
                    {columns.map((col) => {
                      const isVisible = col.hideable === false || !hiddenCols.has(col.id);
                      const disabled = col.hideable === false;
                      return (
                        <label
                          key={col.id}
                          className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-xs ${
                            disabled
                              ? 'cursor-not-allowed text-zinc-500'
                              : 'cursor-pointer text-zinc-200 hover:bg-pe-hover'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isVisible}
                            disabled={disabled}
                            onChange={() => toggleColumn(col.id)}
                            className="accent-pe-emerald"
                          />
                          <span>{col.label}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {loading && rows.length === 0 ? (
        <div className="p-10 text-center text-xs text-zinc-400">{t('common.loading')}</div>
      ) : displayRows.length === 0 ? (
        <div className="p-10 text-center text-xs text-zinc-500">
          {emptyText ?? t('common.noData')}
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby={captionId}
          className="overflow-x-auto outline-none focus-visible:ring-1 focus-visible:ring-pe-emerald"
        >
          <span className="sr-only" role="status">
            {sortAnnouncement}
          </span>
          <table className="w-full border-collapse text-left text-xs">
            <caption id={captionId} className="sr-only">
              {caption}
            </caption>
            <thead className="border-b border-pe-border bg-pe-header text-[13px] font-medium text-zinc-400">
              <tr>
                {visibleColumns.map((col) => {
                  const isSorted = activeSort?.key === col.id;
                  const ariaSort = isSorted
                    ? activeSort.direction === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : undefined;
                  const isRight = col.align === 'right';

                  if (col.sortable) {
                    return (
                      <th
                        key={col.id}
                        scope="col"
                        aria-sort={ariaSort}
                        className={`group/th p-0 font-medium whitespace-nowrap ${col.headerClassName ?? ''}`}
                      >
                        <button
                          type="button"
                          aria-description={t('table.sortable')}
                          onClick={() => handleSort(col)}
                          className={`flex min-h-9 w-full items-center gap-1 px-2.5 py-2.5 font-medium transition-colors group-first/th:pl-4 group-last/th:pr-4 hover:text-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-pe-emerald ${
                            isRight ? 'justify-end' : 'justify-start'
                          } ${isSorted ? 'text-zinc-200' : 'text-zinc-400'}`}
                        >
                          {isRight && (
                            <SortIcon active={isSorted} direction={activeSort?.direction} />
                          )}
                          <span>{col.label}</span>
                          {!isRight && (
                            <SortIcon active={isSorted} direction={activeSort?.direction} />
                          )}
                        </button>
                      </th>
                    );
                  }

                  return (
                    <th
                      key={col.id}
                      scope="col"
                      className={`px-2.5 py-2.5 font-medium whitespace-nowrap first:pl-4 last:pr-4 ${
                        isRight ? 'text-right' : 'text-left'
                      } ${col.headerClassName ?? ''}`}
                    >
                      {col.label}
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-pe-border/80">
              {displayRows.map((row) => {
                const active = isRowActive?.(row) ?? false;
                return (
                  <tr
                    key={getRowKey(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={`transition-colors ${onRowClick ? 'cursor-pointer' : ''} ${
                      active ? 'bg-pe-emerald/10' : 'hover:bg-pe-hover'
                    }`}
                  >
                    {visibleColumns.map((col) => (
                      <td
                        key={col.id}
                        className={`px-2.5 py-2.5 whitespace-nowrap first:pl-4 last:pr-4 ${
                          col.align === 'right' ? 'text-right tabular-nums' : 'text-left'
                        } ${col.cellClassName ?? ''}`}
                      >
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!hidePagination && totalCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-pe-border px-4 py-2.5 text-xs text-zinc-400">
          <span className="tabular-nums">
            {t('table.showingRange', {
              from: formatNumber(fromIdx),
              to: formatNumber(toIdx),
              total: formatNumber(totalCount),
              items: countWord,
            })}
          </span>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">
              <span className="text-zinc-500">{t('table.pageSize')}</span>
              <select
                value={pageSize}
                onChange={(e) => handlePageSizeChange(Number(e.target.value))}
                className="rounded-md border border-pe-border bg-pe-input px-2 py-1 text-xs tabular-nums text-zinc-200 outline-none focus:border-pe-emerald"
              >
                {pageSizeOptions.map((opt) => (
                  <option key={opt} value={opt} className="bg-pe-surface text-zinc-100">
                    {opt}
                  </option>
                ))}
              </select>
            </label>

            <div className="inline-flex items-center divide-x divide-pe-border rounded-md border border-pe-border bg-pe-input">
              <button
                type="button"
                aria-label={t('table.firstPage')}
                disabled={safePage <= 1}
                onClick={() => handlePageChange(1)}
                className="p-1.5 text-zinc-300 transition-colors hover:bg-pe-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={t('common.previous')}
                disabled={safePage <= 1}
                onClick={() => handlePageChange(safePage - 1)}
                className="p-1.5 text-zinc-300 transition-colors hover:bg-pe-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <span className="px-2.5 py-1 text-xs font-medium tabular-nums text-zinc-200">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                aria-label={t('common.next')}
                disabled={safePage >= totalPages}
                onClick={() => handlePageChange(safePage + 1)}
                className="p-1.5 text-zinc-300 transition-colors hover:bg-pe-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={t('table.lastPage')}
                disabled={safePage >= totalPages}
                onClick={() => handlePageChange(totalPages)}
                className="p-1.5 text-zinc-300 transition-colors hover:bg-pe-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronsRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SortIcon({
  active,
  direction,
}: {
  active: boolean;
  direction?: 'asc' | 'desc';
}) {
  if (!active) {
    return <ChevronsUpDown className="h-3 w-3 shrink-0 text-zinc-600" aria-hidden="true" />;
  }
  return direction === 'asc' ? (
    <ChevronUp className="h-3 w-3 shrink-0 text-pe-emerald" aria-hidden="true" />
  ) : (
    <ChevronDown className="h-3 w-3 shrink-0 text-pe-emerald" aria-hidden="true" />
  );
}
