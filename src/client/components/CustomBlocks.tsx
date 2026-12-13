import { useMemo, useState, type ReactNode } from 'react';
import type { AnalyticsFilters, FilterKey } from '../../shared/analytics';
import type {
  CustomAreaChartPoint,
  CustomAreaChartWidgetData,
  CustomBarChartWidgetData,
  CustomCellValue,
  CustomDataTableColumn,
  CustomDataTableSort,
  CustomDataTableWidgetData,
  CustomDimensionListWidgetData,
  CustomKpiGridItem,
  CustomStatStripWidgetData,
  CustomTableWidgetData,
  CustomValueFormat,
  CustomWidgetSpec,
} from '../../shared/custom-widgets';
import { t } from '../i18n';
import { renderCustomIcon } from '../lib/customIcons';
import {
  formatCompact,
  formatDelta,
  formatDuration,
  formatNumber,
  formatPercent,
} from '../lib/format';
import { BarChart, Sparkline } from './Charts';
import { DataTable, type DataTableColumn, type DataTableSortState } from './DataTable';
import { StatStrip, type StatStripItem } from './StatStrip';

export interface CustomTableState {
  search: string;
  sort: CustomDataTableSort | null;
  page: number;
  pageSize: number;
}

function formatCellValue(value: CustomCellValue, format: CustomValueFormat = 'text'): string {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  const num = typeof value === 'number' ? value : Number(value);
  const isNum = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '' && Number.isFinite(num));

  switch (format) {
    case 'number':
      return isNum ? formatNumber(num) : String(value);
    case 'compact':
      return isNum ? formatCompact(num) : String(value);
    case 'decimal':
      return isNum ? num.toFixed(2) : String(value);
    case 'percent':
      return isNum ? formatPercent(num) : String(value);
    case 'duration':
      return isNum ? formatDuration(num) : String(value);
    case 'delta':
      return isNum ? formatDelta(num) : String(value);
    case 'mono':
    case 'badge':
    case 'text':
    default:
      return String(value);
  }
}

function renderFormattedCell(
  value: CustomCellValue,
  col: CustomDataTableColumn,
): ReactNode {
  if (value === null || value === undefined || value === '') {
    return <span className="text-zinc-500">—</span>;
  }

  const formatted = formatCellValue(value, col.format);
  if (col.format === 'mono') {
    return <span className="font-mono text-zinc-100">{formatted}</span>;
  }
  if (col.format === 'badge') {
    return (
      <span className="inline-flex rounded border border-pe-border bg-pe-input px-2 py-0.5 text-[11px] font-medium text-zinc-200">
        {formatted}
      </span>
    );
  }
  if (col.format === 'delta') {
    const num = typeof value === 'number' ? value : Number(value);
    const tone =
      !Number.isFinite(num) || num === 0
        ? 'text-zinc-400'
        : num > 0
          ? 'text-pe-positive'
          : 'text-pe-negative';
    return <span className={`font-medium ${tone}`}>{formatted}</span>;
  }
  return (
    <span className={col.muted ? 'text-zinc-400' : 'text-zinc-200'}>
      {formatted}
    </span>
  );
}

