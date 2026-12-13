import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Calendar, Check, ChevronLeft, ChevronRight, Globe, Search } from 'lucide-react';
import type { PeriodPreset } from '../../shared/analytics';
import { getIntlLocale, t, type TranslationKey } from '../i18n';
import type { QueryState } from '../lib/format';

interface PresetItem {
  id: PeriodPreset;
  labelKey: TranslationKey;
  shortcut?: string;
  group: 1 | 2 | 3;
}

const PRESETS: readonly PresetItem[] = [
  { id: '30m', labelKey: 'period.30m', shortcut: 'R', group: 1 },
  { id: '24h', labelKey: 'period.24h', shortcut: 'H', group: 1 },
  { id: 'today', labelKey: 'period.today', shortcut: 'D', group: 2 },
  { id: 'yesterday', labelKey: 'period.yesterday', shortcut: 'E', group: 2 },
  { id: '7d', labelKey: 'period.7d', shortcut: 'W', group: 2 },
  { id: '30d', labelKey: 'period.30d', shortcut: 'T', group: 2 },
  { id: 'this_week', labelKey: 'period.thisWeek', group: 3 },
  { id: 'this_month', labelKey: 'period.thisMonth', shortcut: 'M', group: 3 },
  { id: 'this_year', labelKey: 'period.thisYear', shortcut: 'Y', group: 3 },
  { id: 'all_time', labelKey: 'period.allTime', shortcut: 'A', group: 3 },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function fromYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

function addDaysYmd(ymd: string, delta: number): string {
  const d = fromYmd(ymd);
  d.setDate(d.getDate() + delta);
  return toYmd(d);
}

function formatDisplayDate(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  return `${d}.${m}.${y}`;
}

function parseUserDate(raw: string): string | null {
  const trimmed = raw.trim();
  const dmy = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
    return null;
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day) {
      return trimmed;
    }
  }
  return null;
}

function parseUserTime(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '--:--') return '';
  const colon = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  const compact = /^(\d{2})(\d{2})$/.exec(trimmed);
  const match = colon ?? compact;
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh > 23 || mm > 59) return null;
  return `${pad2(hh)}:${pad2(mm)}`;
}

function splitBound(raw: string): { ymd: string; time: string } {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(raw.trim());
  if (!m) {
    const today = toYmd(new Date());
    return { ymd: today, time: '' };
  }
  return { ymd: m[1], time: m[2] ?? '' };
}

