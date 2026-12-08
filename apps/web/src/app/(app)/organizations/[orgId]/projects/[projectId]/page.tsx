'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getProject } from '@/features/projects/api';
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
  rotateApiKey,
} from '@/features/api-keys/api';
import { apiKeyUsageHref } from '@/features/quota/map-key-usage';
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

export default function ProjectApiKeysPage() {
  const params = useParams<{ orgId: string; projectId: string }>();
  const { orgId, projectId } = params;
  const queryClient = useQueryClient();
  const { t, formatNumber } = useI18n();

  const [name, setName] = useState('');
  const [rpm, setRpm] = useState('60');
  const [error, setError] = useState<string | null>(null);
  const [rawKeyNotice, setRawKeyNotice] = useState<string | null>(null);

  const projectQuery = useQuery({
    queryKey: ['project', orgId, projectId],
    queryFn: () => getProject(orgId, projectId),
  });

  const keysQuery = useQuery({
    queryKey: ['api-keys', orgId, projectId],
    queryFn: () => listApiKeys(orgId, projectId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createApiKey(orgId, projectId, {
        name,
        requestsPerMinute: Number(rpm) || 60,
      }),
    onSuccess: async (data) => {
      setName('');
      setError(null);
      setRawKeyNotice(data.rawKey);
      await queryClient.invalidateQueries({
        queryKey: ['api-keys', orgId, projectId],
      });
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('common.createFailed')),
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => revokeApiKey(orgId, projectId, id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['api-keys', orgId, projectId],
      });
    },
  });

  const rotateMutation = useMutation({
    mutationFn: (id: string) => rotateApiKey(orgId, projectId, id),
    onSuccess: async (data) => {
      setRawKeyNotice(data.rawKey);
      await queryClient.invalidateQueries({
        queryKey: ['api-keys', orgId, projectId],
      });
    },
  });

  function onCreate(e: FormEvent) {
    e.preventDefault();
    createMutation.mutate();
  }

  if (projectQuery.isLoading) {
    return <p className="text-muted">{t('project.loading')}</p>;
  }

  if (projectQuery.isError || !projectQuery.data) {
    return <p className="text-danger">{t('project.unavailable')}</p>;
  }

  const project = projectQuery.data;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted">
          <Link href={`/organizations/${orgId}`} className="hover:underline">
            {t('project.organization')}
          </Link>
        </p>
        <h1 className="mt-1 text-3xl font-semibold text-foreground">
          {project.name}
        </h1>
        <p className="text-muted">{t('project.apiKeysSubtitle')}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={`/organizations/${orgId}/projects/${projectId}/monitoring`}>
            <Button size="sm" variant="secondary">
              {t('project.manageMonitoring')}
            </Button>
          </Link>
          <Link href={`/organizations/${orgId}/projects/${projectId}/policies`}>
            <Button size="sm" variant="secondary">
              {t('project.managePolicies')}
            </Button>
          </Link>
          <Link href={`/organizations/${orgId}/projects/${projectId}/upstreams`}>
            <Button size="sm" variant="secondary">
              {t('project.manageUpstreams')}
            </Button>
          </Link>
          <Link href={`/organizations/${orgId}/projects/${projectId}/webhooks`}>
            <Button size="sm" variant="secondary">
              {t('project.manageWebhooks')}
            </Button>
          </Link>
        </div>
      </div>

      {rawKeyNotice ? (
        <div className="rounded-lg border border-warning/40 bg-warning-soft p-4 text-sm text-amber-950">
          <p className="font-medium">{t('project.rawKeyNotice')}</p>
          <p className="mt-2 break-all font-mono text-xs ltr-isolate">
            {rawKeyNotice}
          </p>
          <Button
            className="mt-3"
            size="sm"
            variant="secondary"
            onClick={() => setRawKeyNotice(null)}
          >
            {t('common.dismiss')}
          </Button>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('project.createKeyTitle')}</CardTitle>
          <CardDescription>{t('project.createKeyDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4 md:grid-cols-3" onSubmit={onCreate}>
            <div className="space-y-2">
              <Label htmlFor="keyName">{t('project.keyName')}</Label>
              <Input
                id="keyName"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="rpm">{t('project.rpm')}</Label>
              <Input
                id="rpm"
                type="number"
                min={1}
                value={rpm}
                onChange={(e) => setRpm(e.target.value)}
                className="ltr-isolate"
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending
                  ? t('project.creating')
                  : t('project.createKey')}
              </Button>
            </div>
          </form>
          {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
        </CardContent>
      </Card>

      {keysQuery.isLoading ? (
        <p className="text-muted">{t('project.loadingKeys')}</p>
      ) : null}
      {keysQuery.isError ? (
        <p className="text-danger">{t('project.loadKeysFailed')}</p>
      ) : null}
      {(keysQuery.data?.length ?? 0) === 0 && !keysQuery.isLoading ? (
        <p className="text-sm text-muted">{t('project.noKeys')}</p>
      ) : null}

      <div className="space-y-3">
        {keysQuery.data?.map((key) => (
          <div
            key={key.id}
            className="rounded-lg border border-border bg-surface/80 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-medium text-foreground">{key.name}</p>
                <p className="font-mono text-xs text-muted ltr-isolate">
                  {key.keyPrefix}…
                </p>
                <p className="mt-1 text-xs text-muted">
                  {key.status} · {formatNumber(key.requestsPerMinute)}
                  {t('project.perMin')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href={apiKeyUsageHref(key.id, {
                    from: 'management',
                    orgId,
                    projectId,
                    name: key.name,
                  })}
                >
                  <Button size="sm" variant="secondary">
                    {t('keyUsage.viewUsage')}
                  </Button>
                </Link>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={
                    key.status === 'REVOKED' || rotateMutation.isPending
                  }
                  onClick={() => rotateMutation.mutate(key.id)}
                >
                  {t('project.rotate')}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={
                    key.status === 'REVOKED' || revokeMutation.isPending
                  }
                  onClick={() => revokeMutation.mutate(key.id)}
                >
                  {t('project.revoke')}
                </Button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