function CustomAreaChartBlock({
  title,
  subtitle,
  series,
  valueLabel,
  prevLabel,
  format = 'number',
}: CustomAreaChartWidgetData & { title?: string; subtitle?: string }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const hasPrev = series.some((pt) => pt.prevValue !== undefined);
  const resolvedValueLabel = valueLabel ?? t('custom.defaultValueLabel');
  const resolvedPrevLabel = prevLabel ?? t('custom.previousLabel');

  const formatTick = (val: number) => {
    if (format === 'percent') return `${Math.round(val)}%`;
    if (format === 'duration') return formatDuration(val);
    return formatCompact(val);
  };

  const formatPoint = (val: number) => formatCellValue(val, format);

  if (series.length === 0) {
    return (
      <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
        {title && (
          <div className="mb-3">
            <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
          </div>
        )}
        <div className="flex h-52 items-center justify-center text-xs text-zinc-500">
          {t('charts.noData')}
        </div>
      </section>
    );
  }

  const width = 820;
  const height = 220;
  const padL = 44;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxVal = Math.max(
    ...series.map((p: CustomAreaChartPoint) => Math.max(p.value, p.prevValue ?? 0)),
    format === 'percent' ? 10 : 1,
  );
  const count = series.length;
  const xAt = (i: number) =>
    count === 1 ? padL + plotW / 2 : padL + (i / (count - 1)) * plotW;
  const yAt = (val: number) => padT + plotH - (val / maxVal) * plotH;

  const currPoints = series.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.value).toFixed(1)}`).join(' ');
  const prevPoints = hasPrev
    ? series.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.prevValue ?? 0).toFixed(1)}`).join(' ')
    : '';
  const areaPoints = `${xAt(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${currPoints} ${xAt(count - 1).toFixed(1)},${(padT + plotH).toFixed(1)}`;
  const hovered = hoverIdx !== null ? series[hoverIdx] : null;
  const gridTicks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          {title && <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>}
          {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
        </div>
        {hasPrev && (
          <div className="flex items-center gap-3 text-[13px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-pe-emerald" /> {resolvedValueLabel}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-t border-dashed border-pe-muted" /> {resolvedPrevLabel}
            </span>
          </div>
        )}
      </div>

      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-56 w-full select-none"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {gridTicks.map((ratio) => {
            const y = padT + plotH - ratio * plotH;
            return (
              <g key={ratio}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="var(--pe-border)"
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-zinc-500 text-[12px] tabular-nums"
                >
                  {formatTick(maxVal * ratio)}
                </text>
              </g>
            );
          })}

          <polygon points={areaPoints} fill="#10b981" fillOpacity={0.12} />

          {hasPrev && (
            <polyline
              fill="none"
              stroke="#6b7280"
              strokeOpacity={0.65}
              strokeWidth={1.5}
              strokeDasharray="4 4"
              points={prevPoints}
            />
          )}

          <polyline
            fill="none"
            stroke="#10b981"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={currPoints}
          />

          {series.map((pt, idx) => {
            const showLabel =
              count <= 8 || idx === 0 || idx === count - 1 || idx % Math.ceil(count / 6) === 0;
            if (!showLabel) return null;
            return (
              <text
                key={`${pt.label}-${idx}`}
                x={xAt(idx)}
                y={height - 6}
                textAnchor={idx === 0 ? 'start' : idx === count - 1 ? 'end' : 'middle'}
                className="fill-zinc-500 text-[12px] tabular-nums"
              >
                {pt.label}
              </text>
            );
          })}

          {hoverIdx !== null && hovered && (
            <g>
              <line
                x1={xAt(hoverIdx)}
                y1={padT}
                x2={xAt(hoverIdx)}
                y2={padT + plotH}
                stroke="#14b8a6"
                strokeOpacity={0.5}
                strokeWidth={1}
              />
              {hasPrev && hovered.prevValue !== undefined && (
                <circle
                  cx={xAt(hoverIdx)}
                  cy={yAt(hovered.prevValue)}
                  r={3}
                  fill="#6b7280"
                />
              )}
              <circle
                cx={xAt(hoverIdx)}
                cy={yAt(hovered.value)}
                r={4}
                fill="#10b981"
                stroke="var(--pe-surface)"
                strokeWidth={1.5}
              />
            </g>
          )}

          {series.map((_, idx) => {
            const sliceW = plotW / Math.max(count, 1);
            const rx = idx === 0 ? padL : xAt(idx) - sliceW / 2;
            return (
              <rect
                key={idx}
                x={rx}
                y={padT}
                width={sliceW}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(idx)}
              />
            );
          })}
        </svg>

        {hovered && hoverIdx !== null && (
          <div
            className="pointer-events-none absolute top-2 z-10 rounded-lg border border-pe-border-hover bg-pe-input px-3 py-2 text-xs shadow-xl"
            style={{
              left: `${Math.min(76, Math.max(6, (xAt(hoverIdx) / width) * 100))}%`,
            }}
          >
            <div className="mb-1 font-medium text-zinc-300">{hovered.label}</div>
            <div className="flex items-center justify-between gap-4 tabular-nums">
              <span className="text-[#10b981]">{resolvedValueLabel}</span>
              <span className="font-semibold text-zinc-100">{formatPoint(hovered.value)}</span>
            </div>
            {hasPrev && hovered.prevValue !== undefined && (
              <div className="flex items-center justify-between gap-4 tabular-nums">
                <span className="text-zinc-400">{resolvedPrevLabel}</span>
                <span className="text-zinc-300">{formatPoint(hovered.prevValue)}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function CustomBarChartBlock({
  title,
  subtitle,
  bars,
  color,
  emptyText,
}: CustomBarChartWidgetData & { title?: string; subtitle?: string }) {
  return (
    <section className="rounded-xl border border-pe-border bg-pe-surface p-4">
      {(title || subtitle) && (
        <div className="mb-3">
          {title && <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>}
          {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
        </div>
      )}
      <BarChart bars={bars} color={color} emptyText={emptyText ?? t('charts.noData')} />
    </section>
  );
}

function CustomStatStripBlock({
  title,
  subtitle,
  items,
}: CustomStatStripWidgetData & { title?: string; subtitle?: string }) {
  const mapped: StatStripItem[] = items.map((item) => ({
    id: item.id,
    label: item.label,
    icon: renderCustomIcon(item.icon),
    value: formatCellValue(item.value, item.format ?? (typeof item.value === 'number' ? 'number' : 'text')),
    deltaPct: item.deltaPct,
    subtext: item.subtext ?? '',
  }));

  return (
    <div className="space-y-2">
      {(title || subtitle) && (
        <div>
          {title && <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>}
          {subtitle && <p className="text-xs text-zinc-400">{subtitle}</p>}
        </div>
      )}
      <StatStrip items={mapped} />
    </div>
  );
}

function KpiCardTile({ item }: { item: CustomKpiGridItem }) {
  const delta = item.deltaPct;
  let deltaClass = 'bg-pe-input text-zinc-400';
  if (delta !== undefined && delta !== null && delta !== 0) {
    const good = item.invertDelta ? delta < 0 : delta > 0;
    deltaClass = good
      ? 'bg-pe-positive/15 text-pe-positive'
      : 'bg-pe-negative/15 text-pe-negative';
  }

  return (
    <div className="flex flex-col justify-between rounded-xl border border-pe-border bg-pe-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs font-medium text-zinc-400">{item.label}</div>
          {item.subtext && <div className="mt-0.5 text-[13px] text-zinc-500">{item.subtext}</div>}
        </div>
        {delta !== undefined && delta !== null && (
          <span className={`rounded px-1.5 py-0.5 text-[13px] font-medium tabular-nums ${deltaClass}`}>
            {delta > 0 ? '+' : ''}
            {formatPercent(delta)}
          </span>
        )}
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-100">
          {formatCellValue(item.value, item.format ?? (typeof item.value === 'number' ? 'number' : 'text'))}
          {item.unit ? <span className="ml-1 text-xs font-normal text-zinc-400">{item.unit}</span> : null}
        </div>
        {item.sparkline && item.sparkline.length > 0 && <Sparkline values={item.sparkline} />}
      </div>
    </div>
  );
}

function CustomDataTableBlock({
  widget,
  scopeKey,
  filters,
  onToggleFilter,
  tableState,
  onTableStateChange,
}: {
  widget: CustomDataTableWidgetData & { id: string; title?: string; subtitle?: string };
  scopeKey?: string;
  filters?: AnalyticsFilters;
  onToggleFilter?: (key: FilterKey, value: string) => void;
  tableState?: CustomTableState;
  onTableStateChange?: (next: Partial<CustomTableState>) => void;
}) {
  const [localSearch, setLocalSearch] = useState('');
  const isServerControlled = widget.total !== undefined && Boolean(onTableStateChange);
  const searchValue = isServerControlled ? (tableState?.search ?? '') : localSearch;

  const columns = useMemo<DataTableColumn<Record<string, CustomCellValue>>[]>(
    () =>
      widget.columns.map((col) => ({
        id: col.id,
        label: col.label,
        align: col.align,
        sortable: col.sortable ?? true,
        sortValue: (row) => {
          const val = row[col.id];
          if (typeof val === 'number') return val;
          if (val === null || val === undefined) return '';
          return String(val);
        },
        hideable: col.hideable,
        defaultVisible: col.defaultVisible,
        render: (row) => renderFormattedCell(row[col.id], col),
      })),
    [widget.columns],
  );

  const filteredRows = useMemo(() => {
    if (isServerControlled) return widget.rows;
    const term = localSearch.trim().toLowerCase();
    if (!term) return widget.rows;
    return widget.rows.filter((row) =>
      widget.columns.some((col) => {
        const raw = row[col.id];
        if (raw === null || raw === undefined) return false;
        return String(raw).toLowerCase().includes(term);
      }),
    );
  }, [isServerControlled, localSearch, widget.columns, widget.rows]);

  const activeFilterVal =
    widget.rowFilterKey && filters ? filters[widget.rowFilterKey] : undefined;
  const filterField = widget.rowFilterField ?? widget.columns[0]?.id ?? 'key';

  return (
    <div className="space-y-2">
      {(widget.title || widget.subtitle) && (
        <div>
          {widget.title && <h2 className="text-sm font-semibold text-zinc-100">{widget.title}</h2>}
          {widget.subtitle && <p className="text-xs text-zinc-400">{widget.subtitle}</p>}
        </div>
      )}
      <DataTable
        rows={filteredRows}
        columns={columns}
        getRowKey={(row) => {
          if (widget.rowKey && row[widget.rowKey] !== undefined && row[widget.rowKey] !== null) {
            return String(row[widget.rowKey]);
          }
          const fallback = widget.columns.map((c) => String(row[c.id] ?? '')).join('|');
          return fallback;
        }}
        caption={widget.caption ?? widget.title ?? t('custom.title')}
        emptyText={widget.emptyText}
        storageKey={scopeKey ? `custom_${scopeKey}_${widget.id}` : `custom_${widget.id}`}
        search={widget.searchable === false ? undefined : searchValue}
        onSearchChange={
          widget.searchable === false
            ? undefined
            : (val) => {
                if (isServerControlled) {
                  onTableStateChange?.({ search: val, page: 1 });
                } else {
                  setLocalSearch(val);
                }
              }
        }
        searchPlaceholder={widget.searchPlaceholder ?? t('custom.searchPlaceholder')}
        showColumnsToggle={widget.showColumnsToggle ?? true}
        itemLabel={widget.itemLabel}
        sort={
          isServerControlled ? ((tableState?.sort as DataTableSortState | null) ?? widget.defaultSort ?? null) : undefined
        }
        defaultSort={widget.defaultSort ?? null}
        onSortChange={
          isServerControlled
            ? (next) => onTableStateChange?.({ sort: next, page: 1 })
            : undefined
        }
        page={isServerControlled ? tableState?.page : undefined}
        pageSize={isServerControlled ? tableState?.pageSize : widget.pageSize}
        total={isServerControlled ? widget.total : undefined}
        pageSizeOptions={widget.pageSizeOptions}
        onPageChange={isServerControlled ? (page) => onTableStateChange?.({ page }) : undefined}
        onPageSizeChange={
          isServerControlled
            ? (pageSize) => onTableStateChange?.({ pageSize, page: 1 })
            : undefined
        }
        hidePagination={widget.hidePagination}
        onRowClick={
          widget.rowFilterKey && onToggleFilter
            ? (row) => {
                const raw = row[filterField];
                if (raw !== undefined && raw !== null && raw !== '') {
                  onToggleFilter(widget.rowFilterKey!, String(raw));
                }
              }
            : undefined
        }
        isRowActive={
          widget.rowFilterKey && activeFilterVal !== undefined
            ? (row) => String(row[filterField] ?? '') === activeFilterVal
            : undefined
        }
      />
    </div>
  );
}

function CustomDimensionListBlock({
  widget,
  filters,
  onToggleFilter,
}: {
  widget: CustomDimensionListWidgetData & { title?: string; subtitle?: string };
  filters?: AnalyticsFilters;
  onToggleFilter?: (key: FilterKey, value: string) => void;
}) {
  const limit = widget.limit ?? 10;
  const rows = widget.items.slice(0, limit);
  const maxVal = Math.max(...rows.map((r) => r.value), 1);
  const activeFilterVal = widget.filterKey && filters ? filters[widget.filterKey] : undefined;
  const fmt = widget.format ?? 'number';

  return (
    <section className="flex flex-col rounded-xl border border-pe-border bg-pe-surface p-4">
      {(widget.title || widget.subtitle) && (
        <div className="mb-3">
          {widget.title && (
            <h2 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
              {widget.title}
            </h2>
          )}
          {widget.subtitle && <p className="mt-0.5 text-xs text-zinc-500">{widget.subtitle}</p>}
        </div>
      )}
      {rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-8 text-xs text-zinc-500">
          {t('common.noData')}
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-2 text-[13px] text-zinc-500">
            <span>{widget.keyLabel ?? t('custom.dimensionKey')}</span>
            <span className="tabular-nums">{widget.valueLabel ?? t('custom.dimensionValue')}</span>
          </div>
          {rows.map((row) => {
            const widthPct = Math.max(4, Math.round((row.value / maxVal) * 100));
            const isSelected = activeFilterVal !== undefined && activeFilterVal === row.key;
            const clickable = Boolean(widget.filterKey && onToggleFilter);
            return (
              <button
                key={row.key}
                type="button"
                disabled={!clickable}
                onClick={
                  clickable && widget.filterKey && onToggleFilter
                    ? () => onToggleFilter(widget.filterKey!, row.key)
                    : undefined
                }
                className={`relative flex w-full items-center justify-between overflow-hidden rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                  isSelected
                    ? 'bg-pe-emerald/15 ring-1 ring-pe-emerald'
                    : clickable
                      ? 'hover:bg-pe-hover'
                      : 'cursor-default'
                }`}
              >
                <span
                  className="pointer-events-none absolute inset-y-0 left-0 bg-pe-emerald/12"
                  style={{ width: `${widthPct}%` }}
                />
                <span className="relative z-10 truncate pr-3 font-medium text-zinc-200">
                  {row.key}
                </span>
                <span className="relative z-10 shrink-0 tabular-nums text-zinc-300">
                  {formatCellValue(row.value, fmt)}
                  {row.secondaryValue !== undefined && (
                    <span className="ml-1.5 text-zinc-500">
                      ({formatNumber(row.secondaryValue)})
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

function LegacyTableBlock({
  widget,
}: {
  widget: CustomTableWidgetData & { title?: string; subtitle?: string };
}) {
  return (
    <section className="rounded-xl border border-pe-border bg-pe-surface p-5">
      {(widget.title || widget.subtitle) && (
        <div className="mb-3">
          {widget.title && <h2 className="text-sm font-semibold text-zinc-100">{widget.title}</h2>}
          {widget.subtitle && <p className="mt-0.5 text-xs text-zinc-400">{widget.subtitle}</p>}
        </div>
      )}
      {widget.rows.length === 0 ? (
        <div className="py-8 text-center text-xs text-zinc-500">{t('common.noData')}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-pe-border text-zinc-400">
                {widget.columns.map((col) => (
                  <th key={col} className="py-2 pr-4 font-medium">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-pe-border/60">
              {widget.rows.map((row, idx) => (
                <tr key={idx} className="text-zinc-200 hover:bg-pe-hover">
                  {widget.columns.map((col) => (
                    <td key={col} className="py-2 pr-4 tabular-nums">
                      {row[col] ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type BlockGroup =
  | { groupKind: 'kpi_row'; items: Array<CustomWidgetSpec & { kind: 'kpi' }> }
  | { groupKind: 'dim_row'; items: Array<CustomWidgetSpec & { kind: 'dimension_list' }> }
  | { groupKind: 'single'; item: CustomWidgetSpec };

function groupBlocks(blocks: CustomWidgetSpec[]): BlockGroup[] {
  const groups: BlockGroup[] = [];
  for (const block of blocks) {
    const last = groups[groups.length - 1];
    if (block.kind === 'kpi') {
      if (last && last.groupKind === 'kpi_row') {
        last.items.push(block);
      } else {
        groups.push({ groupKind: 'kpi_row', items: [block] });
      }
      continue;
    }
    if (block.kind === 'dimension_list') {
      if (last && last.groupKind === 'dim_row') {
        last.items.push(block);
      } else {
        groups.push({ groupKind: 'dim_row', items: [block] });
      }
      continue;
    }
    groups.push({ groupKind: 'single', item: block });
  }
  return groups;
}

export function CustomBlocksRenderer({
  blocks,
  scopeKey,
  filters,
  onToggleFilter,
  tableState,
  onTableStateChange,
}: {
  blocks: CustomWidgetSpec[];
  scopeKey?: string;
  filters?: AnalyticsFilters;
  onToggleFilter?: (key: FilterKey, value: string) => void;
  tableState?: CustomTableState;
  onTableStateChange?: (next: Partial<CustomTableState>) => void;
}) {
  const groups = useMemo(() => groupBlocks(blocks), [blocks]);

  return (
    <div className="space-y-4">
      {groups.map((group, gIdx) => {
        if (group.groupKind === 'kpi_row') {
          return (
            <div
              key={`kpi-row-${gIdx}`}
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              {group.items.map((w, idx) => (
                <KpiCardTile
                  key={`${w.id}-${idx}`}
                  item={{
                    id: w.id,
                    label: w.title ?? w.id,
                    subtext: w.subtitle,
                    value: w.value,
                    deltaPct: w.deltaPct,
                    invertDelta: w.invertDelta,
                    unit: w.unit,
                    sparkline: w.sparkline,
                  }}
                />
              ))}
            </div>
          );
        }

        if (group.groupKind === 'dim_row') {
          return (
            <div
              key={`dim-row-${gIdx}`}
              className={`grid grid-cols-1 gap-4 ${group.items.length > 1 ? 'lg:grid-cols-2' : ''}`}
            >
              {group.items.map((w, idx) => (
                <CustomDimensionListBlock
                  key={`${w.id}-${idx}`}
                  widget={w}
                  filters={filters}
                  onToggleFilter={onToggleFilter}
                />
              ))}
            </div>
          );
        }

        const w = group.item;
        const key = `${w.id}-${gIdx}`;
        switch (w.kind) {
          case 'stat_strip':
            return <CustomStatStripBlock key={key} {...w} />;
          case 'data_table':
            return (
              <CustomDataTableBlock
                key={key}
                widget={w}
                scopeKey={scopeKey}
                filters={filters}
                onToggleFilter={onToggleFilter}
                tableState={tableState}
                onTableStateChange={onTableStateChange}
              />
            );
          case 'area_chart':
            return <CustomAreaChartBlock key={key} {...w} />;
          case 'bar_chart':
            return <CustomBarChartBlock key={key} {...w} />;
          case 'kpi_grid':
            return (
              <div key={key} className="space-y-2">
                {(w.title || w.subtitle) && (
                  <div>
                    {w.title && <h2 className="text-sm font-semibold text-zinc-100">{w.title}</h2>}
                    {w.subtitle && <p className="text-xs text-zinc-400">{w.subtitle}</p>}
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {w.items.map((item) => (
                    <KpiCardTile key={item.id} item={item} />
                  ))}
                </div>
              </div>
            );
          case 'table':
            return <LegacyTableBlock key={key} widget={w} />;
          default:
            return null;
        }
      })}
    </div>
  );
}