function resolveQueryDateBounds(query: QueryState): {
  fromYmd: string;
  toYmd: string;
  fromTime: string;
  toTime: string;
  prevFromYmd: string;
  prevToYmd: string;
} {
  const now = new Date();
  const today = toYmd(now);
  const offset = query.offset;

  if (query.period === 'custom' && query.customFrom && query.customTo) {
    const start = splitBound(query.customFrom);
    const end = splitBound(query.customTo);
    const daysSpan =
      Math.max(
        1,
        Math.round((fromYmd(end.ymd).getTime() - fromYmd(start.ymd).getTime()) / 86_400_000) + 1,
      );
    const s = addDaysYmd(start.ymd, offset * daysSpan);
    const e = addDaysYmd(end.ymd, offset * daysSpan);
    return {
      fromYmd: s,
      toYmd: e,
      fromTime: start.time,
      toTime: end.time,
      prevFromYmd: addDaysYmd(s, -daysSpan),
      prevToYmd: addDaysYmd(s, -1),
    };
  }

  if (query.period === '30m') {
    const endMs = now.getTime() + offset * 1_800_000;
    const startDate = new Date(endMs - 1_800_000);
    const endDate = new Date(endMs);
    return {
      fromYmd: toYmd(startDate),
      toYmd: toYmd(endDate),
      fromTime: `${pad2(startDate.getHours())}:${pad2(startDate.getMinutes())}`,
      toTime: `${pad2(endDate.getHours())}:${pad2(endDate.getMinutes())}`,
      prevFromYmd: toYmd(new Date(endMs - 3_600_000)),
      prevToYmd: toYmd(startDate),
    };
  }

  if (query.period === '24h') {
    const endDate = new Date(now.getTime() + offset * 86_400_000);
    const startDate = new Date(endDate.getTime() - 86_400_000);
    const prevStart = new Date(startDate.getTime() - 86_400_000);
    return {
      fromYmd: toYmd(startDate),
      toYmd: toYmd(endDate),
      fromTime: `${pad2(startDate.getHours())}:${pad2(startDate.getMinutes())}`,
      toTime: `${pad2(endDate.getHours())}:${pad2(endDate.getMinutes())}`,
      prevFromYmd: toYmd(prevStart),
      prevToYmd: toYmd(startDate),
    };
  }

  if (query.period === 'today') {
    const d = addDaysYmd(today, offset);
    return {
      fromYmd: d,
      toYmd: d,
      fromTime: '',
      toTime: '',
      prevFromYmd: addDaysYmd(d, -1),
      prevToYmd: addDaysYmd(d, -1),
    };
  }

  if (query.period === 'yesterday') {
    const d = addDaysYmd(today, offset - 1);
    return {
      fromYmd: d,
      toYmd: d,
      fromTime: '',
      toTime: '',
      prevFromYmd: addDaysYmd(d, -1),
      prevToYmd: addDaysYmd(d, -1),
    };
  }

  if (query.period === '7d' || query.period === '30d' || query.period === '90d') {
    const days = query.period === '7d' ? 7 : query.period === '30d' ? 30 : 90;
    const end = addDaysYmd(today, offset * days);
    const start = addDaysYmd(end, -(days - 1));
    return {
      fromYmd: start,
      toYmd: end,
      fromTime: '',
      toTime: '',
      prevFromYmd: addDaysYmd(start, -days),
      prevToYmd: addDaysYmd(start, -1),
    };
  }

  if (query.period === 'this_week') {
    const dow = (now.getDay() + 6) % 7;
    const mon = addDaysYmd(today, -dow + offset * 7);
    const end = offset === 0 ? today : addDaysYmd(mon, 6);
    return {
      fromYmd: mon,
      toYmd: end,
      fromTime: '',
      toTime: '',
      prevFromYmd: addDaysYmd(mon, -7),
      prevToYmd: addDaysYmd(mon, -1),
    };
  }

  if (query.period === 'this_month') {
    const startD = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const endD =
      offset === 0
        ? now
        : new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
    const prevStart = new Date(now.getFullYear(), now.getMonth() + offset - 1, 1);
    const prevEnd = new Date(now.getFullYear(), now.getMonth() + offset, 0);
    return {
      fromYmd: toYmd(startD),
      toYmd: toYmd(endD),
      fromTime: '',
      toTime: '',
      prevFromYmd: toYmd(prevStart),
      prevToYmd: toYmd(prevEnd),
    };
  }

  if (query.period === 'this_year') {
    const y = now.getFullYear() + offset;
    const startD = new Date(y, 0, 1);
    const endD = offset === 0 ? now : new Date(y, 11, 31);
    return {
      fromYmd: toYmd(startD),
      toYmd: toYmd(endD),
      fromTime: '',
      toTime: '',
      prevFromYmd: toYmd(new Date(y - 1, 0, 1)),
      prevToYmd: toYmd(new Date(y - 1, 11, 31)),
    };
  }

  // all_time
  return {
    fromYmd: today,
    toYmd: today,
    fromTime: '',
    toTime: '',
    prevFromYmd: '',
    prevToYmd: '',
  };
}

function formatShortDate(ymd: string, includeYear = false): string {
  const locale = getIntlLocale();
  return fromYmd(ymd).toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    ...(includeYear ? { year: 'numeric' } : {}),
  });
}

