import { reportClientError } from "../../../shared/lib/errorDiagnostics";
import axios from 'axios';
import { getEnv } from '../../../lib/runtime-env';
import { publishApiMutation } from '../../../shared/lib/dataSync';
import { createHttpClient, createRefreshDedupe, unwrapData } from '../../../shared/services/httpClient';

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

const PORTAL_TOKEN_STORAGE_KEY = 'portal_access_token';

let portalAccessToken: string | null = null;
if (typeof window !== 'undefined') {
  try {
    portalAccessToken = window.localStorage.getItem(PORTAL_TOKEN_STORAGE_KEY);
  } catch {
    portalAccessToken = null;
  }
}

export const setPortalAccessToken = (token: string | null) => {
  portalAccessToken = token;
  if (typeof window !== 'undefined') {
    try {
      if (token) {
        window.localStorage.setItem(PORTAL_TOKEN_STORAGE_KEY, token);
      } else {
        window.localStorage.removeItem(PORTAL_TOKEN_STORAGE_KEY);
      }
    } catch {}
  }
};

export const getPortalAccessToken = (): string | null => portalAccessToken;

const isOnPortalLogin = () => typeof window !== 'undefined' && window.location.pathname === '/portal/login';

const doPortalRefresh = createRefreshDedupe(async () => {
  const response = await axios.post(`${API_URL}/auth/portal/refresh`, {}, { withCredentials: true });
  const data = response.data.data || response.data;
  const newToken = data.access_token;
  if (!newToken) throw new Error('No access token');
  return newToken as string;
});

const portalApi = createHttpClient({
  baseURL: API_URL,
  withCredentials: true,
  getAccessToken: getPortalAccessToken,
  setAccessToken: setPortalAccessToken,
  shouldRefresh: ({ error, originalRequest }) => {
    if (error.response?.status !== 401) return false;
    if (originalRequest._retry) return false;
    if (String(originalRequest.url ?? '').includes('/auth/otp/')) return false;
    if (String(originalRequest.url ?? '').includes('/auth/portal/refresh')) return false;
    return true;
  },
  refreshAccessToken: async () => {
    return doPortalRefresh();
  },
  onRefreshFailure: ({ originalRequest }) => {
    setPortalAccessToken(null);
    if (!originalRequest._silent && !isOnPortalLogin()) {
      window.location.href = '/portal/login';
    }
  },
});

portalApi.interceptors.response.use((response) => {
  publishApiMutation(response.config.method, response.config.url);
  return response;
}, (error) => {
  if (error.response?.status >= 400 && error.response?.status !== 401) reportClientError(error);
  return Promise.reject(error);
});

export const unwrapPortalData = unwrapData;

export default portalApi;
