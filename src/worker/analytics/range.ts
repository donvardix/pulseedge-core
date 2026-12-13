import {
  FILTER_KEYS,
  type AnalyticsFilters,
  type FilterKey,
  type Granularity,
  type PeriodPreset,
} from '../../shared/analytics';

export interface ParsedAnalyticsQuery {
  period: PeriodPreset;
  offset: number;
  fromSec: number;
  toSec: number;
  prevFromSec: number;
  prevToSec: number;
  fromYmd: string;
  toYmd: string;
  prevFromYmd: string;
  prevToYmd: string;
  granularity: Granularity;
  exceedsRetention: boolean;
  retentionDays: number;
  retentionNotice: string | null;
  filters: AnalyticsFilters;
  hasFilters: boolean;
  hasExactTimeWindow: boolean;
  tzOffsetMin: number;
}

const VALID_PERIODS = new Set<PeriodPreset>([
  '30m',
  '24h',
  'today',
  'yesterday',
  '7d',
  '30d',
  '90d',
  'this_week',
  'this_month',
  'this_year',
  'all_time',
  'custom',
]);

function toUtcYmd(tsSec: number): string {
  return new Date(tsSec * 1000).toISOString().slice(0, 10);
}

interface ParsedCustomBound {
  utcSec: number;
  hasTime: boolean;
}

function parseCustomBound(
  raw: string | null,
  tzOffsetMin: number,
  isEnd: boolean,
): ParsedCustomBound | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const ms = Date.UTC(
      Number(y),
      Number(m) - 1,
      Number(d),
      isEnd ? 23 : 0,
      isEnd ? 59 : 0,
      isEnd ? 59 : 0,
    );
    if (!Number.isFinite(ms)) return null;
    return {
      utcSec: Math.floor(ms / 1000) + tzOffsetMin * 60,
      hasTime: false,
    };
  }

  const dateTime = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(trimmed);
  if (dateTime) {
    const [, y, m, d, hh, mm] = dateTime;
    const hour = Number(hh);
    const min = Number(mm);
    if (hour > 23 || min > 59) return null;
    const ms = Date.UTC(
      Number(y),
      Number(m) - 1,
      Number(d),
      hour,
      min,
      isEnd ? 59 : 0,
    );
    if (!Number.isFinite(ms)) return null;
    return {
      utcSec: Math.floor(ms / 1000) + tzOffsetMin * 60,
      hasTime: true,
    };
  }

  return null;
}

