export type AuditDateBounds = { from?: string; to?: string };

const CALENDAR_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function isoLocalDay(day: string, offset: number): string | null {
  const match = CALENDAR_DAY.exec(day);
  if (!match) return null;
  const [year, month, date] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  // Validate on the local calendar before moving to the next day. Starting
  // at noon also avoids most clock changes and handles years below 100.
  const local = new Date(2000, 0, 1, 12);
  local.setFullYear(year, month, date);
  if (local.getFullYear() !== year || local.getMonth() !== month || local.getDate() !== date) {
    return null;
  }
  local.setDate(local.getDate() + offset);
  local.setHours(0, 0, 0, 0);
  const iso = local.toISOString();
  return /^\d{4}-/.test(iso) ? iso : null;
}

export function buildAuditDateRange(fromDay: string, throughDay: string): AuditDateBounds | null {
  const from = fromDay ? isoLocalDay(fromDay, 0) : undefined;
  const to = throughDay ? isoLocalDay(throughDay, 1) : undefined;
  if (from === null || to === null || (fromDay && throughDay && fromDay > throughDay)) return null;
  if (from && to && from >= to) return null;
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) };
}
