import type { AnalyticsFilters } from '../shared/analytics';
import type {
  CustomAreaChartWidgetData,
  CustomBarChartWidgetData,
  CustomDataTableWidgetData,
  CustomDimensionListWidgetData,
  CustomKpiGridWidgetData,
  CustomKpiWidgetData,
  CustomStatStripWidgetData,
} from '../shared/custom-widgets';
import type { CustomPageDefinition } from './config';

type BlockMeta = {
  id?: string;
  title?: string;
  subtitle?: string;
};

type CustomWidgetOf<T> = T & {
  id: string;
  title?: string;
  subtitle?: string;
};

/**
 * Defines a custom dashboard page that automatically appears in the sidebar.
 */
export function defineCustomPage(definition: CustomPageDefinition): CustomPageDefinition {
  return definition;
}

/**
 * Renders PulseEdge's built-in StatStrip KPI bar using structured item configs.
 */
export function statStrip(
  options: Omit<CustomStatStripWidgetData, 'kind'> & BlockMeta,
): CustomWidgetOf<CustomStatStripWidgetData> {
  const { id = 'stat_strip', title, subtitle, ...rest } = options;
  return {
    id,
    title,
    subtitle,
    kind: 'stat_strip',
    ...rest,
  };
}

/**
 * Renders PulseEdge's built-in DataTable (search, sorting, pagination, column toggle).
 */
export function dataTable(
  options: Omit<CustomDataTableWidgetData, 'kind'> & BlockMeta,
): CustomWidgetOf<CustomDataTableWidgetData> {
  const { id = 'data_table', title, subtitle, ...rest } = options;
  return {
    id,
    title,
    subtitle,
    kind: 'data_table',
    ...rest,
  };
}

/**
 * Renders PulseEdge's AreaChart card with optional previous-period dashed comparison line.
 */
export function areaChart(
  options: Omit<CustomAreaChartWidgetData, 'kind'> & { id?: string; title: string; subtitle?: string },
): CustomWidgetOf<CustomAreaChartWidgetData> {
  const { id = 'area_chart', title, subtitle, ...rest } = options;
  return {
    id,
    title,
    subtitle,
    kind: 'area_chart',
    ...rest,
  };
}

/**
 * Renders PulseEdge's BarChart card.
 */
export function barChart(
  options: Omit<CustomBarChartWidgetData, 'kind'> & { id?: string; title: string; subtitle?: string },
): CustomWidgetOf<CustomBarChartWidgetData> {
  const { id = 'bar_chart', title, subtitle, ...rest } = options;
  return {
    id,
    title,
    subtitle,
    kind: 'bar_chart',
    ...rest,
  };
}

/**
 * Renders a responsive grid of KPI cards with optional deltas and sparklines.
 */
export function kpiGrid(
  options: Omit<CustomKpiGridWidgetData, 'kind'> & BlockMeta,
): CustomWidgetOf<CustomKpiGridWidgetData> {
  const { id = 'kpi_grid', title, subtitle, ...rest } = options;
  return {
    id,
    title,
    subtitle,
    kind: 'kpi_grid',
    ...rest,
  };
}

/**
 * Renders a single KPI card (compatible with legacy customStats widgets).
 */
export function kpiCard(
  options: Omit<CustomKpiWidgetData, 'kind'> & { id?: string; title: string; subtitle?: string },
): CustomWidgetOf<CustomKpiWidgetData> {
  const { id = 'kpi', title, subtitle, ...rest } = options;
  return {
    id,
    title,
    subtitle,
    kind: 'kpi',
    ...rest,
  };
}

/**
 * Renders a ranked horizontal progress-bar card matching OverviewView's DimensionCard.
 */
export function dimensionList(
  options: Omit<CustomDimensionListWidgetData, 'kind'> & { id?: string; title: string; subtitle?: string },
): CustomWidgetOf<CustomDimensionListWidgetData> {
  const { id = 'dimension_list', title, subtitle, ...rest } = options;
  return {
    id,
    title,
    subtitle,
    kind: 'dimension_list',
    ...rest,
  };
}

