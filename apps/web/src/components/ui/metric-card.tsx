import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

type MetricCardProps = {
  label: string;
  value: string;
  hint?: string;
  icon?: LucideIcon;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
  className?: string;
};

const toneClass: Record<NonNullable<MetricCardProps['tone']>, string> = {
  neutral: 'text-foreground',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
};

const iconToneClass: Record<NonNullable<MetricCardProps['tone']>, string> = {
  neutral: 'bg-primary-soft text-primary',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
};

export function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'neutral',
  className,
}: MetricCardProps) {
  return (
    <div className={cn('rg-surface min-w-0 p-3.5', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-[11px] font-medium uppercase tracking-wide text-muted">
          {label}
        </p>
        {Icon ? (
          <span
            className={cn(
              'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md',
              iconToneClass[tone],
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden />
          </span>
        ) : null}
      </div>
      <p
        className={cn(
          'mt-2 font-mono text-2xl font-semibold tabular-nums tracking-tight',
          toneClass[tone],
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}
