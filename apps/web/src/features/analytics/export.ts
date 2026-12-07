import { API_URL, ApiError } from '@/lib/api';
import type { AnalyticsRangePreset } from './api';

export type AnalyticsExportFormat = 'csv' | 'json';

function filenameFromDisposition(header: string | null, fallback: string) {
  if (!header) return fallback;
  const utfMatch = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1]);
    } catch {
      return utfMatch[1];
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1] ?? fallback;
}

/** Authenticated blob download for analytics export endpoints. */
export async function downloadAnalyticsExport(input: {
  orgId: string;
  projectId: string;
  range: AnalyticsRangePreset;
  format: AnalyticsExportFormat;
}): Promise<{ filename: string; truncated: boolean; returned: number }> {
  const query = new URLSearchParams({
    format: input.format,
    range: input.range,
  });
  const response = await fetch(
    `${API_URL}/v1/organizations/${input.orgId}/projects/${input.projectId}/analytics/export?${query}`,
    {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: input.format === 'csv' ? 'text/csv' : 'application/json' },
    },
  );

  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    throw new ApiError(
      response.status,
      body as never,
      `Export failed (${response.status})`,
    );
  }

  const blob = await response.blob();
  const filename = filenameFromDisposition(
    response.headers.get('Content-Disposition'),
    `rateguard-analytics.${input.format}`,
  );
  const truncated = response.headers.get('X-Export-Truncated') === 'true';
  const returned = Number(response.headers.get('X-Export-Returned') ?? '0');

  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  return { filename, truncated, returned };
}

export function exportActionLabel(
  format: AnalyticsExportFormat,
): 'csv' | 'json' {
  return format;
}
