/**
 * Client-side lesson completion stored in localStorage.
 * This tracks LEARNING progress only (which help articles the user finished).
 * It is NOT health status, ops probes, upstream health, or any server-side signal.
 */

const PROGRESS_KEY_PREFIX = 'rg.learn.progress';

function progressStorageKey(userId: string): string {
  return `${PROGRESS_KEY_PREFIX}.${userId}`;
}

export type LearnProgressMap = Record<string, true>;

function safeParse(raw: string | null): LearnProgressMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: LearnProgressMap = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (value === true) out[key] = true;
    }
    return out;
  } catch {
    return {};
  }
}

/** Read completed article ids for a signed-in user. SSR-safe: returns {} on the server. */
export function read(userId: string): LearnProgressMap {
  if (typeof window === 'undefined' || !userId) return {};
  return safeParse(window.localStorage.getItem(progressStorageKey(userId)));
}

/** Mark one learn article as completed for this user. */
export function mark(userId: string, articleId: string): void {
  if (typeof window === 'undefined' || !userId || !articleId) return;
  const current = read(userId);
  if (current[articleId]) return;
  const next: LearnProgressMap = { ...current, [articleId]: true };
  window.localStorage.setItem(progressStorageKey(userId), JSON.stringify(next));
}

export function isComplete(userId: string, articleId: string): boolean {
  return read(userId)[articleId] === true;
}

/** Count how many of the given article ids are marked complete (defaults to all keys in storage). */
export function countCompleted(
  userId: string,
  articleIds?: readonly string[],
): number {
  const map = read(userId);
  if (articleIds) {
    return articleIds.reduce((n, id) => n + (map[id] ? 1 : 0), 0);
  }
  return Object.keys(map).length;
}