export function parseAnalyticsQuery(
  url: URL,
  rawRetentionDays: number,
  nowSec = Math.floor(Date.now() / 1000),
): ParsedAnalyticsQuery {
  const rawPeriod = (url.searchParams.get('period') ?? '7d') as PeriodPreset;
  const period: PeriodPreset = VALID_PERIODS.has(rawPeriod) ? rawPeriod : '7d';

  const parsedOffset = Number.parseInt(url.searchParams.get('offset') ?? '0', 10);
  const offset = Number.isFinite(parsedOffset) && parsedOffset <= 0 ? parsedOffset : 0;

  const parsedTz = Number.parseInt(url.searchParams.get('tzOffset') ?? '0', 10);
  // JS getTimezoneOffset() is minutes behind UTC (e.g. UTC+2 -> -120), clamp [-840, 840]
  const tzOffsetMin =
    Number.isFinite(parsedTz) && parsedTz >= -840 && parsedTz <= 840 ? parsedTz : 0;

  const tzShiftSec = tzOffsetMin * 60;
  const localNowSec = nowSec - tzShiftSec;
  const localDate = new Date(localNowSec * 1000);
  const localMidnightSec = Math.floor(localNowSec / 86400) * 86400;
  const localTodayMidnightUtc = localMidnightSec + tzShiftSec;

  let fromSec: number;
  let toSec: number;
  let hasExactTimeWindow = false;

  if (period === '30m') {
    toSec = nowSec + offset * 1800;
    fromSec = toSec - 1800;
    hasExactTimeWindow = true;
  } else if (period === '24h') {
    const end = nowSec + offset * 86400;
    toSec = end;
    fromSec = end - 86400;
  } else if (period === 'today') {
    fromSec = localTodayMidnightUtc + offset * 86400;
    toSec = offset === 0 ? nowSec : fromSec + 86399;
  } else if (period === 'yesterday') {
    fromSec = localTodayMidnightUtc + (offset - 1) * 86400;
    toSec = fromSec + 86399;
  } else if (period === '7d' || period === '30d' || period === '90d') {
    const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
    const endDayMidnight = localTodayMidnightUtc + offset * days * 86400;
    fromSec = endDayMidnight - (days - 1) * 86400;
    toSec = offset === 0 ? nowSec : endDayMidnight + 86399;
  } else if (period === 'this_week') {
    const dayOfWeek = (localDate.getUTCDay() + 6) % 7; // Monday = 0
    const mondayMidnight = localTodayMidnightUtc - dayOfWeek * 86400 + offset * 7 * 86400;
    fromSec = mondayMidnight;
    toSec = offset === 0 ? nowSec : mondayMidnight + 7 * 86400 - 1;
  } else if (period === 'this_month') {
    const y = localDate.getUTCFullYear();
    const m = localDate.getUTCMonth();
    fromSec = Math.floor(Date.UTC(y, m + offset, 1) / 1000) + tzShiftSec;
    const nextMonthStart = Math.floor(Date.UTC(y, m + offset + 1, 1) / 1000) + tzShiftSec;
    toSec = offset === 0 ? nowSec : nextMonthStart - 1;
  } else if (period === 'this_year') {
    const y = localDate.getUTCFullYear();
    fromSec = Math.floor(Date.UTC(y + offset, 0, 1) / 1000) + tzShiftSec;
    const nextYearStart = Math.floor(Date.UTC(y + offset + 1, 0, 1) / 1000) + tzShiftSec;
    toSec = offset === 0 ? nowSec : nextYearStart - 1;
  } else if (period === 'all_time') {
    fromSec = 0;
    toSec = nowSec;
  } else {
    const customFrom = parseCustomBound(url.searchParams.get('from'), tzOffsetMin, false);
    const customTo = parseCustomBound(url.searchParams.get('to'), tzOffsetMin, true);
    if (customFrom !== null && customTo !== null && customTo.utcSec >= customFrom.utcSec) {
      hasExactTimeWindow = customFrom.hasTime || customTo.hasTime;
      const span = Math.max(60, customTo.utcSec - customFrom.utcSec + 1);
      fromSec = customFrom.utcSec + offset * span;
      toSec = customTo.utcSec + offset * span;
    } else {
      fromSec = localTodayMidnightUtc - 6 * 86400;
      toSec = nowSec;
    }
  }

  const spanSec = Math.max(60, toSec - fromSec + 1);
  const prevToSec = period === 'all_time' ? 0 : fromSec - 1;
  const prevFromSec = period === 'all_time' ? 0 : fromSec - spanSec;

  const requestedGranularity = url.searchParams.get('granularity');
  let granularity: Granularity;
  if (
    period === '30m' ||
    period === '24h' ||
    period === 'today' ||
    period === 'yesterday' ||
    (period === 'custom' && spanSec <= 2 * 86400)
  ) {
    granularity = 'hour';
  } else if (requestedGranularity === 'hour' && spanSec <= 7 * 86400 + 86400) {
    granularity = 'hour';
  } else {
    granularity = 'day';
  }

  const filters: AnalyticsFilters = {};
  for (const key of FILTER_KEYS) {
    const val = url.searchParams.get(`f_${key}`)?.trim();
    if (val) {
      filters[key as FilterKey] = val;
    }
  }
  const hasFilters = Object.keys(filters).length > 0;

  const retentionCutoffSec = nowSec - rawRetentionDays * 86400;
  const exceedsRetention =
    period !== 'all_time' && fromSec < retentionCutoffSec - 3600;
  const retentionNotice = exceedsRetention
    ? `Detailed sessions, events, and cross-filtering are retained for ${rawRetentionDays} days.`
    : null;

  return {
    period,
    offset,
    fromSec,
    toSec,
    prevFromSec,
    prevToSec,
    fromYmd: toUtcYmd(fromSec),
    toYmd: toUtcYmd(toSec),
    prevFromYmd: toUtcYmd(prevFromSec),
    prevToYmd: toUtcYmd(prevToSec),
    granularity,
    exceedsRetention,
    retentionDays: rawRetentionDays,
    retentionNotice,
    filters,
    hasFilters,
    hasExactTimeWindow,
    tzOffsetMin,
  };
}
