import { cn } from '@/lib/utils';

type MetricCardProps = {
  label: string;
  value: string;
  hint?: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
  className?: string;
};

const toneClass: Record<NonNullable<MetricCardProps['tone']>, string> = {
  neutral: 'text-slate-900',
  success: 'text-emerald-700',
  warning: 'text-amber-700',
  danger: 'text-red-700',
};

export function MetricCard({
  label,
  value,
  hint,
  tone = 'neutral',
  className,
}: MetricCardProps) {
  return (
    <div className={cn('rg-surface p-4', className)}>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className={cn('mt-2 text-2xl font-semibold tabular-nums', toneClass[tone])}>
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}
