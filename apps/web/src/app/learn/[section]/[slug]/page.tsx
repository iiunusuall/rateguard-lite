'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  LEARN_SECTIONS,
  getArticleBySlug,
} from '@/content/learn/catalog';
import type { LearnSectionId } from '@/content/learn/types';
import { LearnArticleView } from '@/features/learn/learn-article-view';
import { fetchSession } from '@/features/auth/api';
import { EmptyState } from '@/components/ui/empty-state';
import { useI18n } from '@/i18n/provider';

function isSectionId(value: string): value is LearnSectionId {
  return LEARN_SECTIONS.some((section) => section.id === value);
}

export default function LearnArticlePage() {
  const params = useParams<{ section: string; slug: string }>();
  const { t } = useI18n();
  const sessionQuery = useQuery({
    queryKey: ['session'],
    queryFn: fetchSession,
    retry: false,
  });

  if (!isSectionId(params.section)) {
    return (
      <EmptyState
        title={t('learn.notFoundTitle')}
        description={t('learn.notFoundBody')}
        action={
          <Link href="/learn" className="text-sm font-medium text-primary hover:underline">
            {t('learn.backToHub')}
          </Link>
        }
      />
    );
  }

  const article = getArticleBySlug(params.section, params.slug);
  if (!article) {
    return (
      <EmptyState
        title={t('learn.notFoundTitle')}
        description={t('learn.notFoundBody')}
        action={
          <Link
            href={`/learn/${params.section}`}
            className="text-sm font-medium text-primary hover:underline"
          >
            {t('learn.backToHub')}
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted">
        <Link href="/learn" className="hover:text-foreground">
          {t('learn.hubTitle')}
        </Link>
        <span className="mx-1.5">/</span>
        <Link
          href={`/learn/${article.section}`}
          className="hover:text-foreground"
        >
          {article.section}
        </Link>
      </p>
      <LearnArticleView
        article={article}
        userId={
          sessionQuery.isSuccess ? sessionQuery.data?.user.id : undefined
        }
      />
    </div>
  );
}