/**
 * Calculates percentage delta between current and previous period values.
 */
export function calcDeltaPct(current: number, previous: number): number | null {
  if (previous <= 0) {
    return current > 0 ? 100 : null;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

const DEFAULT_LOCALE_SEGMENT_RE = /^[a-z]{2}(?:-[a-z]{2})?$/i;

/**
 * Removes a leading locale segment from a URL path (e.g. `/ru/game/5054480` -> `/game/5054480`).
 * When `locales` is provided, only those locale codes are stripped; otherwise standard 2-letter
 * codes like `en`, `ru`, `es`, `pt-br` are matched.
 */
export function stripPathLocale(rawPath: string, locales?: readonly string[]): string {
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed === '/') {
    return '/';
  }
  const qIdx = trimmed.indexOf('?');
  const pathPart = qIdx === -1 ? trimmed : trimmed.slice(0, qIdx);
  const queryPart = qIdx === -1 ? '' : trimmed.slice(qIdx);

  const normalized = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const slashIdx = normalized.indexOf('/', 1);
  const firstSegment = slashIdx === -1 ? normalized.slice(1) : normalized.slice(1, slashIdx);
  if (!firstSegment) {
    return `/${queryPart}`;
  }

  const lowerSeg = firstSegment.toLowerCase();
  const isLocale = locales
    ? locales.some((loc) => loc.toLowerCase() === lowerSeg)
    : DEFAULT_LOCALE_SEGMENT_RE.test(firstSegment);

  if (!isLocale) {
    return `${normalized}${queryPart}`;
  }
  if (slashIdx === -1) {
    return `/${queryPart}`;
  }
  const rest = normalized.slice(slashIdx);
  return `${rest || '/'}${queryPart}`;
}

const SESSION_COLUMN_FILTERS: ReadonlyArray<[keyof AnalyticsFilters, string]> = [
  ['country', 'country'],
  ['city', 'city'],
  ['browser', 'browser'],
  ['os', 'os'],
  ['device', 'device'],
  ['channel', 'channel'],
  ['referrer', 'referrer_domain'],
  ['utm_source', 'utm_source'],
  ['utm_medium', 'utm_medium'],
  ['utm_campaign', 'utm_campaign'],
  ['hostname', 'hostname'],
  ['entry', 'entry_path'],
  ['exit', 'exit_path'],
];

/**
 * Returns true if any global FilterBar filter is active.
 */
export function hasActiveFilters(filters: AnalyticsFilters): boolean {
  return Object.values(filters).some((v) => Boolean(v));
}

/**
 * Builds parameterized SQL WHERE clauses & bind params for `sessions` table
 * matching active FilterBar filters (`ctx.filters`).
 */
export function buildSessionFilterClauses(
  filters: AnalyticsFilters,
  sessionAlias = 's',
): { clauses: string[]; params: string[] } {
  const prefix = sessionAlias ? `${sessionAlias}.` : '';
  const clauses: string[] = [];
  const params: string[] = [];

  for (const [filterKey, col] of SESSION_COLUMN_FILTERS) {
    const val = filters[filterKey];
    if (val) {
      clauses.push(`${prefix}${col} = ?`);
      params.push(val);
    }
  }

  if (filters.page) {
    clauses.push(
      `EXISTS (SELECT 1 FROM events e_f WHERE e_f.session_id = ${prefix}id AND e_f.type = 'pageview' AND e_f.path = ?)`,
    );
    params.push(filters.page);
  }

  if (filters.event) {
    clauses.push(
      `EXISTS (SELECT 1 FROM events e_f WHERE e_f.session_id = ${prefix}id AND e_f.type != 'pageview' AND (e_f.event_name = ? OR e_f.type = ?))`,
    );
    params.push(filters.event, filters.event);
  }

  return { clauses, params };
}
