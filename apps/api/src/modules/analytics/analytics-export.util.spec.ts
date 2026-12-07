import {
  ANALYTICS_EXPORT_MAX_ROWS,
  assertNoSecretsInExportPayload,
  buildAnalyticsCsv,
  escapeCsvField,
  sanitizeCsvCell,
  toAnalyticsExportRow,
} from './analytics-export.util';

describe('analytics export CSV helpers', () => {
  it('documents a bounded max row limit', () => {
    expect(ANALYTICS_EXPORT_MAX_ROWS).toBe(5000);
  });

  it('prefixes spreadsheet formula-injection starters', () => {
    expect(sanitizeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(sanitizeCsvCell('+1234')).toBe("'+1234");
    expect(sanitizeCsvCell('-1+1')).toBe("'-1+1");
    expect(sanitizeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(sanitizeCsvCell('\tTAB')).toBe("'\tTAB");
    expect(sanitizeCsvCell('/safe')).toBe('/safe');
  });

  it('escapes quotes and commas in CSV fields', () => {
    expect(escapeCsvField('a,b')).toBe('"a,b"');
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvField('=1+1')).toBe("'=1+1");
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(42)).toBe('42');
  });

  it('builds CSV with BOM, headers, and sanitized rows', () => {
    const csv = buildAnalyticsCsv([
      toAnalyticsExportRow({
        createdAt: '2026-01-01T00:00:00.000Z',
        category: 'SUCCESS',
        method: 'GET',
        path: '=1+1',
        statusCode: 200,
        latencyMs: 12,
        rateLimited: false,
        apiKey: { name: 'Primary', keyPrefix: 'rg_live_' },
        upstream: { name: 'Payments', slug: 'payments' },
      }),
    ]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('createdAt,category,method,path');
    expect(csv).toContain("'=1+1");
    expect(csv).toContain('Primary');
    expect(csv).toContain('rg_live_');
    expect(csv.toLowerCase()).not.toContain('rawkey');
    expect(csv.toLowerCase()).not.toContain('authorization');
    expect(assertNoSecretsInExportPayload(csv)).toBe(true);
  });

  it('maps event joins into flat export rows without secret fields', () => {
    const row = toAnalyticsExportRow({
      createdAt: new Date('2026-02-01T12:00:00.000Z'),
      category: 'RATE_LIMITED',
      method: 'POST',
      path: '/v1/items',
      statusCode: 429,
      latencyMs: null,
      rateLimited: true,
      apiKey: null,
      upstream: null,
      upstreamSlug: 'catalog',
    });
    expect(row).toEqual({
      createdAt: '2026-02-01T12:00:00.000Z',
      category: 'RATE_LIMITED',
      method: 'POST',
      path: '/v1/items',
      statusCode: 429,
      latencyMs: null,
      rateLimited: true,
      apiKeyName: null,
      apiKeyPrefix: null,
      upstreamName: null,
      upstreamSlug: 'catalog',
    });
    expect(Object.keys(row)).not.toContain('apiKeyId');
    expect(JSON.stringify(row)).not.toMatch(/password|token|secret|rawKey/i);
  });
});
