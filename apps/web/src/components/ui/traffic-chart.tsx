'use client';

import { useId, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';

export type TrafficChartPoint = {
  label: string;
  total: number;
  successful: number;
  failed: number;
  rateLimited: number;
};

type SeriesKey = 'total' | 'successful' | 'failed' | 'rateLimited';

type SeriesConfig = {
  key: SeriesKey;
  label: string;
  color: string;
  /** Soft fill under the line (only used for total by default). */
  area?: boolean;
};

type TrafficTimeseriesChartProps = {
  points: TrafficChartPoint[];
  emptyLabel: string;
  labels: {
    total: string;
    successful: string;
    failed: string;
    rateLimited: string;
  };
  height?: number;
  className?: string;
};

function niceMax(value: number) {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const nice =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return nice * magnitude;
}

export function TrafficTimeseriesChart({
  points,
  emptyLabel,
  labels,
  height = 220,
  className,
}: TrafficTimeseriesChartProps) {
  const gradientId = useId().replace(/:/g, '');
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [hidden, setHidden] = useState<Partial<Record<SeriesKey, boolean>>>({});

  const series: SeriesConfig[] = useMemo(
    () => [
      {
        key: 'total',
        label: labels.total,
        color: 'var(--chart-primary)',
        area: true,
      },
      {
        key: 'successful',
        label: labels.successful,
        color: 'var(--success)',
      },
      {
        key: 'failed',
        label: labels.failed,
        color: 'var(--danger)',
      },
      {
        key: 'rateLimited',
        label: labels.rateLimited,
        color: 'var(--warning)',
      },
    ],
    [labels],
  );

  const visibleSeries = series.filter((item) => !hidden[item.key]);

  const max = useMemo(() => {
    const values = points.flatMap((point) =>
      visibleSeries.map((item) => point[item.key]),
    );
    return niceMax(Math.max(...values, 0));
  }, [points, visibleSeries]);

  if (points.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-muted">
        {emptyLabel}
      </div>
    );
  }

  const width = 960;
  const padTop = 18;
  const padBottom = 30;
  const padLeft = 36;
  const padRight = 12;
  const chartWidth = width - padLeft - padRight;
  const chartHeight = height - padTop - padBottom;
  const useBars = points.length <= 2;
  const step =
    points.length === 1 ? chartWidth / 2 : chartWidth / (points.length - 1);
  const groupWidth = Math.min(
    96,
    points.length === 1 ? chartWidth * 0.28 : step * 0.7,
  );
  const barWidth = Math.max(8, groupWidth / Math.max(visibleSeries.length, 1) - 4);

  function xFor(index: number) {
    if (points.length === 1) return padLeft + chartWidth / 2;
    return padLeft + index * step;
  }

  function yFor(value: number) {
    return padTop + chartHeight - (value / max) * chartHeight;
  }

  function pathFor(key: SeriesKey, closeArea = false) {
    if (points.length === 0) return '';
    const coords = points.map((point, index) => ({
      x: xFor(index),
      y: yFor(point[key]),
    }));
    if (coords.length === 1) {
      const only = coords[0];
      if (!closeArea) return `M ${only.x} ${only.y}`;
      return `M ${only.x - 18} ${padTop + chartHeight} L ${only.x - 18} ${only.y} L ${only.x + 18} ${only.y} L ${only.x + 18} ${padTop + chartHeight} Z`;
    }
    const line = coords
      .map((coord, index) => `${index === 0 ? 'M' : 'L'} ${coord.x} ${coord.y}`)
      .join(' ');
    if (!closeArea) return line;
    const last = coords[coords.length - 1];
    const first = coords[0];
    return `${line} L ${last.x} ${padTop + chartHeight} L ${first.x} ${padTop + chartHeight} Z`;
  }

  const gridLines = 4;
  const hovered = hoverIndex == null ? null : points[hoverIndex];
  const labelStep = Math.max(1, Math.ceil(points.length / 6));

  function toggleSeries(key: SeriesKey) {
    setHidden((current) => {
      const nextHidden = !current[key];
      const next = { ...current, [key]: nextHidden };
      const remaining = series.filter((item) => !next[item.key]).length;
      if (remaining === 0) return current;
      return next;
    });
  }

  return (
    <div className={cn('relative w-full min-w-0', className)}>
      <div className="mb-3 flex flex-wrap gap-2">
        {series.map((item) => {
          const inactive = Boolean(hidden[item.key]);
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={!inactive}
              onClick={() => toggleSeries(item.key)}
              className={cn(
                'inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]',
                inactive
                  ? 'border-border bg-transparent text-subtle'
                  : 'border-border bg-surface text-foreground',
              )}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  background: item.color,
                  opacity: inactive ? 0.35 : 1,
                }}
              />
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="w-full min-w-0">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full"
          role="img"
          aria-label={labels.total}
          onMouseLeave={() => setHoverIndex(null)}
        >
          <defs>
            <linearGradient
              id={`${gradientId}-total`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop
                offset="0%"
                stopColor="var(--chart-primary)"
                stopOpacity="0.28"
              />
              <stop
                offset="100%"
                stopColor="var(--chart-primary)"
                stopOpacity="0.02"
              />
            </linearGradient>
          </defs>

          {Array.from({ length: gridLines + 1 }).map((_, index) => {
            const y = padTop + (chartHeight / gridLines) * index;
            const value = Math.round(max - (max / gridLines) * index);
            return (
              <g key={`grid-${index}`}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="var(--chart-grid)"
                  strokeWidth="1"
                  strokeDasharray={index === gridLines ? undefined : '3 4'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 3}
                  textAnchor="end"
                  fill="var(--chart-label)"
                  fontSize="10"
                >
                  {value}
                </text>
              </g>
            );
          })}

          {!useBars && !hidden.total ? (
            <path
              d={pathFor('total', true)}
              fill={`url(#${gradientId}-total)`}
              stroke="none"
            />
          ) : null}

          {!useBars
            ? series.map((item) =>
                hidden[item.key] ? null : (
                  <path
                    key={`line-${item.key}`}
                    d={pathFor(item.key)}
                    fill="none"
                    stroke={item.color}
                    strokeWidth={item.key === 'total' ? 2.4 : 1.8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ),
              )
            : null}

          {points.map((point, index) => {
            const x = xFor(index);
            const active = hoverIndex === index;
            const groupStart = x - groupWidth / 2;
            return (
              <g
                key={`${point.label}-${index}`}
                onMouseEnter={() => setHoverIndex(index)}
              >
                <rect
                  x={x - Math.max(useBars ? groupWidth / 2 : step / 2, 8)}
                  y={padTop}
                  width={Math.max(useBars ? groupWidth : step, 16)}
                  height={chartHeight}
                  fill="transparent"
                />
                {active && !useBars ? (
                  <line
                    x1={x}
                    x2={x}
                    y1={padTop}
                    y2={padTop + chartHeight}
                    stroke="var(--border-strong)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                ) : null}
                {useBars
                  ? visibleSeries.map((item, seriesIndex) => {
                      const value = point[item.key];
                      const barHeight = Math.max(
                        (value / max) * chartHeight,
                        value > 0 ? 3 : 0,
                      );
                      const barX =
                        groupStart + seriesIndex * (barWidth + 4);
                      return (
                        <rect
                          key={`${item.key}-bar`}
                          x={barX}
                          y={padTop + chartHeight - barHeight}
                          width={barWidth}
                          height={barHeight}
                          rx={3}
                          fill={item.color}
                          opacity={active ? 1 : 0.92}
                        />
                      );
                    })
                  : visibleSeries.map((item) => (
                      <circle
                        key={`${item.key}-dot`}
                        cx={x}
                        cy={yFor(point[item.key])}
                        r={active ? 4 : 3}
                        fill="var(--surface)"
                        stroke={item.color}
                        strokeWidth="2"
                      />
                    ))}
                {index % labelStep === 0 || index === points.length - 1 ? (
                  <text
                    x={x}
                    y={height - 10}
                    textAnchor="middle"
                    fill="var(--chart-label)"
                    fontSize="10"
                  >
                    {point.label}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>

      {hovered ? (
        <div
          className="pointer-events-none absolute start-3 top-12 z-10 min-w-[11rem] rounded-md border border-border px-3 py-2 text-xs shadow-[var(--shadow)]"
          style={{
            background: 'var(--chart-tooltip-bg)',
            color: 'var(--chart-tooltip-fg)',
          }}
        >
          <p className="mb-1.5 font-medium">{hovered.label}</p>
          <ul className="space-y-1">
            {series.map((item) =>
              hidden[item.key] ? null : (
                <li
                  key={`tip-${item.key}`}
                  className="flex items-center justify-between gap-4"
                >
                  <span className="inline-flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: item.color }}
                    />
                    {item.label}
                  </span>
                  <span className="tabular-nums">{hovered[item.key]}</span>
                </li>
              ),
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
