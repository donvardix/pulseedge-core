import { useEffect, useRef, useState } from 'react';
import type { Granularity, KpiMetricKey, SeriesPoint } from '../../shared/analytics';
import { t } from '../i18n';
import { formatBucketLabel, formatCompact, formatDuration, formatNumber, formatPercent } from '../lib/format';

function useContainerWidth(fallbackWidth = 1120): {
  ref: React.RefObject<HTMLDivElement | null>;
  width: number;
} {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(fallbackWidth);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const update = () => {
      const next = Math.round(el.clientWidth);
      if (next > 0) setWidth(next);
    };
    update();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
}

function computeNiceMax(rawMax: number, tickCount = 4, minVal = 1): number {
  const target = Math.max(rawMax, minVal);
  const roughStep = target / tickCount;
  if (roughStep <= 0) return minVal;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const residual = roughStep / magnitude;
  const niceBase =
    residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 2.5 ? 2.5 : residual <= 5 ? 5 : 10;
  return niceBase * magnitude * tickCount;
}

function computeNiceDurationMax(rawMaxSec: number, tickCount = 4): number {
  const target = Math.max(rawMaxSec, 4);
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  const minStep = target / tickCount;
  const step = steps.find((s) => s >= minStep) ?? Math.ceil(minStep / 1800) * 1800;
  return step * tickCount;
}

