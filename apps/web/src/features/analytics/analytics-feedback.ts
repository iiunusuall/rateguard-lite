/**
 * Shared analytics UI feedback classifiers (Phase 10.4).
 * Keep permission denial distinct from load failures.
 */

export type AnalyticsFeedbackKind = 'permission' | 'error' | null;

export function resolveAnalyticsFeedback(input: {
  forbidden: boolean;
  error: boolean;
}): AnalyticsFeedbackKind {
  if (input.forbidden) return 'permission';
  if (input.error) return 'error';
  return null;
}

/** Whether dashboard KPI/chart blocks should render (not skeleton / empty flash). */
export function shouldShowDashboardMetrics(input: {
  analyticsAllowed: boolean;
  contextReady: boolean;
  schemaMissing: boolean;
  metricsLoading: boolean;
  overviewIsError: boolean;
}): boolean {
  return (
    input.contextReady &&
    input.analyticsAllowed &&
    !input.schemaMissing &&
    !input.metricsLoading &&
    !input.overviewIsError
  );
}

export type ActivityPanelState =
  | 'loading'
  | 'error'
  | 'empty'
  | 'rows'
  | 'idle';

export function resolveActivityPanelState(input: {
  isLoading: boolean;
  isError: boolean;
  isSuccess: boolean;
  isFetching: boolean;
  itemCount: number;
}): ActivityPanelState {
  if (input.isLoading) return 'loading';
  if (input.isError) return 'error';
  if (input.isSuccess && input.itemCount === 0 && !input.isFetching) {
    return 'empty';
  }
  if (input.itemCount > 0) return 'rows';
  return 'idle';
}
