'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { register } from '@/features/auth/api';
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
import { safeNextPath } from '@/lib/safe-next-path';
import { useI18n } from '@/i18n/provider';

function RegisterForm() {
  const router = useRouter();
  const search = useSearchParams();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const next = safeNextPath(search.get('next'));

  const mutation = useMutation({
    mutationFn: register,
    onSuccess: async (data) => {
      queryClient.setQueryData(['session'], { user: data.user });
      router.replace(next ?? '/dashboard');
    },
    onError: (err) => {
      setError(
        err instanceof ApiError ? err.message : t('auth.registrationFailed'),
      );
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    mutation.mutate({
      email,
      password,
      name: name.trim() || undefined,
    });
  }

  const loginHref = next
    ? `/login?next=${encodeURIComponent(next)}`
    : '/login';

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('auth.createAccountTitle')}</CardTitle>
        <CardDescription>{t('auth.createAccountDescription')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="name">{t('auth.name')}</Label>
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('common.optional')}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">{t('auth.email')}</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="ltr-isolate"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">{t('auth.password')}</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="ltr-isolate"
            />
            <p className="text-xs text-slate-500">{t('auth.passwordHint')}</p>
          </div>
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={mutation.isPending}>
            {mutation.isPending ? t('auth.creating') : t('auth.createAccount')}
          </Button>
        </form>
        <p className="mt-4 text-sm text-slate-500">
          {t('auth.alreadyRegistered')}{' '}
          <Link href={loginHref} className="text-teal-800 hover:underline">
            {t('auth.signIn')}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<p className="text-slate-500">…</p>}>
      <RegisterForm />
    </Suspense>
  );
}
