import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import { portalService, type PortalAuthResponse, type PortalUser } from "../services/portal.service";
import { getPortalAccessToken, hasPortalSessionHint, refreshPortalAccessToken, setPortalAccessToken } from "../services/portal-api";
import { isTransientRefreshError } from "../../../shared/services/sessionRefresh";
import { notifyApiError } from "../../../shared/services/errorToast";
import { clearPortal2FADismissal, publishPortalMFAStatus } from "../hooks/usePortalMFAStatus";

export type { PortalUser };

interface PortalAuthContextType {
  user: PortalUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  requestOtp: (contact: string, method?: "email" | "whatsapp") => Promise<void>;
  verifyOtp: (contact: string, code: string) => Promise<PortalAuthResponse>;
  loginWithPassword: (email: string, password: string) => Promise<PortalAuthResponse>;
  confirmActivation: (email: string, code: string, password: string) => Promise<PortalAuthResponse>;
  completeMFA: (res: PortalAuthResponse) => Promise<void>;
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
    publishPortalMFAStatus(null, null);
    clearPortal2FADismissal();
    logoutInProgress.current = false;
    window.location.href = "/portal/login";
  }, []);

  const fetchUserData = async (options?: { silent?: boolean }) => {
    const userData = await portalService.getCurrentUser(options);
    setUser(userData);
    setIsAuthenticated(true);
  };

  useEffect(() => {
    const initAuth = async () => {
      try {
        if (
          typeof window !== "undefined" &&
          window.location.pathname === "/portal/login"
        ) {
          if (
            new URLSearchParams(window.location.search).has("email") &&
            (hasPortalSessionHint() || Boolean(getPortalAccessToken()))
          ) {
            try {
              await portalService.logout();
            } catch {}
          }
          // Na tela de login não há sessão para restaurar — evita o
          // GET /auth/me com token obsoleto (404 ruído no console).
          setPortalAccessToken(null);
          setUser(null);
          setIsAuthenticated(false);
          return;
        }

        // P2/M18: o access token não é mais persistido; quando já há pista de
        // sessão ativa, renova via cookie antes de chamar /auth/me para evitar
        // um 401 previsível em cada recarregamento do portal. Sem hint, o
        // fallback via interceptor em /auth/me continua garantindo a restauração
        // se o cookie HttpOnly existir.
        if (!getPortalAccessToken() && hasPortalSessionHint()) {
          await refreshPortalAccessToken().catch(() => {});
        }
        await fetchUserData({ silent: true });
      } catch (e) {
        notifyApiError(e, { context: "Carregar usuário do portal", silent: true });
        setPortalAccessToken(null, { preserveHint: isTransientRefreshError(e) });
        setUser(null);
        setIsAuthenticated(false);
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();
  }, []);

  const requestOtp = async (contact: string, method: "email" | "whatsapp" = "email") => {
    setIsLoading(true);
    try {
      await portalService.requestOtp(contact, method);
    } finally {
      setIsLoading(false);
    }
  };

  const completeMFA = async (res: PortalAuthResponse): Promise<void> => {
    if (!res?.access_token) return;
    setIsLoading(true);
    try {
      setPortalAccessToken(res.access_token);
      await fetchUserData();
    } finally {
      setIsLoading(false);
    }
  };

  const verifyOtp = async (contact: string, code: string): Promise<PortalAuthResponse> => {
    setIsLoading(true);
    try {
      const response = await portalService.verifyOtp(contact, code);
      if (response?.access_token) {
        setPortalAccessToken(response.access_token);
        await fetchUserData();
      }
      return response;
    } finally {
      setIsLoading(false);
    }
  };

  const loginWithPassword = async (email: string, password: string): Promise<PortalAuthResponse> => {
    setIsLoading(true);
    try {
      const response = await portalService.loginWithPassword(email, password);
      if (response?.access_token) {
        setPortalAccessToken(response.access_token);
        await fetchUserData();
      }
      return response;
    } finally {
      setIsLoading(false);
    }
  };

  const confirmActivation = async (email: string, code: string, password: string): Promise<PortalAuthResponse> => {
    setIsLoading(true);
    try {
      const response = await portalService.confirmActivation(email, code, password);
      if (response?.access_token) {
        setPortalAccessToken(response.access_token);
        await fetchUserData();
      }
      return response;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    try {
      await portalService.logout();
    } catch {} finally {
      performLogout();
    }
  };

  const refreshUserData = async () => {
    await fetchUserData();
  };

  return (
    <PortalAuthContext.Provider
      value={{
        user,
        isAuthenticated,
        isLoading,
        requestOtp,
        verifyOtp,
        loginWithPassword,
        confirmActivation,
        completeMFA,
        logout,
        refreshUserData,
      }}
    >
      {children}
    </PortalAuthContext.Provider>
  );
};

export const usePortalAuth = (): PortalAuthContextType => {
  const context = useContext(PortalAuthContext);
  if (!context) {
    throw new Error("usePortalAuth must be used within a PortalAuthProvider");
  }
  return context;
};
