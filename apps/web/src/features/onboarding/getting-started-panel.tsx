'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { MembershipRole } from '@rateguard/shared';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useI18n } from '@/i18n/provider';
import { resolveGatewayApiBase } from '@/lib/api-base';
import {
  buildGatewayQuickstartExamples,
  buildGettingStartedSteps,
  canViewProjectAnalytics,
  type GettingStartedStepId,
} from './getting-started';

/** Public Render (or local) API host for X-API-Key curl — not the cookie proxy base. */
const GATEWAY_API_BASE = resolveGatewayApiBase({
  nodeEnv: process.env.NODE_ENV,
  nextPublicGatewayApiUrl: process.env.NEXT_PUBLIC_GATEWAY_API_URL,
  nextPublicApiUrl: process.env.NEXT_PUBLIC_API_URL,
});

const STEP_LABEL: Record<GettingStartedStepId, 'gettingStarted.stepSession' | 'gettingStarted.stepOrg' | 'gettingStarted.stepProject' | 'gettingStarted.stepUpstream' | 'gettingStarted.stepBearer' | 'gettingStarted.stepKey' | 'gettingStarted.stepRequest' | 'gettingStarted.stepAnalytics'> = {
  session: 'gettingStarted.stepSession',
  organization: 'gettingStarted.stepOrg',
  project: 'gettingStarted.stepProject',
  upstream: 'gettingStarted.stepUpstream',
  bearer: 'gettingStarted.stepBearer',
  apiKey: 'gettingStarted.stepKey',
  request: 'gettingStarted.stepRequest',
  analytics: 'gettingStarted.stepAnalytics',
};

export function GettingStartedPanel(props: {
  role: MembershipRole | undefined;
  orgId: string;
  projectId: string;
  organizationCount: number;
  projectCount: number;
  upstreamCount: number;
  bearerConfigured: boolean;
  apiKeyCount: number;
  hasTraffic: boolean;
  upstreamSlug: string;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<string | null>(null);
  const steps = buildGettingStartedSteps({
    signedIn: true,
    organizationCount: props.organizationCount,
    projectCount: props.projectCount,
    upstreamCount: props.upstreamCount,
    bearerConfigured: props.bearerConfigured,
    apiKeyCount: props.apiKeyCount,
    hasTraffic: props.hasTraffic,
    role: props.role,
  });
  const examples = buildGatewayQuickstartExamples({
    apiBase: GATEWAY_API_BASE,
    slug: props.upstreamSlug || 'your-upstream',
  });
  const href: Partial<Record<GettingStartedStepId, string>> = {
    organization: '/organizations',
    project: props.orgId ? `/organizations/${props.orgId}` : '/organizations',
    upstream:
      props.orgId && props.projectId
        ? `/organizations/${props.orgId}/projects/${props.projectId}/upstreams`
        : undefined,
    bearer:
      props.orgId && props.projectId
        ? `/organizations/${props.orgId}/projects/${props.projectId}/upstreams`
        : undefined,
    apiKey:
      props.orgId && props.projectId
        ? `/organizations/${props.orgId}/projects/${props.projectId}`
        : undefined,
    analytics: '/monitoring/activity',
  };
  const actionLabel: Partial<Record<GettingStartedStepId, string>> = {
    organization: t('gettingStarted.openOrgs'),
    project: t('gettingStarted.openProject'),
    upstream: t('gettingStarted.openUpstreams'),
    bearer: t('gettingStarted.openUpstreams'),
    apiKey: t('gettingStarted.openKeys'),
    analytics: t('gettingStarted.openAnalytics'),
  };

  async function copy(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(id);
    } catch {
      setCopied(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('gettingStarted.title')}</CardTitle>
        <CardDescription>{t('gettingStarted.body')}</CardDescription>
        <p className="pt-1 text-xs text-muted">{t('learn.progressHint')}</p>
        <Link
          href="/learn/getting-started"
          className="inline-flex text-sm font-medium text-primary hover:underline"
        >
          {t('help.continueLearning')}
        </Link>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="space-y-2">
          {steps.map((step) => {
            const link = href[step.id];
            return (
              <li
                key={step.id}
                className="flex flex-col gap-2 rounded-md border border-border px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {t(STEP_LABEL[step.id])}
                  </p>
                  <p className="text-xs text-muted">
                    {step.id === 'bearer'
                      ? t('gettingStarted.optional')
                      : step.complete
                        ? t('gettingStarted.done')
                        : t('gettingStarted.todo')}
                    {step.id === 'analytics' &&
                    !canViewProjectAnalytics(props.role)
                      ? ` — ${t('gettingStarted.memberAnalytics')}`
                      : ''}
                  </p>
                </div>
                {step.showAction && link && actionLabel[step.id] ? (
                  <Link href={link}>
                    <Button size="sm" variant="secondary">
                      {actionLabel[step.id]}
                    </Button>
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ol>

        {props.role === 'OWNER' || props.role === 'ADMIN' ? (
          <p className="text-xs text-muted">{t('gettingStarted.bearerHint')}</p>
        ) : null}

        <div className="space-y-2">
          <p className="text-sm font-medium text-foreground">
            {t('gettingStarted.examplesTitle')}
          </p>
          <p className="text-xs text-muted">{t('gettingStarted.examplesBody')}</p>
          <p className="text-xs text-muted">{t('gettingStarted.proxiedExample')}</p>
          <ExampleBlock
            id="curl"
            label={t('gettingStarted.examplesTitle')}
            value={examples.curl}
            copied={copied === 'curl'}
            copyLabel={t('gettingStarted.copy')}
            copiedLabel={t('gettingStarted.copied')}
            onCopy={copy}
          />
          <ExampleBlock
            id="429"
            label={t('gettingStarted.example429')}
            value={examples.rateLimited}
            copied={copied === '429'}
            copyLabel={t('gettingStarted.copy')}
            copiedLabel={t('gettingStarted.copied')}
            onCopy={copy}
          />
          <ExampleBlock
            id="503"
            label={t('gettingStarted.example503')}
            value={examples.infrastructure}
            copied={copied === '503'}
            copyLabel={t('gettingStarted.copy')}
            copiedLabel={t('gettingStarted.copied')}
            onCopy={copy}
          />
        </div>
      </CardContent>
    </Card>
  );
}

function ExampleBlock(props: {
  id: string;
  label: string;
  value: string;
  copied: boolean;
  copyLabel: string;
  copiedLabel: string;
  onCopy: (id: string, value: string) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-foreground">{props.label}</p>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => props.onCopy(props.id, props.value)}
        >
          {props.copied ? props.copiedLabel : props.copyLabel}
        </Button>
      </div>
      <pre className="ltr-isolate overflow-x-auto rounded-md bg-muted/40 p-3 text-xs text-foreground">
        {props.value}
      </pre>
    </div>
  );
}
