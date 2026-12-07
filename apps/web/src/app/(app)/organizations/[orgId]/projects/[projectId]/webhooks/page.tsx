'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WebhookEventCategory } from '@rateguard/shared';
import { getProject } from '@/features/projects/api';
import {
  deleteProjectWebhook,
  getProjectWebhook,
  rotateWebhookSecret,
  testProjectWebhook,
  upsertProjectWebhook,
} from '@/features/webhooks/api';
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

const ALL_EVENTS: WebhookEventCategory[] = [
  'RATE_LIMITED',
  'UPSTREAM_ERROR',
  'GATEWAY_ERROR',
];

export default function ProjectWebhooksPage() {
  const params = useParams<{ orgId: string; projectId: string }>();
  const { orgId, projectId } = params;
  const queryClient = useQueryClient();
  const { t } = useI18n();

  const [url, setUrl] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [events, setEvents] = useState<WebhookEventCategory[]>([...ALL_EVENTS]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [secretNotice, setSecretNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const projectQuery = useQuery({
    queryKey: ['project', orgId, projectId],
    queryFn: () => getProject(orgId, projectId),
  });

  const webhookQuery = useQuery({
    queryKey: ['webhook', orgId, projectId],
    queryFn: () => getProjectWebhook(orgId, projectId),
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
        const text = err.message.toLowerCase();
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
    onSuccess: (data) => {
      setError(null);
      setMessage(
        t('webhooks.testSuccess', {
          status: String(data.statusCode ?? ''),
        }),
      );
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('webhooks.testFailed')),
  });

  const rotateMutation = useMutation({
    mutationFn: () => rotateWebhookSecret(orgId, projectId),
    onSuccess: async (data) => {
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
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteProjectWebhook(orgId, projectId),
    onSuccess: async () => {
      setConfirmDelete(false);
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
  });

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

  const schemaMissing =
    webhookQuery.error instanceof ApiError && webhookQuery.error.status === 503;

  if (projectQuery.isLoading) {
    return <p className="text-slate-500">{t('project.loading')}</p>;
  }
  if (projectQuery.isError || !projectQuery.data) {
    return <p className="text-red-700">{t('project.unavailable')}</p>;
  }

  return (
    <div className="rg-page">
      <div>
        <p className="text-sm text-slate-500">
          <Link href={`/organizations/${orgId}`} className="hover:underline">
            {t('webhooks.organization')}
          </Link>
          {' · '}
          <Link
            href={`/organizations/${orgId}/projects/${projectId}`}
            className="hover:underline"
          >
            {t('webhooks.apiKeys')}
          </Link>
        </p>
        <h1 className="rg-page-title mt-1">{t('webhooks.title')}</h1>
        <p className="rg-page-subtitle">
          {t('webhooks.subtitle', { name: projectQuery.data.name })}
        </p>
      </div>

      {message ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {message}
        </p>
      ) : null}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}

      {secretNotice ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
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
          <CardContent className="py-6 text-sm text-amber-800">
            {t('webhooks.schemaMissing')}
          </CardContent>
        </Card>
      ) : null}

      {!schemaMissing ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('webhooks.title')}</CardTitle>
            <CardDescription>{t('webhooks.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            {webhookQuery.isLoading ? (
              <p className="text-slate-500">{t('webhooks.loading')}</p>
            ) : null}
            {webhookQuery.isError && !schemaMissing ? (
              <p className="text-red-700">{t('webhooks.loadFailed')}</p>
            ) : null}

            <form className="mt-2 grid gap-4" onSubmit={onSave}>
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

              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                {t('webhooks.enabled')}
              </label>

              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-slate-800">
                  {t('webhooks.events')}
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
                    className="flex items-center gap-2 text-sm text-slate-700"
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
                <p className="text-xs text-slate-500">
                  {t('webhooks.hint')}:{' '}
                  <span className="font-mono ltr-isolate">
                    …{webhookQuery.data.signingSecretHint}
                  </span>
                </p>
              ) : (
                <p className="text-xs text-slate-500">{t('webhooks.empty')}</p>
              )}

              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={saveMutation.isPending}>
                  {saveMutation.isPending
                    ? t('webhooks.saving')
                    : t('webhooks.save')}
                </Button>
                {webhookQuery.data ? (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={testMutation.isPending || !enabled}
                      onClick={() => testMutation.mutate()}
                    >
                      {testMutation.isPending
                        ? t('webhooks.testing')
                        : t('webhooks.test')}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={rotateMutation.isPending}
                      onClick={() => rotateMutation.mutate()}
                    >
                      {rotateMutation.isPending
                        ? t('webhooks.rotating')
                        : t('webhooks.rotateSecret')}
                    </Button>
                    {confirmDelete ? (
                      <>
                        <span className="text-xs text-slate-600">
                          {t('webhooks.confirmDelete')}
                        </span>
                        <Button
                          type="button"
                          variant="danger"
                          disabled={deleteMutation.isPending}
                          onClick={() => deleteMutation.mutate()}
                        >
                          {deleteMutation.isPending
                            ? t('webhooks.deleting')
                            : t('webhooks.delete')}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => setConfirmDelete(false)}
                        >
                          {t('common.cancel')}
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setConfirmDelete(true)}
                      >
                        {t('webhooks.delete')}
                      </Button>
                    )}
                  </>
                ) : null}
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
