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

    // Se vier apontando para um host/porta interno (ex.: 8086), reescreve para o origin do gateway
    if (u.origin !== gatewayOrigin) {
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

const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to add auth token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    if (error.response) {
      console.error('API Error:', error.response.status, error.response.config.url);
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

    if (error.response?.status === 401 && !originalRequest._retry && !originalRequest.url?.includes('/auth/login')) {
      originalRequest._retry = true;

      try {
        const refreshToken = localStorage.getItem('refreshToken');
        if (!refreshToken) {
          localStorage.removeItem('token');
          localStorage.removeItem('refreshToken');
          window.location.href = '/login';
          return Promise.reject(error);
        }

        if (!refreshPromise) {
          refreshPromise = axios
            .post(`${API_URL}/auth/refresh`, { refresh_token: refreshToken })
            .then((response) => {
              const { access_token, refresh_token } = response.data.data || response.data;
              localStorage.setItem('token', access_token);
              if (refresh_token) {
                localStorage.setItem('refreshToken', refresh_token);
              }
              api.defaults.headers.common['Authorization'] = `Bearer ${access_token}`;
              return access_token as string;
            })
            .finally(() => {
              refreshPromise = null;
            });
        }

        const accessToken = await refreshPromise;
        originalRequest.headers = originalRequest.headers ?? {};
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return api(originalRequest);
      } catch (refreshError) {
        localStorage.removeItem('token');
        localStorage.removeItem('refreshToken');
        window.location.href = '/login';
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);

export default api;
