import {
  buildInviteUrl,
  generateInvitationToken,
  hashInvitationToken,
  invitationTokensEqual,
  normalizeInviteEmail,
} from './invitation.util';

describe('invitation.util', () => {
  it('normalizes emails for case and surrounding whitespace', () => {
    expect(normalizeInviteEmail('  Dev@Example.COM ')).toBe('dev@example.com');
    expect(normalizeInviteEmail('ADMIN@EXAMPLE.COM')).toBe('admin@example.com');
    expect(normalizeInviteEmail('\tuser@example.com\n')).toBe(
      'user@example.com',
    );
  });

  it('treats case and space variants as the same invite identity', () => {
    expect(normalizeInviteEmail('  A@B.com')).toBe(
      normalizeInviteEmail('a@b.com  '),
    );
  });

  it('hashes tokens deterministically and compares safely', () => {
    const token = generateInvitationToken();
    expect(token).toHaveLength(64);
    const hash = hashInvitationToken(token);
    expect(hash).toHaveLength(64);
    expect(invitationTokensEqual(hash, hashInvitationToken(token))).toBe(true);
    expect(invitationTokensEqual(hash, hashInvitationToken('other'))).toBe(
      false,
    );
  });

  it('builds invite URLs without leaking plaintext elsewhere', () => {
    expect(buildInviteUrl('http://localhost:3001/', 'abc123')).toBe(
      'http://localhost:3001/invitations/accept?token=abc123',
    );
  });
});
