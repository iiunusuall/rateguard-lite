'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Building2,
  LayoutDashboard,
  Menu,
  Settings,
  X,
} from 'lucide-react';
import { RATEGUARD_SERVICE_NAME } from '@rateguard/shared';
import { fetchSession, logout } from '@/features/auth/api';
import { Button } from '@/components/ui/button';
import { LanguageSwitcher } from '@/components/layout/language-switcher';
import { cn } from '@/lib/utils';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);

  const nav = [
    {
      href: '/dashboard',
      label: t('nav.dashboard'),
      icon: LayoutDashboard,
    },
    {
      href: '/organizations',
      label: t('nav.organizations'),
      icon: Building2,
    },
    {
      href: '/monitoring',
      label: t('nav.monitoring'),
      icon: Activity,
    },
    {
      href: '/settings/profile',
      label: t('nav.profile'),
      icon: Settings,
    },
  ];

  const sessionQuery = useQuery({
    queryKey: ['session'],
    queryFn: fetchSession,
    retry: false,
  });

  useEffect(() => {
    if (sessionQuery.error instanceof ApiError && sessionQuery.error.status === 401) {
      const next = `${pathname}${typeof window !== 'undefined' ? window.location.search : ''}`;
      const loginUrl =
        next && next !== '/login'
          ? `/login?next=${encodeURIComponent(next)}`
          : '/login';
      router.replace(loginUrl);
    }
  }, [sessionQuery.error, router, pathname]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: async () => {
      await queryClient.clear();
      router.replace('/login');
    },
  });

  if (sessionQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--background)] text-slate-500">
        {t('common.loadingSession')}
      </div>
    );
  }

  if (!sessionQuery.data) {
    return null;
  }

  const navLinks = (
    <nav className="flex flex-col gap-1" aria-label={t('nav.menu')}>
      {nav.map((item) => {
        const Icon = item.icon;
        const active =
          item.href === '/dashboard'
            ? pathname === '/dashboard'
            : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              'inline-flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/40',
              active
                ? 'bg-teal-800 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
            )}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[var(--background)]">
      <div className="mx-auto flex min-h-screen max-w-7xl">
        <aside className="hidden w-64 shrink-0 flex-col border-e border-slate-200 bg-white px-4 py-6 md:flex">
          <div className="mb-8 px-2">
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-teal-800/70 ltr-isolate">
              {RATEGUARD_SERVICE_NAME}
            </p>
            <p className="mt-1 text-lg font-semibold tracking-tight text-slate-900">
              {t('brand.name')}
            </p>
          </div>
          {navLinks}
          <div className="mt-auto space-y-3 border-t border-slate-200 pt-4">
            <LanguageSwitcher />
            <p className="truncate px-1 text-sm text-slate-600 ltr-isolate">
              {sessionQuery.data.user.email}
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={() => logoutMutation.mutate()}
              disabled={logoutMutation.isPending}
            >
              {logoutMutation.isPending ? t('nav.signingOut') : t('nav.signOut')}
            </Button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:px-8">
            <div className="flex items-center gap-3 md:hidden">
              <Button
                variant="secondary"
                size="sm"
                aria-label={t('nav.menu')}
                onClick={() => setMobileOpen((open) => !open)}
              >
                {mobileOpen ? (
                  <X className="h-4 w-4" />
                ) : (
                  <Menu className="h-4 w-4" />
                )}
              </Button>
              <p className="text-sm font-semibold text-slate-900">
                {t('brand.name')}
              </p>
            </div>
            <div className="ms-auto flex items-center gap-3">
              <LanguageSwitcher compact className="md:hidden" />
              <p className="hidden text-sm text-slate-500 md:block ltr-isolate">
                {sessionQuery.data.user.email}
              </p>
            </div>
          </header>

          {mobileOpen ? (
            <div className="border-b border-slate-200 bg-white px-4 py-4 md:hidden">
              {navLinks}
              <div className="mt-4 space-y-3 border-t border-slate-200 pt-4">
                <p className="truncate text-sm text-slate-600 ltr-isolate">
                  {sessionQuery.data.user.email}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => logoutMutation.mutate()}
                  disabled={logoutMutation.isPending}
                >
                  {logoutMutation.isPending
                    ? t('nav.signingOut')
                    : t('nav.signOut')}
                </Button>
              </div>
            </div>
          ) : null}

          <main className="flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
        </div>
      </div>
    </div>
  );
}
