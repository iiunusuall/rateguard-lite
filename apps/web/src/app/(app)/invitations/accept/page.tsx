'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  acceptInvitation,
  previewInvitation,
} from '@/features/organizations/api';
import { fetchSession } from '@/features/auth/api';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';

function AcceptInvitationInner() {
  const search = useSearchParams();
  const token = search.get('token')?.trim() ?? '';
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t, formatDate } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [joinedOrgId, setJoinedOrgId] = useState<string | null>(null);
  const [joinedName, setJoinedName] = useState<string | null>(null);

  const sessionQuery = useQuery({
    queryKey: ['session'],
    queryFn: fetchSession,
    retry: false,
  });

  const previewQuery = useQuery({
    queryKey: ['invitation-preview', token],
    queryFn: () => previewInvitation(token),
    enabled: Boolean(token) && Boolean(sessionQuery.data),
    retry: false,
  });

  useEffect(() => {
    if (!token) return;
    if (sessionQuery.isLoading) return;
    if (sessionQuery.error instanceof ApiError && sessionQuery.error.status === 401) {
      const next = `/invitations/accept?token=${encodeURIComponent(token)}`;
      router.replace(`/login?next=${encodeURIComponent(next)}`);
    }
  }, [token, sessionQuery.isLoading, sessionQuery.error, router]);

  const acceptMutation = useMutation({
    mutationFn: () => acceptInvitation(token),
    onSuccess: async (data) => {
      setJoinedOrgId(data.organizationId);
      setJoinedName(data.organizationName);
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['organizations'] });
    },
    onError: (err) =>
      setError(
        err instanceof ApiError ? err.message : t('inviteAccept.invalid'),
      ),
  });

  if (!token) {
    return <p className="text-red-700">{t('inviteAccept.invalid')}</p>;
  }

  if (sessionQuery.isLoading) {
    return <p className="text-slate-500">{t('common.loadingSession')}</p>;
  }

  if (!sessionQuery.data) {
    return null;
  }

  if (joinedOrgId) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('inviteAccept.success', { name: joinedName ?? '' })}</CardTitle>
        </CardHeader>
        <CardContent>
          <Link href={`/organizations/${joinedOrgId}`}>
            <Button>{t('inviteAccept.openOrg')}</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const sessionEmail = sessionQuery.data.user.email.toLowerCase();
  const inviteEmail = previewQuery.data?.email.toLowerCase();
  const emailMismatch =
    Boolean(previewQuery.data) && sessionEmail !== inviteEmail;

  return (
    <div className="rg-page max-w-xl">
      <div>
        <h1 className="rg-page-title">{t('inviteAccept.title')}</h1>
        <p className="rg-page-subtitle">{t('inviteAccept.subtitle')}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('inviteAccept.title')}</CardTitle>
          <CardDescription>{t('inviteAccept.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {previewQuery.isLoading ? (
            <p className="text-slate-500">{t('inviteAccept.loading')}</p>
          ) : null}
          {previewQuery.isError ? (
            <p className="text-red-700">{t('inviteAccept.invalid')}</p>
          ) : null}
          {previewQuery.data ? (
            <div className="space-y-2 text-sm text-slate-700">
              <p>
                {t('inviteAccept.org')}:{' '}
                <span className="font-medium">
                  {previewQuery.data.organizationName}
                </span>
              </p>
              <p>
                {t('inviteAccept.role')}:{' '}
                <span className="font-medium">{previewQuery.data.role}</span>
              </p>
              <p>
                {t('inviteAccept.expires')}:{' '}
                <span className="ltr-isolate">
                  {formatDate(previewQuery.data.expiresAt)}
                </span>
              </p>
              <p>
                {t('inviteAccept.email')}:{' '}
                <span className="ltr-isolate">{previewQuery.data.email}</span>
              </p>
            </div>
          ) : null}

          {emailMismatch ? (
            <p className="text-sm text-amber-800">
              {t('inviteAccept.mismatch', {
                email: previewQuery.data?.email ?? '',
              })}
            </p>
          ) : null}

          {error ? <p className="text-sm text-red-700">{error}</p> : null}

          <Button
            disabled={
              !previewQuery.data ||
              emailMismatch ||
              acceptMutation.isPending ||
              previewQuery.isError
            }
            onClick={() => acceptMutation.mutate()}
          >
            {acceptMutation.isPending
              ? t('inviteAccept.accepting')
              : t('inviteAccept.accept')}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function AcceptInvitationFallback() {
  const { t } = useI18n();
  return <p className="text-slate-500">{t('inviteAccept.loading')}</p>;
}

export default function AcceptInvitationPage() {
  return (
    <Suspense fallback={<AcceptInvitationFallback />}>
      <AcceptInvitationInner />
    </Suspense>
  );
}
