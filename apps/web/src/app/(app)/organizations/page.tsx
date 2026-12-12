'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createOrganization,
  listOrganizations,
} from '@/features/organizations/api';
import { membershipRoleLabel } from '@/features/organizations/role-label';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';

export default function OrganizationsPage() {
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [error, setError] = useState<string | null>(null);

  const orgsQuery = useQuery({
    queryKey: ['organizations'],
    queryFn: listOrganizations,
  });

  const createMutation = useMutation({
    mutationFn: createOrganization,
    onSuccess: async () => {
      setName('');
      setSlug('');
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['organizations'] });
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : t('common.createFailed'));
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    createMutation.mutate({
      name,
      slug: slug.trim() || undefined,
    });
  }

  return (
    <div className="rg-page space-y-6">
      <PageHeader
        title={t('organizations.title')}
        description={t('organizations.subtitle')}
        helpArticleId="feat-orgs"
      />

      <Card>
        <CardHeader>
          <CardTitle>{t('organizations.createTitle')}</CardTitle>
          <CardDescription>
            {t('organizations.createDescription')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4 md:grid-cols-3" onSubmit={onSubmit}>
            <div className="space-y-2 md:col-span-1">
              <Label htmlFor="name">{t('organizations.name')}</Label>
              <Input
                id="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-2 md:col-span-1">
              <Label htmlFor="slug">{t('organizations.slugOptional')}</Label>
              <Input
                id="slug"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder={t('organizations.slugPlaceholder')}
                className="ltr-isolate"
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending
                  ? t('organizations.creating')
                  : t('organizations.create')}
              </Button>
            </div>
          </form>
          {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('organizations.listTitle')}</CardTitle>
          <CardDescription>{t('organizations.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {orgsQuery.isLoading ? (
            <p className="text-muted">{t('organizations.loading')}</p>
          ) : null}
          {orgsQuery.isError ? (
            <p className="text-danger">{t('organizations.loadFailed')}</p>
          ) : null}
          {orgsQuery.data?.map((org) => (
            <div
              key={org.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface/80 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="font-medium text-foreground">{org.name}</p>
                <p className="text-sm text-muted">
                  <span className="ltr-isolate">{org.slug}</span>
                  {' · '}
                  {t('common.role')} {membershipRoleLabel(org.role, t)}
                </p>
              </div>
              <Link href={`/organizations/${org.id}`}>
                <Button variant="secondary" size="sm">
                  {t('organizations.manage')}
                </Button>
              </Link>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}