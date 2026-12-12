'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { getOrganization } from '@/features/organizations/api';
import { useI18n } from '@/i18n/provider';

type Crumb = {
  label: string;
  href?: string;
};

function RouteBreadcrumb({
  label,
  items,
}: {
  label: string;
  items: Crumb[];
}) {
  return (
    <nav
      aria-label={label}
      className="flex min-w-0 flex-wrap items-center gap-1"
    >
      {items.map((item, index) => {
        const last = index === items.length - 1;
        return (
          <span
            key={`${item.label}-${index}`}
            className="inline-flex min-w-0 max-w-full items-center gap-1"
          >
            {index > 0 ? (
              <ChevronRight
                className="h-3.5 w-3.5 shrink-0 rtl:rotate-180"
                aria-hidden
              />
            ) : null}
            {item.href && !last ? (
              <Link href={item.href} className="truncate hover:underline">
                {item.label}
              </Link>
            ) : (
              <span
                className={
                  last ? 'truncate text-foreground' : 'truncate'
                }
              >
                {item.label}
              </span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

export function OrgRouteBreadcrumb({
  orgId,
  orgName,
  project,
  section,
}: {
  orgId: string;
  orgName?: string;
  project?: { id: string; name: string };
  section?: string;
}) {
  const { t } = useI18n();
  const orgQuery = useQuery({
    queryKey: ['organization', orgId],
    queryFn: () => getOrganization(orgId),
    enabled: !orgName,
  });
  const orgLabel = orgName ?? orgQuery.data?.name ?? t('project.organization');
  const items: Crumb[] = [
    { label: t('nav.organizations'), href: '/organizations' },
    {
      label: orgLabel,
      href: `/organizations/${orgId}`,
    },
  ];
  if (project) {
    items.push({
      label: project.name,
      href: `/organizations/${orgId}/projects/${project.id}`,
    });
  }
  if (section) {
    items.push({ label: section });
  }
  return (
    <RouteBreadcrumb label={t('common.breadcrumb')} items={items} />
  );
}
