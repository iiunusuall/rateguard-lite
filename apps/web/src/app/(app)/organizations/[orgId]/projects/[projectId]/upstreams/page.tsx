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
  const { t, formatNumber } = useI18n();

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [timeoutMs, setTimeoutMs] = useState('10000');
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editBaseUrl, setEditBaseUrl] = useState('');
  const [editTimeout, setEditTimeout] = useState('');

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
      }),
    onSuccess: async () => {
      setName('');
      setSlug('');
      setBaseUrl('');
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

  function onCreate(e: FormEvent) {
    e.preventDefault();
    createMutation.mutate();
  }

  if (projectQuery.isLoading) {
    return <p className="text-slate-500">{t('project.loading')}</p>;
  }
  if (projectQuery.isError || !projectQuery.data) {
    return <p className="text-red-700">{t('project.unavailable')}</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-slate-500">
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
        <h1 className="mt-1 text-3xl font-semibold text-slate-900">
          {t('upstreams.title')}
        </h1>
        <p className="text-slate-600">
          {t('upstreams.subtitle', { name: projectQuery.data.name })}
        </p>
      </div>

      {error ? <p className="text-sm text-red-700">{error}</p> : null}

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
        <p className="text-slate-500">{t('upstreams.loading')}</p>
      ) : null}
      {upstreamsQuery.isError ? (
        <p className="text-red-700">{t('upstreams.loadFailed')}</p>
      ) : null}
      {(upstreamsQuery.data?.length ?? 0) === 0 && !upstreamsQuery.isLoading ? (
        <p className="text-sm text-slate-500">{t('upstreams.empty')}</p>
      ) : null}

      <div className="space-y-3">
        {upstreamsQuery.data?.map((upstream) => (
          <div
            key={upstream.id}
            className="rounded-lg border border-slate-200 bg-white/80 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-medium text-slate-900">{upstream.name}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {upstream.status} · {formatNumber(upstream.connectTimeoutMs)}
                  ms
                </p>
                <p className="mt-1 font-mono text-xs text-slate-600 ltr-isolate">
                  {upstream.baseUrl}
                </p>
                <p className="mt-1 font-mono text-xs text-teal-900 ltr-isolate">
                  {t('upstreams.gatewayHint')}: /v1/gateway/{upstream.slug}/…
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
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
                className="mt-4 grid gap-3 border-t border-slate-200 pt-4 md:grid-cols-4"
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
          </div>
        ))}
      </div>
    </div>
  );
}
