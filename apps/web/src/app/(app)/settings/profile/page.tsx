'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchProfile, updateProfile } from '@/features/auth/api';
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

export default function ProfilePage() {
  const queryClient = useQueryClient();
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

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    mutation.mutate({ name });
  }

  return (
    <div className="rg-page">
      <div>
        <h1 className="rg-page-title">{t('profile.title')}</h1>
        <p className="rg-page-subtitle">{t('profile.subtitle')}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('profile.accountTitle')}</CardTitle>
          <CardDescription>{t('profile.accountDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {profileQuery.isLoading ? (
            <p className="text-slate-500">{t('profile.loading')}</p>
          ) : null}
          {profileQuery.data ? (
            <form className="max-w-md space-y-4" onSubmit={onSubmit}>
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
              {error ? <p className="text-sm text-red-700">{error}</p> : null}
              {message ? <p className="text-sm text-teal-900">{message}</p> : null}
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? t('profile.saving') : t('profile.save')}
              </Button>
            </form>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
