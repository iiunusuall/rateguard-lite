'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { fetchProfile, logout, updateProfile } from '@/features/auth/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { LanguageSwitcher } from '@/components/layout/language-switcher';
import { ThemeSwitcher } from '@/components/layout/theme-switcher';
import { HelpTrigger } from '@/components/help/help-trigger';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';

export default function ProfilePage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: ['profile'],
    queryFn: fetchProfile,
  });

  useEffect(() => {
    if (profileQuery.data) {
      setName(profileQuery.data.name ?? '');
    }
  }, [profileQuery.data]);

  const mutation = useMutation({
    mutationFn: updateProfile,
    onSuccess: async (data) => {
      setMessage(t('profile.updated'));
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['profile'] });
      await queryClient.invalidateQueries({ queryKey: ['session'] });
      setName(data.name ?? '');
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : t('profile.updateFailed'));
    },
  });

  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: async () => {
      await queryClient.clear();
      router.replace('/login');
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    mutation.mutate({ name });
  }

  return (
    <div className="rg-page max-w-3xl">
      <PageHeader
        title={t('profile.title')}
        description={t('profile.subtitle')}
        helpArticleId="feat-profile"
      />

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-base">{t('profile.accountTitle')}</CardTitle>
          <CardDescription>{t('profile.accountDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="p-4 pt-2">
          {profileQuery.isLoading ? (
            <div className="space-y-3" aria-hidden>
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-9 w-28" />
            </div>
          ) : null}
          {profileQuery.isError ? (
            <div className="space-y-3">
              <p className="text-sm text-danger">{t('profile.loadFailed')}</p>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void profileQuery.refetch()}
              >
                {t('dashboard.retry')}
              </Button>
            </div>
          ) : null}
          {profileQuery.data ? (
            <form className="space-y-4" onSubmit={onSubmit}>
              <div className="space-y-2">
                <Label>{t('profile.email')}</Label>
                <Input
                  value={profileQuery.data.email}
                  disabled
                  className="ltr-isolate"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="name">{t('profile.name')}</Label>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              {error ? <p className="text-sm text-danger">{error}</p> : null}
              {message ? <p className="text-sm text-primary">{message}</p> : null}
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? t('profile.saving') : t('profile.save')}
              </Button>
            </form>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-base">{t('profile.languageTitle')}</CardTitle>
          <CardDescription>{t('profile.languageDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="p-4 pt-2">
          <LanguageSwitcher fullWidth />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-base">{t('theme.title')}</CardTitle>
          <CardDescription>{t('theme.description')}</CardDescription>
        </CardHeader>
        <CardContent className="p-4 pt-2">
          <ThemeSwitcher fullWidth />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-base">{t('profile.securityTitle')}</CardTitle>
          <CardDescription>{t('profile.securityDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-2">
          <p className="text-sm text-muted">{t('profile.passwordResetHint')}</p>
          <div className="flex flex-wrap gap-2">
            <Link href="/forgot-password">
              <Button size="sm" variant="secondary">
                {t('profile.requestPasswordReset')}
              </Button>
            </Link>
            <HelpTrigger articleId="feat-profile" label={t('help.learnMore')} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-base">{t('profile.sessionTitle')}</CardTitle>
          <CardDescription>{t('profile.sessionDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="p-4 pt-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => logoutMutation.mutate()}
            disabled={logoutMutation.isPending}
          >
            <LogOut className="h-4 w-4" aria-hidden />
            {logoutMutation.isPending
              ? t('nav.signingOut')
              : t('nav.signOut')}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
