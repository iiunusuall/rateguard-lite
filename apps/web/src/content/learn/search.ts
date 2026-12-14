import type { LearnArticle } from './types';

function normalize(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u064b-\u065f\u0670]/g, '')
    .replace(/[\s\u200c\u200d]+/g, ' ')
    .trim();
}

export function searchLearnArticles(
  articles: readonly LearnArticle[],
  query: string,
): LearnArticle[] {
  const normalized = normalize(query);
  if (!normalized) return [];

  const terms = normalized.split(' ');
  return articles.filter((article) => {
    const text = normalize(
      [article.en.title, article.en.summary, article.fa.title, article.fa.summary]
        .join(' '),
    );
    return terms.every((term) => text.includes(term));
  });
}
