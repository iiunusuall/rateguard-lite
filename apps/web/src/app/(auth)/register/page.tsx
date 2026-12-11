'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { register } from '@/features/auth/api';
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

function RegisterForm() {
  const search = useSearchParams();
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const next = safeNextPath(search.get('next'));

  const mutation = useMutation({
    mutationFn: register,
    onSuccess: () => {
      // Neutral outcome for new and existing emails — never fetchSession/oracle.
      setSubmitted(true);
      setError(null);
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

  if (submitted) {
    return (
      <Card className="rg-auth-card">
        <CardHeader className="space-y-2 p-6 pb-4 sm:p-7 sm:pb-4">
          <CardTitle className="text-xl sm:text-[1.35rem]">
            {t('auth.registrationSubmittedTitle')}
          </CardTitle>
          <CardDescription className="text-[0.9375rem] leading-relaxed">
            {t('auth.registrationSubmittedBody')}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-6 pt-0 sm:p-7 sm:pt-0">
          <Link
            href={loginHref}
            className="inline-flex h-11 w-full items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors duration-[var(--motion-fast)] hover:bg-primary-hover"
          >
            {t('auth.signIn')}
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="rg-auth-card">
      <CardHeader className="space-y-2 p-6 pb-4 sm:p-7 sm:pb-4">
        <CardTitle className="text-xl sm:text-[1.35rem]">
          {t('auth.createAccountTitle')}
        </CardTitle>
        <CardDescription className="text-[0.9375rem] leading-relaxed">
          {t('auth.createAccountDescription')}
        </CardDescription>
      </CardHeader>
      <CardContent className="p-6 pt-0 sm:p-7 sm:pt-0">
        <form className="space-y-5" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="name">{t('auth.name')}</Label>
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('common.optional')}
              className="h-11 transition-[border-color,box-shadow] duration-[var(--motion-fast)]"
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
              className="h-11 ltr-isolate transition-[border-color,box-shadow] duration-[var(--motion-fast)]"
            />
          </div>
          <PasswordField
            id="password"
            label={t('auth.password')}
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            hint={t('auth.passwordHint')}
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
                {t('auth.creating')}
              </>
            ) : (
              t('auth.createAccount')
            )}
          </Button>
        </form>
        <p className="mt-6 border-t border-border pt-5 text-center text-sm text-muted">
          {t('auth.alreadyRegistered')}{' '}
          <Link
            href={loginHref}
            className="font-medium text-primary transition-colors duration-[var(--motion-fast)] hover:text-primary-hover hover:underline"
          >
            {t('auth.signIn')}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">…</p>}>
      <RegisterForm />
    </Suspense>
  );
}
