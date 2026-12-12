'use client';

import Link from 'next/link';
import { RATEGUARD_SERVICE_NAME } from '@rateguard/shared';
import { LanguageSwitcher } from '@/components/layout/language-switcher';
import { ThemeSwitcher } from '@/components/layout/theme-switcher';
import { useI18n } from '@/i18n/provider';

/**
 * Public Learn chrome — readable without a session.
 * Lesson progress still requires a signed-in user id when marking complete.
 * This layout is intentionally separate from AppShell so docs stay accessible.
 */
export default function LearnLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { t } = useI18n();

  return (
    <div className="min-h-screen overflow-x-hidden bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-header backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 md:px-6">
          <div className="min-w-0">
            <Link href="/learn" className="block min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-primary ltr-isolate">
                {RATEGUARD_SERVICE_NAME}
              </p>
              <p className="truncate text-sm font-semibold text-foreground">
                {t('learn.hubTitle')}
              </p>
            </Link>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ThemeSwitcher compact />
            <LanguageSwitcher compact />
            <Link
              href="/dashboard"
              className="hidden h-8 items-center rounded-[var(--radius-sm)] border border-border bg-surface px-2.5 text-xs font-medium text-foreground hover:bg-surface-muted sm:inline-flex"
            >
              {t('nav.dashboard')}
            </Link>
            <Link
              href="/login"
              className="inline-flex h-8 items-center rounded-[var(--radius-sm)] bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary-hover"
            >
              {t('home.signIn')}
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 md:px-6 md:py-8">{children}</main>
    </div>
  );
}
