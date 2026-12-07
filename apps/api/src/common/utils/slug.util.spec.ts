import { personalOrgSlug, slugify, uniqueSlug } from './slug.util';

describe('slug utils', () => {
  it('slugifies names', () => {
    expect(slugify('Acme Corp!')).toBe('acme-corp');
  });

  it('builds unique slugs', () => {
    expect(uniqueSlug('Acme', 'abcd1234')).toBe('acme-abcd1234');
  });

  it('builds personal org slugs', () => {
    expect(personalOrgSlug('user-123')).toMatch(/^personal-[a-f0-9]{12}$/);
  });
});
