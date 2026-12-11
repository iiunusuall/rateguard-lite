'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Building2,
  ChevronDown,
  Gauge,
  HeartPulse,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  Server,
  Settings,
  Timer,
  TriangleAlert,
  X,
} from 'lucide-react';
import { RATEGUARD_SERVICE_NAME } from '@rateguard/shared';
import { fetchSession, logout } from '@/features/auth/api';
import { Button } from '@/components/ui/button';
import { LanguageSwitcher } from '@/components/layout/language-switcher';
import { ThemeSwitcher } from '@/components/layout/theme-switcher';
import {
  analyticsSectionHref,
  type AnalyticsSection,
} from '@/features/analytics/workspace-context';
import { cn } from '@/lib/utils';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';
import {
  resolveSessionShellState,
  sessionErrorStatus,
} from '@/components/layout/session-shell-state';

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
};

const analyticsIcons: Record<AnalyticsSection, typeof Activity> = {
  traffic: Activity,
  activity: History,
  performance: Timer,
  endpoints: Route,
  errors: TriangleAlert,
  'api-keys': KeyRound,
  upstreams: Server,
  quota: Gauge,
};

const SIDEBAR_COLLAPSE_KEY = 'rg.sidebar.collapsed';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const drawerTitleId = useId();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const monitoringActive =
    pathname === '/monitoring' || pathname.startsWith('/monitoring/');
  const [monitoringOpen, setMonitoringOpen] = useState(monitoringActive);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (monitoringActive) setMonitoringOpen(true);
  }, [monitoringActive]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSE_KEY, collapsed ? '1' : '0');
    } catch {
      // ignore
    }
  }, [collapsed]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [mobileOpen]);

  const workspaceNav: NavItem[] = [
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
  ];

  const accountNav: NavItem[] = [
    {
      href: '/settings/profile',
      label: t('nav.profile'),
      icon: Settings,
    },
  ];

  const analyticsItems: Array<{
    section: AnalyticsSection;
    label: string;
  }> = [
    { section: 'traffic', label: t('analyticsNav.traffic') },
    { section: 'activity', label: t('analyticsNav.activity') },
    { section: 'performance', label: t('analyticsNav.performance') },
    { section: 'endpoints', label: t('analyticsNav.endpoints') },
    { section: 'errors', label: t('analyticsNav.errors') },
    { section: 'api-keys', label: t('analyticsNav.apiKeys') },
    { section: 'upstreams', label: t('analyticsNav.upstreams') },
    { section: 'quota', label: t('analyticsNav.quota') },
  ];

  const sessionQuery = useQuery({
    queryKey: ['session'],
    queryFn: fetchSession,
    retry: false,
  });

  const sessionState = resolveSessionShellState({
    isPending: sessionQuery.isPending,
    isFetching: sessionQuery.isFetching,
    hasData: Boolean(sessionQuery.data),
    errorStatus: sessionErrorStatus(sessionQuery.error),
  });

  useEffect(() => {
    if (
      sessionQuery.error instanceof ApiError &&
      sessionQuery.error.status === 401
    ) {
      const next = `${pathname}${typeof window !== 'undefined' ? window.location.search : ''}`;
      const loginUrl =
        next && next !== '/login'
          ? `/login?next=${encodeURIComponent(next)}`
          : '/login';
      router.replace(loginUrl);
    }
  }, [sessionQuery.error, router, pathname]);

  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: async () => {
      await queryClient.clear();
      router.replace('/login');
    },
  });

  if (sessionState === 'loading' || sessionState === 'redirecting') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-muted">
        {sessionState === 'redirecting'
          ? t('common.redirectingToSignIn')
          : t('common.loadingSession')}
      </div>
    );
  }

  if (sessionState === 'error') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4 text-center">
        <div className="max-w-md space-y-2">
          <p className="text-base font-semibold text-foreground">
            {t('common.sessionUnavailableTitle')}
          </p>
          <p className="text-sm text-muted">
            {t('common.sessionUnavailableBody')}
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={() => void sessionQuery.refetch()}
          disabled={sessionQuery.isFetching}
        >
          {sessionQuery.isFetching
            ? t('common.loadingSession')
            : t('common.retry')}
        </Button>
      </div>
    );
  }

  if (!sessionQuery.data) {
    return null;
  }

  function navLinkClass(active: boolean, compact = false) {
    return cn(
      'relative inline-flex items-center rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]',
      compact ? 'justify-center px-2 py-2' : 'gap-2.5 px-2.5 py-1.5',
      active
        ? 'bg-sidebar-active text-sidebar-active-foreground'
        : 'text-sidebar-foreground hover:bg-surface-muted hover:text-foreground',
    );
  }

  function renderNav(items: NavItem[], compact = false) {
    return (
      <div className="flex flex-col gap-0.5">
        {items.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === '/dashboard'
              ? pathname === '/dashboard'
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              title={compact ? item.label : undefined}
              className={navLinkClass(active, compact)}
              onClick={() => setMobileOpen(false)}
            >
              {!compact ? (
                <span
                  className={cn(
                    'absolute inset-y-1 start-0 w-0.5 rounded-full bg-primary transition-opacity',
                    active ? 'opacity-100' : 'opacity-0',
                  )}
                  aria-hidden
                />
              ) : null}
              <Icon className="h-4 w-4 shrink-0" aria-hidden />
              {!compact ? <span className="truncate">{item.label}</span> : null}
            </Link>
          );
        })}
      </div>
    );
  }

  function monitoringNav(compact = false) {
    return (
      <div className="space-y-0.5">
        <button
          type="button"
          className={cn(navLinkClass(monitoringActive, compact), 'w-full')}
          aria-expanded={monitoringOpen}
          title={compact ? t('nav.monitoring') : undefined}
          onClick={() => {
            if (compact) {
              router.push(analyticsSectionHref('traffic'));
              return;
            }
            setMonitoringOpen((open) => !open);
          }}
        >
          {!compact ? (
            <span
              className={cn(
                'absolute inset-y-1 start-0 w-0.5 rounded-full bg-primary transition-opacity',
                monitoringActive ? 'opacity-100' : 'opacity-0',
              )}
              aria-hidden
            />
          ) : null}
          <Activity className="h-4 w-4 shrink-0" aria-hidden />
          {!compact ? (
            <>
              <span className="min-w-0 flex-1 truncate text-start">
                {t('nav.monitoring')}
              </span>
              <ChevronDown
                className={cn(
                  'h-4 w-4 shrink-0 transition-transform duration-[var(--motion-fast)]',
                  monitoringOpen ? 'rotate-180' : 'rotate-0',
                )}
                aria-hidden
              />
            </>
          ) : null}
        </button>
        {!compact && monitoringOpen ? (
          <div className="ms-3 space-y-0.5 border-s border-border ps-2">
            {analyticsItems.map((item) => {
              const href = analyticsSectionHref(item.section);
              const Icon = analyticsIcons[item.section];
              const active =
                pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={item.section}
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    'relative inline-flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]',
                    active
                      ? 'bg-sidebar-active text-sidebar-active-foreground'
                      : 'text-sidebar-foreground hover:bg-surface-muted hover:text-foreground',
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
            <Link
              href="/monitoring/health"
              onClick={() => setMobileOpen(false)}
              className={cn(
                'relative inline-flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]',
                pathname === '/monitoring/health' ||
                  pathname.startsWith('/monitoring/health/')
                  ? 'bg-sidebar-active text-sidebar-active-foreground'
                  : 'text-sidebar-foreground hover:bg-surface-muted hover:text-foreground',
              )}
            >
              <HeartPulse className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate">{t('analyticsNav.health')}</span>
            </Link>
          </div>
        ) : null}
      </div>
    );
  }

  function navContent(compact = false) {
    return (
      <div className="space-y-4">
        <div>
          {!compact ? (
            <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-subtle">
              {t('nav.workspace')}
            </p>
          ) : null}
          <nav aria-label={t('nav.workspace')} className="space-y-0.5">
            {renderNav(workspaceNav, compact)}
            {monitoringNav(compact)}
          </nav>
        </div>
        <div>
          {!compact ? (
            <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-subtle">
              {t('nav.account')}
            </p>
          ) : null}
          <nav aria-label={t('nav.account')}>
            {renderNav(accountNav, compact)}
          </nav>
        </div>
      </div>
    );
  }

  function sidebarFooter(compact = false) {
    return (
      <div className="mt-auto space-y-3 border-t border-border pt-3">
        {!compact ? (
          <>
            <ThemeSwitcher fullWidth className="px-1" />
            <p className="truncate px-2.5 text-xs text-muted ltr-isolate">
              {sessionQuery.data!.user.email}
            </p>
          </>
        ) : (
          <ThemeSwitcher compact className="justify-center" />
        )}
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            'text-muted',
            compact
              ? 'w-full justify-center px-0'
              : 'w-full justify-start gap-2 px-2.5',
          )}
          onClick={() => logoutMutation.mutate()}
          disabled={logoutMutation.isPending}
          title={t('nav.signOut')}
        >
          <LogOut className="h-4 w-4" aria-hidden />
          {!compact
            ? logoutMutation.isPending
              ? t('nav.signingOut')
              : t('nav.signOut')
            : null}
        </Button>
      </div>
    );
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-background">
      <div className="mx-auto flex min-h-screen max-w-[90rem]">
        <aside
          className={cn(
            'hidden shrink-0 flex-col border-e border-border bg-sidebar transition-[width] duration-[var(--motion-base)] md:flex',
            collapsed ? 'w-[4.25rem] px-2 py-4' : 'w-64 px-3 py-5',
          )}
        >
          <div
            className={cn(
              'mb-5 flex items-start gap-2',
              collapsed ? 'justify-center px-0' : 'px-2.5',
            )}
          >
            {!collapsed ? (
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-primary/70 ltr-isolate">
                  {RATEGUARD_SERVICE_NAME}
                </p>
                <p className="mt-0.5 text-base font-semibold tracking-tight text-foreground">
                  {t('brand.name')}
                </p>
              </div>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 shrink-0 px-0"
              aria-label={
                collapsed
                  ? t('theme.expandSidebar')
                  : t('theme.collapseSidebar')
              }
              onClick={() => setCollapsed((value) => !value)}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </Button>
          </div>
          {navContent(collapsed)}
          {sidebarFooter(collapsed)}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border bg-header px-4 py-2.5 backdrop-blur md:px-6">
            <div className="flex min-w-0 items-center gap-2.5 md:hidden">
              <Button
                variant="secondary"
                size="sm"
                className="h-8 w-8 shrink-0 px-0"
                aria-label={mobileOpen ? t('nav.closeMenu') : t('nav.menu')}
                aria-expanded={mobileOpen}
                aria-controls="rg-mobile-drawer"
                onClick={() => setMobileOpen((open) => !open)}
              >
                {mobileOpen ? (
                  <X className="h-4 w-4" />
                ) : (
                  <Menu className="h-4 w-4" />
                )}
              </Button>
              <p className="truncate text-sm font-semibold text-foreground">
                {t('brand.name')}
              </p>
            </div>
            <div className="ms-auto flex min-w-0 items-center gap-2 sm:gap-3">
              <ThemeSwitcher compact className="md:hidden" />
              <LanguageSwitcher compact className="md:hidden" />
              <p className="hidden max-w-[14rem] truncate text-sm text-muted md:block ltr-isolate">
                {sessionQuery.data.user.email}
              </p>
            </div>
          </header>

          <main className="min-w-0 flex-1 px-4 py-5 md:px-6 md:py-6">
            {children}
          </main>
        </div>
      </div>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 md:hidden" id="rg-mobile-drawer">
          <button
            type="button"
            aria-label={t('nav.closeMenu')}
            className="absolute inset-0 bg-black/50 transition-opacity"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby={drawerTitleId}
            className="absolute inset-y-0 start-0 flex w-[min(18.5rem,88vw)] max-w-full flex-col border-e border-border bg-sidebar px-3 py-4 shadow-[var(--shadow-lg)] animate-[rg-drawer-in_var(--motion-base)_ease]"
          >
            <div className="mb-4 flex items-start gap-2 px-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-primary/70 ltr-isolate">
                  {RATEGUARD_SERVICE_NAME}
                </p>
                <p
                  id={drawerTitleId}
                  className="mt-0.5 text-base font-semibold tracking-tight text-foreground"
                >
                  {t('brand.name')}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 shrink-0 px-0"
                aria-label={t('nav.closeMenu')}
                onClick={() => setMobileOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {navContent(false)}
            </div>
            {sidebarFooter(false)}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
