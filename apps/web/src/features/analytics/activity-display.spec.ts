import { describe, expect, it } from 'vitest';
import {
  formatActivityApiKeyLabel,
  formatActivityUpstreamLabel,
} from './activity-display';

describe('activity-display', () => {
  it('formats API key with name and masked prefix only', () => {
    expect(
      formatActivityApiKeyLabel({
        id: 'k1',
        name: 'Showcase Key',
        keyPrefix: 'rg_live_abcd',
      }),
    ).toBe('Showcase Key (rg_live_abcd…)');
  });

  it('omits raw-looking material and falls back safely', () => {
    expect(formatActivityApiKeyLabel(null)).toBe('—');
    expect(
      formatActivityApiKeyLabel({ id: 'k2', name: 'Ops', keyPrefix: '' }),
    ).toBe('Ops');
    const raw = 'rg_live_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456';
    const label = formatActivityApiKeyLabel({
      id: 'k3',
      name: 'Masked',
      keyPrefix: 'rg_live_ABCD',
    });
    expect(label).toBe('Masked (rg_live_ABCD…)');
    expect(label).not.toContain(raw);
  });

  it('prefers upstream name then slug fields', () => {
    expect(
      formatActivityUpstreamLabel({
        upstream: { id: 'u1', name: 'Payments API', slug: 'payments' },
        upstreamSlug: 'payments',
      }),
    ).toBe('Payments API');
    expect(
      formatActivityUpstreamLabel({
        upstream: null,
        upstreamSlug: 'billing',
      }),
    ).toBe('billing');
    expect(
      formatActivityUpstreamLabel({
        upstream: null,
        upstreamSlug: null,
      }),
    ).toBe('—');
  });
});
