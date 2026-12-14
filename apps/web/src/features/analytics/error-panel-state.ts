import { ApiError } from '@/lib/api';

type PanelQuerySnapshot = {
  data: unknown;
  error: unknown;
  isError: boolean;
};

function isTransient(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof ApiError && error.status >= 500 && error.status <= 599)
  );
}

export function classifyErrorPanel({ data, error, isError }: PanelQuerySnapshot) {
  if (
    error instanceof ApiError &&
    (error.status === 401 || error.status === 403)
  ) {
    return 'forbidden';
  }

  if (isError) {
    if (data !== undefined && isTransient(error)) return 'stale';
    if (error instanceof ApiError && error.status === 503) return 'unavailable';
    return 'error';
  }

  return data === undefined ? 'loading' : 'ready';
}

export function retryErrorPanel(failureCount: number, error: unknown) {
  return failureCount < 1 && isTransient(error);
}
