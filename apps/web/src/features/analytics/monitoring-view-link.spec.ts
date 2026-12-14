import { describe, expect, it } from 'vitest';
import { buildMonitoringViewLink } from './monitoring-view-link';

const location = {
  origin: 'https://monitor.example.test:8443',
  pathname: '/internal/monitoring/errors',
  search: '?session=should-not-be-copied',
  hash: '#old-anchor',
};
const scope = { orgId: 'org-a', projectId: 'project-b', range: '7d' };

describe('buildMonitoringViewLink', () => {
  it('keeps the active scope, section, port, and deployment prefix only', () => {
    const link = buildMonitoringViewLink(location, scope);
    expect(link).toBe(
      'https://monitor.example.test:8443/internal/monitoring/errors?orgId=org-a&projectId=project-b&range=7d',
    );
  });

  it('does not preserve credentials even if the origin input includes them', () => {
    const link = buildMonitoringViewLink(
      { ...location, origin: 'https://test:fixture@monitor.example.test:8443' },
      scope,
    );
    expect(link).toBe(buildMonitoringViewLink(location, scope));
  });

  it('encodes project and organization values as single parameters', () => {
    const projectId = 'پروژه/&range=30d#later';
    const orgId = 'a+b / c';
    const link = new URL(
      buildMonitoringViewLink(location, { ...scope, orgId, projectId })!,
    );
    expect([...link.searchParams]).toEqual([
      ['orgId', orgId],
      ['projectId', projectId],
      ['range', '7d'],
    ]);
    expect(link.hash).toBe('');
  });

  it('does not interpret a double-slash pathname as a different host', () => {
    const link = new URL(
      buildMonitoringViewLink(
        { ...location, pathname: '//other.example.test/monitoring/errors' },
        scope,
      )!,
    );
    expect(link.origin).toBe(location.origin);
  });

  it.each([
    { orgId: '' },
    { projectId: ' ' },
    { range: '90d' },
  ])('does not create links with invalid or incomplete scope: %j', (invalid) => {
    expect(buildMonitoringViewLink(location, { ...scope, ...invalid })).toBeNull();
  });

  it.each(['null', 'file:///fixture', 'ftp://monitor.example.test'])(
    'does not create links from a non-HTTP origin: %s',
    (origin) => {
      expect(buildMonitoringViewLink({ ...location, origin }, scope)).toBeNull();
    },
  );
});
