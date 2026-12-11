'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getProject } from '@/features/projects/api';
import {
  activateUpstream,
  createUpstream,
  deactivateUpstream,
  deleteUpstream,
  listUpstreams,
  runUpstreamHealthCheck,
  updateUpstream,
} from '@/features/upstreams/api';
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

export default function ProjectUpstreamsPage() {
  const params = useParams<{ orgId: string; projectId: string }>();
  const { orgId, projectId } = params;
  const queryClient = useQueryClient();
  const { t, formatNumber, formatDate } = useI18n();
  const [healthBusyId, setHealthBusyId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [timeoutMs, setTimeoutMs] = useState('10000');
  const [createAuthMethod, setCreateAuthMethod] = useState<'NONE' | 'BEARER'>(
    'NONE',
  );
  const [createBearerToken, setCreateBearerToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editBaseUrl, setEditBaseUrl] = useState('');
  const [editTimeout, setEditTimeout] = useState('');
  const [editBearerToken, setEditBearerToken] = useState('');
  const [authEditingId, setAuthEditingId] = useState<string | null>(null);

  const projectQuery = useQuery({
    queryKey: ['project', orgId, projectId],
    queryFn: () => getProject(orgId, projectId),
  });

  const upstreamsQuery = useQuery({
    queryKey: ['upstreams', orgId, projectId],
    queryFn: () => listUpstreams(orgId, projectId),
  });

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: ['upstreams', orgId, projectId],
    });
  }

  const createMutation = useMutation({
    mutationFn: () =>
      createUpstream(orgId, projectId, {
        name,
        slug: slug.trim() || undefined,
        baseUrl,
        connectTimeoutMs: Number(timeoutMs) || 10_000,
        bearerToken:
          createAuthMethod === 'BEARER' && createBearerToken.trim()
            ? createBearerToken.trim()
            : undefined,
      }),
    onSuccess: async () => {
      setName('');
      setSlug('');
      setBaseUrl('');
      setCreateAuthMethod('NONE');
      setCreateBearerToken('');
      setError(null);
      await refresh();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('common.createFailed')),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      updateUpstream(orgId, projectId, editingId!, {
        name: editName,
        baseUrl: editBaseUrl,
        connectTimeoutMs: Number(editTimeout) || 10_000,
      }),
    onSuccess: async () => {
      setEditingId(null);
      setError(null);
      await refresh();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('common.updateFailed')),
  });

  const authMutation = useMutation({
    mutationFn: (input: {
      upstreamId: string;
      bearerToken?: string;
      clearBearerAuth?: boolean;
    }) =>
      updateUpstream(orgId, projectId, input.upstreamId, {
        bearerToken: input.bearerToken,
        clearBearerAuth: input.clearBearerAuth,
      }),
    onSuccess: async () => {
      setAuthEditingId(null);
      setEditBearerToken('');
      setError(null);
      await refresh();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('common.updateFailed')),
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

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted">
          <Link
            href={`/organizations/${orgId}/projects/${projectId}`}
            className="hover:underline"
          >
            {t('upstreams.apiKeys')}
          </Link>
          {' · '}
          <Link href={`/organizations/${orgId}`} className="hover:underline">
            {t('upstreams.organization')}
          </Link>
        </p>
        <h1 className="mt-1 text-3xl font-semibold text-foreground">
          {t('upstreams.title')}
        </h1>
        <p className="text-muted">
          {t('upstreams.subtitle', { name: projectQuery.data.name })}
        </p>
      </div>

      {error ? <p className="text-sm text-danger">{error}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('upstreams.createTitle')}</CardTitle>
          <CardDescription>{t('upstreams.createDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4 md:grid-cols-2" onSubmit={onCreate}>
            <div className="space-y-2">
              <Label htmlFor="upstreamName">{t('upstreams.name')}</Label>
              <Input
                id="upstreamName"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="upstreamSlug">{t('upstreams.slugOptional')}</Label>
              <Input
                id="upstreamSlug"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                className="ltr-isolate"
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="baseUrl">{t('upstreams.baseUrl')}</Label>
              <Input
                id="baseUrl"
                required
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.example.com"
                className="ltr-isolate"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="timeout">{t('upstreams.timeout')}</Label>
              <Input
                id="timeout"
                type="number"
                min={1000}
                max={60000}
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(e.target.value)}
                className="ltr-isolate"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="createAuthMethod">{t('upstreams.authMethod')}</Label>
              <select
                id="createAuthMethod"
                className="flex h-10 w-full rounded-md border border-border bg-background px-3 text-sm"
                value={createAuthMethod}
                onChange={(e) =>
                  setCreateAuthMethod(e.target.value as 'NONE' | 'BEARER')
                }
              >
                <option value="NONE">{t('upstreams.authNone')}</option>
                <option value="BEARER">{t('upstreams.authBearer')}</option>
              </select>
            </div>
            {createAuthMethod === 'BEARER' ? (
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="createBearer">{t('upstreams.bearerToken')}</Label>
                <Input
                  id="createBearer"
                  type="password"
                  autoComplete="new-password"
                  value={createBearerToken}
                  onChange={(e) => setCreateBearerToken(e.target.value)}
                  required
                  className="ltr-isolate"
                />
                <p className="text-xs text-muted-foreground">
                  {t('upstreams.bearerTokenHint')}
                </p>
              </div>
            ) : null}
            <div className="flex items-end">
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending
                  ? t('upstreams.creating')
                  : t('upstreams.create')}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {upstreamsQuery.isLoading ? (
        <p className="text-muted">{t('upstreams.loading')}</p>
      ) : null}
      {upstreamsQuery.isError ? (
        <p className="text-danger">{t('upstreams.loadFailed')}</p>
      ) : null}
      {(upstreamsQuery.data?.length ?? 0) === 0 && !upstreamsQuery.isLoading ? (
        <p className="text-sm text-muted">{t('upstreams.empty')}</p>
      ) : null}

      <div className="space-y-3">
        {upstreamsQuery.data?.map((upstream) => (
          <div
            key={upstream.id}
            className="rounded-lg border border-border bg-surface/80 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-medium text-foreground">{upstream.name}</p>
                <p className="mt-1 text-xs text-muted">
                  {upstream.status} · {formatNumber(upstream.connectTimeoutMs)}
                  ms
                </p>
                <p className="mt-1 font-mono text-xs text-muted ltr-isolate">
                  {upstream.baseUrl}
                </p>
                <p className="mt-1 font-mono text-xs text-primary ltr-isolate">
                  {t('upstreams.gatewayHint')}: /v1/gateway/{upstream.slug}/…
                </p>
                <p className="mt-2 text-xs text-muted">
                  {upstream.authConfigured
                    ? t('upstreams.authConfigured', {
                        hint: upstream.authSecretHint ?? '****',
                      })
                    : t('upstreams.authNotConfigured')}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {upstream.healthStatus === 'HEALTHY'
                    ? t('upstreams.healthHealthy')
                    : upstream.healthStatus === 'UNHEALTHY'
                      ? t('upstreams.healthUnhealthy')
                      : t('upstreams.healthUnknown')}
                  {' · '}
                  {upstream.lastHealthCheckAt
                    ? t('upstreams.healthLastChecked', {
                        time: formatDate(upstream.lastHealthCheckAt),
                      })
                    : t('upstreams.healthNeverChecked')}
                  {upstream.lastHealthLatencyMs != null
                    ? ` · ${t('upstreams.healthLatency', {
                        ms: formatNumber(upstream.lastHealthLatencyMs),
                      })}`
                    : ''}
                </p>
                {upstream.lastHealthError ? (
                  <p className="mt-1 text-xs text-danger">
                    {upstream.lastHealthError}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={healthBusyId === upstream.id}
                  onClick={() => {
                    setHealthBusyId(upstream.id);
                    runUpstreamHealthCheck(orgId, projectId, upstream.id)
                      .then(refresh)
                      .catch((err: unknown) =>
                        setError(
                          err instanceof ApiError
                            ? err.message
                            : t('common.failed'),
                        ),
                      )
                      .finally(() => setHealthBusyId(null));
                  }}
                >
                  {healthBusyId === upstream.id
                    ? t('upstreams.checkingHealth')
                    : t('upstreams.runHealthCheck')}
                </Button>
                {upstream.status === 'ACTIVE' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      deactivateUpstream(orgId, projectId, upstream.id)
                        .then(refresh)
                        .catch((err: unknown) =>
                          setError(
                            err instanceof ApiError
                              ? err.message
                              : t('common.failed'),
                          ),
                        )
                    }
                  >
                    {t('upstreams.deactivate')}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      activateUpstream(orgId, projectId, upstream.id)
                        .then(refresh)
                        .catch((err: unknown) =>
                          setError(
                            err instanceof ApiError
                              ? err.message
                              : t('common.failed'),
                          ),
                        )
                    }
                  >
                    {t('upstreams.activate')}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEditingId(upstream.id);
                    setEditName(upstream.name);
                    setEditBaseUrl(upstream.baseUrl);
                    setEditTimeout(String(upstream.connectTimeoutMs));
                  }}
                >
                  {t('upstreams.edit')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setAuthEditingId(upstream.id);
                    setEditBearerToken('');
                  }}
                >
                  {upstream.authConfigured
                    ? t('upstreams.replaceSecret')
                    : t('upstreams.authBearer')}
                </Button>
                {upstream.authConfigured ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      if (!window.confirm(t('upstreams.removeAuth'))) return;
                      authMutation.mutate({
                        upstreamId: upstream.id,
                        clearBearerAuth: true,
                      });
                    }}
                  >
                    {t('upstreams.removeAuth')}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    if (!window.confirm(t('upstreams.confirmDelete'))) return;
                    deleteUpstream(orgId, projectId, upstream.id)
                      .then(refresh)
                      .catch((err: unknown) =>
                        setError(
                          err instanceof ApiError
                            ? err.message
                            : t('common.deleteFailed'),
                        ),
                      );
                  }}
                >
                  {t('upstreams.delete')}
                </Button>
              </div>
            </div>

            {editingId === upstream.id ? (
              <form
                className="mt-4 grid gap-3 border-t border-border pt-4 md:grid-cols-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  updateMutation.mutate();
                }}
              >
                <Input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                />
                <Input
                  value={editBaseUrl}
                  onChange={(e) => setEditBaseUrl(e.target.value)}
                  required
                  className="ltr-isolate md:col-span-2"
                />
                <Input
                  type="number"
                  min={1000}
                  max={60000}
                  value={editTimeout}
                  onChange={(e) => setEditTimeout(e.target.value)}
                  required
                  className="ltr-isolate"
                />
                <div className="flex gap-2 md:col-span-4">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={updateMutation.isPending}
                  >
                    {t('upstreams.save')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setEditingId(null)}
                  >
                    {t('upstreams.cancel')}
                  </Button>
                </div>
              </form>
            ) : null}

            {authEditingId === upstream.id ? (
              <form
                className="mt-4 space-y-3 border-t border-border pt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  authMutation.mutate({
                    upstreamId: upstream.id,
                    bearerToken: editBearerToken.trim(),
                  });
                }}
              >
                <Label htmlFor={`auth-${upstream.id}`}>
                  {t('upstreams.bearerToken')}
                </Label>
                <Input
                  id={`auth-${upstream.id}`}
                  type="password"
                  autoComplete="new-password"
                  value={editBearerToken}
                  onChange={(e) => setEditBearerToken(e.target.value)}
                  required
                  className="ltr-isolate"
                />
                <p className="text-xs text-muted-foreground">
                  {t('upstreams.bearerTokenHint')}
                </p>
                <div className="flex gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={authMutation.isPending}
                  >
                    {t('upstreams.save')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setAuthEditingId(null);
                      setEditBearerToken('');
                    }}
                  >
                    {t('upstreams.cancel')}
                  </Button>
                </div>
              </form>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
