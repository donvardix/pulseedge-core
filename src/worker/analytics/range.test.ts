import { describe, expect, it } from 'vitest';
import { parseAnalyticsQuery } from './range';

describe('parseAnalyticsQuery', () => {
  // 2026-12-08T14:30:00Z
  const nowSec = Math.floor(Date.parse('2026-12-08T14:30:00Z') / 1000);

  it('computes 24h and today ranges with hour granularity', () => {
    const q24 = parseAnalyticsQuery(new URL('https://pe.local/api?period=24h'), 7, nowSec);
    expect(q24.granularity).toBe('hour');
    expect(q24.toSec).toBe(nowSec);
    expect(q24.fromSec).toBe(nowSec - 86400);
    expect(q24.prevToSec).toBe(q24.fromSec - 1);
    expect(q24.exceedsRetention).toBe(false);

    // UTC+2 -> tzOffset = -120
    const qToday = parseAnalyticsQuery(
      new URL('https://pe.local/api?period=today&tzOffset=-120'),
      7,
      nowSec,
    );
    expect(qToday.granularity).toBe('hour');
    // Local midnight UTC+2 is 2026-12-07T22:00:00Z
    expect(qToday.fromSec).toBe(Math.floor(Date.parse('2026-12-07T22:00:00Z') / 1000));
  });

  it('shifts windows backward with offset and flags retention overflow', () => {
    const q7 = parseAnalyticsQuery(new URL('https://pe.local/api?period=7d&offset=-1'), 7, nowSec);
    expect(q7.granularity).toBe('day');
    expect(q7.exceedsRetention).toBe(true);
    expect(q7.retentionNotice).toContain('7 days');

    const q30 = parseAnalyticsQuery(new URL('https://pe.local/api?period=30d'), 90, nowSec);
    expect(q30.exceedsRetention).toBe(false);
    expect(q30.retentionNotice).toBeNull();
  });

  it('extracts cross-filters prefixed with f_', () => {
    const q = parseAnalyticsQuery(
      new URL('https://pe.local/api?period=7d&f_country=UA&f_utm_source=telegram&f_invalid=foo'),
      7,
      nowSec,
    );
    expect(q.hasFilters).toBe(true);
    expect(q.filters).toEqual({ country: 'UA', utm_source: 'telegram' });
  });

  it('supports 30m, yesterday, calendar presets, all_time, and custom HH:mm bounds', () => {
    const q30m = parseAnalyticsQuery(new URL('https://pe.local/api?period=30m'), 7, nowSec);
    expect(q30m.granularity).toBe('hour');
    expect(q30m.hasExactTimeWindow).toBe(true);
    expect(q30m.toSec - q30m.fromSec).toBe(1800);

    // 2026-12-08 is Tuesday; UTC+2 (-120) -> Monday 2026-12-07 00:00 local = 2026-12-06T22:00:00Z
    const qWeek = parseAnalyticsQuery(
      new URL('https://pe.local/api?period=this_week&tzOffset=-120'),
      30,
      nowSec,
    );
    expect(qWeek.fromSec).toBe(Math.floor(Date.parse('2026-12-06T22:00:00Z') / 1000));

    const qAll = parseAnalyticsQuery(new URL('https://pe.local/api?period=all_time'), 7, nowSec);
    expect(qAll.fromSec).toBe(0);
    expect(qAll.exceedsRetention).toBe(false);

    const qCustomTime = parseAnalyticsQuery(
      new URL('https://pe.local/api?period=custom&from=2026-12-08T10:15&to=2026-12-08T14:30&tzOffset=-120'),
      7,
      nowSec,
    );
    expect(qCustomTime.hasExactTimeWindow).toBe(true);
    expect(qCustomTime.granularity).toBe('hour');
    expect(qCustomTime.fromSec).toBe(Math.floor(Date.parse('2026-12-08T08:15:00Z') / 1000));
    expect(qCustomTime.toSec).toBe(Math.floor(Date.parse('2026-12-08T12:30:59Z') / 1000));
  });
});
