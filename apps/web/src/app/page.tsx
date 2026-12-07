'use client';

import Link from 'next/link';
import { RATEGUARD_SERVICE_NAME } from '@rateguard/shared';
import { LanguageSwitcher } from '@/components/layout/language-switcher';
import { useI18n } from '@/i18n/provider';

export default function HomePage() {
  const { t } = useI18n();

  return (
    <main className="relative min-h-screen overflow-hidden bg-[linear-gradient(160deg,#f0f7f5_0%,#f4f6f8_45%,#eef2f6_100%)]">
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 20%, rgba(15,118,110,0.12), transparent 40%), radial-gradient(circle at 80% 0%, rgba(15,23,42,0.06), transparent 35%)',
        }}
      />
      <div className="relative mx-auto flex min-h-screen max-w-6xl flex-col px-6 py-8">
        <div className="flex items-center justify-between gap-4">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-teal-800/70 ltr-isolate">
            {RATEGUARD_SERVICE_NAME}
          </p>
          <LanguageSwitcher />
        </div>

        <div className="flex flex-1 flex-col justify-center gap-8 py-16 md:max-w-2xl">
          <p className="text-sm font-medium text-teal-800">
            {t('home.heroEyebrow')}
          </p>
          <h1 className="text-4xl font-semibold tracking-tight text-slate-900 md:text-5xl">
            {t('brand.product')}
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-slate-600">
            {t('brand.tagline')}
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/register"
              className="inline-flex h-11 items-center rounded-lg bg-teal-800 px-5 text-sm font-medium text-white hover:bg-teal-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/40"
            >
              {t('home.createAccount')}
            </Link>
            <Link
              href="/login"
              className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-5 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/40"
            >
              {t('home.signIn')}
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
