'use client';

import { useId, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';

export type TrafficChartPoint = {
  timestamp: string;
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
  width: number;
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
  /** Inclusive analytics window from the API. */
  rangeFrom?: string;
  rangeTo?: string;
  /** Bucket size from the timeseries API — used to densify missing hours with zeros. */
  bucketHours?: number;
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

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** Monotone cubic (Fritsch–Carlson) path for smooth observability-style lines. */
function smoothPath(
  coords: Array<{ x: number; y: number }>,
  closeArea: boolean,
  baselineY: number,
) {
  if (coords.length === 0) return '';
  if (coords.length === 1) {
    const point = coords[0];
    if (!closeArea) return `M ${point.x} ${point.y}`;
    return `M ${point.x} ${baselineY} L ${point.x} ${point.y} L ${point.x} ${baselineY} Z`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < coords.length - 1; i += 1) {
    dx.push(coords[i + 1].x - coords[i].x);
    dy.push(coords[i + 1].y - coords[i].y);
    slopes.push(dy[i] / (dx[i] || 1));
  }

  const tangents: number[] = new Array(coords.length).fill(0);
  tangents[0] = slopes[0];
  tangents[coords.length - 1] = slopes[slopes.length - 1];
  for (let i = 1; i < slopes.length; i += 1) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }

  let path = `M ${coords[0].x} ${coords[0].y}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const current = coords[i];
    const next = coords[i + 1];
    const controlDistance = dx[i] / 3;
    path += ` C ${current.x + controlDistance} ${current.y + tangents[i] * controlDistance}, ${next.x - controlDistance} ${next.y + tangents[i + 1] * controlDistance}, ${next.x} ${next.y}`;
  }

  if (!closeArea) return path;
  const last = coords[coords.length - 1];
  const first = coords[0];
  return `${path} L ${last.x} ${baselineY} L ${first.x} ${baselineY} Z`;
}

function formatAxisTick(iso: string, locale: string, spanMs: number) {
  const date = new Date(iso);
  const useFa = locale.startsWith('fa');
  if (spanMs <= 48 * 60 * 60 * 1000) {
    return new Intl.DateTimeFormat(useFa ? 'fa-IR' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }
  return new Intl.DateTimeFormat(useFa ? 'fa-IR' : 'en-US', {
    month: 'short',
    day: 'numeric',
  }).format(date);
}

function formatTooltipTime(iso: string, locale: string) {
  const useFa = locale.startsWith('fa');
  return new Intl.DateTimeFormat(useFa ? 'fa-IR' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

function formatPointLabel(iso: string, locale: string, spanMs: number) {
  return formatAxisTick(iso, locale, spanMs);
}

/**
 * Fill missing buckets with explicit zeros so the time axis reads as a real
 * monitoring series. Does not invent non-zero traffic.
 */
export function densifyTrafficPoints(
  points: TrafficChartPoint[],
  rangeFrom: string | undefined,
  rangeTo: string | undefined,
  bucketHours: number | undefined,
  locale: string,
): TrafficChartPoint[] {
  if (
    points.length === 0 ||
    !rangeFrom ||
    !rangeTo ||
    !bucketHours ||
    bucketHours <= 0
  ) {
    return points;
  }

  const stepMs = bucketHours * 3600 * 1000;
  const fromMs = new Date(rangeFrom).getTime();
  const toMs = new Date(rangeTo).getTime();
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) {
    return points;
  }

  const byBucket = new Map<number, TrafficChartPoint>();
  for (const point of points) {
    const raw = new Date(point.timestamp).getTime();
    if (!Number.isFinite(raw)) continue;
    const key = Math.floor(raw / stepMs) * stepMs;
    byBucket.set(key, point);
  }

  const spanMs = toMs - fromMs;
  let cursor = Math.floor(fromMs / stepMs) * stepMs;
  const densified: TrafficChartPoint[] = [];
  // Cap to avoid pathological renders if bucketHours is tiny.
  const maxBuckets = 400;
  let guard = 0;
  while (cursor <= toMs && guard < maxBuckets) {
    const existing = byBucket.get(cursor);
    const iso = new Date(cursor).toISOString();
    densified.push(
      existing ?? {
        timestamp: iso,
        label: formatPointLabel(iso, locale, spanMs),
        total: 0,
        successful: 0,
        failed: 0,
        rateLimited: 0,
      },
    );
    cursor += stepMs;
    guard += 1;
  }

  return densified.length > 0 ? densified : points;
}

export function TrafficTimeseriesChart({
  points,
  emptyLabel,
  labels,
  rangeFrom,
  rangeTo,
  bucketHours,
  height = 200,
  className,
}: TrafficTimeseriesChartProps) {
  const gradientId = useId().replace(/:/g, '');
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [hidden, setHidden] = useState<Partial<Record<SeriesKey, boolean>>>({});

  const locale =
    typeof document !== 'undefined'
      ? document.documentElement.lang || 'en'
      : 'en';

  const series: SeriesConfig[] = useMemo(
    () => [
      {
        key: 'total',
        label: labels.total,
        color: 'var(--chart-primary)',
        width: 2.25,
        area: true,
      },
      {
        key: 'successful',
        label: labels.successful,
        color: 'var(--success)',
        width: 1.75,
      },
      {
        key: 'failed',
        label: labels.failed,
        color: 'var(--danger)',
        width: 1.75,
      },
      {
        key: 'rateLimited',
        label: labels.rateLimited,
        color: 'var(--warning)',
        width: 1.75,
      },
    ],
    [labels],
  );

  const visibleSeries = series.filter((item) => !hidden[item.key]);

  const seriesPoints = useMemo(
    () => densifyTrafficPoints(points, rangeFrom, rangeTo, bucketHours, locale),
    [points, rangeFrom, rangeTo, bucketHours, locale],
  );

  const domain = useMemo(() => {
    const pointTimes = seriesPoints.map((point) =>
      new Date(point.timestamp).getTime(),
    );
    const from = rangeFrom
      ? new Date(rangeFrom).getTime()
      : Math.min(...pointTimes);
    const to = rangeTo ? new Date(rangeTo).getTime() : Math.max(...pointTimes);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
      const now = Date.now();
      return { from: now - 24 * 60 * 60 * 1000, to: now };
    }
    return { from, to };
  }, [seriesPoints, rangeFrom, rangeTo]);

  const max = useMemo(() => {
    const values = seriesPoints.flatMap((point) =>
      visibleSeries.map((item) => point[item.key]),
    );
    return niceMax(Math.max(...values, 0));
  }, [seriesPoints, visibleSeries]);

  const axisTicks = useMemo(() => {
    const count = 5;
    return Array.from({ length: count }, (_, index) => {
      const ratio = index / (count - 1);
      const time = domain.from + (domain.to - domain.from) * ratio;
      return {
        time,
        iso: new Date(time).toISOString(),
      };
    });
  }, [domain]);

  if (points.length === 0) {
    return (
      <div className="flex h-44 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border bg-surface-muted/40 px-4 text-center">
        <p className="text-sm font-medium text-foreground">{emptyLabel}</p>
        <p className="text-xs text-muted">0</p>
      </div>
    );
  }

  const width = 920;
  const padTop = 16;
  const padBottom = 28;
  const padLeft = 40;
  const padRight = 16;
  const chartWidth = width - padLeft - padRight;
  const chartHeight = height - padTop - padBottom;
  const spanMs = domain.to - domain.from;

  function xForTime(time: number) {
    const ratio = (time - domain.from) / spanMs;
    return padLeft + clamp(ratio, 0, 1) * chartWidth;
  }

  function yFor(value: number) {
    return padTop + chartHeight - (value / max) * chartHeight;
  }

  function coordsFor(key: SeriesKey) {
    return seriesPoints.map((point) => ({
      x: xForTime(new Date(point.timestamp).getTime()),
      y: yFor(point[key]),
    }));
  }

  const gridLines = 4;
  const hovered = hoverIndex == null ? null : seriesPoints[hoverIndex];
  const dense = seriesPoints.length >= 3;
  const sparse = !dense;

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
      <div className="mb-2.5 flex flex-wrap gap-1.5">
        {series.map((item) => {
          const inactive = Boolean(hidden[item.key]);
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={!inactive}
              onClick={() => toggleSeries(item.key)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]',
                inactive
                  ? 'border-transparent bg-transparent text-subtle'
                  : 'border-border/80 bg-surface text-foreground',
              )}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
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
                stopOpacity="0.2"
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
                  strokeDasharray={index === gridLines ? undefined : '2 5'}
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

          {axisTicks.map((tick) => {
            const x = xForTime(tick.time);
            return (
              <text
                key={tick.iso}
                x={x}
                y={height - 8}
                textAnchor="middle"
                fill="var(--chart-label)"
                fontSize="10"
              >
                {formatAxisTick(tick.iso, locale, spanMs)}
              </text>
            );
          })}

          {!hidden.total ? (
            <path
              d={smoothPath(coordsFor('total'), true, padTop + chartHeight)}
              fill={`url(#${gradientId}-total)`}
              stroke="none"
            />
          ) : null}

          {series.map((item) =>
            hidden[item.key] ? null : (
              <path
                key={`line-${item.key}`}
                d={smoothPath(
                  coordsFor(item.key),
                  false,
                  padTop + chartHeight,
                )}
                fill="none"
                stroke={item.color}
                strokeWidth={item.width}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ),
          )}

          {seriesPoints.map((point, index) => {
            const x = xForTime(new Date(point.timestamp).getTime());
            const active = hoverIndex === index;
            const hitWidth = Math.max(
              chartWidth / Math.max(seriesPoints.length, 8),
              18,
            );
            const hasActivity =
              point.total > 0 ||
              point.successful > 0 ||
              point.failed > 0 ||
              point.rateLimited > 0;
            const showDots = sparse || active || hasActivity;
            return (
              <g
                key={`${point.timestamp}-${index}`}
                onMouseEnter={() => setHoverIndex(index)}
              >
                <rect
                  x={x - hitWidth / 2}
                  y={padTop}
                  width={hitWidth}
                  height={chartHeight}
                  fill="transparent"
                />
                {active ? (
                  <line
                    x1={x}
                    x2={x}
                    y1={padTop}
                    y2={padTop + chartHeight}
                    stroke="var(--border-strong)"
                    strokeWidth="1"
                    strokeDasharray="3 4"
                  />
                ) : null}
                {sparse ? (
                  <rect
                    x={x - 10}
                    y={padTop}
                    width={20}
                    height={chartHeight}
                    fill="var(--primary-soft)"
                    opacity={active ? 0.5 : 0.22}
                    rx={5}
                  />
                ) : null}
                {showDots
                  ? visibleSeries.map((item) => (
                      <circle
                        key={`${item.key}-dot`}
                        cx={x}
                        cy={yFor(point[item.key])}
                        r={active || sparse ? 4.25 : hasActivity ? 3 : 0}
                        fill="var(--surface)"
                        stroke={item.color}
                        strokeWidth="2"
                        opacity={hasActivity || active || sparse ? 1 : 0}
                      />
                    ))
                  : null}
                {sparse ? (
                  <text
                    x={clamp(x + 16, padLeft + 8, width - padRight - 8)}
                    y={Math.max(yFor(point.total) - 10, padTop + 12)}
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
          className="pointer-events-none absolute start-3 top-11 z-10 min-w-[12.5rem] rounded-md border border-border px-3 py-2 text-xs shadow-[var(--shadow)]"
          style={{
            background: 'var(--chart-tooltip-bg)',
            color: 'var(--chart-tooltip-fg)',
          }}
        >
          <p className="mb-1.5 font-medium">
            {formatTooltipTime(hovered.timestamp, locale)}
          </p>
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
