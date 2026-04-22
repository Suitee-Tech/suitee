import axios from 'axios';
import { supabase } from '../../lib/supabase';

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

// Access tokens are managed by Supabase now.


let cachedAccessToken: string | null = null

export const setAccessToken = (token: string | null) => {
 cachedAccessToken = token
};

export const getAccessToken = (): string | null => {
 return cachedAccessToken
};

const safeGetSession = async (timeoutMs = 1500) => {
  try {
    const res = await Promise.race([
      supabase.auth.getSession(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ])
    if (!res) return null
    return res.data.session
  } catch {
    return null
  }
}

const api = axios.create({
 baseURL: API_URL,
 withCredentials: true,
 timeout: 20000,
});

// Request interceptor to add auth token from Supabase
api.interceptors.request.use(
 async (config) => {
 const url = String(config.url ?? '')
 const skipAuthHeader = /\/auth\/(login|register|otp|reset-password|invitations)\b/i.test(url)
 if (!skipAuthHeader) {
   const token = cachedAccessToken
   if (token) {
     config.headers.Authorization = `Bearer ${token}`
   } else {
     const session = await safeGetSession()
     if (session?.access_token) {
       cachedAccessToken = session.access_token
       config.headers.Authorization = `Bearer ${session.access_token}`
     }
   }
 }
 if (import.meta.env.DEV && import.meta.env.VITE_API_DEBUG === 'true') {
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
    return Promise.reject(error);
  }
);

api.interceptors.response.use(
 (response) => response,
 async (error) => {
 const originalRequest = error.config as (typeof error.config & { _retry?: boolean }) | undefined;
 if (!originalRequest) return Promise.reject(error);
 const status = error?.response?.status;
 if (typeof status === "number" && status >= 400 && status !== 401) {
   console.error("API Error:", status, error?.response?.config?.url);
 }

 const isPortalRoute =
   typeof window !== 'undefined' && window.location.pathname.startsWith('/portal');

 if (isPortalRoute) {
   return Promise.reject(error);
 }

 if (error.response?.status === 401 && !originalRequest._retry && !originalRequest.url?.includes('/auth/login')) {
   originalRequest._retry = true;

   try {
     const { data, error: refreshError } = await supabase.auth.refreshSession();
     if (refreshError || !data.session) {
       throw refreshError || new Error("No session");
     }

     cachedAccessToken = data.session.access_token
     originalRequest.headers = originalRequest.headers ?? {};
     originalRequest.headers.Authorization = `Bearer ${data.session.access_token}`;
     return api(originalRequest);
   } catch (err) {
     await supabase.auth.signOut().catch(() => {});
     localStorage.removeItem('current_company_id');
     window.location.href = '/login';
     return Promise.reject(err);
   }
 }

 return Promise.reject(error);
 }
);

export default api;
