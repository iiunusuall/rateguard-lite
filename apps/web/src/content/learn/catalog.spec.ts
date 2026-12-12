import { describe, expect, it } from 'vitest';
import {
  ALL_LEARN_ARTICLES,
  LEARN_SECTIONS,
  articleHref,
  getAdjacent,
  getArticle,
  getArticleBySlug,
  getSectionArticles,
} from './catalog';
import { EVIDENCE_LIMITATIONS, EVIDENCE_MATRIX } from './evidence-matrix';

describe('learn catalog', () => {
  it('has six sections and non-empty article corpus', () => {
    expect(LEARN_SECTIONS).toHaveLength(6);
    expect(ALL_LEARN_ARTICLES.length).toBeGreaterThanOrEqual(40);
  });

  it('every article has en/fa titles and 12-prompt fields', () => {
    for (const article of ALL_LEARN_ARTICLES) {
      expect(article.en.title.trim().length).toBeGreaterThan(0);
      expect(article.fa.title.trim().length).toBeGreaterThan(0);
      expect(article.en.steps.length).toBeGreaterThan(0);
      expect(article.fa.steps.length).toBeGreaterThan(0);
      expect(article.en.verify.length).toBeGreaterThan(0);
      expect(article.en.mistakes.length).toBeGreaterThan(0);
      expect(getArticle(article.id)?.id).toBe(article.id);
      expect(getArticleBySlug(article.section, article.slug)?.id).toBe(
        article.id,
      );
      expect(articleHref(article)).toBe(
        `/learn/${article.section}/${article.slug}`,
      );
    }
  });

  it('section lists and adjacency are ordered', () => {
    const platform = getSectionArticles('platform');
    expect(platform[0]?.order).toBe(1);
    const first = platform[0]!;
    const { next } = getAdjacent(first.id);
    expect(next).toBeTruthy();
  });
});

describe('evidence matrix', () => {
  it('lists implemented rows and explicit limitations', () => {
    expect(EVIDENCE_MATRIX.length).toBeGreaterThan(8);
    expect(EVIDENCE_LIMITATIONS.length).toBeGreaterThan(5);
    expect(EVIDENCE_MATRIX.some((row) => row.status === 'missing')).toBe(true);
  });
});
