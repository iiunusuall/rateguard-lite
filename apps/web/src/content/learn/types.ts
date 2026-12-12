export type LearnSectionId =
  | 'platform'
  | 'getting-started'
  | 'features'
  | 'configure'
  | 'troubleshoot'
  | 'api';

export type LearnLocaleContent = {
  title: string;
  summary: string;
  what: string;
  why: string;
  problem: string;
  how: string;
  when: string;
  steps: string[];
  fields: Array<{ name: string; meaning: string }>;
  afterSave: string;
  verify: string[];
  mistakes: string[];
  security: string;
  limitations?: string[];
};

export type LearnArticle = {
  id: string;
  section: LearnSectionId;
  /** Path under /learn/... */
  slug: string;
  order: number;
  workflowHrefs?: Array<{ href: string; labelKey: string }>;
  relatedIds?: string[];
  en: LearnLocaleContent;
  fa: LearnLocaleContent;
};

export type LearnSectionMeta = {
  id: LearnSectionId;
  order: number;
  href: string;
};
