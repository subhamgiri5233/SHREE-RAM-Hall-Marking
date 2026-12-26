import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { getCookieValue } from './utils';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

/**
 * SECURITY: Access tokens are held strictly in JavaScript memory.
 * They are NEVER stored in localStorage or sessionStorage.
 */
let inMemoryAccessToken: string | null = null;
let inMemoryCsrfToken: string | null = null;
let onAuthExpiredCallback: (() => void) | null = null;

export function setAccessToken(token: string | null, csrfToken?: string | null) {
  inMemoryAccessToken = token;
  if (csrfToken !== undefined) inMemoryCsrfToken = csrfToken;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setOnAuthExpired(cb: () => void) {
  onAuthExpiredCallback = cb;
}

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 30_000,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (inMemoryAccessToken) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  config.headers['X-Requested-With'] = 'XMLHttpRequest';
  const csrf = inMemoryCsrfToken || getCookieValue('srhm_csrf');
  if (csrf) {
    config.headers['X-CSRF-Token'] = csrf;
  }
  return config;
});

export interface RefreshSessionResult {
  accessToken: string;
  user?: unknown;
}

let refreshPromise: Promise<RefreshSessionResult | null> | null = null;

export async function attemptTokenRefreshWithUser(): Promise<RefreshSessionResult | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const csrf = inMemoryCsrfToken || getCookieValue('srhm_csrf');
      const res = await axios.post(
        `${API_BASE_URL}/auth/refresh`,
        {},
        {
          withCredentials: true,
          timeout: 65_000,
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
            ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
          },
        },
      );
      const nextToken = res.data?.data?.accessToken as string | undefined;
      const nextCsrf = res.data?.data?.csrfToken as string | undefined;
      const nextUser = res.data?.data?.user;
      if (nextToken) {
        setAccessToken(nextToken, nextCsrf ?? null);
        return { accessToken: nextToken, user: nextUser };
      }
      return null;
    } catch {
      setAccessToken(null, null);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function attemptTokenRefresh(): Promise<string | null> {
  const result = await attemptTokenRefreshWithUser();
  return result?.accessToken ?? null;
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
    const isAuthRoute = original?.url?.includes('/auth/login') || original?.url?.includes('/auth/refresh');

    if (error.response?.status === 401 && original && !original._retry && !isAuthRoute) {
      original._retry = true;
      const refreshed = await attemptTokenRefresh();
      if (refreshed) {
        original.headers.Authorization = `Bearer ${refreshed}`;
        return api(original);
      }
      onAuthExpiredCallback?.();
    }
    return Promise.reject(error);
  },
);
