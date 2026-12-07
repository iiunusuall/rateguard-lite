import { createHash, randomBytes } from 'crypto';

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function uniqueSlug(base: string, salt?: string): string {
  const normalized = slugify(base) || 'item';
  const suffix = (salt ?? randomBytes(4).toString('hex')).slice(0, 8);
  return `${normalized}-${suffix}`;
}

export function personalOrgSlug(userId: string): string {
  const hash = createHash('md5').update(userId).digest('hex').slice(0, 12);
  return `personal-${hash}`;
}
