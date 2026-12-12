import { ALL_LEARN_ARTICLES } from './articles';
import type { LearnArticle, LearnSectionId, LearnSectionMeta } from './types';

export const LEARN_SECTIONS: LearnSectionMeta[] = [
  { id: 'platform', order: 1, href: '/learn/platform' },
  { id: 'getting-started', order: 2, href: '/learn/getting-started' },
  { id: 'features', order: 3, href: '/learn/features' },
  { id: 'configure', order: 4, href: '/learn/configure' },
  { id: 'troubleshoot', order: 5, href: '/learn/troubleshoot' },
  { id: 'api', order: 6, href: '/learn/api' },
];

const articlesById = new Map<string, LearnArticle>(
  ALL_LEARN_ARTICLES.map((article) => [article.id, article]),
);

const sectionOrder = new Map<LearnSectionId, number>(
  LEARN_SECTIONS.map((section) => [section.id, section.order]),
);

function compareArticles(a: LearnArticle, b: LearnArticle): number {
  const sa = sectionOrder.get(a.section) ?? 0;
  const sb = sectionOrder.get(b.section) ?? 0;
  if (sa !== sb) return sa - sb;
  return a.order - b.order;
}

const sortedArticles: LearnArticle[] = [...ALL_LEARN_ARTICLES].sort(compareArticles);

export function getArticle(id: string): LearnArticle | undefined {
  return articlesById.get(id);
}

export function getArticleBySlug(
  section: LearnSectionId,
  slug: string,
): LearnArticle | undefined {
  return ALL_LEARN_ARTICLES.find(
    (article) => article.section === section && article.slug === slug,
  );
}

export function articleHref(article: LearnArticle): string {
  return `/learn/${article.section}/${article.slug}`;
}

export function getSectionArticles(section: LearnSectionId): LearnArticle[] {
  return ALL_LEARN_ARTICLES.filter((a) => a.section === section).sort(
    (a, b) => a.order - b.order,
  );
}

export function getAdjacent(articleId: string): {
  prev?: LearnArticle;
  next?: LearnArticle;
} {
  const index = sortedArticles.findIndex((a) => a.id === articleId);
  if (index < 0) return {};
  return {
    prev: index > 0 ? sortedArticles[index - 1] : undefined,
    next:
      index < sortedArticles.length - 1 ? sortedArticles[index + 1] : undefined,
  };
}

export { ALL_LEARN_ARTICLES } from './articles';
export type {
  LearnArticle,
  LearnLocaleContent,
  LearnSectionId,
  LearnSectionMeta,
} from './types';
export { read, mark, isComplete, countCompleted } from './progress';
export type { LearnProgressMap } from './progress';