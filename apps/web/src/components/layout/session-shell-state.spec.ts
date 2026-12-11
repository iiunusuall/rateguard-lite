import { describe, expect, it } from 'vitest';
import {
  resolveSessionShellState,
  sessionErrorStatus,
} from './session-shell-state';

describe('resolveSessionShellState (RG-2026-08)', () => {
  it('shows loading while the initial session request is pending', () => {
    expect(
      resolveSessionShellState({
        isPending: true,
        isFetching: true,
        hasData: false,
        errorStatus: null,
      }),
    ).toBe('loading');
  });

  it('treats 401 without session data as redirecting (not retry UI)', () => {
    expect(
      resolveSessionShellState({
        isPending: false,
        isFetching: false,
        hasData: false,
        errorStatus: 401,
      }),
    ).toBe('redirecting');
  });

  it('does not offer retry UI while a 401 redirect is in flight', () => {
    expect(
      resolveSessionShellState({
        isPending: false,
        isFetching: true,
        hasData: false,
        errorStatus: 401,
      }),
    ).toBe('redirecting');
  });

  it('shows a recoverable error for non-401 session failures', () => {
    expect(
      resolveSessionShellState({
        isPending: false,
        isFetching: false,
        hasData: false,
        errorStatus: 503,
      }),
    ).toBe('error');
    expect(
      resolveSessionShellState({
        isPending: false,
        isFetching: false,
        hasData: false,
        errorStatus: 500,
      }),
    ).toBe('error');
    expect(
      resolveSessionShellState({
        isPending: false,
        isFetching: false,
        hasData: false,
        errorStatus: null,
      }),
    ).toBe('error');
  });

  it('shows loading again while retrying after a non-401 failure', () => {
    expect(
      resolveSessionShellState({
        isPending: false,
        isFetching: true,
        hasData: false,
        errorStatus: 503,
      }),
    ).toBe('loading');
  });

  it('stays ready after a successful session load', () => {
    expect(
      resolveSessionShellState({
        isPending: false,
        isFetching: false,
        hasData: true,
        errorStatus: null,
      }),
    ).toBe('ready');
  });

  it('keeps ready when refetch fails but cached session remains', () => {
    expect(
      resolveSessionShellState({
        isPending: false,
        isFetching: false,
        hasData: true,
        errorStatus: 503,
      }),
    ).toBe('ready');
  });
});

describe('sessionErrorStatus', () => {
  it('reads ApiError-like status codes without exposing message bodies', () => {
    expect(sessionErrorStatus({ status: 401, message: 'secret' })).toBe(401);
    expect(sessionErrorStatus({ status: 503 })).toBe(503);
    expect(sessionErrorStatus(new Error('boom'))).toBeNull();
    expect(sessionErrorStatus(null)).toBeNull();
  });
});
