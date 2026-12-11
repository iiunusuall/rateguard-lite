/**
 * App-shell session gate (RG-2026-08).
 * Keeps 401 → login redirect separate from recoverable non-401 failures.
 */
export type SessionShellState =
  | 'loading'
  | 'redirecting'
  | 'error'
  | 'ready';

export function resolveSessionShellState(input: {
  isPending: boolean;
  isFetching: boolean;
  hasData: boolean;
  errorStatus: number | null;
}): SessionShellState {
  if (input.hasData) {
    return 'ready';
  }
  // 401 must win over fetching so retry never paints a blank/error loop.
  if (input.errorStatus === 401) {
    return 'redirecting';
  }
  if (input.isPending || input.isFetching) {
    return 'loading';
  }
  // Non-401 failures and empty unexpected states: show recoverable UI.
  return 'error';
}

export function sessionErrorStatus(error: unknown): number | null {
  if (
    error &&
    typeof error === 'object' &&
    'status' in error &&
    typeof (error as { status: unknown }).status === 'number'
  ) {
    return (error as { status: number }).status;
  }
  return null;
}
