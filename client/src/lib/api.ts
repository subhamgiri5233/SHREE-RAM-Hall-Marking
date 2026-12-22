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
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (inMemoryAccessToken) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  const csrf = inMemoryCsrfToken || getCookieValue('srhm_csrf');
  if (csrf) {
    config.headers['X-CSRF-Token'] = csrf;
  }
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

export async function attemptTokenRefresh(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const csrf = inMemoryCsrfToken || getCookieValue('srhm_csrf');
      const res = await axios.post(
        `${API_BASE_URL}/auth/refresh`,
        {},
        {
          withCredentials: true,
          headers: csrf ? { 'X-CSRF-Token': csrf } : {},
        },
      );
      const nextToken = res.data?.data?.accessToken as string | undefined;
      const nextCsrf = res.data?.data?.csrfToken as string | undefined;
      if (nextToken) {
        setAccessToken(nextToken, nextCsrf ?? null);
        return nextToken;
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
