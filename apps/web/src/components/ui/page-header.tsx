'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import { HelpTrigger } from '@/components/help/help-trigger';

type PageHeaderProps = {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  breadcrumb?: React.ReactNode;
  /** Learn catalog article id for contextual help */
  helpArticleId?: string;
  className?: string;
};

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
  helpArticleId,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0 flex-1 space-y-1">
        {breadcrumb ? (
          <div className="text-xs text-muted">{breadcrumb}</div>
        ) : null}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="rg-page-title">{title}</h1>
          {helpArticleId ? (
            <HelpTrigger articleId={helpArticleId} variant="icon" />
          ) : null}
        </div>
        {description ? (
          <p className="rg-page-subtitle max-w-2xl">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
