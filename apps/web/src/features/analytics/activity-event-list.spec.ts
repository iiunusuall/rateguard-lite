import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AnalyticsActivityItem } from '@rateguard/shared';
import { en } from '@/i18n/messages/en';
import { getMessage, type MessageKey } from '@/i18n/utils';
import { ActivityEventList } from './activity-event-list';

const item: AnalyticsActivityItem = {
  id: 'evt-1',
  method: 'GET',
  path: '/v1/demo',
  statusCode: 204,
  category: 'SUCCESS',
  latencyMs: 12,
  rateLimited: false,
  upstreamSlug: 'billing',
  createdAt: '2026-12-12T12:00:00.000Z',
  apiKey: { id: 'key-1', name: 'prod', keyPrefix: 'rg_live' },
  upstream: { id: 'up-1', name: 'Billing', slug: 'billing' },
};

function t(key: MessageKey) {
  return getMessage(en, key);
}

describe('activity compact rows', () => {
  it('renders time, method, status, and path in the narrow layout', () => {
    const html = renderToStaticMarkup(
      createElement(ActivityEventList, {
        items: [item],
        t,
        formatDate: (value: string) => value,
        formatNumber: (value: number) => String(value),
      }),
    );
    const fullAt = html.indexOf('data-activity-layout="full"');
    const compact = html.slice(
      html.indexOf('data-activity-layout="compact"'),
      fullAt,
    );

    expect(html).toContain('class="space-y-3 sm:hidden"');
    expect(html).toContain('class="hidden sm:block"');
    expect(compact).toContain('2026-12-12T12:00:00.000Z');
    expect(compact).toContain('GET');
    expect(compact).toContain('/v1/demo');
    expect(compact).toContain('204');
    expect(compact).toContain('prod (rg_live…)');
    expect(html.slice(fullAt)).toContain('min-w-[56rem]');
  });
});
