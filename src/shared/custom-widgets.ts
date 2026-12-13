import type { FilterKey } from './analytics';

export type CustomIconName =
  | 'layers'
  | 'bar-chart'
  | 'file-text'
  | 'globe'
  | 'gamepad'
  | 'sparkles'
  | 'users'
  | 'user'
  | 'eye'
  | 'zap'
  | 'trending-up'
  | 'clock'
  | 'tag'
  | 'shopping-cart'
  | 'compass'
  | 'activity'
  | 'database'
  | 'shield'
  | 'filter'
  | 'hash';

export type CustomValueFormat =
  | 'text'
  | 'mono'
  | 'number'
  | 'compact'
  | 'decimal'
  | 'percent'
  | 'duration'
  | 'badge'
  | 'delta';

export type CustomCellValue = string | number | boolean | null | undefined;

export type CustomWidgetKind =
  | 'kpi'
  | 'kpi_grid'
  | 'stat_strip'
  | 'area_chart'
  | 'bar_chart'
  | 'table'
  | 'data_table'
  | 'dimension_list';

export interface CustomKpiWidgetData {
  kind: 'kpi';
  value: string | number;
  deltaPct?: number | null;
  invertDelta?: boolean;
  unit?: string;
  sparkline?: number[];
}

export interface CustomKpiGridItem {
  id: string;
  label: string;
  value: string | number;
  format?: CustomValueFormat;
  deltaPct?: number | null;
  invertDelta?: boolean;
  unit?: string;
  subtext?: string;
  sparkline?: number[];
}

export interface CustomKpiGridWidgetData {
  kind: 'kpi_grid';
  items: CustomKpiGridItem[];
}

export interface CustomStatStripItem {
  id: string;
  label: string;
  value: string | number;
  format?: CustomValueFormat;
  deltaPct?: number | null;
  subtext?: string;
  icon?: CustomIconName;
}

export interface CustomStatStripWidgetData {
  kind: 'stat_strip';
  items: CustomStatStripItem[];
}

export interface CustomAreaChartPoint {
  label: string;
  value: number;
  prevValue?: number;
}

export interface CustomAreaChartWidgetData {
  kind: 'area_chart';
  series: CustomAreaChartPoint[];
  valueLabel?: string;
  prevLabel?: string;
  format?: 'number' | 'compact' | 'decimal' | 'percent' | 'duration';
}

export interface CustomBarChartPoint {
  label: string;
  value: number;
}

export interface CustomBarChartWidgetData {
  kind: 'bar_chart';
  bars: CustomBarChartPoint[];
  color?: string;
  emptyText?: string;
}

export interface CustomTableWidgetData {
  kind: 'table';
  columns: string[];
  rows: Array<Record<string, string | number>>;
}

export interface CustomDataTableColumn {
  id: string;
  label: string;
  align?: 'left' | 'right';
  format?: CustomValueFormat;
  sortable?: boolean;
  hideable?: boolean;
  defaultVisible?: boolean;
  muted?: boolean;
}

export interface CustomDataTableSort {
  key: string;
  direction: 'asc' | 'desc';
}

export interface CustomDataTableWidgetData {
  kind: 'data_table';
  caption?: string;
  columns: CustomDataTableColumn[];
  rows: Array<Record<string, CustomCellValue>>;
  rowKey?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  showColumnsToggle?: boolean;
  defaultSort?: CustomDataTableSort | null;
  pageSize?: number;
  pageSizeOptions?: number[];
  hidePagination?: boolean;
  emptyText?: string;
  itemLabel?: { singular: string; plural: string };
  total?: number;
  rowFilterKey?: FilterKey;
  rowFilterField?: string;
}

export interface CustomDimensionListItem {
  key: string;
  value: number;
  secondaryValue?: number;
}

export interface CustomDimensionListWidgetData {
  kind: 'dimension_list';
  items: CustomDimensionListItem[];
  keyLabel?: string;
  valueLabel?: string;
  limit?: number;
  format?: 'number' | 'compact' | 'decimal' | 'percent' | 'duration';
  filterKey?: FilterKey;
}

export type CustomWidgetPayload =
  | CustomKpiWidgetData
  | CustomKpiGridWidgetData
  | CustomStatStripWidgetData
  | CustomAreaChartWidgetData
  | CustomBarChartWidgetData
  | CustomTableWidgetData
  | CustomDataTableWidgetData
  | CustomDimensionListWidgetData;

export type CustomWidgetSpec = CustomWidgetPayload & {
  id: string;
  title?: string;
  subtitle?: string;
};

export interface CustomWidgetsResponse {
  fromSec: number;
  toSec: number;
  widgets: CustomWidgetSpec[];
}

export interface CustomPageMeta {
  id: string;
  title: string;
  subtitle?: string;
  icon?: CustomIconName;
  section?: string;
}

export interface CustomPageResponse {
  page: CustomPageMeta;
  fromSec: number;
  toSec: number;
  retentionNotice: string | null;
  blocks: CustomWidgetSpec[];
}
