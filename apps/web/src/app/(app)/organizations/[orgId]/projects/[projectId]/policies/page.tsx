'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getProject } from '@/features/projects/api';
import {
  activatePolicy,
  createPolicy,
  deactivatePolicy,
  deletePolicy,
  listPolicies,
  setDefaultPolicy,
  updatePolicy,
} from '@/features/policies/api';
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

export default function ProjectPoliciesPage() {
  const params = useParams<{ orgId: string; projectId: string }>();
  const { orgId, projectId } = params;
  const queryClient = useQueryClient();
  const { t, formatNumber } = useI18n();

  const [name, setName] = useState('');
  const [shortLimit, setShortLimit] = useState('60');
  const [shortWindow, setShortWindow] = useState('60');
  const [longLimit, setLongLimit] = useState('10000');
  const [longWindow, setLongWindow] = useState('86400');
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editShortLimit, setEditShortLimit] = useState('');
  const [editLongLimit, setEditLongLimit] = useState('');

  const projectQuery = useQuery({
    queryKey: ['project', orgId, projectId],
    queryFn: () => getProject(orgId, projectId),
  });

  const policiesQuery = useQuery({
    queryKey: ['policies', orgId, projectId],
    queryFn: () => listPolicies(orgId, projectId),
  });

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: ['policies', orgId, projectId],
    });
  }

  const createMutation = useMutation({
    mutationFn: () =>
      createPolicy(orgId, projectId, {
        name,
        shortLimit: Number(shortLimit),
        shortWindowSeconds: Number(shortWindow),
        longLimit: Number(longLimit),
        longWindowSeconds: Number(longWindow),
      }),
    onSuccess: async () => {
      setName('');
      setError(null);
      await refresh();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('common.createFailed')),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      updatePolicy(orgId, projectId, editingId!, {
        name: editName,
        shortLimit: Number(editShortLimit),
        longLimit: Number(editLongLimit),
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
            {t('policies.apiKeys')}
          </Link>
          {' · '}
          <Link href={`/organizations/${orgId}`} className="hover:underline">
            {t('policies.organization')}
          </Link>
        </p>
        <h1 className="mt-1 text-3xl font-semibold text-slate-900">
          {t('policies.title')}
        </h1>
        <p className="text-slate-600">
          {t('policies.subtitle', { name: projectQuery.data.name })}
        </p>
      </div>

      {error ? <p className="text-sm text-red-700">{error}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('policies.createTitle')}</CardTitle>
          <CardDescription>{t('policies.createDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4 md:grid-cols-2" onSubmit={onCreate}>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="policyName">{t('policies.name')}</Label>
              <Input
                id="policyName"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="shortLimit">{t('policies.shortLimit')}</Label>
              <Input
                id="shortLimit"
                type="number"
                min={1}
                required
                value={shortLimit}
                onChange={(e) => setShortLimit(e.target.value)}
                className="ltr-isolate"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="shortWindow">{t('policies.shortWindow')}</Label>
              <Input
                id="shortWindow"
                type="number"
                min={1}
                required
                value={shortWindow}
                onChange={(e) => setShortWindow(e.target.value)}
                className="ltr-isolate"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="longLimit">{t('policies.longLimit')}</Label>
              <Input
                id="longLimit"
                type="number"
                min={1}
                required
                value={longLimit}
                onChange={(e) => setLongLimit(e.target.value)}
                className="ltr-isolate"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="longWindow">{t('policies.longWindow')}</Label>
              <Input
                id="longWindow"
                type="number"
                min={1}
                required
                value={longWindow}
                onChange={(e) => setLongWindow(e.target.value)}
                className="ltr-isolate"
              />
            </div>
            <div className="md:col-span-2">
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending
                  ? t('policies.creating')
                  : t('policies.create')}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {policiesQuery.isLoading ? (
        <p className="text-slate-500">{t('policies.loading')}</p>
      ) : null}
      {policiesQuery.isError ? (
        <p className="text-red-700">{t('policies.loadFailed')}</p>
      ) : null}
      {(policiesQuery.data?.length ?? 0) === 0 && !policiesQuery.isLoading ? (
        <p className="text-sm text-slate-500">{t('policies.empty')}</p>
      ) : null}

      <div className="space-y-3">
        {policiesQuery.data?.map((policy) => (
          <div
            key={policy.id}
            className="rounded-lg border border-slate-200 bg-white/80 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-medium text-slate-900">
                  {policy.name}
                  {policy.isDefault ? (
                    <span className="ms-2 text-xs font-normal text-teal-800">
                      {t('policies.defaultBadge')}
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 text-xs text-slate-500 ltr-isolate">
                  {policy.status} · {formatNumber(policy.shortLimit)}/
                  {formatNumber(policy.shortWindowSeconds)}s
                  {' · '}
                  {formatNumber(policy.longLimit)}/
                  {formatNumber(policy.longWindowSeconds)}s
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {policy.status === 'ACTIVE' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={policy.isDefault}
                    onClick={() =>
                      deactivatePolicy(orgId, projectId, policy.id)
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
                    {t('policies.deactivate')}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      activatePolicy(orgId, projectId, policy.id)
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
                    {t('policies.activate')}
                  </Button>
                )}
                {!policy.isDefault ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={policy.status !== 'ACTIVE'}
                    onClick={() =>
                      setDefaultPolicy(orgId, projectId, policy.id)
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
                    {t('policies.setDefault')}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEditingId(policy.id);
                    setEditName(policy.name);
                    setEditShortLimit(String(policy.shortLimit));
                    setEditLongLimit(String(policy.longLimit));
                  }}
                >
                  {t('policies.edit')}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={policy.isDefault}
                  onClick={() =>
                    deletePolicy(orgId, projectId, policy.id)
                      .then(refresh)
                      .catch((err: unknown) =>
                        setError(
                          err instanceof ApiError
                            ? err.message
                            : t('common.deleteFailed'),
                        ),
                      )
                  }
                >
                  {t('policies.delete')}
                </Button>
              </div>
            </div>

            {editingId === policy.id ? (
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
                  type="number"
                  min={1}
                  value={editShortLimit}
                  onChange={(e) => setEditShortLimit(e.target.value)}
                  required
                  className="ltr-isolate"
                />
                <Input
                  type="number"
                  min={1}
                  value={editLongLimit}
                  onChange={(e) => setEditLongLimit(e.target.value)}
                  required
                  className="ltr-isolate"
                />
                <div className="flex gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={updateMutation.isPending}
                  >
                    {t('policies.save')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setEditingId(null)}
                  >
                    {t('policies.cancel')}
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
