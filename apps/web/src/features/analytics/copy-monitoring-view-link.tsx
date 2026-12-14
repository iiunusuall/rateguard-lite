'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useI18n } from '@/i18n/provider';
import {
  buildMonitoringViewLink,
  type MonitoringViewScope,
} from './monitoring-view-link';

type Feedback =
  | { kind: 'idle' | 'copying' | 'copied' | 'unavailable' }
  | { kind: 'manual'; link: string };

export function CopyMonitoringViewLink({
  scope,
}: {
  scope: MonitoringViewScope;
}) {
  const { t } = useI18n();
  const fieldId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [feedback, setFeedback] = useState<Feedback>({ kind: 'idle' });

  useEffect(() => {
    if (feedback.kind === 'manual' && document.activeElement === button.current) {
      input.current?.focus();
      input.current?.select();
    } else if (feedback.kind === 'copied') {
      const timer = window.setTimeout(() => setFeedback({ kind: 'idle' }), 3500);
      return () => window.clearTimeout(timer);
    }
  }, [feedback]);

  async function copy() {
    if (pending.current) return;
    const link = buildMonitoringViewLink(window.location, scope);
    if (!link) {
      setFeedback({ kind: 'unavailable' });
      return;
    }

    pending.current = true;
    setFeedback({ kind: 'copying' });
    try {
      if (!navigator.clipboard?.writeText) {
        setFeedback({ kind: 'manual', link });
        return;
      }
      await navigator.clipboard.writeText(link);
      setFeedback({ kind: 'copied' });
    } catch {
      setFeedback({ kind: 'manual', link });
    } finally {
      pending.current = false;
    }
  }

  function dismiss() {
    setFeedback({ kind: 'idle' });
    button.current?.focus();
  }

  const status =
    feedback.kind === 'copied'
      ? t('monitoring.viewLinkCopied')
      : feedback.kind === 'manual'
        ? t('monitoring.viewLinkManual')
        : feedback.kind === 'copying'
          ? t('monitoring.viewLinkCopying')
          : feedback.kind === 'unavailable'
            ? t('monitoring.viewLinkUnavailable')
            : '';

  return (
    <div className="w-full min-w-0 space-y-2 sm:w-auto">
      <Button
        ref={button}
        type="button"
        size="sm"
        variant="secondary"
        aria-disabled={feedback.kind === 'copying'}
        onClick={() => void copy()}
        title={t('monitoring.viewLinkHint')}
      >
        <Link2 aria-hidden className="size-4" />
        {t('monitoring.copyViewLink')}
      </Button>
      <p
        role="status"
        className={status ? 'max-w-xs text-xs text-muted' : 'sr-only'}
      >
        {status}
      </p>
      {feedback.kind === 'manual' && (
        <div
          className="w-full max-w-xs space-y-1"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              dismiss();
            }
          }}
        >
          <Label htmlFor={fieldId} className="text-xs">
            {t('monitoring.viewLinkField')}
          </Label>
          <div className="flex items-center gap-2">
            <Input
              ref={input}
              id={fieldId}
              dir="ltr"
              readOnly
              value={feedback.link}
              className="min-w-0"
            />
            <Button type="button" size="sm" variant="ghost" onClick={dismiss}>
              {t('common.close')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
