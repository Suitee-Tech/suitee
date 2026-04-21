import axios from 'axios';

export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8080/api/v1';

export const getGatewayOrigin = (): string => {
 // Suporta API_URL absoluto (http://...) e relativo (/api/v1)
 try {
 return new URL(API_URL, window.location.origin).origin;
 } catch {
 return window.location.origin;
 }
};

export const getWsUrl = (): string => {
 const envWs = import.meta.env.VITE_WS_URL;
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

export const unwrapApiData = <T>(input: any): T => {
 if (input && typeof input === 'object' && 'data' in input) {
 if (input.data && typeof input.data === 'object' && 'data' in input.data) {
 return input.data.data;
 }
 return input.data;
 }
 return input;
};

// --- In-memory token management ---
// Access tokens are NEVER stored in localStorage — only in memory.
// Refresh tokens are sent via HTTP-only cookie by the backend.
let accessToken: string | null = null;

export const setAccessToken = (token: string | null) => {
 accessToken = token;
};

export const getAccessToken = (): string | null => accessToken;

const api = axios.create({
 baseURL: API_URL,
 withCredentials: true, // Send HTTP-only cookies (refresh_token) with every request
});

// Request interceptor to add auth token from memory
api.interceptors.request.use(
 (config) => {
 if (accessToken) {
 config.headers.Authorization = `Bearer ${accessToken}`;
 }
 if (import.meta.env.DEV && import.meta.env.VITE_API_DEBUG === 'true') {
   config.headers['X-Debug'] = 'true';
 }
 return config;
 },
 (error) => {
    if (error.response) {
      // Avoid spamming the console with 403 or 404 errors during initial load
      if (error.response.status !== 403 && error.response.status !== 404) {
        console.error('API Error:', error.response.status, error.response.config.url);
      }
    }
    return Promise.reject(error);
  }
);

let refreshPromise: Promise<string> | null = null;

api.interceptors.response.use(
 (response) => response,
 async (error) => {
 const originalRequest = error.config as (typeof error.config & { _retry?: boolean }) | undefined;
 if (!originalRequest) return Promise.reject(error);

 // Portal routes use a separate axios instance (portal-api.ts) with its own
 // refresh lifecycle. The admin interceptor must not fire on /portal/* or it
 // will race the portal for the shared refresh-token cookie and kill the
 // portal session.
 const isPortalRoute =
   typeof window !== 'undefined' && window.location.pathname.startsWith('/portal');

 if (isPortalRoute) {
   return Promise.reject(error);
 }

 if (error.response?.status === 401 && !originalRequest._retry && !originalRequest.url?.includes('/auth/login')) {
 originalRequest._retry = true;

 try {
 if (!refreshPromise) {
 // Refresh token is sent automatically as HTTP-only cookie (withCredentials: true)
 // No need to send it in the body
 refreshPromise = axios
 .post(`${API_URL}/auth/refresh`, {}, { withCredentials: true })
 .then((response) => {
 const data = response.data.data || response.data;
 const newAccessToken = data.access_token;
 setAccessToken(newAccessToken);
 return newAccessToken as string;
 })
 .finally(() => {
 refreshPromise = null;
 });
 }

 const newToken = await refreshPromise;
 originalRequest.headers = originalRequest.headers ?? {};
 originalRequest.headers.Authorization = `Bearer ${newToken}`;
 return api(originalRequest);
 } catch (refreshError) {
      setAccessToken(null);
      localStorage.removeItem('current_company_id');
      window.location.href = '/login';
      return Promise.reject(refreshError);
    }
 }

 return Promise.reject(error);
 }
);

export default api;
