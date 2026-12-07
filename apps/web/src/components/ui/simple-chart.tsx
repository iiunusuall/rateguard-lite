'use client';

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
};

export function SimpleBarChart({
  points,
  emptyLabel,
  primaryLabel,
  secondaryLabel,
}: SimpleChartProps) {
  if (points.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-slate-500">
        {emptyLabel}
      </div>
    );
  }

  const max = Math.max(...points.map((p) => Math.max(p.value, p.secondary ?? 0)), 1);
  const width = 640;
  const height = 180;
  const gap = 8;
  const barWidth = Math.max((width - gap * (points.length + 1)) / points.length, 4);

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height + 28}`}
        className="min-w-full"
        role="img"
        aria-label={primaryLabel ?? 'chart'}
      >
        {points.map((point, index) => {
          const x = gap + index * (barWidth + gap);
          const h = (point.value / max) * height;
          const h2 =
            point.secondary == null
              ? 0
              : (point.secondary / max) * height;
          return (
            <g key={`${point.label}-${index}`}>
              <rect
                x={x}
                y={height - h}
                width={barWidth * (point.secondary == null ? 1 : 0.45)}
                height={h}
                rx={3}
                className="fill-teal-700"
              >
                <title>
                  {point.label}: {point.value}
                </title>
              </rect>
              {point.secondary != null ? (
                <rect
                  x={x + barWidth * 0.5}
                  y={height - h2}
                  width={barWidth * 0.45}
                  height={h2}
                  rx={3}
                  className="fill-rose-600"
                >
                  <title>
                    {point.label}: {point.secondary}
                  </title>
                </rect>
              ) : null}
              <text
                x={x + barWidth / 2}
                y={height + 16}
                textAnchor="middle"
                className="fill-slate-500 text-[10px]"
              >
                {point.label}
              </text>
            </g>
          );
        })}
      </svg>
      {(primaryLabel || secondaryLabel) && (
        <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-500">
          {primaryLabel ? (
            <span className="inline-flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-teal-700" />
              {primaryLabel}
            </span>
          ) : null}
          {secondaryLabel ? (
            <span className="inline-flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-rose-600" />
              {secondaryLabel}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}
