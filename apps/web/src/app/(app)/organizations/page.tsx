'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createOrganization,
  listOrganizations,
} from '@/features/organizations/api';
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
    <div className="rg-page">
      <div>
        <h1 className="rg-page-title">{t('organizations.title')}</h1>
        <p className="rg-page-subtitle">{t('organizations.subtitle')}</p>
      </div>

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
          {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}
        </CardContent>
      </Card>

      {orgsQuery.isLoading ? (
        <p className="text-slate-500">{t('organizations.loading')}</p>
      ) : null}
      {orgsQuery.isError ? (
        <p className="text-red-700">{t('organizations.loadFailed')}</p>
      ) : null}

      <div className="space-y-3">
        {orgsQuery.data?.map((org) => (
          <div
            key={org.id}
            className="flex items-center justify-between rounded-lg border border-slate-200 bg-white/80 px-4 py-3"
          >
            <div>
              <p className="font-medium text-slate-900">{org.name}</p>
              <p className="text-sm text-slate-500">
                <span className="ltr-isolate">{org.slug}</span>
                {' · '}
                {t('common.role')} {org.role}
              </p>
            </div>
            <Link href={`/organizations/${org.id}`}>
              <Button variant="secondary" size="sm">
                {t('organizations.manage')}
              </Button>
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}
