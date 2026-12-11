import type {
  AuthRegisterResponse,
  AuthSessionResponse,
  ForgotPasswordResponse,
  UserProfile,
} from '@rateguard/shared';
import { apiFetch } from '@/lib/api';

export function register(input: {
  email: string;
  password: string;
  name?: string;
}) {
  return apiFetch<AuthRegisterResponse>('/v1/auth/register', {
    method: 'POST',
    body: input,
  });
}

export function login(input: { email: string; password: string }) {
  return apiFetch<AuthSessionResponse>('/v1/auth/login', {
    method: 'POST',
    body: input,
  });
}

export function logout() {
  return apiFetch<{ message: string }>('/v1/auth/logout', { method: 'POST' });
}

export function fetchSession() {
  return apiFetch<{ user: AuthSessionResponse['user'] }>('/v1/auth/me');
}

export function forgotPassword(email: string) {
  return apiFetch<ForgotPasswordResponse>('/v1/auth/forgot-password', {
    method: 'POST',
    body: { email },
  });
}

export function resetPassword(input: { token: string; password: string }) {
  return apiFetch<{ message: string }>('/v1/auth/reset-password', {
    method: 'POST',
    body: input,
  });
}

export function fetchProfile() {
  return apiFetch<UserProfile>('/v1/me');
}

export function updateProfile(input: { name?: string }) {
  return apiFetch<UserProfile>('/v1/me', {
    method: 'PATCH',
    body: input,
  });
}
