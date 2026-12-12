'use client';

import { FormEvent, Fragment, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { OrgRouteBreadcrumb } from '@/components/layout/org-route-breadcrumb';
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
import { Dialog } from '@/components/ui/dialog';
import { PageHeader } from '@/components/ui/page-header';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { FieldHelp } from '@/components/help/field-help';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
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
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const deleteLock = useRef(false);
  const [removeAuthTarget, setRemoveAuthTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const removeAuthLock = useRef(false);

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
      setRemoveAuthTarget(null);
      setError(null);
      await refresh();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('common.updateFailed')),
    onSettled: () => {
      removeAuthLock.current = false;
    },
  });

  function confirmRemoveAuth() {
    if (!removeAuthTarget || authMutation.isPending || removeAuthLock.current) {
      return;
    }
    removeAuthLock.current = true;
    authMutation.mutate({
      upstreamId: removeAuthTarget.id,
      clearBearerAuth: true,
    });
  }

  async function confirmDeleteUpstream() {
    if (!deleteTargetId || deletePending || deleteLock.current) return;
    deleteLock.current = true;
    setDeletePending(true);
    try {
      await deleteUpstream(orgId, projectId, deleteTargetId);
      setDeleteTargetId(null);
      setError(null);
      await refresh();
    } catch (err: unknown) {
      setError(
        err instanceof ApiError ? err.message : t('common.deleteFailed'),
      );
    } finally {
      deleteLock.current = false;
      setDeletePending(false);
    }
  }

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
    <div className="rg-page space-y-6">
      <PageHeader
        helpArticleId="feat-upstreams"
        title={t('upstreams.title')}
        description={t('upstreams.subtitle', {
          name: projectQuery.data.name,
        })}
        breadcrumb={
          <OrgRouteBreadcrumb
            orgId={orgId}
            project={{ id: projectId, name: projectQuery.data.name }}
            section={t('upstreams.title')}
          />
        }
      />

      {error ? <p className="text-sm text-danger">{error}</p> : null}

      <div className="rounded-xl border border-border bg-surface p-4 md:p-5">
        <h2 className="text-sm font-semibold text-foreground">
          {t('upstreams.createTitle')}
        </h2>
        <p className="mt-1 text-xs text-muted">{t('upstreams.createDescription')}</p>
        <form className="mt-4 grid gap-4 md:grid-cols-2" onSubmit={onCreate}>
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
              className="ltr-isolate font-mono text-sm"
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="baseUrl">{t('upstreams.baseUrl')}</Label>
              <FieldHelp articleHref="/learn/features/upstreams" />
            </div>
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
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="timeout">{t('upstreams.timeout')}</Label>
              <FieldHelp articleHref="/learn/features/upstreams" />
            </div>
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
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="createAuthMethod">{t('upstreams.authMethod')}</Label>
              <FieldHelp articleHref="/learn/configure/upstream-auth" />
            </div>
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
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="createBearer">{t('upstreams.bearerToken')}</Label>
                <FieldHelp articleHref="/learn/configure/upstream-auth" />
              </div>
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
          <div className="flex items-end md:col-span-2">
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending
                ? t('upstreams.creating')
                : t('upstreams.create')}
            </Button>
          </div>
        </form>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        {upstreamsQuery.isLoading ? (
          <p className="p-4 text-sm text-muted">{t('upstreams.loading')}</p>
        ) : null}
        {upstreamsQuery.isError ? (
          <p className="p-4 text-sm text-danger">{t('upstreams.loadFailed')}</p>
        ) : null}
        {(upstreamsQuery.data?.length ?? 0) === 0 && !upstreamsQuery.isLoading ? (
          <p className="p-4 text-sm text-muted">{t('upstreams.empty')}</p>
        ) : null}
        {(upstreamsQuery.data?.length ?? 0) > 0 ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-9 text-xs">{t('upstreams.name')}</TableHead>
                  <TableHead className="h-9 text-xs">Slug</TableHead>
                  <TableHead className="h-9 text-xs">
                    {t('upstreams.baseUrl')}
                  </TableHead>
                  <TableHead className="h-9 text-end text-xs">{' '}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {upstreamsQuery.data?.map((upstream) => {
                  const healthVariant =
                    upstream.healthStatus === 'HEALTHY'
                      ? 'success'
                      : upstream.healthStatus === 'UNHEALTHY'
                        ? 'danger'
                        : 'secondary';
                  const statusVariant =
                    upstream.status === 'ACTIVE' ? 'success' : 'secondary';
                  const expanded =
                    editingId === upstream.id || authEditingId === upstream.id;
                  return (
                    <Fragment key={upstream.id}>
                      <TableRow
                        className={cn(
                          expanded && 'border-b-0 bg-surface-muted/40',
                        )}
                      >
                        <TableCell className="py-2 align-top">
                          <p className="font-medium text-foreground">
                            {upstream.name}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            <Badge variant={statusVariant}>{upstream.status}</Badge>
                            <Badge variant={healthVariant}>
                              {upstream.healthStatus === 'HEALTHY'
                                ? t('upstreams.healthHealthy')
                                : upstream.healthStatus === 'UNHEALTHY'
                                  ? t('upstreams.healthUnhealthy')
                                  : t('upstreams.healthUnknown')}
                            </Badge>
                          </div>
                          <p className="mt-1 text-[11px] text-muted">
                            {formatNumber(upstream.connectTimeoutMs)}ms
                            {' · '}
                            {upstream.authConfigured
                              ? t('upstreams.authConfigured', {
                                  hint: upstream.authSecretHint ?? '****',
                                })
                              : t('upstreams.authNotConfigured')}
                          </p>
                        </TableCell>
                        <TableCell className="py-2 align-top font-mono text-xs ltr-isolate">
                          {upstream.slug}
                          <p className="mt-1 text-[11px] text-primary">
                            /v1/gateway/{upstream.slug}/…
                          </p>
                        </TableCell>
                        <TableCell className="max-w-[14rem] py-2 align-top font-mono text-xs ltr-isolate">
                          <span className="line-clamp-2">{upstream.baseUrl}</span>
                          <p className="mt-1 text-[11px] text-muted">
                            {upstream.lastHealthCheckAt
                              ? t('upstreams.healthLastChecked', {
                                  time: formatDate(upstream.lastHealthCheckAt),
                                })
                              : t('upstreams.healthNeverChecked')}
                          </p>
                          {upstream.lastHealthError ? (
                            <p className="mt-0.5 text-[11px] text-danger">
                              {upstream.lastHealthError}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="py-2 align-top">
                          <div className="flex flex-wrap justify-end gap-1">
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
                                setAuthEditingId(null);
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
                                setEditingId(null);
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
                                disabled={authMutation.isPending || deletePending}
                                onClick={() => {
                                  setError(null);
                                  setRemoveAuthTarget({
                                    id: upstream.id,
                                    name: upstream.name,
                                  });
                                }}
                              >
                                {t('upstreams.removeAuth')}
                              </Button>
                            ) : null}
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={deletePending}
                              onClick={() => {
                                setError(null);
                                setDeleteTargetId(upstream.id);
                              }}
                            >
                              {t('upstreams.delete')}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                      {expanded ? (
                        <TableRow key={`${upstream.id}-detail`} className="bg-surface-muted/30">
                          <TableCell colSpan={4} className="py-4">
                            {editingId === upstream.id ? (
                              <form
                                className="grid gap-3 md:grid-cols-4"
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
                                className="max-w-md space-y-3"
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
                                  onChange={(e) =>
                                    setEditBearerToken(e.target.value)
                                  }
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
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : null}
      </div>

      <Dialog
        open={removeAuthTarget !== null}
        onOpenChange={(open) => {
          if (!open && authMutation.isPending) return;
          if (!open) setRemoveAuthTarget(null);
        }}
        title={t('upstreams.confirmRemoveAuthTitle')}
        description={
          removeAuthTarget
            ? t('upstreams.confirmRemoveAuth', {
                name: removeAuthTarget.name,
              })
            : undefined
        }
        closeLabel={t('common.close')}
        backdropLabel={t('common.closeDialog')}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={authMutation.isPending}
              onClick={() => {
                if (authMutation.isPending) return;
                setRemoveAuthTarget(null);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={authMutation.isPending || !removeAuthTarget}
              onClick={confirmRemoveAuth}
            >
              {authMutation.isPending
                ? t('upstreams.removingAuth')
                : t('common.confirm')}
            </Button>
          </>
        }
      >
        {error && removeAuthTarget ? (
          <p className="text-sm text-danger">{error}</p>
        ) : null}
      </Dialog>

      <Dialog
        open={deleteTargetId !== null}
        onOpenChange={(open) => {
          if (!open && deletePending) return;
          if (!open) setDeleteTargetId(null);
        }}
        title={t('upstreams.confirmDeleteTitle')}
        description={t('upstreams.confirmDelete')}
        closeLabel={t('common.close')}
        backdropLabel={t('common.closeDialog')}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={deletePending}
              onClick={() => {
                if (deletePending) return;
                setDeleteTargetId(null);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={deletePending || !deleteTargetId}
              onClick={() => void confirmDeleteUpstream()}
            >
              {deletePending ? t('upstreams.deleting') : t('common.confirm')}
            </Button>
          </>
        }
      >
        {error && deleteTargetId ? (
          <p className="text-sm text-danger">{error}</p>
        ) : null}
      </Dialog>
    </div>
  );
}
