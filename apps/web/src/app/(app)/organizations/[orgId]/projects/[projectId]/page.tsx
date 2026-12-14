'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { OrgRouteBreadcrumb } from '@/components/layout/org-route-breadcrumb';
import { getProject } from '@/features/projects/api';
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
  rotateApiKey,
} from '@/features/api-keys/api';
import {
  expirationForLifetime,
  getKeyLifecycle,
  KEY_LIFETIMES,
  type KeyLifetime,
} from '@/features/api-keys/lifecycle';
import { apiKeyUsageHref } from '@/features/quota/map-key-usage';
import { listUpstreams } from '@/features/upstreams/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { PageHeader } from '@/components/ui/page-header';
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
  const { t, formatDate, formatNumber } = useI18n();

  const [name, setName] = useState('');
  const [rpm, setRpm] = useState('60');
  const [lifetime, setLifetime] = useState<KeyLifetime | null>(null);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rawKeyNotice, setRawKeyNotice] = useState<string | null>(null);
  const [keyAction, setKeyAction] = useState<{
    kind: 'rotate' | 'revoke';
    id: string;
    name: string;
  } | null>(null);
  const keyActionLock = useRef(false);

  const projectQuery = useQuery({
    queryKey: ['project', orgId, projectId],
    queryFn: () => getProject(orgId, projectId),
  });

  const keysQuery = useQuery({
    queryKey: ['api-keys', orgId, projectId],
    queryFn: () => listApiKeys(orgId, projectId),
  });

  const upstreamsQuery = useQuery({
    queryKey: ['upstreams', orgId, projectId],
    queryFn: () => listUpstreams(orgId, projectId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createApiKey(orgId, projectId, {
        name,
        requestsPerMinute: Number(rpm) || 60,
        expiresAt: expirationForLifetime(lifetime),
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
      setKeyAction(null);
      setActionError(null);
      await queryClient.invalidateQueries({
        queryKey: ['api-keys', orgId, projectId],
      });
    },
    onError: (err) =>
      setActionError(
        err instanceof ApiError ? err.message : t('common.failed'),
      ),
    onSettled: () => {
      keyActionLock.current = false;
    },
  });

  const rotateMutation = useMutation({
    mutationFn: (id: string) => rotateApiKey(orgId, projectId, id),
    onSuccess: async (data) => {
      setKeyAction(null);
      setActionError(null);
      setRawKeyNotice(data.rawKey);
      await queryClient.invalidateQueries({
        queryKey: ['api-keys', orgId, projectId],
      });
    },
    onError: (err) =>
      setActionError(
        err instanceof ApiError ? err.message : t('common.failed'),
      ),
    onSettled: () => {
      keyActionLock.current = false;
    },
  });

  const keyActionPending = rotateMutation.isPending || revokeMutation.isPending;

  function confirmKeyAction() {
    if (!keyAction || keyActionPending || keyActionLock.current) return;
    keyActionLock.current = true;
    if (keyAction.kind === 'rotate') {
      rotateMutation.mutate(keyAction.id);
      return;
    }
    revokeMutation.mutate(keyAction.id);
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

  const project = projectQuery.data;
  const keys = (keysQuery.data ?? []).map((key) => ({
    key,
    lifecycle: getKeyLifecycle(key, now),
  }));
  const activeKeys = keys.filter(({ lifecycle }) =>
    lifecycle === 'active' || lifecycle === 'expiring',
  ).length;
  const attentionKeys = keys.filter(({ lifecycle }) =>
    lifecycle === 'expired' || lifecycle === 'expiring',
  );
  const visibleKeys = attentionOnly ? attentionKeys : keys;
  const lifecycleLabels = {
    active: { label: t('project.keyActive'), variant: 'success' },
    expiring: { label: t('project.keyExpiring'), variant: 'warning' },
    expired: { label: t('project.keyExpired'), variant: 'danger' },
    revoked: { label: t('project.keyRevoked'), variant: 'secondary' },
  } as const;
  const activeUpstreams = (upstreamsQuery.data ?? []).filter(
    (upstream) => upstream.status === 'ACTIVE',
  ).length;

  return (
    <div className="rg-page space-y-6">
      <PageHeader
        title={project.name}
        description={t('project.apiKeysSubtitle')}
        helpArticleId="feat-api-keys"
        breadcrumb={
          <OrgRouteBreadcrumb
            orgId={orgId}
            project={{ id: projectId, name: project.name }}
          />
        }
      />
      <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="ltr-isolate">
            {t('dashboard.activeKeys')}:{' '}
            {keysQuery.isLoading
              ? '…'
              : keysQuery.isError
                ? '—'
                : formatNumber(activeKeys)}
          </Badge>
          <Badge variant="outline" className="ltr-isolate">
            {t('dashboard.activeUpstreams')}:{' '}
            {upstreamsQuery.isLoading
              ? '…'
              : upstreamsQuery.isError
                ? '—'
                : formatNumber(activeUpstreams)}
          </Badge>
          <span className="hidden h-4 w-px bg-border sm:inline" aria-hidden />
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

      {rawKeyNotice ? (
        <div className="rounded-lg border border-warning/40 bg-warning-soft p-4 text-sm text-warning">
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
          <form className="grid gap-4 md:grid-cols-2 xl:grid-cols-4" onSubmit={onCreate}>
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
            <div className="space-y-2">
              <Label htmlFor="key-lifetime">{t('project.keyLifetime')}</Label>
              <Select
                id="key-lifetime"
                value={lifetime ?? ''}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setLifetime(KEY_LIFETIMES.find((days) => days === value) ?? null);
                }}
              >
                <option value="">{t('project.keyNoExpiry')}</option>
                {KEY_LIFETIMES.map((days) => (
                  <option value={days} key={days}>
                    {t('project.keyLifetimeDays', { days: formatNumber(days) })}
                  </option>
                ))}
              </Select>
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
      {keysQuery.isSuccess && keys.length === 0 ? (
        <p className="text-sm text-muted">{t('project.noKeys')}</p>
      ) : null}

      {keysQuery.isSuccess && keys.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-pressed={attentionOnly}
            onClick={() => setAttentionOnly((current) => !current)}
          >
            {t('project.keyNeedsAttention', { count: formatNumber(attentionKeys.length) })}
          </Button>
        </div>
      ) : null}
      {attentionOnly && keysQuery.isSuccess && visibleKeys.length === 0 ? (
        <p role="status" className="text-sm text-muted">{t('project.keyNoAttention')}</p>
      ) : null}

      <div className="space-y-3">
        {visibleKeys.map(({ key, lifecycle }) => (
          <div
            key={key.id}
            className="rounded-lg border border-border bg-surface/80 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-foreground">{key.name}</p>
                  <Badge variant={lifecycleLabels[lifecycle].variant}>
                    {lifecycleLabels[lifecycle].label}
                  </Badge>
                </div>
                <p className="font-mono text-xs text-muted ltr-isolate">
                  {key.keyPrefix}…
                </p>
                <p className="mt-1 text-xs text-muted">
                  {formatNumber(key.requestsPerMinute)}{t('project.perMin')}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {key.expiresAt
                    ? t('project.keyExpiryTime', { time: formatDate(key.expiresAt) })
                    : t('project.keyNoExpiry')}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {key.lastUsedAt
                    ? t('project.keyLastUsed', { time: formatDate(key.lastUsedAt) })
                    : t('project.keyNoUsage')}
                </p>
                {lifecycle === 'expired' ? (
                  <p className="mt-1 text-xs text-muted">{t('project.keyReplaceExpired')}</p>
                ) : null}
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
                  disabled={lifecycle === 'revoked' || lifecycle === 'expired' || keyActionPending}
                  onClick={() => {
                    setActionError(null);
                    setKeyAction({
                      kind: 'rotate',
                      id: key.id,
                      name: key.name,
                    });
                  }}
                >
                  {t('project.rotate')}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={key.status === 'REVOKED' || keyActionPending}
                  onClick={() => {
                    setActionError(null);
                    setKeyAction({
                      kind: 'revoke',
                      id: key.id,
                      name: key.name,
                    });
                  }}
                >
                  {t('project.revoke')}
                </Button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <Dialog
        open={keyAction !== null}
        onOpenChange={(open) => {
          if (!open && keyActionPending) return;
          if (!open) {
            setKeyAction(null);
            setActionError(null);
          }
        }}
        title={
          keyAction?.kind === 'rotate'
            ? t('project.confirmRotateTitle')
            : t('project.confirmRevokeTitle')
        }
        description={
          keyAction
            ? t(
                keyAction.kind === 'rotate'
                  ? 'project.confirmRotate'
                  : 'project.confirmRevoke',
                { name: keyAction.name },
              )
            : undefined
        }
        closeLabel={t('common.close')}
        backdropLabel={t('common.closeDialog')}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={keyActionPending}
              onClick={() => {
                if (keyActionPending) return;
                setKeyAction(null);
                setActionError(null);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={keyActionPending || !keyAction}
              onClick={confirmKeyAction}
            >
              {keyActionPending
                ? keyAction?.kind === 'rotate'
                  ? t('project.rotating')
                  : t('project.revoking')
                : t('common.confirm')}
            </Button>
          </>
        }
      >
        {actionError ? (
          <p className="text-sm text-danger">{actionError}</p>
        ) : null}
      </Dialog>
    </div>
  );
}
