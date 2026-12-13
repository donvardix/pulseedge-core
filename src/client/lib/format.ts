import type { AnalyticsFilters, Granularity, PeriodPreset } from '../../shared/analytics';
import { getIntlLocale, t } from '../i18n';

export function formatNumber(n: number): string {
  return new Intl.NumberFormat(getIntlLocale()).format(Math.round(n));
}

export function formatCompact(n: number): string {
  return new Intl.NumberFormat(getIntlLocale(), {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(n);
}

export function formatPercent(n: number): string {
  return `${n.toFixed(1)}%`;
}

export function formatDuration(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  if (sec < 60) return t('format.duration.sec', { sec });
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins < 60) return t('format.duration.minSec', { min: mins, sec: remSec });
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return t('format.duration.hourMin', { hour: hrs, min: remMin });
}

export function formatDelta(deltaPct: number | null): string {
  if (deltaPct === null) return '—';
  const sign = deltaPct > 0 ? '+' : '';
  return `${sign}${deltaPct.toFixed(1)}%`;
}

export function formatTimeLocal(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleTimeString(getIntlLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatDateTimeLocal(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleString(getIntlLocale(), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatRelativeTime(unixSec: number, nowSec = Math.floor(Date.now() / 1000)): string {
  const diff = Math.max(0, nowSec - unixSec);
  if (diff < 45) return t('format.justNow');
  const rtf = new Intl.RelativeTimeFormat(getIntlLocale(), { numeric: 'always' });
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), 'hour');
  if (diff < 2592000) return rtf.format(-Math.round(diff / 86400), 'day');
  if (diff < 31536000) return rtf.format(-Math.round(diff / 2592000), 'month');
  return rtf.format(-Math.round(diff / 31536000), 'year');
}

export function formatBucketLabel(tsSec: number, granularity: Granularity): string {
  const d = new Date(tsSec * 1000);
  if (granularity === 'hour') {
    return d.toLocaleTimeString(getIntlLocale(), {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  return d.toLocaleDateString(getIntlLocale(), {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export interface QueryState {
  period: PeriodPreset;
  offset: number;
  granularity: Granularity;
  customFrom: string;
  customTo: string;
  filters: AnalyticsFilters;
}

export function buildAnalyticsQueryString(
  state: QueryState,
  extra?: Record<string, string | number | undefined>,
): string {
  const params = new URLSearchParams();
  params.set('period', state.period);
  if (state.offset !== 0) params.set('offset', String(state.offset));
  params.set('granularity', state.granularity);
  params.set('tzOffset', String(new Date().getTimezoneOffset()));
  if (state.period === 'custom') {
    if (state.customFrom) params.set('from', state.customFrom);
    if (state.customTo) params.set('to', state.customTo);
  }
  for (const [k, v] of Object.entries(state.filters)) {
    if (v) params.set(`f_${k}`, v);
  }
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v !== undefined && v !== '') {
        params.set(k, String(v));
      }
    }
  }
  return params.toString();
}