function buildSmoothAreaPaths(
  points: Array<{ x: number; y: number }>,
  baseY: number,
): { linePath: string; areaPath: string } {
  const n = points.length;
  if (n === 0) return { linePath: '', areaPath: '' };
  if (n === 1) {
    const p = points[0];
    return {
      linePath: `M ${p.x.toFixed(1)},${p.y.toFixed(1)}`,
      areaPath: '',
    };
  }
  if (n === 2) {
    const [p0, p1] = points;
    const linePath = `M ${p0.x.toFixed(1)},${p0.y.toFixed(1)} L ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
    const areaPath = `${linePath} L ${p1.x.toFixed(1)},${baseY.toFixed(1)} L ${p0.x.toFixed(1)},${baseY.toFixed(1)} Z`;
    return { linePath, areaPath };
  }

  // Fritsch-Carlson monotone cubic interpolation keeps flat zeros flat and prevents overshoot.
  const d: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    d[i] = dx !== 0 ? (points[i + 1].y - points[i].y) / dx : 0;
  }

  const m: number[] = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (d[i - 1] + d[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const sq = a * a + b * b;
      if (sq > 9) {
        const tau = 3 / Math.sqrt(sq);
        m[i] = tau * a * d[i];
        m[i + 1] = tau * b * d[i];
      }
    }
  }

  let linePath = `M ${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const dx3 = (p1.x - p0.x) / 3;
    const cx1 = p0.x + dx3;
    const cy1 = p0.y + m[i] * dx3;
    const cx2 = p1.x - dx3;
    const cy2 = p1.y - m[i + 1] * dx3;
    linePath += ` C ${cx1.toFixed(1)},${cy1.toFixed(1)} ${cx2.toFixed(1)},${cy2.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
  }

  const areaPath = `${linePath} L ${points[n - 1].x.toFixed(1)},${baseY.toFixed(1)} L ${points[0].x.toFixed(1)},${baseY.toFixed(1)} Z`;
  return { linePath, areaPath };
}

function pickLabelIndices(count: number, plotW: number): number[] {
  if (count <= 0) return [];
  const maxLabels = Math.max(2, Math.floor(plotW / 86));
  if (count <= maxLabels) {
    return Array.from({ length: count }, (_, i) => i);
  }
  const step = Math.ceil((count - 1) / (maxLabels - 1));
  const indices: number[] = [];
  for (let i = 0; i < count; i += step) {
    indices.push(i);
  }
  const last = count - 1;
  if (indices[indices.length - 1] !== last) {
    // Drop penultimate label if it sits too close to the right edge
    if (indices.length > 1 && last - indices[indices.length - 1] < step * 0.55) {
      indices.pop();
    }
    indices.push(last);
  }
  return indices;
}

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
  if (value === 0) {
    return metric === 'bounceRate' ? '0%' : metric === 'avgDurationSec' ? '0s' : '0';
  }
  if (metric === 'bounceRate') return `${Math.round(value)}%`;
  if (metric === 'avgDurationSec') return formatDuration(value);
  if (metric === 'pagesPerSession') {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }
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
  const { ref: containerRef, width } = useContainerWidth(1120);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div ref={containerRef} className="flex h-64 items-center justify-center text-xs text-zinc-500">
        {t('charts.noData')}
      </div>
    );
  }

  const height = 264;
  const padL = metric === 'avgDurationSec' ? 56 : 44;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = Math.max(120, width - padL - padR);
  const plotH = height - padT - padB;

  const pairs = series.map((pt) => getMetricValues(pt, metric));
  const rawMax = Math.max(
    ...pairs.map((p) => (showPrevious ? Math.max(p.curr, p.prev) : p.curr)),
    0,
  );
  const maxVal =
    metric === 'bounceRate'
      ? Math.min(100, computeNiceMax(rawMax, 4, 20))
      : metric === 'avgDurationSec'
        ? computeNiceDurationMax(rawMax, 4)
        : metric === 'pagesPerSession'
          ? computeNiceMax(rawMax, 4, 1)
          : computeNiceMax(rawMax, 4, 4);

  const count = series.length;
  const slotW = plotW / Math.max(count, 1);
  const barW = Math.max(4, Math.min(44, slotW * 0.56));
  const areaInsetX = count > 1 && count <= 14 ? Math.min(14, plotW * 0.015) : 0;
  const areaW = Math.max(1, plotW - areaInsetX * 2);

  const xAt = (i: number) => {
    if (mode === 'bar') {
      return count === 1 ? padL + plotW / 2 : padL + (i + 0.5) * slotW;
    }
    return count === 1 ? padL + plotW / 2 : padL + areaInsetX + (i / (count - 1)) * areaW;
  };
  const yAt = (val: number) => padT + plotH - (Math.min(val, maxVal) / maxVal) * plotH;
  const baseY = padT + plotH;

  const currCoords = pairs.map((p, i) => ({ x: xAt(i), y: yAt(p.curr) }));
  const prevCoords = pairs.map((p, i) => ({ x: xAt(i), y: yAt(p.prev) }));
  const { linePath: currLinePath, areaPath: currAreaPath } = buildSmoothAreaPaths(currCoords, baseY);
  const { linePath: prevLinePath } = buildSmoothAreaPaths(prevCoords, baseY);

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];
  const labelIndices = pickLabelIndices(count, plotW);

  const hovered = hoverIdx !== null ? series[hoverIdx] : null;
  const hoveredPair = hoverIdx !== null ? pairs[hoverIdx] : null;
  const hoveredDeltaPct =
    hoveredPair && showPrevious && hoveredPair.prev > 0
      ? ((hoveredPair.curr - hoveredPair.prev) / hoveredPair.prev) * 100
      : hoveredPair && showPrevious && hoveredPair.prev === 0 && hoveredPair.curr > 0
        ? 100
        : null;

  const hoverX = hoverIdx !== null ? xAt(hoverIdx) : 0;
  const placeTooltipLeft = hoverX > padL + plotW * 0.62;

  return (
    <div ref={containerRef} className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-[264px] w-full select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {gridTicks.map((ratio) => {
          const y = padT + plotH - ratio * plotH;
          const val = maxVal * ratio;
          const isBaseline = ratio === 0;
          return (
            <g key={ratio}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--pe-border)"
                strokeOpacity={isBaseline ? 1 : 0.7}
                strokeDasharray={isBaseline ? undefined : '3 3'}
                strokeWidth={1}
              />
              <text
                x={padL - 10}
                y={y + 4}
                textAnchor="end"
                className="tabular-nums fill-zinc-500 text-[12px]"
              >
                {formatAxisTick(val, metric)}
              </text>
            </g>
          );
        })}

        {hoverIdx !== null && (
          <line
            x1={hoverX}
            y1={padT}
            x2={hoverX}
            y2={baseY}
            stroke="#14b8a6"
            strokeOpacity={0.45}
            strokeDasharray={mode === 'area' ? '3 3' : undefined}
            strokeWidth={1}
          />
        )}

        {mode === 'area' ? (
          <>
            {currAreaPath && <path d={currAreaPath} fill="#10b981" fillOpacity={0.12} />}

            {showPrevious && prevLinePath && (
              <path
                d={prevLinePath}
                fill="none"
                stroke="#6b7280"
                strokeOpacity={0.6}
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
            )}

            {currLinePath && (
              <path
                d={currLinePath}
                fill="none"
                stroke="#10b981"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {count <= 31 &&
              currCoords.map((pt, idx) => {
                const isHovered = hoverIdx === idx;
                if (!isHovered && pairs[idx].curr === 0 && count > 14) return null;
                return (
                  <circle
                    key={idx}
                    cx={pt.x}
                    cy={pt.y}
                    r={isHovered ? 4.5 : 2.5}
                    fill={isHovered ? '#10b981' : 'var(--pe-surface)'}
                    stroke={isHovered ? 'var(--pe-surface)' : '#10b981'}
                    strokeWidth={1.75}
                  />
                );
              })}

            {hoverIdx !== null && hoveredPair && showPrevious && (
              <circle
                cx={xAt(hoverIdx)}
                cy={yAt(hoveredPair.prev)}
                r={3.5}
                fill="#6b7280"
                stroke="var(--pe-surface)"
                strokeWidth={1.5}
              />
            )}
          </>
        ) : (
          pairs.map((p, idx) => {
            const centerX = xAt(idx);
            const barH = (Math.min(p.curr, maxVal) / maxVal) * plotH;
            const prevH = showPrevious ? (Math.min(p.prev, maxVal) / maxVal) * plotH : 0;
            const prevBarW = showPrevious ? Math.max(3, barW * 0.42) : 0;
            const currBarW = showPrevious ? Math.max(4, barW * 0.54) : barW;
            const currX = showPrevious ? centerX - barW / 2 + prevBarW + 2 : centerX - currBarW / 2;
            const prevX = centerX - barW / 2;
            return (
              <g key={idx}>
                {showPrevious && p.prev > 0 && (
                  <rect
                    x={prevX}
                    y={baseY - prevH}
                    width={prevBarW}
                    height={Math.max(prevH, 2)}
                    rx={2}
                    fill="#6b7280"
                    fillOpacity={hoverIdx === idx ? 0.55 : 0.35}
                  />
                )}
                <rect
                  x={currX}
                  y={baseY - barH}
                  width={currBarW}
                  height={Math.max(barH, p.curr > 0 ? 2 : 0)}
                  rx={2}
                  fill="#10b981"
                  fillOpacity={hoverIdx === idx ? 1 : 0.85}
                />
              </g>
            );
          })
        )}

        {labelIndices.map((idx) => {
          const pt = series[idx];
          if (!pt) return null;
          const x = xAt(idx);
          return (
            <text
              key={idx}
              x={x}
              y={height - 6}
              textAnchor={
                idx === 0 && mode === 'area'
                  ? 'start'
                  : idx === count - 1 && mode === 'area'
                    ? 'end'
                    : 'middle'
              }
              className="tabular-nums fill-zinc-500 text-[12px]"
            >
              {formatBucketLabel(pt.ts, granularity)}
            </text>
          );
        })}

        {series.map((_, idx) => {
          const rx =
            mode === 'bar'
              ? padL + idx * slotW
              : idx === 0
                ? padL
                : (xAt(idx - 1) + xAt(idx)) / 2;
          const nextBoundary =
            mode === 'bar'
              ? padL + (idx + 1) * slotW
              : idx === count - 1
                ? width - padR
                : (xAt(idx) + xAt(idx + 1)) / 2;
          return (
            <rect
              key={idx}
              x={rx}
              y={padT}
              width={Math.max(1, nextBoundary - rx)}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(idx)}
            />
          );
        })}
      </svg>

      {hovered && hoveredPair && hoverIdx !== null && (
        <div
          className="pointer-events-none absolute top-3 z-10 min-w-[172px] rounded-lg border border-pe-border-hover bg-pe-input px-3 py-2 text-xs shadow-xl"
          style={
            placeTooltipLeft
              ? { right: `${Math.max(12, width - hoverX + 14)}px` }
              : { left: `${Math.max(padL, hoverX + 14)}px` }
          }
        >
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <span className="font-medium text-zinc-200">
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
            <span className="inline-flex items-center gap-1.5 text-zinc-300">
              <span className="h-2 w-2 rounded-full bg-[#10b981]" />
              {t('charts.current')}
            </span>
            <span className="font-semibold text-zinc-100">
              {formatMetricValue(hoveredPair.curr, metric)}
            </span>
          </div>
          {showPrevious && (
            <div className="mt-0.5 flex items-center justify-between gap-4 tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-zinc-400">
                <span className="h-2 w-2 rounded-full bg-[#6b7280]" />
                {t('charts.previous')}
              </span>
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
  const { ref: containerRef, width } = useContainerWidth(1120);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (bars.length === 0) {
    return (
      <div ref={containerRef} className="flex h-44 items-center justify-center text-xs text-zinc-500">
        {emptyText ?? t('bots.noBlockedTraffic')}
      </div>
    );
  }

  const height = 188;
  const padL = 44;
  const padR = 16;
  const padT = 14;
  const padB = 26;
  const plotW = Math.max(120, width - padL - padR);
  const plotH = height - padT - padB;
  const rawMax = Math.max(...bars.map((b) => b.value), 0);
  const maxVal = computeNiceMax(rawMax, 2, 2);
  const slotW = plotW / bars.length;
  const barW = Math.max(4, Math.min(44, slotW * 0.62));
  const labelIndices = pickLabelIndices(bars.length, plotW);

  return (
    <div ref={containerRef} className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-[188px] w-full select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.5, 1].map((r) => {
          const y = padT + plotH - r * plotH;
          const isBaseline = r === 0;
          return (
            <g key={r}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--pe-border)"
                strokeOpacity={isBaseline ? 1 : 0.7}
                strokeDasharray={isBaseline ? undefined : '3 3'}
                strokeWidth={1}
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                className="tabular-nums fill-zinc-500 text-[12px]"
              >
                {r === 0 ? '0' : formatCompact(maxVal * r)}
              </text>
            </g>
          );
        })}

        {bars.map((b, i) => {
          const x = padL + i * slotW + (slotW - barW) / 2;
          const barH = (Math.min(b.value, maxVal) / maxVal) * plotH;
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
                fillOpacity={hoverIdx === i ? 1 : 0.82}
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

        {labelIndices.map((idx) => {
          const b = bars[idx];
          if (!b) return null;
          const x = padL + (idx + 0.5) * slotW;
          return (
            <text
              key={idx}
              x={x}
              y={height - 6}
              textAnchor="middle"
              className="tabular-nums fill-zinc-500 text-[12px]"
            >
              {b.label}
            </text>
          );
        })}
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
