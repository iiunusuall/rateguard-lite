'use client';

import Link from 'next/link';
import { RATEGUARD_SERVICE_NAME } from '@rateguard/shared';
import { LanguageSwitcher } from '@/components/layout/language-switcher';
import { ThemeSwitcher } from '@/components/layout/theme-switcher';
import { useI18n } from '@/i18n/provider';

export default function HomePage() {
  const { t } = useI18n();

  return (
    <main className="rg-auth-shell relative min-h-screen">
      <div className="relative mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary/70 ltr-isolate">
            {RATEGUARD_SERVICE_NAME}
          </p>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ThemeSwitcher compact />
            <LanguageSwitcher compact />
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-center gap-6 py-12 sm:gap-8 sm:py-16 md:max-w-2xl">
          <p className="text-sm font-medium text-primary">
            {t('home.heroEyebrow')}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl md:text-5xl">
            {t('brand.product')}
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-muted sm:text-lg">
            {t('brand.tagline')}
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/register"
              className="inline-flex h-11 items-center rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]"
            >
              {t('home.createAccount')}
            </Link>
            <Link
              href="/login"
              className="inline-flex h-11 items-center rounded-lg border border-border-strong bg-surface px-5 text-sm font-medium text-foreground transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]"
            >
              {t('home.signIn')}
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
