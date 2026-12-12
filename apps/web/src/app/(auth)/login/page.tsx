'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { login } from '@/features/auth/api';
import { PasswordField } from '../password-field';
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

function LoginForm() {
  const router = useRouter();
  const search = useSearchParams();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const next = safeNextPath(search.get('next'));

  const mutation = useMutation({
    mutationFn: login,
    onSuccess: async (data) => {
      queryClient.setQueryData(['session'], { user: data.user });
      router.replace(next ?? '/dashboard');
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : t('auth.loginFailed'));
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    mutation.mutate({ email, password });
  }

  const registerHref = next
    ? `/register?next=${encodeURIComponent(next)}`
    : '/register';

  return (
    <Card className="rg-auth-card">
      <CardHeader className="space-y-2 p-6 pb-4 sm:p-7 sm:pb-4">
        <CardTitle className="text-xl sm:text-[1.35rem]">
          {t('auth.signInTitle')}
        </CardTitle>
        <CardDescription className="text-[0.9375rem] leading-relaxed">
          {t('auth.signInDescription')}
        </CardDescription>
      </CardHeader>
      <CardContent className="p-6 pt-0 sm:p-7 sm:pt-0">
        <form className="space-y-5" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="email">{t('auth.email')}</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-11 ltr-isolate transition-[border-color,box-shadow] duration-[var(--motion-fast)]"
            />
          </div>
          <PasswordField
            id="password"
            label={t('auth.password')}
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
            trailing={
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-primary transition-colors duration-[var(--motion-fast)] hover:text-primary-hover hover:underline"
              >
                {t('auth.forgotPassword')}
              </Link>
            }
          />
          {error ? (
            <div className="rg-auth-error" role="alert">
              <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-danger" />
              <p>{error}</p>
            </div>
          ) : null}
          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? (
              <>
                <Loader2
                  className="h-4 w-4 animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
                {t('auth.signingIn')}
              </>
            ) : (
              t('auth.signIn')
            )}
          </Button>
        </form>
        <p className="mt-6 border-t border-border pt-5 text-center text-sm text-muted">
          {t('auth.noAccount')}{' '}
          <Link
            href={registerHref}
            className="font-medium text-primary transition-colors duration-[var(--motion-fast)] hover:text-primary-hover hover:underline"
          >
            {t('auth.register')}
          </Link>
        </p>
        <p className="mt-3 text-center text-sm text-muted">
          <Link
            href="/learn"
            className="font-medium text-primary hover:underline"
          >
            {t('home.heroCtaSecondary')}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">…</p>}>
      <LoginForm />
    </Suspense>
  );
}
