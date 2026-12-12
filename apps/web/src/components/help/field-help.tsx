'use client';

import Link from 'next/link';
import { CircleHelp } from 'lucide-react';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';

type FieldHelpProps = {
  articleHref: string;
  label?: string;
  className?: string;
};

/** Compact contextual link next to a form field — does not leave the form permanently. */
export function FieldHelp({ articleHref, label, className }: FieldHelpProps) {
  const { t } = useI18n();
  return (
    <Link
      href={articleHref}
      className={cn(
        'inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]',
        className,
      )}
      title={label ?? t('learn.fieldHelp')}
    >
      <CircleHelp className="h-3.5 w-3.5" aria-hidden />
      <span>{label ?? t('learn.fieldHelp')}</span>
    </Link>
  );
}
