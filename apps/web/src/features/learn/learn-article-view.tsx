'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
import type { LearnArticle } from '@/content/learn/types';
import {
  articleHref,
  getAdjacent,
  isComplete,
  mark,
} from '@/content/learn/catalog';
import { resolveLearnWorkflowHref } from '@/content/learn/resolve-workflow-href';
import { articleContent } from '@/features/learn/locale-content';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/utils';
import { cn } from '@/lib/utils';

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2 border-b border-border py-5 last:border-b-0">
      <h2 className="text-sm font-semibold tracking-tight text-foreground">
        {title}
      </h2>
      <div className="space-y-2 text-sm leading-relaxed text-muted">{children}</div>
    </section>
  );
}

export function LearnArticleView(props: {
  article: LearnArticle;
  userId?: string;
}) {
  const { locale, t } = useI18n();
  const content = articleContent(props.article, locale);
  const adjacent = getAdjacent(props.article.id);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!props.userId) {
      setDone(false);
      return;
    }
    setDone(isComplete(props.userId, props.article.id));
  }, [props.userId, props.article.id]);

  const onComplete = useCallback(() => {
    if (!props.userId) return;
    mark(props.userId, props.article.id);
    setDone(true);
  }, [props.userId, props.article.id]);

  function workflowLabel(labelKey: string): string {
    try {
      return t(labelKey as MessageKey);
    } catch {
      return labelKey;
    }
  }

  return (
    <article className="mx-auto w-full max-w-3xl">
      <header className="space-y-3 border-b border-border pb-5">
        <p className="text-xs font-medium uppercase tracking-[0.14em] text-primary">
          {t(
            props.article.section === 'platform'
              ? 'learn.sectionPlatform'
              : props.article.section === 'getting-started'
                ? 'learn.sectionGettingStarted'
                : props.article.section === 'features'
                  ? 'learn.sectionFeatures'
                  : props.article.section === 'configure'
                    ? 'learn.sectionConfigure'
                    : props.article.section === 'troubleshoot'
                      ? 'learn.sectionTroubleshoot'
                      : 'learn.sectionApi',
          )}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {content.title}
        </h1>
        <p className="text-sm leading-relaxed text-muted">{content.summary}</p>
        <div className="flex flex-wrap items-center gap-2">
          {done ? (
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-border bg-surface-muted px-2.5 py-1 text-xs font-medium text-foreground">
              <CheckCircle2 className="h-3.5 w-3.5 text-primary" aria-hidden />
              {t('learn.completed')}
            </span>
          ) : props.userId ? (
            <Button type="button" size="sm" onClick={onComplete}>
              {t('learn.markComplete')}
            </Button>
          ) : null}
          <p className="text-xs text-muted">{t('learn.progressHint')}</p>
        </div>
      </header>

      <div className="divide-y-0">
        <Section title={t('learn.what')}>
          <p>{content.what}</p>
        </Section>
        <Section title={t('learn.why')}>
          <p>{content.why}</p>
        </Section>
        <Section title={t('learn.problem')}>
          <p>{content.problem}</p>
        </Section>
        <Section title={t('learn.how')}>
          <p className="whitespace-pre-wrap">{content.how}</p>
        </Section>
        <Section title={t('learn.when')}>
          <p>{content.when}</p>
        </Section>
        <Section title={t('learn.steps')}>
          <ol className="list-decimal space-y-1.5 ps-5">
            {content.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </Section>
        {content.fields.length > 0 ? (
          <Section title={t('learn.fields')}>
            <dl className="space-y-3">
              {content.fields.map((field) => (
                <div key={field.name}>
                  <dt className="font-medium text-foreground ltr-isolate">
                    {field.name}
                  </dt>
                  <dd>{field.meaning}</dd>
                </div>
              ))}
            </dl>
          </Section>
        ) : null}
        <Section title={t('learn.afterSave')}>
          <p>{content.afterSave}</p>
        </Section>
        <Section title={t('learn.verify')}>
          <ul className="list-disc space-y-1.5 ps-5">
            {content.verify.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Section>
        <Section title={t('learn.mistakes')}>
          <ul className="list-disc space-y-1.5 ps-5">
            {content.mistakes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Section>
        <Section title={t('learn.security')}>
          <p>{content.security}</p>
        </Section>
        {content.limitations && content.limitations.length > 0 ? (
          <Section title={t('learn.limitations')}>
            <ul className="list-disc space-y-1.5 ps-5">
              {content.limitations.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>

      {props.article.workflowHrefs && props.article.workflowHrefs.length > 0 ? (
        <div className="mt-6 space-y-3 rounded-[var(--radius)] border border-border bg-surface p-4">
          <p className="text-sm font-semibold text-foreground">
            {t('learn.relatedWorkflows')}
          </p>
          <div className="flex flex-wrap gap-2">
            {props.article.workflowHrefs.map((wf) => {
              const resolved = resolveLearnWorkflowHref(wf.href);
              const label = resolved.needsWorkspace
                ? t('learn.workflow.pickWorkspaceFirst')
                : workflowLabel(wf.labelKey);
              return (
                <Link
                  key={`${wf.href}-${wf.labelKey}`}
                  href={resolved.href}
                  title={
                    resolved.needsWorkspace
                      ? t('learn.workflow.pickWorkspaceHint')
                      : undefined
                  }
                  className="inline-flex h-8 items-center rounded-[var(--radius-sm)] border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-surface-muted"
                >
                  {label}
                </Link>
              );
            })}
          </div>
        </div>
      ) : null}

      <nav
        className="mt-8 flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between"
        aria-label="Lesson navigation"
      >
        {adjacent.prev ? (
          <Link
            href={articleHref(adjacent.prev)}
            className={cn(
              'inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline',
            )}
          >
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
            <span>
              {t('learn.previous')}: {articleContent(adjacent.prev, locale).title}
            </span>
          </Link>
        ) : (
          <span />
        )}
        {adjacent.next ? (
          <Link
            href={articleHref(adjacent.next)}
            className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline sm:ms-auto"
          >
            <span>
              {t('learn.next')}: {articleContent(adjacent.next, locale).title}
            </span>
            <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
          </Link>
        ) : null}
      </nav>
    </article>
  );
}
