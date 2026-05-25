import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { portalService, type PortalUser } from '../services/portal.service';
import { setPortalAccessToken } from '../services/portal-api';
import { notifyApiError } from '../services/errorToast';

export type { PortalUser };

interface PortalAuthContextType {
  user: PortalUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  requestOtp: (contact: string, method?: 'email' | 'whatsapp') => Promise<void>;
  verifyOtp: (contact: string, code: string) => Promise<void>;
  logout: () => void;
  refreshUserData: () => Promise<void>;
}

const PortalAuthContext = createContext<PortalAuthContextType | undefined>(undefined);

export const PortalAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<PortalUser | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const logoutInProgress = useRef(false);

  const performLogout = useCallback(() => {
    if (logoutInProgress.current) return;
    logoutInProgress.current = true;
    setPortalAccessToken(null);
    setUser(null);
    setIsAuthenticated(false);
    logoutInProgress.current = false;
    window.location.href = '/portal/login';
  }, []);

  const fetchUserData = async (options?: { silent?: boolean }) => {
    try {
      const userData = await portalService.getCurrentUser(options);
      setUser(userData);
      setIsAuthenticated(true);
    } catch (error) {
      console.error('Failed to fetch portal user data:', error);
      throw error;
    }
  };

  useEffect(() => {
    const initAuth = async () => {
      try {
        // Quando o cliente chega via link de convite (e-mail aponta para
        // /portal/login?email=...), forçamos um logout antes de qualquer
        // restauração de sessão. Sem isso, a sessão anterior persiste no
        // mesmo browser (cookie HTTP-only + sessionStorage) e o usuário
        // entra no perfil do usuário anterior em vez de iniciar um login
        // limpo com o e-mail que recebeu o convite.
        if (typeof window !== 'undefined' &&
          window.location.pathname === '/portal/login' &&
          new URLSearchParams(window.location.search).has('email')) {
          try {
            await portalService.logout();
          } catch {
            // best-effort: a chamada pode falhar se o cookie já estiver
            // inválido — o que importa é o estado final limpo abaixo
          }
          setPortalAccessToken(null);
          setUser(null);
          setIsAuthenticated(false);
          return;
        }

        // Silent probe: first load has no in-memory access token, so the
        // interceptor will refresh via the HTTP-only cookie. When there is
        // no valid session (first-time arrival via invite link), we just
        // want to fall through to the login screen — NOT trigger the
        // interceptor's location.href redirect.
        await fetchUserData({ silent: true });
      } catch (e) {
        notifyApiError(e, { context: 'Carregar usuário do portal', silent: true });
        setPortalAccessToken(null);
        setUser(null);
        setIsAuthenticated(false);
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();
  }, []);

  const requestOtp = async (contact: string, method: 'email' | 'whatsapp' = 'email') => {
    setIsLoading(true);
    try {
      await portalService.requestOtp(contact, method);
    } catch (error) {
      console.error('OTP request failed:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const verifyOtp = async (contact: string, code: string) => {
    setIsLoading(true);
    try {
      const response = await portalService.verifyOtp(contact, code);
      setPortalAccessToken(response.access_token);
      await fetchUserData();
    } catch (error) {
      console.error('OTP verification failed:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    try {
      await portalService.logout();
    } catch (error) {
      console.error('Logout failed:', error);
    } finally {
      performLogout();
    }
  };

  const refreshUserData = async () => {
    await fetchUserData();
  };

  return (
    <PortalAuthContext.Provider value={{ user, isAuthenticated, isLoading, requestOtp, verifyOtp, logout, refreshUserData }}>
      {children}
    </PortalAuthContext.Provider>
  );
};

export const usePortalAuth = (): PortalAuthContextType => {
  const context = useContext(PortalAuthContext);
  if (!context) {
    throw new Error('usePortalAuth must be used within a PortalAuthProvider');
  }
  return context;
};
