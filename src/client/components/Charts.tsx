import { useState } from 'react';
import type { Granularity, KpiMetricKey, SeriesPoint } from '../../shared/analytics';
import { t } from '../i18n';
import { formatBucketLabel, formatCompact, formatDuration, formatNumber, formatPercent } from '../lib/format';

export function Sparkline({
  values,
  color = '#10b981',
}: {
  values: number[];
  color?: string;
}) {
  const data = values.length > 1 ? values : [0, values[0] ?? 0];
  const width = 96;
  const height = 28;
  const pad = 2;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = Math.max(max - min, 1);

  const coords = data.map((v, i) => {
    const x = pad + (i / (data.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / range) * (height - pad * 2);
    return { x, y };
  });

  const linePoints = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPoints = `${pad},${height - pad} ${linePoints} ${width - pad},${height - pad}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-7 w-24 shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <polygon points={areaPoints} fill={color} fillOpacity={0.14} />
      <polyline
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={linePoints}
      />
    </svg>
  );
}

function getMetricValues(pt: SeriesPoint, metric: KpiMetricKey): { curr: number; prev: number } {
  switch (metric) {
    case 'visitors':
      return { curr: pt.visitors, prev: pt.prevVisitors };
    case 'sessions':
      return { curr: pt.sessions, prev: pt.prevSessions };
    case 'pageviews':
      return { curr: pt.pageviews, prev: pt.prevPageviews };
    case 'pagesPerSession':
      return { curr: pt.pagesPerSession, prev: pt.prevPagesPerSession };
    case 'bounceRate':
      return { curr: pt.bounceRate, prev: pt.prevBounceRate };
    case 'avgDurationSec':
      return { curr: pt.avgDurationSec, prev: pt.prevAvgDurationSec };
  }
}

function formatMetricValue(value: number, metric: KpiMetricKey): string {
  switch (metric) {
    case 'bounceRate':
      return formatPercent(value);
    case 'avgDurationSec':
      return formatDuration(value);
    case 'pagesPerSession':
      return value.toFixed(2);
    default:
      return formatNumber(value);
  }
}

function formatAxisTick(value: number, metric: KpiMetricKey): string {
  if (metric === 'bounceRate') return `${Math.round(value)}%`;
  if (metric === 'avgDurationSec') return formatDuration(value);
  return formatCompact(value);
}

export function AreaChart({
  series,
  metric,
  granularity,
  showPrevious = true,
  mode = 'area',
}: {
  series: SeriesPoint[];
  metric: KpiMetricKey;
  granularity: Granularity;
  showPrevious?: boolean;
  mode?: 'area' | 'bar';
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div className="flex h-60 items-center justify-center text-xs text-zinc-500">
        {t('charts.noData')}
      </div>
    );
  }

  const width = 820;
  const height = 240;
  const padL = metric === 'avgDurationSec' ? 54 : 44;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const pairs = series.map((pt) => getMetricValues(pt, metric));
  const maxVal = Math.max(
    ...pairs.map((p) => (showPrevious ? Math.max(p.curr, p.prev) : p.curr)),
    metric === 'bounceRate' ? 10 : 1,
  );

  const count = series.length;
  const xAt = (i: number) =>
    count === 1 ? padL + plotW / 2 : padL + (i / (count - 1)) * plotW;
  const yAt = (val: number) => padT + plotH - (val / maxVal) * plotH;

  const currPoints = pairs.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.curr).toFixed(1)}`).join(' ');
  const prevPoints = pairs.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.prev).toFixed(1)}`).join(' ');
  const areaPoints = `${xAt(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${currPoints} ${xAt(count - 1).toFixed(1)},${(padT + plotH).toFixed(1)}`;

  const slotW = plotW / Math.max(count, 1);
  const barW = Math.max(4, Math.min(28, slotW * 0.62));

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];
  const labelIndices = new Set<number>([
    0,
    Math.floor((count - 1) / 3),
    Math.floor(((count - 1) * 2) / 3),
    count - 1,
  ]);

  const hovered = hoverIdx !== null ? series[hoverIdx] : null;
  const hoveredPair = hoverIdx !== null ? pairs[hoverIdx] : null;
  const hoveredDeltaPct =
    hoveredPair && showPrevious && hoveredPair.prev > 0
      ? ((hoveredPair.curr - hoveredPair.prev) / hoveredPair.prev) * 100
      : hoveredPair && showPrevious && hoveredPair.prev === 0 && hoveredPair.curr > 0
        ? 100
        : null;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-60 w-full select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {gridTicks.map((ratio) => {
          const y = padT + plotH - ratio * plotH;
          const val = maxVal * ratio;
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
                className="tabular-nums fill-zinc-500 text-[12px]"
              >
                {formatAxisTick(val, metric)}
              </text>
            </g>
          );
        })}

        {mode === 'area' ? (
          <>
            <polygon points={areaPoints} fill="#10b981" fillOpacity={0.12} />

            {showPrevious && (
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
          </>
        ) : (
          pairs.map((p, idx) => {
            const centerX = count === 1 ? padL + plotW / 2 : padL + (idx + 0.5) * slotW;
            const barH = (p.curr / maxVal) * plotH;
            const prevH = showPrevious ? (p.prev / maxVal) * plotH : 0;
            return (
              <g key={idx}>
                {showPrevious && p.prev > 0 && (
                  <rect
                    x={centerX - barW / 2}
                    y={padT + plotH - prevH}
                    width={barW}
                    height={Math.max(prevH, 2)}
                    rx={2}
                    fill="#6b7280"
                    fillOpacity={0.25}
                  />
                )}
                <rect
                  x={centerX - barW / 2}
                  y={padT + plotH - barH}
                  width={barW}
                  height={Math.max(barH, p.curr > 0 ? 2 : 0)}
                  rx={2}
                  fill="#10b981"
                  fillOpacity={hoverIdx === idx ? 1 : 0.85}
                />
              </g>
            );
          })
        )}

        {Array.from(labelIndices).map((idx) => {
          const pt = series[idx];
          if (!pt) return null;
          const x =
            mode === 'bar'
              ? padL + (idx + 0.5) * slotW
              : xAt(idx);
          return (
            <text
              key={idx}
              x={x}
              y={height - 6}
              textAnchor={idx === 0 ? 'start' : idx === count - 1 ? 'end' : 'middle'}
              className="tabular-nums fill-zinc-500 text-[12px]"
            >
              {formatBucketLabel(pt.ts, granularity)}
            </text>
          );
        })}

        {mode === 'area' && hoverIdx !== null && hoveredPair && (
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
            {showPrevious && (
              <circle
                cx={xAt(hoverIdx)}
                cy={yAt(hoveredPair.prev)}
                r={3}
                fill="#6b7280"
              />
            )}
            <circle
              cx={xAt(hoverIdx)}
              cy={yAt(hoveredPair.curr)}
              r={4}
              fill="#10b981"
              stroke="var(--pe-surface)"
              strokeWidth={1.5}
            />
          </g>
        )}

        {series.map((_, idx) => {
          const rx =
            mode === 'bar'
              ? padL + idx * slotW
              : idx === 0
                ? padL
                : xAt(idx) - slotW / 2;
          return (
            <rect
              key={idx}
              x={rx}
              y={padT}
              width={slotW}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(idx)}
            />
          );
        })}
      </svg>

      {hovered && hoveredPair && hoverIdx !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 rounded-lg border border-pe-border-hover bg-pe-input px-3 py-2 text-xs shadow-xl"
          style={{
            left: `${Math.min(74, Math.max(6, ((mode === 'bar' ? padL + (hoverIdx + 0.5) * slotW : xAt(hoverIdx)) / width) * 100))}%`,
          }}
        >
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="font-medium text-zinc-300">
              {formatBucketLabel(hovered.ts, granularity)}
            </span>
            {hoveredDeltaPct !== null && (
              <span
                className={`tabular-nums text-[11px] font-medium ${
                  hoveredDeltaPct > 0
                    ? metric === 'bounceRate'
                      ? 'text-pe-negative'
                      : 'text-pe-positive'
                    : hoveredDeltaPct < 0
                      ? metric === 'bounceRate'
                        ? 'text-pe-positive'
                        : 'text-pe-negative'
                      : 'text-zinc-400'
                }`}
              >
                {hoveredDeltaPct > 0 ? '+' : ''}
                {hoveredDeltaPct.toFixed(1)}%
              </span>
            )}
          </div>
          <div className="flex items-center justify-between gap-4 tabular-nums">
            <span className="text-[#10b981]">{t('charts.current')}</span>
            <span className="font-semibold text-zinc-100">
              {formatMetricValue(hoveredPair.curr, metric)}
            </span>
          </div>
          {showPrevious && (
            <div className="flex items-center justify-between gap-4 tabular-nums">
              <span className="text-zinc-400">{t('charts.previous')}</span>
              <span className="text-zinc-300">
                {formatMetricValue(hoveredPair.prev, metric)}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function BarChart({
  bars,
  color = '#f59e0b',
  emptyText,
}: {
  bars: Array<{ label: string; value: number }>;
  color?: string;
  emptyText?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (bars.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center text-xs text-zinc-500">
        {emptyText ?? t('bots.noBlockedTraffic')}
      </div>
    );
  }

  const width = 760;
  const height = 180;
  const padL = 40;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(...bars.map((b) => b.value), 1);
  const slotW = plotW / bars.length;
  const barW = Math.max(4, Math.min(28, slotW * 0.68));

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.5, 1].map((r) => {
          const y = padT + plotH - r * plotH;
          return (
            <g key={r}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="var(--pe-border)" strokeWidth={1} />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                className="tabular-nums fill-zinc-500 text-[12px]"
              >
                {formatCompact(maxVal * r)}
              </text>
            </g>
          );
        })}

        {bars.map((b, i) => {
          const x = padL + i * slotW + (slotW - barW) / 2;
          const barH = (b.value / maxVal) * plotH;
          const y = padT + plotH - barH;
          return (
            <g key={b.label} onMouseEnter={() => setHoverIdx(i)}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={Math.max(barH, b.value > 0 ? 2 : 0)}
                rx={2}
                fill={color}
                fillOpacity={hoverIdx === i ? 1 : 0.8}
              />
              <rect
                x={padL + i * slotW}
                y={padT}
                width={slotW}
                height={plotH}
                fill="transparent"
              />
            </g>
          );
        })}

        {bars.length > 0 && (
          <>
            <text x={padL} y={height - 6} className="tabular-nums fill-zinc-500 text-[12px]">
              {bars[0].label}
            </text>
            <text
              x={width - padR}
              y={height - 6}
              textAnchor="end"
              className="tabular-nums fill-zinc-500 text-[12px]"
            >
              {bars[bars.length - 1].label}
            </text>
          </>
        )}
      </svg>

      {hoverIdx !== null && bars[hoverIdx] && (
        <div className="pointer-events-none absolute top-2 right-3 rounded-lg border border-pe-border-hover bg-pe-input px-3 py-1.5 text-xs shadow-xl">
          <span className="text-zinc-400">{bars[hoverIdx].label}: </span>
          <span className="tabular-nums font-semibold text-[#f59e0b]">
            {formatNumber(bars[hoverIdx].value)}
          </span>
        </div>
      )}
    </div>
  );
}
