'use client';

import { locales, localeLabels, type Locale } from '@/i18n/config';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';

type LanguageSwitcherProps = {
  className?: string;
  compact?: boolean;
  fullWidth?: boolean;
};

export function LanguageSwitcher({
  className,
  compact = false,
  fullWidth = false,
}: LanguageSwitcherProps) {
  const { locale, setLocale, t } = useI18n();

  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-2',
        fullWidth ? 'w-full flex-col items-stretch gap-1.5' : 'inline-flex',
        className,
      )}
      role="group"
      aria-label={t('common.language')}
    >
      {!compact ? (
        <span className="shrink-0 text-xs text-muted">{t('common.language')}</span>
      ) : null}
      <div
        className={cn(
          'inline-flex min-w-0 rounded-md border border-border bg-surface p-0.5',
          fullWidth && 'flex w-full',
        )}
      >
        {locales.map((code) => {
          const selected = locale === code;
          return (
            <button
              key={code}
              type="button"
              lang={code}
              aria-pressed={selected}
              onClick={() => setLocale(code as Locale)}
              className={cn(
                'min-w-0 truncate rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]',
                fullWidth && 'flex-1 text-center',
                selected
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted hover:bg-surface-muted hover:text-foreground',
              )}
            >
              {localeLabels[code]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
