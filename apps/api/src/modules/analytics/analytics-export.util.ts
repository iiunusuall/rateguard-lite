/** Maximum rows returned by a single analytics export request. */
export const ANALYTICS_EXPORT_MAX_ROWS = 5000;

export type AnalyticsExportRow = {
  createdAt: string;
  category: string;
  method: string;
  path: string;
  statusCode: number;
  latencyMs: number | null;
  rateLimited: boolean;
  apiKeyName: string | null;
  apiKeyPrefix: string | null;
  upstreamName: string | null;
  upstreamSlug: string | null;
};

export const ANALYTICS_EXPORT_CSV_HEADERS = [
  'createdAt',
  'category',
  'method',
  'path',
  'statusCode',
  'latencyMs',
  'rateLimited',
  'apiKeyName',
  'apiKeyPrefix',
  'upstreamName',
  'upstreamSlug',
] as const;

/**
 * Neutralize spreadsheet formula injection for CSV cells.
 * Prefix dangerous leading characters so Excel/Sheets treat the value as text.
 */
export function sanitizeCsvCell(value: string): string {
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

/** RFC-style CSV field escaping with formula-injection protection. */
export function escapeCsvField(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  const raw = String(value);
  const safe = sanitizeCsvCell(raw);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function toAnalyticsExportRow(input: {
  createdAt: string | Date;
  category: string;
  method: string;
  path: string;
  statusCode: number;
  latencyMs: number | null;
  rateLimited: boolean;
  apiKey?: { name: string; keyPrefix: string } | null;
  upstream?: { name: string; slug: string } | null;
  upstreamSlug?: string | null;
}): AnalyticsExportRow {
  return {
    createdAt:
      typeof input.createdAt === 'string'
        ? input.createdAt
        : input.createdAt.toISOString(),
    category: input.category,
    method: input.method,
    path: input.path,
    statusCode: input.statusCode,
    latencyMs: input.latencyMs,
    rateLimited: input.rateLimited,
    apiKeyName: input.apiKey?.name ?? null,
    apiKeyPrefix: input.apiKey?.keyPrefix ?? null,
    upstreamName: input.upstream?.name ?? null,
    upstreamSlug: input.upstream?.slug ?? input.upstreamSlug ?? null,
  };
}

export function buildAnalyticsCsv(rows: AnalyticsExportRow[]): string {
  const lines = [
    ANALYTICS_EXPORT_CSV_HEADERS.join(','),
    ...rows.map((row) =>
      ANALYTICS_EXPORT_CSV_HEADERS.map((header) =>
        escapeCsvField(row[header]),
      ).join(','),
    ),
  ];
  // UTF-8 BOM helps Excel open non-ASCII paths correctly.
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function assertNoSecretsInExportPayload(payload: string): boolean {
  const lower = payload.toLowerCase();
  const banned = [
    'authorization:',
    'bearer ',
    'smtp_pass',
    'password=',
    'rawkey',
    'tokenhash',
    'jwt_secret',
  ];
  return !banned.some((needle) => lower.includes(needle));
}
