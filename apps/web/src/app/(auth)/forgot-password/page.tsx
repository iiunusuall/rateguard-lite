'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { forgotPassword } from '@/features/auth/api';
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

export default function ForgotPasswordPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [devToken, setDevToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => forgotPassword(email),
    onSuccess: (data) => {
      setMessage(data.message);
      setDevToken(data.resetToken ?? null);
      setError(null);
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : t('auth.requestFailed'));
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    mutation.mutate();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('auth.forgotTitle')}</CardTitle>
        <CardDescription>{t('auth.forgotDescription')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="email">{t('auth.email')}</Label>
            <Input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="ltr-isolate"
            />
          </div>
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
          {message ? <p className="text-sm text-teal-900">{message}</p> : null}
          {devToken ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              <p className="font-medium">{t('auth.devResetToken')}</p>
              <p className="mt-1 break-all font-mono ltr-isolate">{devToken}</p>
              <Link
                href={`/reset-password?token=${encodeURIComponent(devToken)}`}
                className="mt-2 inline-block text-teal-800 hover:underline"
              >
                {t('auth.continueToReset')}
              </Link>
            </div>
          ) : null}
          <Button type="submit" className="w-full" disabled={mutation.isPending}>
            {mutation.isPending ? t('auth.submitting') : t('auth.sendReset')}
          </Button>
        </form>
        <p className="mt-4 text-sm text-slate-500">
          <Link href="/login" className="text-teal-800 hover:underline">
            {t('auth.backToSignIn')}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
