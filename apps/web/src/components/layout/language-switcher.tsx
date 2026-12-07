'use client';

import { locales, localeLabels, type Locale } from '@/i18n/config';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';

type LanguageSwitcherProps = {
  className?: string;
  compact?: boolean;
};

export function LanguageSwitcher({
  className,
  compact = false,
}: LanguageSwitcherProps) {
  const { locale, setLocale, t } = useI18n();

  return (
    <div
      className={cn('inline-flex items-center gap-2', className)}
      role="group"
      aria-label={t('common.language')}
    >
      {!compact ? (
        <span className="text-xs text-slate-500">{t('common.language')}</span>
      ) : null}
      <div className="inline-flex rounded-md border border-slate-300 bg-white/80 p-0.5">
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
                'rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/40',
                selected
                  ? 'bg-teal-900 text-white'
                  : 'text-slate-700 hover:bg-slate-100',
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
