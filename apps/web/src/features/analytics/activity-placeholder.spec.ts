import { describe, expect, it } from 'vitest';
import { keepActivityPlaceholder } from './activity-placeholder';

type Page = { items: Array<{ id: string }>; total: number; pageSize: number };

const pageA: Page = {
  items: [{ id: 'a1' }],
  total: 1,
  pageSize: 20,
};

const pageB: Page = {
  items: [{ id: 'b1' }],
  total: 1,
  pageSize: 20,
};

describe('keepActivityPlaceholder (RG-2026-09)', () => {
  it('retains previous rows when only the page changes within the same scope', () => {
    const kept = keepActivityPlaceholder({
      previousData: pageA,
      previousQueryKey: [
        'analytics',
        'activity',
        'org-1',
        'proj-1',
        '24h',
        1,
      ],
      orgId: 'org-1',
      projectId: 'proj-1',
      range: '24h',
    });
    expect(kept).toBe(pageA);
  });

  it('drops previous rows when the organization changes', () => {
    expect(
      keepActivityPlaceholder({
        previousData: pageA,
        previousQueryKey: [
          'analytics',
          'activity',
          'org-1',
          'proj-1',
          '24h',
          1,
        ],
        orgId: 'org-2',
        projectId: 'proj-1',
        range: '24h',
      }),
    ).toBeUndefined();
  });

  it('drops previous rows when the project changes', () => {
    expect(
      keepActivityPlaceholder({
        previousData: pageA,
        previousQueryKey: [
          'analytics',
          'activity',
          'org-1',
          'proj-1',
          '24h',
          1,
        ],
        orgId: 'org-1',
        projectId: 'proj-2',
        range: '24h',
      }),
    ).toBeUndefined();
  });

  it('drops previous rows when the date range / filter scope changes', () => {
    expect(
      keepActivityPlaceholder({
        previousData: pageA,
        previousQueryKey: [
          'analytics',
          'activity',
          'org-1',
          'proj-1',
          '24h',
          1,
        ],
        orgId: 'org-1',
        projectId: 'proj-1',
        range: '7d',
      }),
    ).toBeUndefined();
  });

  it('never retains rows from a different response status', () => {
    const scope = {
      previousData: pageA,
      previousQueryKey: ['analytics', 'activity', 'org-1', 'proj-1', '24h', 1, '429'],
      orgId: 'org-1',
      projectId: 'proj-1',
      range: '24h',
    };
    expect(keepActivityPlaceholder({ ...scope, status: '429' })).toBe(pageA);
    expect(keepActivityPlaceholder({ ...scope, status: '5xx' })).toBeUndefined();
    expect(keepActivityPlaceholder(scope)).toBeUndefined();
  });

  it('returns undefined with no previous data (initial / empty loading path)', () => {
    expect(
      keepActivityPlaceholder({
        previousData: undefined,
        previousQueryKey: [
          'analytics',
          'activity',
          'org-1',
          'proj-1',
          '24h',
          1,
        ],
        orgId: 'org-1',
        projectId: 'proj-1',
        range: '24h',
      }),
    ).toBeUndefined();
  });

  it('ignores unrelated query keys', () => {
    expect(
      keepActivityPlaceholder({
        previousData: pageB,
        previousQueryKey: ['analytics', 'overview', 'org-1', 'proj-1', '24h'],
        orgId: 'org-1',
        projectId: 'proj-1',
        range: '24h',
      }),
    ).toBeUndefined();
  });
});
