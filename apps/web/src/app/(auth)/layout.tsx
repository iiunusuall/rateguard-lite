'use client';

import Link from 'next/link';
import { RATEGUARD_SERVICE_NAME } from '@rateguard/shared';
import { LanguageSwitcher } from '@/components/layout/language-switcher';
import { ThemeSwitcher } from '@/components/layout/theme-switcher';
import { useI18n } from '@/i18n/provider';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { t } = useI18n();

  return (
    <div className="rg-auth-shell">
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-10 sm:px-6 sm:py-12">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <Link href="/" className="block">
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary/70 ltr-isolate">
                {RATEGUARD_SERVICE_NAME}
              </p>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
                {t('brand.name')}
              </h1>
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
            <ThemeSwitcher compact />
            <LanguageSwitcher compact />
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
