'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WebhookEventCategory } from '@rateguard/shared';
import { OrgRouteBreadcrumb } from '@/components/layout/org-route-breadcrumb';
import { getProject } from '@/features/projects/api';
import {
  deleteProjectWebhook,
  getProjectWebhook,
  listWebhookDeliveries,
  rotateWebhookSecret,
  testProjectWebhook,
  upsertProjectWebhook,
} from '@/features/webhooks/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { PageHeader } from '@/components/ui/page-header';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { FieldHelp } from '@/components/help/field-help';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError, apiErrorDetail } from '@/lib/api';
import { useI18n } from '@/i18n/provider';

const DELIVERY_EVENTS = {
  RATE_LIMITED: 'webhooks.eventRateLimited',
  UPSTREAM_ERROR: 'webhooks.eventUpstream',
  GATEWAY_ERROR: 'webhooks.eventGateway',
  WEBHOOK_TEST: 'webhooks.eventTest',
} as const;

const ALL_EVENTS: WebhookEventCategory[] = [
  'RATE_LIMITED',
  'UPSTREAM_ERROR',
  'GATEWAY_ERROR',
];

export default function ProjectWebhooksPage() {
  const params = useParams<{ orgId: string; projectId: string }>();
  const { orgId, projectId } = params;
  const queryClient = useQueryClient();
  const { t, formatDate, formatNumber } = useI18n();
  const [deliveryFilter, setDeliveryFilter] = useState('ALL');

  const [url, setUrl] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [events, setEvents] = useState<WebhookEventCategory[]>([...ALL_EVENTS]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [secretNotice, setSecretNotice] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);
  const deleteLock = useRef(false);
  const rotateLock = useRef(false);

  const projectQuery = useQuery({
    queryKey: ['project', orgId, projectId],
    queryFn: () => getProject(orgId, projectId),
  });

  const webhookQuery = useQuery({
    queryKey: ['webhook', orgId, projectId],
    queryFn: () => getProjectWebhook(orgId, projectId),
  });

  const deliveriesQuery = useQuery({
    queryKey: ['webhook-deliveries', orgId, projectId],
    queryFn: () => listWebhookDeliveries(orgId, projectId),
    enabled: Boolean(webhookQuery.data),
  });

  useEffect(() => {
    const data = webhookQuery.data;
    if (!data) return;
    setUrl(data.url);
    setEnabled(data.enabled);
    setEvents(data.eventCategories);
  }, [webhookQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      upsertProjectWebhook(orgId, projectId, {
        url,
        enabled,
        eventCategories: events,
      }),
    onSuccess: async (data) => {
      setError(null);
      setMessage(t('webhooks.saved'));
      if ('signingSecret' in data && data.signingSecret) {
        setSecretNotice(data.signingSecret);
        setMessage(t('webhooks.secretCreated'));
      }
      await queryClient.invalidateQueries({
        queryKey: ['webhook', orgId, projectId],
      });
    },
    onError: (err) => {
      setMessage(null);
      if (err instanceof ApiError && err.status === 503) {
        const text = apiErrorDetail(err).toLowerCase();
        setError(
          text.includes('encryption')
            ? t('webhooks.encryptionMissing')
            : t('webhooks.schemaMissing'),
        );
        return;
      }
      setError(err instanceof ApiError ? err.message : t('webhooks.actionFailed'));
    },
  });

  const testMutation = useMutation({
    mutationFn: () => testProjectWebhook(orgId, projectId),
    onMutate: () => {
      setError(null);
      setMessage(null);
      setDeliveryFilter('ALL');
    },
    onSuccess: (data) => {
      setMessage(
        t('webhooks.testSuccess', {
          status: String(data.statusCode ?? ''),
        }),
      );
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('webhooks.testFailed')),
    // Receiver failures are also recorded by the server before it returns an error.
    onSettled: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['webhook-deliveries', orgId, projectId],
      });
    },
  });

  const rotateMutation = useMutation({
    mutationFn: () => rotateWebhookSecret(orgId, projectId),
    onSuccess: async (data) => {
      setConfirmRotateOpen(false);
      setSecretNotice(data.signingSecret);
      setMessage(t('webhooks.secretRotated'));
      setError(null);
      await queryClient.invalidateQueries({
        queryKey: ['webhook', orgId, projectId],
      });
    },
    onError: (err) =>
      setError(
        err instanceof ApiError ? err.message : t('webhooks.actionFailed'),
      ),
    onSettled: () => {
      rotateLock.current = false;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteProjectWebhook(orgId, projectId),
    onSuccess: async () => {
      setConfirmDeleteOpen(false);
      setUrl('');
      setEnabled(true);
      setEvents([...ALL_EVENTS]);
      setMessage(t('webhooks.deleted'));
      setError(null);
      await queryClient.invalidateQueries({
        queryKey: ['webhook', orgId, projectId],
      });
    },
    onError: (err) =>
      setError(
        err instanceof ApiError ? err.message : t('webhooks.actionFailed'),
      ),
    onSettled: () => {
      deleteLock.current = false;
    },
  });

  function confirmRotateSecret() {
    if (rotateMutation.isPending || deleteMutation.isPending || rotateLock.current) {
      return;
    }
    rotateLock.current = true;
    rotateMutation.mutate();
  }

  function confirmDeleteWebhook() {
    if (deleteMutation.isPending || rotateMutation.isPending || deleteLock.current) {
      return;
    }
    deleteLock.current = true;
    deleteMutation.mutate();
  }

  function toggleEvent(category: WebhookEventCategory) {
    setEvents((current) =>
      current.includes(category)
        ? current.filter((item) => item !== category)
        : [...current, category],
    );
  }

  function onSave(e: FormEvent) {
    e.preventDefault();
    if (events.length === 0) {
      setError(t('webhooks.actionFailed'));
      return;
    }
    saveMutation.mutate();
  }

  const deliveryRows = (deliveriesQuery.data ?? []).filter(
    (attempt) => deliveryFilter === 'ALL' || attempt.status === deliveryFilter,
  );

  const schemaMissing =
    webhookQuery.error instanceof ApiError && webhookQuery.error.status === 503;

  if (projectQuery.isLoading) {
    return <p className="text-muted">{t('project.loading')}</p>;
  }
  if (projectQuery.isError || !projectQuery.data) {
    return <p className="text-danger">{t('project.unavailable')}</p>;
  }

  return (
    <div className="rg-page">
      <PageHeader
        title={t('webhooks.title')}
        description={t('webhooks.subtitle', { name: projectQuery.data.name })}
        helpArticleId="feat-webhooks"
        breadcrumb={
          <OrgRouteBreadcrumb
            orgId={orgId}
            project={{ id: projectId, name: projectQuery.data.name }}
            section={t('webhooks.title')}
          />
        }
      />

      {message ? (
        <p role="status" className="rounded-lg border border-success/40 bg-success-soft px-3 py-2 text-sm text-success">
          {message}
        </p>
      ) : null}
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

      {secretNotice ? (
        <div className="rounded-lg border border-warning/40 bg-warning-soft p-4 text-sm text-warning">
          <p className="font-medium">{t('webhooks.secretCreated')}</p>
          <p className="mt-2 break-all font-mono text-xs ltr-isolate">
            {secretNotice}
          </p>
          <Button
            className="mt-3"
            size="sm"
            variant="secondary"
            onClick={() => setSecretNotice(null)}
          >
            {t('common.dismiss')}
          </Button>
        </div>
      ) : null}

      {schemaMissing ? (
        <Card>
          <CardContent className="py-6 text-sm text-warning">
            {t('webhooks.schemaMissing')}
          </CardContent>
        </Card>
      ) : null}

      {!schemaMissing ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-surface p-4">
              <p className="text-xs text-muted">{t('webhooks.description')}</p>

              {webhookQuery.isLoading ? (
                <p className="mt-3 text-sm text-muted">{t('webhooks.loading')}</p>
              ) : null}
              {webhookQuery.isError && !schemaMissing ? (
                <p className="mt-3 text-sm text-danger">
                  {t('webhooks.loadFailed')}
                </p>
              ) : null}

              <form className="mt-4 grid gap-4" onSubmit={onSave}>
                <div className="space-y-2">
                  <Label htmlFor="webhookUrl">{t('webhooks.url')}</Label>
                  <Input
                    id="webhookUrl"
                    type="url"
                    required
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://example.com/hooks/rateguard"
                    className="ltr-isolate"
                  />
                </div>

                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                  />
                  {t('webhooks.enabled')}
                </label>

                <fieldset className="space-y-2">
                  <legend className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                    {t('webhooks.events')}
                    <FieldHelp articleHref="/learn/features/webhooks" />
                  </legend>
                  {(
                    [
                      ['RATE_LIMITED', 'webhooks.eventRateLimited'],
                      ['UPSTREAM_ERROR', 'webhooks.eventUpstream'],
                      ['GATEWAY_ERROR', 'webhooks.eventGateway'],
                    ] as const
                  ).map(([value, labelKey]) => (
                    <label
                      key={value}
                      className="flex items-center gap-2 text-sm text-foreground"
                    >
                      <input
                        type="checkbox"
                        checked={events.includes(value)}
                        onChange={() => toggleEvent(value)}
                      />
                      {t(labelKey)}
                    </label>
                  ))}
                </fieldset>

                {webhookQuery.data ? (
                  <p className="text-xs text-muted">
                    {t('webhooks.hint')}:{' '}
                    <span className="font-mono ltr-isolate">
                      …{webhookQuery.data.signingSecretHint}
                    </span>
                    <span className="ms-2">
                      <FieldHelp articleHref="/learn/features/webhooks" />
                    </span>
                  </p>
                ) : (
                  <p className="text-xs text-muted">{t('webhooks.empty')}</p>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={saveMutation.isPending}>
                    {saveMutation.isPending
                      ? t('webhooks.saving')
                      : t('webhooks.save')}
                  </Button>
                  {webhookQuery.data ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={
                        testMutation.isPending ||
                        saveMutation.isPending ||
                        !webhookQuery.data.enabled ||
                        url !== webhookQuery.data.url ||
                        enabled !== webhookQuery.data.enabled
                      }
                      onClick={() => testMutation.mutate()}
                    >
                      {testMutation.isPending
                        ? t('webhooks.testing')
                        : t('webhooks.test')}
                    </Button>
                  ) : null}
                </div>
                {webhookQuery.data &&
                (url !== webhookQuery.data.url || enabled !== webhookQuery.data.enabled) ? (
                  <p className="text-xs text-muted">{t('webhooks.saveBeforeTest')}</p>
                ) : null}
              </form>
            </div>

            {webhookQuery.data ? (
              <div className="rounded-xl border border-danger/30 bg-danger-soft/20 p-4">
                <p className="text-sm font-medium text-foreground">
                  {t('webhooks.rotateSecret')}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {t('webhooks.confirmRotate')}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={
                      rotateMutation.isPending || deleteMutation.isPending
                    }
                    onClick={() => {
                      setError(null);
                      setConfirmRotateOpen(true);
                    }}
                  >
                    {t('webhooks.rotateSecret')}
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={
                      deleteMutation.isPending || rotateMutation.isPending
                    }
                    onClick={() => {
                      setError(null);
                      setConfirmDeleteOpen(true);
                    }}
                  >
                    {t('webhooks.delete')}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold text-foreground">
                {t('webhooks.historyTitle')}
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                {t('webhooks.historyBody')}
              </p>
            </div>
            <div className="p-4">
              {webhookQuery.data ? (
                <div className="mb-4 flex flex-wrap items-end gap-3">
                  <div className="grid gap-1">
                    <Label htmlFor="deliveryStatus">{t('webhooks.colStatus')}</Label>
                    <select
                      id="deliveryStatus"
                      className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-foreground"
                      value={deliveryFilter}
                      onChange={(event) => setDeliveryFilter(event.target.value)}
                    >
                      <option value="ALL">{t('webhooks.statusAll')}</option>
                      <option value="FAILED">{t('webhooks.statusFailed')}</option>
                      <option value="DELIVERED">{t('webhooks.statusDelivered')}</option>
                      <option value="PENDING">{t('webhooks.statusPending')}</option>
                    </select>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={deliveriesQuery.isFetching || testMutation.isPending}
                    onClick={() => void deliveriesQuery.refetch()}
                  >
                    {t('webhooks.refreshHistory')}
                  </Button>
                </div>
              ) : null}
              {deliveriesQuery.isError ? (
                <p role="alert" className="mb-3 text-sm text-danger">
                  {t('webhooks.historyFailed')}
                </p>
              ) : null}
              {deliveriesQuery.isLoading ? (
                <p className="text-sm text-muted">{t('webhooks.historyLoading')}</p>
              ) : null}
              {deliveriesQuery.isSuccess &&
              deliveriesQuery.data.length === 0 ? (
                <p className="text-sm text-muted">{t('webhooks.historyEmpty')}</p>
              ) : null}
              {deliveriesQuery.data && deliveriesQuery.data.length > 0 && deliveryRows.length === 0 ? (
                <p role="status" className="text-sm text-muted">{t('webhooks.historyNoMatch')}</p>
              ) : null}
              {webhookQuery.data && deliveryRows.length > 0 ? (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="h-9 text-xs">
                          {t('webhooks.colWhen')}
                        </TableHead>
                        <TableHead className="h-9 text-xs">
                          {t('webhooks.colEvent')}
                        </TableHead>
                        <TableHead className="h-9 text-xs">
                          {t('webhooks.colStatus')}
                        </TableHead>
                        <TableHead className="h-9 text-xs">
                          {t('webhooks.colHttp')}
                        </TableHead>
                        <TableHead className="h-9 text-xs">
                          {t('webhooks.colDuration')}
                        </TableHead>
                        <TableHead className="h-9 text-xs">
                          {t('webhooks.colAttempt')}
                        </TableHead>
                        <TableHead className="h-9 text-xs">
                          {t('webhooks.colRetry')}
                        </TableHead>
                        <TableHead className="h-9 text-xs">
                          {t('webhooks.colReason')}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {deliveryRows.map((attempt) => (
                        <TableRow key={attempt.id} className="text-xs">
                          <TableCell className="whitespace-nowrap py-2">
                            {formatDate(attempt.createdAt)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap py-2">
                            {Object.hasOwn(DELIVERY_EVENTS, attempt.category)
                              ? t(DELIVERY_EVENTS[attempt.category as keyof typeof DELIVERY_EVENTS])
                              : attempt.category}
                          </TableCell>
                          <TableCell className="whitespace-nowrap py-2">
                            <Badge variant={attempt.status === 'DELIVERED' ? 'success' : attempt.status === 'FAILED' ? 'danger' : 'warning'}>
                              {attempt.status === 'DELIVERED'
                                ? t('webhooks.statusDelivered')
                                : attempt.status === 'FAILED'
                                  ? t('webhooks.statusFailed')
                                  : t('webhooks.statusPending')}
                            </Badge>
                          </TableCell>
                          <TableCell className="py-2 ltr-isolate">
                            {attempt.httpStatus ?? '—'}
                          </TableCell>
                          <TableCell className="py-2 ltr-isolate">
                            {attempt.durationMs === null
                              ? '—'
                              : t('webhooks.durationMs', { duration: formatNumber(attempt.durationMs) })}
                          </TableCell>
                          <TableCell className="py-2 ltr-isolate">
                            {formatNumber(attempt.attemptNumber)}
                          </TableCell>
                          <TableCell className="py-2">
                            {attempt.category === 'WEBHOOK_TEST' ? t('webhooks.retryNone') : attempt.retryOutcome === 'SCHEDULED'
                              ? t('webhooks.retryScheduled')
                              : attempt.retryOutcome === 'EXHAUSTED'
                                ? t('webhooks.retryExhausted')
                                : attempt.retryOutcome === 'NOT_RETRYABLE'
                                  ? t('webhooks.retryNotRetryable')
                                  : t('webhooks.retryNone')}
                          </TableCell>
                          <TableCell className="py-2 ltr-isolate">
                            {attempt.failureReason ?? '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <Dialog
        open={confirmRotateOpen}
        onOpenChange={(open) => {
          if (!open && rotateMutation.isPending) return;
          if (!open) setConfirmRotateOpen(false);
        }}
        title={t('webhooks.confirmRotateTitle')}
        description={t('webhooks.confirmRotate')}
        closeLabel={t('common.close')}
        backdropLabel={t('common.closeDialog')}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={rotateMutation.isPending}
              onClick={() => {
                if (rotateMutation.isPending) return;
                setConfirmRotateOpen(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={rotateMutation.isPending}
              onClick={confirmRotateSecret}
            >
              {rotateMutation.isPending
                ? t('webhooks.rotating')
                : t('common.confirm')}
            </Button>
          </>
        }
      >
        {error && confirmRotateOpen ? (
          <p role="alert" className="text-sm text-danger">{error}</p>
        ) : null}
      </Dialog>

      <Dialog
        open={confirmDeleteOpen}
        onOpenChange={(open) => {
          if (!open && deleteMutation.isPending) return;
          if (!open) setConfirmDeleteOpen(false);
        }}
        title={t('webhooks.confirmDeleteTitle')}
        description={t('webhooks.confirmDelete')}
        closeLabel={t('common.close')}
        backdropLabel={t('common.closeDialog')}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleteMutation.isPending) return;
                setConfirmDeleteOpen(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={confirmDeleteWebhook}
            >
              {deleteMutation.isPending
                ? t('webhooks.deleting')
                : t('common.confirm')}
            </Button>
          </>
        }
      >
        {error && confirmDeleteOpen ? (
          <p role="alert" className="text-sm text-danger">{error}</p>
        ) : null}
      </Dialog>
    </div>
  );
}
