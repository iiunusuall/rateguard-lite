import { describe, expect, it } from 'vitest';
import { densifyTrafficPoints, type TrafficChartPoint } from './traffic-chart';

describe('densifyTrafficPoints', () => {
  it('fills missing buckets with zeros without inventing traffic', () => {
    const points: TrafficChartPoint[] = [
      {
        timestamp: '2026-12-07T20:00:00.000Z',
        label: '20:00',
        total: 39,
        successful: 32,
        failed: 7,
        rateLimited: 0,
      },
      {
        timestamp: '2026-12-07T21:00:00.000Z',
        label: '21:00',
        total: 10,
        successful: 10,
        failed: 0,
        rateLimited: 0,
      },
    ];

    const densified = densifyTrafficPoints(
      points,
      '2026-12-07T18:00:00.000Z',
      '2026-12-07T21:30:00.000Z',
      1,
      'en',
    );

    expect(densified).toHaveLength(4);
    expect(densified[0]).toMatchObject({
      timestamp: '2026-12-07T18:00:00.000Z',
      total: 0,
      successful: 0,
      failed: 0,
      rateLimited: 0,
    });
    expect(densified[2].total).toBe(39);
    expect(densified[3].total).toBe(10);
    expect(densified.reduce((sum, point) => sum + point.total, 0)).toBe(49);
  });

  it('returns original points when empty or missing bucket metadata', () => {
    expect(
      densifyTrafficPoints([], '2026-12-07T00:00:00.000Z', '2026-12-08T00:00:00.000Z', 1, 'en'),
    ).toEqual([]);

    const single: TrafficChartPoint[] = [
      {
        timestamp: '2026-12-07T20:00:00.000Z',
        label: '20:00',
        total: 5,
        successful: 5,
        failed: 0,
        rateLimited: 0,
      },
    ];
    expect(
      densifyTrafficPoints(single, undefined, undefined, 1, 'en'),
    ).toEqual(single);
  });
});
