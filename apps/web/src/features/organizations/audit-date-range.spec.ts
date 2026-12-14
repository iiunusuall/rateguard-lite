import { describe, expect, it } from 'vitest';
import { buildAuditDateRange } from './audit-date-range';

describe('audit date range', () => {
  it('uses the entire local calendar day for a one-day range', () => {
    expect(buildAuditDateRange('2026-03-08', '2026-03-08')).toEqual({
      from: new Date(2026, 2, 8).toISOString(),
      to: new Date(2026, 2, 9).toISOString(),
    });
  });

  it('supports either endpoint without inventing the other', () => {
    expect(buildAuditDateRange('', '')).toEqual({});
    expect(buildAuditDateRange('2026-12-31', '')).toEqual({
      from: new Date(2026, 11, 31).toISOString(),
    });
    expect(buildAuditDateRange('', '2026-12-31')).toEqual({
      to: new Date(2027, 0, 1).toISOString(),
    });
  });

  it.each([
    ['2026-02-29', ''],
    ['', '2026-04-31'],
    ['2026-02-01', '2026-01-31'],
    ['2026-1-01', ''],
    ['10000-01-01', ''],
  ])('rejects invalid bounds %s and %s', (from, through) => {
    expect(buildAuditDateRange(from, through)).toBeNull();
  });
});
