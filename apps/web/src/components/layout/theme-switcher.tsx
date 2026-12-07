'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/theme/provider';
import type { Theme } from '@/theme/config';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';

type ThemeSwitcherProps = {
  className?: string;
  compact?: boolean;
  /** Stretch the control to the parent width (sidebar / drawer). */
  fullWidth?: boolean;
};

const options: Array<{
  id: Theme;
  icon: typeof Sun;
  labelKey: 'theme.light' | 'theme.dark' | 'theme.system';
}> = [
  { id: 'light', icon: Sun, labelKey: 'theme.light' },
  { id: 'dark', icon: Moon, labelKey: 'theme.dark' },
  { id: 'system', icon: Monitor, labelKey: 'theme.system' },
];

export function ThemeSwitcher({
  className,
  compact = false,
  fullWidth = false,
}: ThemeSwitcherProps) {
  const { theme, setTheme } = useTheme();
  const { t } = useI18n();

  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-2',
        fullWidth ? 'w-full flex-col items-stretch gap-1.5' : 'inline-flex',
        className,
      )}
      role="group"
      aria-label={t('theme.label')}
    >
      {!compact ? (
        <span className="shrink-0 text-xs text-muted">{t('theme.label')}</span>
      ) : null}
      <div
        className={cn(
          'inline-flex min-w-0 rounded-md border border-border bg-surface p-0.5',
          fullWidth && 'flex w-full',
        )}
      >
        {options.map((option) => {
          const Icon = option.icon;
          const selected = theme === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-label={t(option.labelKey)}
              aria-pressed={selected}
              title={t(option.labelKey)}
              onClick={() => setTheme(option.id)}
              className={cn(
                'inline-flex h-7 min-w-0 items-center justify-center gap-1 rounded text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]',
                fullWidth ? 'flex-1 px-1.5' : 'px-2',
                selected
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted hover:bg-surface-muted hover:text-foreground',
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {!compact ? (
                <span className="truncate">{t(option.labelKey)}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
