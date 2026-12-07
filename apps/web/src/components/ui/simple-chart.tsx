'use client';

import { useId, useMemo, useState } from 'react';

type Point = {
  label: string;
  value: number;
  secondary?: number;
};

type SimpleChartProps = {
  points: Point[];
  emptyLabel: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  height?: number;
};

export function SimpleBarChart({
  points,
  emptyLabel,
  primaryLabel,
  secondaryLabel,
  height = 220,
}: SimpleChartProps) {
  const gradientId = useId().replace(/:/g, '');
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const max = useMemo(
    () =>
      Math.max(
        ...points.map((p) => Math.max(p.value, p.secondary ?? 0)),
        1,
      ),
    [points],
  );

  if (points.length === 0) {
    return (
      <div className="flex h-52 items-center justify-center text-sm text-muted">
        {emptyLabel}
      </div>
    );
  }

  const width = 720;
  const padTop = 16;
  const padBottom = 28;
  const padX = 8;
  const chartHeight = height - padTop - padBottom;
  const gap = 6;
  const barWidth = Math.max(
    (width - padX * 2 - gap * (points.length + 1)) / points.length,
    4,
  );
  const gridLines = 4;
  const hovered = hoverIndex == null ? null : points[hoverIndex];

  return (
    <div className="relative w-full">
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="min-w-full"
          role="img"
          aria-label={primaryLabel ?? 'chart'}
          onMouseLeave={() => setHoverIndex(null)}
        >
          <defs>
            <linearGradient id={`${gradientId}-primary`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-primary)" stopOpacity="0.95" />
              <stop offset="100%" stopColor="var(--chart-primary)" stopOpacity="0.55" />
            </linearGradient>
            <linearGradient id={`${gradientId}-secondary`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-secondary)" stopOpacity="0.95" />
              <stop offset="100%" stopColor="var(--chart-secondary)" stopOpacity="0.55" />
            </linearGradient>
          </defs>

          {Array.from({ length: gridLines + 1 }).map((_, index) => {
            const y = padTop + (chartHeight / gridLines) * index;
            const value = Math.round(max - (max / gridLines) * index);
            return (
              <g key={`grid-${index}`}>
                <line
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  stroke="var(--chart-grid)"
                  strokeWidth="1"
                  strokeDasharray={index === gridLines ? undefined : '3 4'}
                />
                <text
                  x={padX}
                  y={y - 3}
                  fill="var(--chart-label)"
                  fontSize="9"
                >
                  {value}
                </text>
              </g>
            );
          })}

          {points.map((point, index) => {
            const x = padX + gap + index * (barWidth + gap);
            const h = (point.value / max) * chartHeight;
            const h2 =
              point.secondary == null
                ? 0
                : (point.secondary / max) * chartHeight;
            const dual = point.secondary != null;
            const active = hoverIndex === index;
            return (
              <g
                key={`${point.label}-${index}`}
                onMouseEnter={() => setHoverIndex(index)}
                style={{ cursor: 'default' }}
              >
                {active ? (
                  <rect
                    x={x - 2}
                    y={padTop}
                    width={barWidth + 4}
                    height={chartHeight}
                    fill="var(--primary-soft)"
                    opacity="0.55"
                    rx="4"
                  />
                ) : null}
                <rect
                  x={x}
                  y={padTop + chartHeight - h}
                  width={dual ? barWidth * 0.45 : barWidth}
                  height={h}
                  rx={3}
                  fill={`url(#${gradientId}-primary)`}
                />
                {dual ? (
                  <rect
                    x={x + barWidth * 0.5}
                    y={padTop + chartHeight - h2}
                    width={barWidth * 0.45}
                    height={h2}
                    rx={3}
                    fill={`url(#${gradientId}-secondary)`}
                  />
                ) : null}
                <text
                  x={x + barWidth / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fill="var(--chart-label)"
                  fontSize="10"
                >
                  {point.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {hovered ? (
        <div
          className="pointer-events-none absolute start-3 top-3 rounded-md border border-border px-2.5 py-1.5 text-xs shadow-[var(--shadow)]"
          style={{
            background: 'var(--chart-tooltip-bg)',
            color: 'var(--chart-tooltip-fg)',
          }}
        >
          <p className="font-medium">{hovered.label}</p>
          <p>
            {primaryLabel ?? 'Value'}: {hovered.value}
          </p>
          {hovered.secondary != null ? (
            <p>
              {secondaryLabel ?? 'Secondary'}: {hovered.secondary}
            </p>
          ) : null}
        </div>
      ) : null}

      {(primaryLabel || secondaryLabel) && (
        <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted">
          {primaryLabel ? (
            <span className="inline-flex items-center gap-2">
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: 'var(--chart-primary)' }}
              />
              {primaryLabel}
            </span>
          ) : null}
          {secondaryLabel ? (
            <span className="inline-flex items-center gap-2">
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: 'var(--chart-secondary)' }}
              />
              {secondaryLabel}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}
