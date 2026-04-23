import axios from 'axios';
import { getEnv } from '../../lib/runtime-env';

/**
 * Isolated axios instance for the client portal.
 *
 * Completely separate from the admin `api.ts`:
 *  - Own in-memory access token (never touches the admin token)
 *  - Own 401 interceptor (only redirects to /portal/login)
 *  - Own refresh flow (uses the same HTTP-only cookie, but the
 *    token lifecycle is independent on the frontend)
 */

export const API_URL = getEnv('VITE_API_URL') || 'http://localhost:8080/api/v1';

// ── Isolated token management ──

const PORTAL_TOKEN_STORAGE_KEY = 'portal_access_token';

let portalAccessToken: string | null = null;
if (typeof window !== 'undefined') {
  try {
    portalAccessToken = window.sessionStorage.getItem(PORTAL_TOKEN_STORAGE_KEY);
  } catch {
    portalAccessToken = null;
  }
}

export const setPortalAccessToken = (token: string | null) => {
  portalAccessToken = token;
  if (typeof window !== 'undefined') {
    try {
      if (token) {
        window.sessionStorage.setItem(PORTAL_TOKEN_STORAGE_KEY, token);
      } else {
        window.sessionStorage.removeItem(PORTAL_TOKEN_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
};

export const getPortalAccessToken = (): string | null => portalAccessToken;

// ── Axios instance ──

const portalApi = axios.create({
  baseURL: API_URL,
  withCredentials: true,
});

// Request: attach portal token
portalApi.interceptors.request.use((config) => {
  if (portalAccessToken) {
    config.headers.Authorization = `Bearer ${portalAccessToken}`;
  }
  return config;
});

// Response: handle 401 with refresh, redirect to portal login on failure
let portalRefreshPromise: Promise<string> | null = null;

const isOnPortalLogin = () =>
  typeof window !== 'undefined' && window.location.pathname === '/portal/login';

portalApi.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config as (typeof error.config & { _retry?: boolean; _silent?: boolean }) | undefined;
    if (!originalRequest) return Promise.reject(error);

    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/otp/') &&
      !originalRequest.url?.includes('/auth/portal/refresh')
    ) {
      originalRequest._retry = true;

      try {
        if (!portalRefreshPromise) {
          portalRefreshPromise = axios
            .post(`${API_URL}/auth/portal/refresh`, {}, { withCredentials: true })
            .then((response) => {
              const data = response.data.data || response.data;
              const newToken = data.access_token;
              setPortalAccessToken(newToken);
              return newToken as string;
            })
            .finally(() => {
              portalRefreshPromise = null;
            });
        }

        const newToken = await portalRefreshPromise;
        originalRequest.headers = originalRequest.headers ?? {};
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return portalApi(originalRequest);
      } catch {
        setPortalAccessToken(null);
        // Silent requests (initAuth probe) should not trigger a redirect —
        // the component will handle the unauthenticated state. Also don't
        // redirect if we're already on /portal/login, which would drop the
        // ?email=... query param and create a loop.
        if (!originalRequest._silent && !isOnPortalLogin()) {
          window.location.href = '/portal/login';
        }
        return Promise.reject(error);
      }
    }

    return Promise.reject(error);
  }
);

// ── Unwrap helper (same logic as api.ts) ──

export const unwrapPortalData = <T>(input: any): T => {
  if (input && typeof input === 'object' && 'data' in input) {
    if (input.data && typeof input.data === 'object' && 'data' in input.data) {
      return input.data.data;
    }
    return input.data;
  }
  return input;
};

export default portalApi;
