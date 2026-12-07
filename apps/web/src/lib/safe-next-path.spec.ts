import { describe, expect, it } from 'vitest';
import { safeNextPath } from './safe-next-path';

describe('safeNextPath', () => {
  it('allows relative app paths', () => {
    expect(safeNextPath('/invitations/accept?token=abc')).toBe(
      '/invitations/accept?token=abc',
    );
  });

  it('rejects open redirects', () => {
    expect(safeNextPath('https://evil.example')).toBeNull();
    expect(safeNextPath('//evil.example')).toBeNull();
    expect(safeNextPath('\\evil')).toBeNull();
  });
});
