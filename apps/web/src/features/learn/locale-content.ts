import type { LearnArticle, LearnLocaleContent } from '@/content/learn/types';

export function articleContent(
  article: LearnArticle,
  locale: string,
): LearnLocaleContent {
  return locale === 'fa' ? article.fa : article.en;
}
