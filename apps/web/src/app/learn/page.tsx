'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen } from 'lucide-react';
import {
  ALL_LEARN_ARTICLES,
  LEARN_SECTIONS,
  articleHref,
  countCompleted,
  getSectionArticles,
} from '@/content/learn/catalog';
import { searchLearnArticles } from '@/content/learn/search';
import type { LearnSectionId } from '@/content/learn/types';
import { articleContent } from '@/features/learn/locale-content';
import { fetchSession } from '@/features/auth/api';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { useI18n } from '@/i18n/provider';

const SECTION_TITLE: Record<
  LearnSectionId,
  | 'learn.sectionPlatform'
  | 'learn.sectionGettingStarted'
  | 'learn.sectionFeatures'
  | 'learn.sectionConfigure'
  | 'learn.sectionTroubleshoot'
  | 'learn.sectionApi'
> = {
  platform: 'learn.sectionPlatform',
  'getting-started': 'learn.sectionGettingStarted',
  features: 'learn.sectionFeatures',
  configure: 'learn.sectionConfigure',
  troubleshoot: 'learn.sectionTroubleshoot',
  api: 'learn.sectionApi',
};

const SECTION_DESC: Record<
  LearnSectionId,
  | 'learn.sectionPlatformDesc'
  | 'learn.sectionGettingStartedDesc'
  | 'learn.sectionFeaturesDesc'
  | 'learn.sectionConfigureDesc'
  | 'learn.sectionTroubleshootDesc'
  | 'learn.sectionApiDesc'
> = {
  platform: 'learn.sectionPlatformDesc',
  'getting-started': 'learn.sectionGettingStartedDesc',
  features: 'learn.sectionFeaturesDesc',
  configure: 'learn.sectionConfigureDesc',
  troubleshoot: 'learn.sectionTroubleshootDesc',
  api: 'learn.sectionApiDesc',
};

export default function LearnHubPage() {
  const { locale, t } = useI18n();
  const [query, setQuery] = useState('');
  const isSearching = query.trim().length > 0;
  const matches = isSearching ? searchLearnArticles(ALL_LEARN_ARTICLES, query) : [];
  const sessionQuery = useQuery({
    queryKey: ['session'],
    queryFn: fetchSession,
    retry: false,
  });
  const userId = sessionQuery.isSuccess
    ? sessionQuery.data?.user.id
    : undefined;
  const articleIds = useMemo(
    () => ALL_LEARN_ARTICLES.map((a) => a.id),
    [],
  );
  const completed = userId ? countCompleted(userId, articleIds) : 0;

  return (
    <div className="space-y-8">
      <PageHeader
        title={t('learn.hubTitle')}
        description={t('learn.hubDescription')}
      />

      <div role="search" aria-label={t('learn.searchLabel')} className="space-y-2">
        <label htmlFor="learn-search" className="block text-sm font-medium text-foreground">
          {t('learn.searchLabel')}
        </label>
        <Input
          id="learn-search"
          type="search"
          dir="auto"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('learn.searchPlaceholder')}
        />
        <p role="status" className="text-sm text-muted">
          {isSearching
            ? matches.length
              ? t('learn.searchResultCount', {
                  count: new Intl.NumberFormat(locale).format(matches.length),
                })
              : t('learn.searchEmpty')
            : null}
        </p>
        {matches.length > 0 ? (
          <ul className="divide-y divide-border rounded-[var(--radius)] border border-border bg-surface">
            {matches.map((article) => {
              const content = articleContent(article, locale);
              return (
                <li key={article.id}>
                  <Link
                    href={articleHref(article)}
                    className="block px-4 py-3 hover:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  >
                    <span className="block text-sm font-medium text-foreground">
                      {content.title}
                    </span>
                    <span className="mt-1 block text-sm text-muted">
                      {content.summary}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      <div hidden={isSearching} className="space-y-8">
        <div className="rounded-[var(--radius)] border border-border bg-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            {t('learn.progressLabel')}
          </p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground ltr-isolate">
            {completed} / {articleIds.length}
          </p>
          <p className="mt-1 max-w-2xl text-xs text-muted">{t('learn.progressHint')}</p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-muted">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-[var(--motion-base)]"
              style={{
                width: `${articleIds.length ? (completed / articleIds.length) * 100 : 0}%`,
              }}
            />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {LEARN_SECTIONS.map((section) => {
            const articles = getSectionArticles(section.id);
            return (
              <Link
                key={section.id}
                href={section.href}
                className="group flex flex-col rounded-[var(--radius)] border border-border bg-surface p-5 transition-colors hover:border-border-strong hover:bg-surface-muted"
              >
                <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] bg-primary/10 text-primary">
                  <BookOpen className="h-4 w-4" aria-hidden />
                </div>
                <h2 className="text-base font-semibold text-foreground group-hover:text-primary">
                  {t(SECTION_TITLE[section.id])}
                </h2>
                <p className="mt-1 flex-1 text-sm text-muted">
                  {t(SECTION_DESC[section.id])}
                </p>
                <p className="mt-4 text-xs font-medium text-muted">
                  {articles.length} {t('learn.articlesTitle').toLowerCase()}
                </p>
              </Link>
            );
          })}
        </div>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">
            {t('learn.sectionGettingStarted')}
          </h2>
          <ul className="divide-y divide-border rounded-[var(--radius)] border border-border bg-surface">
            {getSectionArticles('getting-started').map((article) => {
              const content = articleContent(article, locale);
              return (
                <li key={article.id}>
                  <Link
                    href={articleHref(article)}
                    className="flex flex-col gap-1 px-4 py-3 hover:bg-surface-muted sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span className="text-sm font-medium text-foreground">
                      {content.title}
                    </span>
                    <span className="text-xs text-primary">{t('learn.continueReading')}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
