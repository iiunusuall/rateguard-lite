'use client';

import Link from 'next/link';
import { RATEGUARD_SERVICE_NAME } from '@rateguard/shared';
import { LanguageSwitcher } from '@/components/layout/language-switcher';
import { useI18n } from '@/i18n/provider';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { t } = useI18n();

  return (
    <div className="min-h-screen bg-[linear-gradient(160deg,#f0f7f5_0%,#f4f6f8_50%,#eef2f6_100%)]">
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
        <div className="mb-8 flex items-start justify-between gap-4">
          <div>
            <Link href="/" className="block">
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-teal-800/70 ltr-isolate">
                {RATEGUARD_SERVICE_NAME}
              </p>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
                {t('brand.name')}
              </h1>
            </Link>
          </div>
          <LanguageSwitcher compact />
        </div>
        {children}
      </div>
    </div>
  );
}
