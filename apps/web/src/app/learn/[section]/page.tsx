'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  LEARN_SECTIONS,
  articleHref,
  getSectionArticles,
} from '@/content/learn/catalog';
import type { LearnSectionId } from '@/content/learn/types';
import { articleContent } from '@/features/learn/locale-content';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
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

function isSectionId(value: string): value is LearnSectionId {
  return LEARN_SECTIONS.some((section) => section.id === value);
}

export default function LearnSectionPage() {
  const params = useParams<{ section: string }>();
  const { locale, t } = useI18n();
  const section = params.section;

  if (!isSectionId(section)) {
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

  const articles = getSectionArticles(section);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t(SECTION_TITLE[section])}
        description={t(SECTION_DESC[section])}
        breadcrumb={
          <Link href="/learn" className="hover:text-foreground">
            {t('learn.hubTitle')}
          </Link>
        }
      />
      <ul className="divide-y divide-border rounded-[var(--radius)] border border-border bg-surface">
        {articles.map((article) => {
          const content = articleContent(article, locale);
          return (
            <li key={article.id}>
              <Link
                href={articleHref(article)}
                className="block space-y-1 px-4 py-4 hover:bg-surface-muted"
              >
                <p className="text-sm font-semibold text-foreground">
                  {content.title}
                </p>
                <p className="text-sm text-muted">{content.summary}</p>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
