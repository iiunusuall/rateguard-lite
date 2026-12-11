import { describe, expect, it } from 'vitest';
import {
  resolveActivityPanelState,
  resolveAnalyticsFeedback,
  shouldShowDashboardMetrics,
} from './analytics-feedback';

describe('resolveAnalyticsFeedback', () => {
  it('prefers permission over generic error when both are set', () => {
    expect(
      resolveAnalyticsFeedback({ forbidden: true, error: true }),
    ).toBe('permission');
  });

  it('returns error for non-forbidden failures', () => {
    expect(
      resolveAnalyticsFeedback({ forbidden: false, error: true }),
    ).toBe('error');
  });

  it('returns null when neither flag is set', () => {
    expect(
      resolveAnalyticsFeedback({ forbidden: false, error: false }),
    ).toBeNull();
  });
});

describe('shouldShowDashboardMetrics', () => {
  const ready = {
    analyticsAllowed: true,
    contextReady: true,
    schemaMissing: false,
    metricsLoading: false,
    overviewIsError: false,
  };

  it('shows metrics when loaded successfully', () => {
    expect(shouldShowDashboardMetrics(ready)).toBe(true);
  });

  it('hides metrics while initial queries are loading', () => {
    expect(
      shouldShowDashboardMetrics({ ...ready, metricsLoading: true }),
    ).toBe(false);
  });

  it('hides metrics on overview error (avoids empty flash)', () => {
    expect(
      shouldShowDashboardMetrics({ ...ready, overviewIsError: true }),
    ).toBe(false);
  });

  it('hides metrics when schema is missing', () => {
    expect(
      shouldShowDashboardMetrics({ ...ready, schemaMissing: true }),
    ).toBe(false);
  });

  it('hides metrics when analytics are not allowed', () => {
    expect(
      shouldShowDashboardMetrics({ ...ready, analyticsAllowed: false }),
    ).toBe(false);
  });
});

describe('resolveActivityPanelState', () => {
  it('shows loading before first success', () => {
    expect(
      resolveActivityPanelState({
        isLoading: true,
        isError: false,
        isSuccess: false,
        isFetching: true,
        itemCount: 0,
      }),
    ).toBe('loading');
  });

  it('shows error with retry opportunity', () => {
    expect(
      resolveActivityPanelState({
        isLoading: false,
        isError: true,
        isSuccess: false,
        isFetching: false,
        itemCount: 0,
      }),
    ).toBe('error');
  });

  it('shows empty only after a successful fetch with zero rows', () => {
    expect(
      resolveActivityPanelState({
        isLoading: false,
        isError: false,
        isSuccess: true,
        isFetching: false,
        itemCount: 0,
      }),
    ).toBe('empty');
  });

  it('does not treat in-flight refetch of empty as empty', () => {
    expect(
      resolveActivityPanelState({
        isLoading: false,
        isError: false,
        isSuccess: true,
        isFetching: true,
        itemCount: 0,
      }),
    ).toBe('idle');
  });

  it('shows rows when items are present', () => {
    expect(
      resolveActivityPanelState({
        isLoading: false,
        isError: false,
        isSuccess: true,
        isFetching: false,
        itemCount: 3,
      }),
    ).toBe('rows');
  });
});
