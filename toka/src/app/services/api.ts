import axios from 'axios';
import { getEnv } from '../../lib/runtime-env';

export const API_URL = getEnv('VITE_API_URL') || 'http://localhost:8080/api/v1';

export const getGatewayOrigin = (): string => {
 // Suporta API_URL absoluto (http://...) e relativo (/api/v1)
 try {
 return new URL(API_URL, window.location.origin).origin;
 } catch {
 return window.location.origin;
 }
};

export const getWsUrl = (): string => {
 const envWs = getEnv('VITE_WS_URL');
 if (envWs) return envWs;

 const apiUrl = new URL(API_URL, window.location.origin);
 const gatewayOrigin = apiUrl.origin;
 const wsOrigin = gatewayOrigin.replace(/^http/i, 'ws');
 const apiPath = apiUrl.pathname.replace(/\/+$/, '');
 return `${wsOrigin}${apiPath}/ws`;
};

export const toGatewayUrl = (resourceUrl: string): string => {
 if (!resourceUrl) return '';
 try {
 const gatewayOrigin = getGatewayOrigin();
 const u = new URL(resourceUrl, gatewayOrigin); // suporta URL relativa

 // Se vier apontando para um host/porta interno (ex.: toca-core, localhost:8086), reescreve para o origin do gateway
 const isInternalHost = u.hostname.startsWith('toca-') || u.hostname === 'localhost' || u.hostname === '127.0.0.1';
 if (u.origin !== gatewayOrigin && isInternalHost) {
 const gw = new URL(gatewayOrigin);
 u.protocol = gw.protocol;
 u.host = gw.host;
 }
 return u.toString();
 } catch {
 return resourceUrl;
 }
};

export const withGatewayToken = (resourceUrl: string, token: string | null): string => {
 if (!resourceUrl || !token) return resourceUrl;
 try {
 const gatewayOrigin = getGatewayOrigin();
 const u = new URL(resourceUrl, gatewayOrigin);
 if (u.origin !== gatewayOrigin) return resourceUrl;
 if (u.searchParams.has('token')) return resourceUrl;
 u.searchParams.set('token', token);
 return u.toString();
 } catch {
 return resourceUrl;
 }
};

export const unwrapApiData = <T>(input: any): T => {
 if (input && typeof input === 'object' && 'data' in input) {
 if (input.data && typeof input.data === 'object' && 'data' in input.data) {
 return input.data.data;
 }
 return input.data;
 }
 return input;
};

let cachedAccessToken: string | null = null

// SESSION_HINT_KEY is a localStorage flag we set when login succeeds and
// clear on logout / failed refresh. It exists ONLY so the response
// interceptor can decide whether to attempt POST /auth/refresh on a 401.
//
// Why we need it: the refresh_token is HttpOnly (good — JS can't read it),
// but that means the frontend has no way to ask "do I plausibly have a
// session?". Without this hint, a freshly opened tab with no session would
// hit any 401 and immediately fire /auth/refresh, which the backend rejects
// with 400 "refresh token is required" because the cookie is missing.
// That's harmless but pollutes the console and burns one round-trip.
const SESSION_HINT_KEY = 'auth_has_session';

export const setAccessToken = (token: string | null) => {
 cachedAccessToken = token
 try {
   if (token) {
     localStorage.setItem(SESSION_HINT_KEY, '1');
   } else {
     localStorage.removeItem(SESSION_HINT_KEY);
   }
 } catch {
   // localStorage can throw in private mode / SSR; the in-memory cache
   // still works for the current tab.
 }
};

export const getAccessToken = (): string | null => {
 return cachedAccessToken
};

/** hasSessionHint returns true when a previous login was recorded in this
 *  browser. False on a fresh visit, after explicit logout, or after the
 *  refresh-token cookie is known to have failed. */
const hasSessionHint = (): boolean => {
 if (cachedAccessToken) return true;
 try {
   return localStorage.getItem(SESSION_HINT_KEY) === '1';
 } catch {
   return false;
 }
};

const isAuthEndpoint = (url: string | undefined): boolean => {
  const u = String(url ?? '')
  return /\/auth\/(login|register|refresh|otp|forgot-password|reset-password|invitations)\b/i.test(u)
}

const api = axios.create({
 baseURL: API_URL,
 withCredentials: true,
 timeout: 20000,
});

api.interceptors.request.use(
 async (config) => {
 const url = String(config.url ?? '')
 const skipAuthHeader = isAuthEndpoint(url)
 if (!skipAuthHeader) {
   const token = cachedAccessToken
   if (token) {
     config.headers.Authorization = `Bearer ${token}`
   }
 }
  try {
    const tenantId = localStorage.getItem('current_company_id')
    if (tenantId) {
      config.headers['X-Tenant-Id'] = tenantId
    }
  } catch {
  }
 if (import.meta.env.DEV && getEnv('VITE_API_DEBUG') === 'true') {
   config.headers['X-Debug'] = 'true';
 }
 return config;
 },
 (error) => {
    const status = error?.response?.status;
    if (typeof status === "number" && status >= 400 && status !== 401) {
      console.error("API Error:", status, error?.response?.config?.url);
    }
    return Promise.reject(error);
  }
);

api.interceptors.response.use(
 (response) => response,
 async (error) => {
 const originalRequest = error.config as (typeof error.config & { _retry?: boolean }) | undefined;
 if (!originalRequest) return Promise.reject(error);
 const status = error?.response?.status;
  const url = String(error?.response?.config?.url ?? "");
  const shouldLog = !(status === 400 && /\/auth\/refresh\b/i.test(url));
  if (shouldLog && typeof status === "number" && status >= 400 && status !== 401) {
    console.error("API Error:", status, url);
  }

 const isPortalRoute =
   typeof window !== 'undefined' && window.location.pathname.startsWith('/portal');

 if (isPortalRoute) {
   return Promise.reject(error);
 }

 if (error.response?.status === 401 && !originalRequest._retry && !isAuthEndpoint(originalRequest.url)) {
   originalRequest._retry = true;

   // Skip the refresh attempt entirely if we have no reason to believe a
   // session exists — fresh tab, post-logout, etc. The backend would
   // respond 400 "refresh token is required" which is harmless but burns
   // a round-trip and spams the console.
   if (!hasSessionHint()) {
     return Promise.reject(error);
   }

   try {
     const refreshResponse = await api.post<any>('/auth/refresh', {});
     const refreshData = refreshResponse.data?.data || refreshResponse.data;
     const newToken = refreshData?.access_token;
     if (!newToken) {
       throw new Error("No access token");
     }

     setAccessToken(newToken);
     originalRequest.headers = originalRequest.headers ?? {};
     originalRequest.headers.Authorization = `Bearer ${newToken}`;
     return api(originalRequest);
   } catch (err) {
     setAccessToken(null);
     localStorage.removeItem('current_company_id');
     window.location.href = '/login';
     return Promise.reject(err);
   }
 }

 return Promise.reject(error);
 }
);

export default api;
