import { describe, expect, it } from 'vitest';
import { exportActionLabel } from './export';

describe('analytics export client helpers', () => {
  it('keeps csv and json action labels explicit', () => {
    expect(exportActionLabel('csv')).toBe('csv');
    expect(exportActionLabel('json')).toBe('json');
  });
});