function parseShorthandRange(
  raw: string,
): { label: string; period?: PeriodPreset; customFrom?: string; customTo?: string; granularity: 'hour' | 'day' } | null {
  const m = /^\s*(\d+)\s*(m|min|h|hr|d|w|mo|y)\s*$/i.exec(raw);
  if (!m) return null;
  const amount = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (!Number.isFinite(amount) || amount <= 0 || amount > 3650) return null;

  const now = new Date();
  if ((unit === 'm' || unit === 'min') && amount === 30) {
    return { label: '30m', period: '30m', granularity: 'hour' };
  }
  if ((unit === 'h' || unit === 'hr') && amount === 24) {
    return { label: '24h', period: '24h', granularity: 'hour' };
  }
  if (unit === 'd' && amount === 7) {
    return { label: '7d', period: '7d', granularity: 'day' };
  }
  if (unit === 'd' && amount === 30) {
    return { label: '30d', period: '30d', granularity: 'day' };
  }
  if (unit === 'd' && amount === 90) {
    return { label: '90d', period: '90d', granularity: 'day' };
  }

  if (unit === 'm' || unit === 'min' || unit === 'h' || unit === 'hr') {
    const ms = (unit.startsWith('h') ? amount * 3600 : amount * 60) * 1000;
    const start = new Date(now.getTime() - ms);
    return {
      label: `${amount}${unit.startsWith('h') ? 'h' : 'm'}`,
      customFrom: `${toYmd(start)}T${pad2(start.getHours())}:${pad2(start.getMinutes())}`,
      customTo: `${toYmd(now)}T${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
      granularity: ms <= 2 * 86_400_000 ? 'hour' : 'day',
    };
  }

  const days =
    unit === 'd'
      ? amount
      : unit === 'w'
        ? amount * 7
        : unit === 'mo'
          ? amount * 30
          : amount * 365;
  const endYmd = toYmd(now);
  const startYmd = addDaysYmd(endYmd, -(days - 1));
  return {
    label: `${amount}${unit}`,
    customFrom: startYmd,
    customTo: endYmd,
    granularity: days <= 2 ? 'hour' : 'day',
  };
}

function buildCalendarDays(year: number, month: number): Array<{ ymd: string; day: number; inMonth: boolean }> {
  const firstOfMonth = new Date(year, month, 1);
  const startOffset = (firstOfMonth.getDay() + 6) % 7; // Monday = 0
  const gridStart = new Date(year, month, 1 - startOffset);
  const cells: Array<{ ymd: string; day: number; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    cells.push({
      ymd: toYmd(d),
      day: d.getDate(),
      inMonth: d.getMonth() === month,
    });
  }
  return cells;
}

function shiftMonth(ym: { year: number; month: number }, delta: number): { year: number; month: number } {
  const d = new Date(ym.year, ym.month + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

export function DateRangePicker({
  query,
  onChangeQuery,
}: {
  query: QueryState;
  onChangeQuery: (updater: (prev: QueryState) => QueryState) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [open, setOpen] = useState(false);
  const [searchText, setSearchText] = useState('');

  const resolved = useMemo(() => resolveQueryDateBounds(query), [query]);
  const todayYmd = toYmd(new Date());

  const [draftFromYmd, setDraftFromYmd] = useState(resolved.fromYmd);
  const [draftToYmd, setDraftToYmd] = useState(resolved.toYmd);
  const [draftFromText, setDraftFromText] = useState(formatDisplayDate(resolved.fromYmd));
  const [draftToText, setDraftToText] = useState(formatDisplayDate(resolved.toYmd));
  const [draftFromTime, setDraftFromTime] = useState(resolved.fromTime);
  const [draftToTime, setDraftToTime] = useState(resolved.toTime);
  const [pickingEnd, setPickingEnd] = useState(false);
  const [hoverYmd, setHoverYmd] = useState<string | null>(null);

  const [leftMonth, setLeftMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return shiftMonth({ year: now.getFullYear(), month: now.getMonth() }, -1);
  });
  const rightMonth = useMemo(() => shiftMonth(leftMonth, 1), [leftMonth]);

  // Sync draft state whenever popover opens
  useEffect(() => {
    if (!open) return;
    setSearchText('');
    setDraftFromYmd(resolved.fromYmd);
    setDraftToYmd(resolved.toYmd);
    setDraftFromText(formatDisplayDate(resolved.fromYmd));
    setDraftToText(formatDisplayDate(resolved.toYmd));
    setDraftFromTime(resolved.fromTime);
    setDraftToTime(resolved.toTime);
    setPickingEnd(false);
    setHoverYmd(null);

    const endDate = fromYmd(resolved.toYmd);
    const now = new Date();
    const maxRight = { year: now.getFullYear(), month: now.getMonth() };
    const candidateRight = { year: endDate.getFullYear(), month: endDate.getMonth() };
    const targetRight =
      candidateRight.year > maxRight.year ||
      (candidateRight.year === maxRight.year && candidateRight.month > maxRight.month)
        ? maxRight
        : candidateRight;
    setLeftMonth(shiftMonth(targetRight, -1));
  }, [open, resolved.fromYmd, resolved.toYmd, resolved.fromTime, resolved.toTime]);

  // Close on outside pointerdown or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const applyPreset = useCallback(
    (id: PeriodPreset) => {
      onChangeQuery((prev) => ({
        ...prev,
        period: id,
        offset: 0,
        granularity:
          id === '30m' || id === '24h' || id === 'today' || id === 'yesterday' ? 'hour' : 'day',
      }));
      setOpen(false);
    },
    [onChangeQuery],
  );

  // Global single-key preset shortcuts when not typing in form fields
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toUpperCase();
      const match = PRESETS.find((p) => p.shortcut === key);
      if (!match) return;
      e.preventDefault();
      applyPreset(match.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applyPreset]);

  function applyQuickShorthand(parsed: NonNullable<ReturnType<typeof parseShorthandRange>>) {
    if (parsed.period) {
      applyPreset(parsed.period);
      return;
    }
    onChangeQuery((prev) => ({
      ...prev,
      period: 'custom',
      offset: 0,
      customFrom: parsed.customFrom ?? prev.customFrom,
      customTo: parsed.customTo ?? prev.customTo,
      granularity: parsed.granularity,
    }));
    setOpen(false);
  }

  function handleDayClick(ymd: string) {
    if (ymd > todayYmd) return;
    if (!pickingEnd) {
      setDraftFromYmd(ymd);
      setDraftToYmd(ymd);
      setDraftFromText(formatDisplayDate(ymd));
      setDraftToText(formatDisplayDate(ymd));
      setPickingEnd(true);
    } else {
      const start = ymd < draftFromYmd ? ymd : draftFromYmd;
      const end = ymd < draftFromYmd ? draftFromYmd : ymd;
      setDraftFromYmd(start);
      setDraftToYmd(end);
      setDraftFromText(formatDisplayDate(start));
      setDraftToText(formatDisplayDate(end));
      setPickingEnd(false);
    }
  }

  function handleApplyCustom() {
    const parsedFrom = parseUserDate(draftFromText) ?? draftFromYmd;
    const parsedTo = parseUserDate(draftToText) ?? draftToYmd;
    const startYmd = parsedFrom <= parsedTo ? parsedFrom : parsedTo;
    const endYmd = parsedFrom <= parsedTo ? parsedTo : parsedFrom;

    const cleanFromTime = parseUserTime(draftFromTime);
    const cleanToTime = parseUserTime(draftToTime);
    const fromTime = cleanFromTime ?? '';
    const toTime = cleanToTime ?? '';

    const customFrom = fromTime ? `${startYmd}T${fromTime}` : startYmd;
    const customTo = toTime ? `${endYmd}T${toTime}` : endYmd;
    const daysSpan =
      Math.round((fromYmd(endYmd).getTime() - fromYmd(startYmd).getTime()) / 86_400_000) + 1;

    onChangeQuery((prev) => ({
      ...prev,
      period: 'custom',
      offset: 0,
      customFrom,
      customTo,
      granularity: daysSpan <= 2 ? 'hour' : 'day',
    }));
    setOpen(false);
  }

  const locale = getIntlLocale();

  const weekdayLabels = useMemo(() => {
    // 2026-11-30 is Monday
    const base = new Date(2026, 10, 30);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      return d.toLocaleDateString(locale, { weekday: 'short' }).slice(0, 2);
    });
  }, [locale]);

  const monthNames = useMemo(
    () =>
      Array.from({ length: 12 }, (_, m) =>
        new Date(2026, m, 1).toLocaleDateString(locale, { month: 'short' }),
      ),
    [locale],
  );

  const yearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    return Array.from({ length: 8 }, (_, i) => currentYear - 6 + i);
  }, []);

  const shorthandMatch = useMemo(() => parseShorthandRange(searchText), [searchText]);

  const filteredPresets = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return PRESETS;
    return PRESETS.filter((p) => t(p.labelKey).toLowerCase().includes(q));
  }, [searchText]);

  const previewStart =
    pickingEnd && hoverYmd && hoverYmd < draftFromYmd ? hoverYmd : draftFromYmd;
  const previewEnd =
    pickingEnd && hoverYmd
      ? hoverYmd >= draftFromYmd
        ? hoverYmd
        : draftFromYmd
      : draftToYmd;

  const comparisonLabel = useMemo(() => {
    if (query.period === 'all_time' && !pickingEnd && draftFromYmd === resolved.fromYmd && draftToYmd === resolved.toYmd) {
      return t('datePicker.noComparison');
    }
    const span =
      Math.max(
        1,
        Math.round((fromYmd(draftToYmd).getTime() - fromYmd(draftFromYmd).getTime()) / 86_400_000) + 1,
      );
    const prevStart = addDaysYmd(draftFromYmd, -span);
    const prevEnd = addDaysYmd(draftFromYmd, -1);
    return t('datePicker.comparesAgainst', {
      range: `${formatShortDate(prevStart)} – ${formatShortDate(prevEnd)}`,
    });
  }, [query.period, pickingEnd, draftFromYmd, draftToYmd, resolved.fromYmd, resolved.toYmd]);

  const triggerLabel = useMemo(() => {
    if (query.period !== 'custom' && query.offset === 0) {
      const preset = PRESETS.find((p) => p.id === query.period);
      if (preset) return t(preset.labelKey);
    }
    if (query.period === '90d' && query.offset === 0) {
      return t('period.90d');
    }
    if (resolved.fromYmd === resolved.toYmd) {
      const dateStr = formatShortDate(resolved.fromYmd, true);
      if (resolved.fromTime || resolved.toTime) {
        return `${dateStr}, ${resolved.fromTime || '00:00'} – ${resolved.toTime || '23:59'}`;
      }
      return dateStr;
    }
    return `${formatShortDate(resolved.fromYmd)} – ${formatShortDate(resolved.toYmd)}`;
  }, [query.period, query.offset, resolved]);

  const timezoneName = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || t('datePicker.systemTz');
    } catch {
      return t('datePicker.systemTz');
    }
  }, []);

  function handleSearchKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (shorthandMatch) {
        applyQuickShorthand(shorthandMatch);
      } else if (filteredPresets.length > 0) {
        applyPreset(filteredPresets[0].id);
      }
    }
  }

  function renderCalendarMonth(ym: { year: number; month: number }) {
    const cells = buildCalendarDays(ym.year, ym.month);
    return (
      <div className="min-w-[212px]">
        <div className="mb-2 grid grid-cols-7 text-center text-[11px] font-medium text-zinc-500">
          {weekdayLabels.map((w, idx) => (
            <div key={`${w}-${idx}`} className="py-1">
              {w}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-0.5 text-center text-xs">
          {cells.map((cell) => {
            const isFuture = cell.ymd > todayYmd;
            const isStart = cell.ymd === previewStart;
            const isEnd = cell.ymd === previewEnd;
            const isInRange = cell.ymd > previewStart && cell.ymd < previewEnd;
            const isEndpoint = isStart || isEnd;

            return (
              <button
                key={cell.ymd}
                type="button"
                disabled={isFuture}
                onClick={() => handleDayClick(cell.ymd)}
                onMouseEnter={() => {
                  if (pickingEnd && !isFuture) setHoverYmd(cell.ymd);
                }}
                className={`h-8 w-full tabular-nums transition-colors ${
                  isEndpoint
                    ? 'rounded-md bg-zinc-100 font-semibold text-zinc-950'
                    : isInRange
                      ? 'bg-pe-emerald/15 text-zinc-100 hover:bg-pe-emerald/25'
                      : !cell.inMonth || isFuture
                        ? 'rounded-md text-zinc-600'
                        : 'rounded-md text-zinc-200 hover:bg-pe-hover'
                } disabled:cursor-not-allowed`}
              >
                {cell.day}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('datePicker.open')}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
          open
            ? 'border-pe-emerald/60 bg-pe-surface text-zinc-100'
            : 'border-pe-border bg-pe-surface text-zinc-200 hover:border-pe-border-hover hover:text-zinc-100'
        }`}
      >
        <Calendar className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
        <span className="tabular-nums">{triggerLabel}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t('datePicker.open')}
          className="absolute right-0 top-full z-40 mt-2 w-[min(94vw,690px)] overflow-hidden rounded-xl border border-pe-border bg-pe-surface shadow-2xl"
        >
          <div className="flex flex-col sm:flex-row">
            {/* Left preset column */}
            <div className="flex w-full shrink-0 flex-col border-b border-pe-border bg-pe-header/60 sm:w-52 sm:border-r sm:border-b-0">
              <div className="flex items-center gap-2 border-b border-pe-border px-3 py-2.5">
                <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="text"
                  autoFocus
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={t('datePicker.searchPlaceholder')}
                  className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
                />
              </div>

              <div className="max-h-80 overflow-y-auto p-1.5">
                {shorthandMatch && (
                  <button
                    type="button"
                    onClick={() => applyQuickShorthand(shorthandMatch)}
                    className="mb-1 flex w-full items-center justify-between rounded-md bg-pe-emerald/15 px-2.5 py-1.5 text-left text-xs font-medium text-pe-emerald hover:bg-pe-emerald/25"
                  >
                    <span>{t('datePicker.quickRange', { label: shorthandMatch.label })}</span>
                    <kbd className="rounded border border-pe-emerald/40 px-1 py-0.5 text-[10px]">
                      ↵
                    </kbd>
                  </button>
                )}

                {filteredPresets.map((item, idx) => {
                  const prevGroup = idx > 0 ? filteredPresets[idx - 1].group : item.group;
                  const active = query.period === item.id && query.offset === 0;
                  return (
                    <div key={item.id}>
                      {idx > 0 && item.group !== prevGroup && (
                        <div className="my-1.5 border-t border-pe-border" />
                      )}
                      <button
                        type="button"
                        onClick={() => applyPreset(item.id)}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                          active
                            ? 'bg-pe-hover font-medium text-zinc-100'
                            : 'text-zinc-300 hover:bg-pe-hover/70 hover:text-zinc-100'
                        }`}
                      >
                        <span className="truncate">{t(item.labelKey)}</span>
                        <span className="ml-2 flex shrink-0 items-center gap-1.5">
                          {active && <Check className="h-3 w-3 text-pe-emerald" aria-hidden="true" />}
                          {item.shortcut && (
                            <kbd className="inline-flex h-4 min-w-4 items-center justify-center rounded border border-pe-border bg-pe-bg px-1 text-[10px] font-medium text-zinc-400">
                              {item.shortcut}
                            </kbd>
                          )}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right calendar + exact date/time inputs */}
            <div className="flex min-w-0 flex-1 flex-col justify-between p-4">
              <div>
                {/* Dual month header */}
                <div className="mb-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-label={t('datePicker.prevMonth')}
                    onClick={() => setLeftMonth((m) => shiftMonth(m, -1))}
                    className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-pe-hover hover:text-zinc-100"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>

                  <div className="flex flex-wrap items-center justify-center gap-4">
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label={t('datePicker.selectMonth')}
                        value={leftMonth.month}
                        onChange={(e) =>
                          setLeftMonth((m) => ({ ...m, month: Number(e.target.value) }))
                        }
                        className="rounded-md border border-pe-border bg-pe-input px-2 py-1 text-xs font-medium text-zinc-200 outline-none focus:border-pe-emerald"
                      >
                        {monthNames.map((label, idx) => (
                          <option key={label} value={idx} className="bg-pe-surface text-zinc-100">
                            {label}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label={t('datePicker.selectYear')}
                        value={leftMonth.year}
                        onChange={(e) =>
                          setLeftMonth((m) => ({ ...m, year: Number(e.target.value) }))
                        }
                        className="rounded-md border border-pe-border bg-pe-input px-2 py-1 text-xs font-medium tabular-nums text-zinc-200 outline-none focus:border-pe-emerald"
                      >
                        {yearOptions.map((y) => (
                          <option key={y} value={y} className="bg-pe-surface text-zinc-100">
                            {y}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="hidden items-center gap-1.5 md:flex">
                      <select
                        aria-label={t('datePicker.selectMonth')}
                        value={rightMonth.month}
                        onChange={(e) =>
                          setLeftMonth(
                            shiftMonth({ year: rightMonth.year, month: Number(e.target.value) }, -1),
                          )
                        }
                        className="rounded-md border border-pe-border bg-pe-input px-2 py-1 text-xs font-medium text-zinc-200 outline-none focus:border-pe-emerald"
                      >
                        {monthNames.map((label, idx) => (
                          <option key={label} value={idx} className="bg-pe-surface text-zinc-100">
                            {label}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label={t('datePicker.selectYear')}
                        value={rightMonth.year}
                        onChange={(e) =>
                          setLeftMonth(
                            shiftMonth({ year: Number(e.target.value), month: rightMonth.month }, -1),
                          )
                        }
                        className="rounded-md border border-pe-border bg-pe-input px-2 py-1 text-xs font-medium tabular-nums text-zinc-200 outline-none focus:border-pe-emerald"
                      >
                        {yearOptions.map((y) => (
                          <option key={y} value={y} className="bg-pe-surface text-zinc-100">
                            {y}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-label={t('datePicker.nextMonth')}
                    onClick={() => setLeftMonth((m) => shiftMonth(m, 1))}
                    className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-pe-hover hover:text-zinc-100"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                {/* Two side-by-side months (1 month on narrow screens) */}
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {renderCalendarMonth(leftMonth)}
                  <div className="hidden md:block">{renderCalendarMonth(rightMonth)}</div>
                </div>
              </div>

              {/* Exact FROM / TO date & time inputs */}
              <div className="mt-4 space-y-2 border-t border-pe-border pt-3">
                <div className="grid grid-cols-[44px_1fr_84px] items-center gap-2">
                  <span className="text-[11px] font-semibold tracking-wider text-zinc-500">
                    {t('datePicker.from')}
                  </span>
                  <input
                    type="text"
                    value={draftFromText}
                    onChange={(e) => {
                      setDraftFromText(e.target.value);
                      const parsed = parseUserDate(e.target.value);
                      if (parsed) setDraftFromYmd(parsed);
                    }}
                    placeholder={t('datePicker.datePlaceholder')}
                    className="rounded-md border border-pe-border bg-pe-input px-2.5 py-1.5 text-xs tabular-nums text-zinc-100 outline-none focus:border-pe-emerald"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={5}
                    value={draftFromTime}
                    onChange={(e) => setDraftFromTime(e.target.value)}
                    placeholder={t('datePicker.timePlaceholder')}
                    className="rounded-md border border-pe-border bg-pe-input px-2.5 py-1.5 text-center text-xs tabular-nums text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-pe-emerald"
                  />
                </div>

                <div className="grid grid-cols-[44px_1fr_84px] items-center gap-2">
                  <span className="text-[11px] font-semibold tracking-wider text-zinc-500">
                    {t('datePicker.to')}
                  </span>
                  <input
                    type="text"
                    value={draftToText}
                    onChange={(e) => {
                      setDraftToText(e.target.value);
                      const parsed = parseUserDate(e.target.value);
                      if (parsed) setDraftToYmd(parsed);
                    }}
                    placeholder={t('datePicker.datePlaceholder')}
                    className="rounded-md border border-pe-border bg-pe-input px-2.5 py-1.5 text-xs tabular-nums text-zinc-100 outline-none focus:border-pe-emerald"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={5}
                    value={draftToTime}
                    onChange={(e) => setDraftToTime(e.target.value)}
                    placeholder={t('datePicker.timePlaceholder')}
                    className="rounded-md border border-pe-border bg-pe-input px-2.5 py-1.5 text-center text-xs tabular-nums text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-pe-emerald"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-pe-border bg-pe-header/60 px-4 py-2.5 text-xs">
            <span className="text-zinc-400">{comparisonLabel}</span>
            <div className="flex items-center gap-3">
              <span
                title={timezoneName}
                className="inline-flex items-center gap-1.5 text-zinc-400"
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('datePicker.systemTz')}</span>
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors hover:bg-pe-hover hover:text-zinc-100"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleApplyCustom}
                className="rounded-md bg-pe-emerald px-3 py-1 text-xs font-semibold text-zinc-950 transition-colors hover:bg-pe-teal"
              >
                {t('datePicker.apply')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
