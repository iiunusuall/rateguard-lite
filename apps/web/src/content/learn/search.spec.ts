import { describe, expect, it } from 'vitest';
import { ALL_LEARN_ARTICLES } from './catalog';
import { searchLearnArticles } from './search';
import type { LearnArticle } from './types';

const sample: LearnArticle = {
  ...ALL_LEARN_ARTICLES[0]!,
  en: {
    ...ALL_LEARN_ARTICLES[0]!.en,
    title: 'API keys',
    summary: 'Rotate credentials without downtime.',
  },
  fa: {
    ...ALL_LEARN_ARTICLES[0]!.fa,
    title: 'کلیدهای دسترسی',
    summary: 'کلیدهای یک‌بارمصرف را مدیریت کنید.',
  },
};

describe('Learn search', () => {
  it('finds all terms across titles and summaries without case sensitivity', () => {
    expect(searchLearnArticles([sample], '  ROTATE  API ')).toEqual([sample]);
    expect(searchLearnArticles([sample], 'rotate unknown')).toEqual([]);
  });

  it('matches Persian keyboard variants and half-space spelling', () => {
    expect(searchLearnArticles([sample], 'كليدهاي يك بارمصرف')).toEqual([sample]);
    expect(searchLearnArticles([sample], 'کلیدهای یک‌بارمصرف')).toEqual([sample]);
  });

  it('does not treat a blank query as a match', () => {
    expect(searchLearnArticles([sample], ' \t\u200c ')).toEqual([]);
  });
});
