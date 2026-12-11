'use client';

import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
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
    <div className="rg-auth-frame">
      <div className="rg-auth-frame-inner">
        <aside className="rg-auth-brand-panel">
          <div className="space-y-8">
            <Link href="/" className="inline-flex items-start gap-3 group">
              <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-transform duration-[var(--motion-fast)] group-hover:scale-[1.03]">
                <ShieldCheck className="h-5 w-5" aria-hidden />
              </span>
              <span className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-primary/80 ltr-isolate">
                  {RATEGUARD_SERVICE_NAME}
                </p>
                <p className="mt-1 text-xl font-semibold tracking-tight text-foreground">
                  {t('brand.product')}
                </p>
              </span>
            </Link>

            <div className="max-w-md space-y-4">
              <p className="text-sm font-medium text-primary">
                {t('home.heroEyebrow')}
              </p>
              <h1 className="text-3xl font-semibold tracking-tight text-foreground xl:text-4xl">
                {t('brand.name')}
              </h1>
              <p className="text-base leading-relaxed text-muted">
                {t('brand.tagline')}
              </p>
            </div>
          </div>

          <p className="max-w-sm text-sm leading-relaxed text-muted">
            {t('brand.product')}
          </p>
        </aside>

        <div className="rg-auth-form-panel">
          <div className="rg-auth-form-stage">
            <div className="mb-6 flex items-start justify-between gap-3 lg:mb-8">
              <Link href="/" className="min-w-0 lg:hidden">
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-primary/80 ltr-isolate">
                  {RATEGUARD_SERVICE_NAME}
                </p>
                <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground">
                  {t('brand.name')}
                </h1>
              </Link>
              <div className="ms-auto flex flex-wrap items-center justify-end gap-2">
                <ThemeSwitcher compact />
                <LanguageSwitcher compact />
              </div>
            </div>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
