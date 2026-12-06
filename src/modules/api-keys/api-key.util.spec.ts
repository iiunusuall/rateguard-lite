import { generateRawApiKey, hashApiKey } from './api-key.util';

describe('api-key.util', () => {
  it('generates keys with expected prefix format', () => {
    const { rawKey, keyPrefix } = generateRawApiKey();
    expect(rawKey.startsWith('rg_live_')).toBe(true);
    expect(keyPrefix).toBe(rawKey.slice(0, 16));
  });

  it('hashes deterministically', () => {
    const raw = 'rg_live_testkey';
    expect(hashApiKey(raw)).toBe(hashApiKey(raw));
    expect(hashApiKey(raw)).not.toBe(raw);
  });
});
