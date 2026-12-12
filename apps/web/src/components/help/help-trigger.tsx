'use client';

import Link from 'next/link';
import { BookOpen } from 'lucide-react';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';
import { getArticle, articleHref } from '@/content/learn/catalog';

type HelpTriggerProps = {
  articleId: string;
  variant?: 'button' | 'link' | 'icon';
  className?: string;
  label?: string;
};

export function HelpTrigger({
  articleId,
  variant = 'button',
  className,
  label,
}: HelpTriggerProps) {
  const { t } = useI18n();
  const article = getArticle(articleId);
  if (!article) return null;
  const href = articleHref(article);
  const text = label ?? t('learn.openHelp');

  if (variant === 'link') {
    return (
      <Link
        href={href}
        className={cn(
          'inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline',
          className,
        )}
      >
        <BookOpen className="h-4 w-4" aria-hidden />
        {text}
      </Link>
    );
  }

  if (variant === 'icon') {
    return (
      <Link
        href={href}
        aria-label={text}
        title={text}
        className={cn(
          'inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-muted transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]',
          className,
        )}
      >
        <BookOpen className="h-4 w-4" aria-hidden />
      </Link>
    );
  }

  return (
    <Link
      href={href}
      className={cn(
        'inline-flex h-8 items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ring)]',
        className,
      )}
    >
      <BookOpen className="h-4 w-4" aria-hidden />
      {text}
    </Link>
  );
}
