import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  User,
  Company,
  RegisterRequest,
  RegisterResponse,
  VerifyEmailResponse,
  LoginResponse,
  getCurrentUser,
  getUserCompanies,
  login as apiLogin,
  logout as apiLogout,
  refreshTokenRequest,
  register as apiRegister,
  verifyEmailCode as apiVerifyEmailCode,
  switchContext,
} from '../services/auth.service';
import { toast } from 'sonner';
import { clearAgentsCache } from '../lib/agentsCache';
import { clearAllPendingAppearance } from '../lib/pendingAppearance';
import {
  clearAuthRestoreFailure,
  getAccessToken,
  hasRecentAuthRestoreFailure,
  hasSessionHint,
  markAuthRestoreFailed,
  setAccessToken,
} from '../services/api';
import { settingsService } from '../services/settings.service';
import {
  isRecoverableStatus,
  resolveRecoveryRetryDelay,
  tokenTenantId,
} from '../lib/sessionRecovery';
import { publishTenantChange } from '../lib/dataSync';
import { isPublicAuthRedirectExemptPath } from '../lib/publicRoutes';
import { useDataChangeRefresh } from '../hooks/useDataChangeRefresh';
import { wsManager } from '../ws/wsManager';

interface AuthContextType {
  user: User | null;
  companies: Company[];
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<LoginResponse>;
  completeMFA: (result: { access_token?: string }) => Promise<void>;
  logout: () => void;
  register: (data: RegisterRequest) => Promise<RegisterResponse>;
  verifyEmail: (email: string, code: string, password?: string) => Promise<VerifyEmailResponse>;
  refreshUserData: () => Promise<void>;
  selectCompany: (companyId: string) => Promise<void>;
  pending2FACompanyId: string | null;
  dismiss2FARequirement: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const authChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('auth') : null;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [pending2FACompanyId, setPending2FACompanyId] = useState<string | null>(null);
  const [sessionTimeoutMinutes, setSessionTimeoutMinutes] = useState<number>(0);
  const logoutInProgress = useRef(false);
  const lastActivityRef = useRef<number>(Date.now());
  const fetchInProgress = useRef<Promise<void> | null>(null);

  const performLogout = useCallback(() => {
    if (logoutInProgress.current) return;
    logoutInProgress.current = true;
    setAccessToken(null);
    setUser(null);
    setCompanies([]);
    setIsAuthenticated(false);
    localStorage.removeItem('current_company_id');
    clearAgentsCache();
    clearAllPendingAppearance();
    publishTenantChange("");
    wsManager.disconnect();
    logoutInProgress.current = false;
    if (typeof window !== 'undefined' && !isPublicAuthRedirectExemptPath(window.location?.pathname)) {
      window.location.href = '/login';
    }
  }, []);

  useEffect(() => {
    if (!authChannel) return;
    const handler = (event: MessageEvent) => {
      if (event.data === 'logout') {
        performLogout();
      }
    };
    authChannel.addEventListener('message', handler);
    return () => authChannel.removeEventListener('message', handler);
  }, [performLogout]);

  const fetchUserData = async (retryCount = 0) => {
    if (fetchInProgress.current) return fetchInProgress.current;
    fetchInProgress.current = (async () => {
      try {
        const userData = await getCurrentUser();

        if (userData?.functional_role === 'cliente') {
          setAccessToken(null);
          setUser(null);
          setCompanies([]);
          setIsAuthenticated(false);
          if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/portal')) {
            window.location.href = '/portal/login';
          }
          return;
        }

        const companiesData = await getUserCompanies(userData);
        const companyList = Array.isArray(companiesData) ? companiesData : [];

        let currentCompanyId = localStorage.getItem('current_company_id');

        if (currentCompanyId && !companyList.find(c => c.id === currentCompanyId)) {
          localStorage.removeItem('current_company_id');
          currentCompanyId = null;
        }

        if (!currentCompanyId && companyList.length > 0) {
          try {
            const prefs = await settingsService.getPreferences();
            if (typeof prefs?.session_timeout === 'number' && prefs.session_timeout > 0) {
              setSessionTimeoutMinutes(prefs.session_timeout);
            } else {
              setSessionTimeoutMinutes(0);
            }
            const remembered = prefs.last_company_id;
            if (remembered && companyList.find(c => c.id === remembered)) {
              currentCompanyId = remembered;
              localStorage.setItem('current_company_id', remembered);
            }
          } catch {
          }
        } else if (isAuthenticated) {
          settingsService
            .getPreferences()
            .then((prefs) => {
              setSessionTimeoutMinutes(
                typeof prefs?.session_timeout === 'number' && prefs.session_timeout > 0 ? prefs.session_timeout : 0,
              );
            })
            .catch(() => {});
        }

        if (!currentCompanyId && companyList.length > 0) {
          try {
            const firstCompany = companyList[0];
            const { access_token } = await switchContext(firstCompany.id);
            if (access_token) {
              setAccessToken(access_token);
            }
            localStorage.setItem('current_company_id', firstCompany.id);
            currentCompanyId = firstCompany.id;
          } catch (error: any) {
            if (error?.response?.data?.data?.code === 'MFA_SETUP_REQUIRED') {
              setPending2FACompanyId(error?.response?.data?.data?.company_id || companyList[0].id);
            } else {
              console.error('Auto-select company failed:', error);
              throw error;
            }
          }
        } else if (currentCompanyId && tokenTenantId(getAccessToken()) !== currentCompanyId) {
          try {
            const { access_token } = await switchContext(currentCompanyId);
            if (access_token) {
              setAccessToken(access_token);
            }
          } catch (error: any) {
            if (error?.response?.data?.data?.code === 'MFA_SETUP_REQUIRED') {
              setPending2FACompanyId(error?.response?.data?.data?.company_id || currentCompanyId);
              localStorage.removeItem('current_company_id');
              currentCompanyId = null;
            } else {
              console.error('Failed to switch context:', error);
              localStorage.removeItem('current_company_id');
              currentCompanyId = null;
              throw error;
            }
          }
        }

        const currentCompany = companyList.find(c => c.id === currentCompanyId);

        setUser({
          ...userData,
          companies: companyList,
          current_company_id: currentCompanyId || undefined,
          permission: currentCompany?.profile,
        });
        setCompanies(companyList);
        setIsAuthenticated(true);
      } catch (error: any) {
        console.error('Failed to fetch user data:', error);

        const status = error?.response?.status;
        if (status === 401 || status === 404) {
          // Encerra a sessão SEM recarregar a página.
          //
          // Antes isto chamava `performLogout`, que faz `window.location.href =
          // '/login'`. Com o vínculo recém-trocado (perfil de acesso alterado), o
          // reload refazia o refresh — que passava —, a chamada autenticada
          // seguinte era recusada de novo e a página recarregava em loop, sempre
          // no "Carregando..." (incidente de 2026-09-21). Limpar o estado aqui
          // deixa o roteador mostrar o login e o usuário retomar o controle.
          markAuthRestoreFailed();
          setAccessToken(null);
          setUser(null);
          setCompanies([]);
          setIsAuthenticated(false);
          localStorage.removeItem('current_company_id');
          clearAgentsCache();
          clearAllPendingAppearance();
          publishTenantChange("");
          wsManager.disconnect();
          return;
        }

        // Falha recuperável (gateway subindo, timeout, 429, 401 já tratado pelo
        // cliente HTTP) não pode derrubar a sessão do usuário: repete com
        // backoff antes de considerar a restauração perdida.
        if (isRecoverableStatus(status) && retryCount < 3) {
          const retryDelayMs = resolveRecoveryRetryDelay(error, retryCount, 500);
          if (retryDelayMs != null) {
            await new Promise(resolve => setTimeout(resolve, retryDelayMs));
            fetchInProgress.current = null;
            await fetchUserData(retryCount + 1);
            return;
          }
        }

        throw error;
      }
    })().finally(() => {
      fetchInProgress.current = null;
    });
    return fetchInProgress.current;
  };

  useDataChangeRefresh(['users', 'profile', 'companies'], () => fetchUserData(), {
    enabled: isAuthenticated,
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && typeof window.location?.pathname === 'string' && window.location.pathname.startsWith('/portal')) {
      setAccessToken(null);
      setUser(null);
      setCompanies([]);
      setIsAuthenticated(false);
      setIsLoading(false);
      return;
    }
    (async () => {
      try {
        const existing = getAccessToken();
        if (existing) {
          await fetchUserData();
          return;
        }

        // Sem dica de sessão (visita nova, logout explícito, refresh já falhou)
        // NÃO se tenta restaurar: mostra o formulário. E se a restauração falhou
        // há poucos segundos, também não se tenta de novo — é o que impede o
        // ciclo refresh → 401 → reload → refresh.
        if (!hasSessionHint() || hasRecentAuthRestoreFailure()) {
          setAccessToken(null);
          setIsLoading(false);
          return;
        }

        // Aba nova (ou F5 depois de horas): a sessão pode ser restaurada pelo
        // cookie de refresh. Uma falha transitória aqui (gateway reiniciando,
        // timeout) NÃO pode mandar o usuário para o login — tenta de novo com
        // backoff e só desiste quando a recusa é definitiva.
        let restored = false;
        for (let attempt = 0; attempt < 3 && !restored; attempt += 1) {
          try {
            const { access_token } = await refreshTokenRequest({
              ignoreTransientDiagnostics: attempt < 2,
            });
            if (access_token) {
              setAccessToken(access_token);
              restored = true;
            } else {
              setAccessToken(null);
            }
          } catch (error) {
            const status = (error as { response?: { status?: number } })?.response?.status;
            const retryDelayMs = isRecoverableStatus(status) && attempt < 2
              ? resolveRecoveryRetryDelay(error, attempt, 500)
              : null;
            if (retryDelayMs == null) throw error;
            await new Promise(resolve => setTimeout(resolve, retryDelayMs));
          }
        }
        if (restored) {
          await fetchUserData();
        }
      } catch (err) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        const isTransient = isRecoverableStatus(status) && status !== 401;
        if (isTransient) {
          setAccessToken(null, { preserveHint: true });
        } else {
          markAuthRestoreFailed();
          setAccessToken(null);
        }
        setUser(null);
        setCompanies([]);
        setIsAuthenticated(false);
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const fetchUserDataRef = useRef(fetchUserData);
  fetchUserDataRef.current = fetchUserData;

  const login = useCallback(async (email: string, password: string): Promise<LoginResponse> => {
    setIsLoading(true);
    try {
      const data = await apiLogin(email, password);
      if (data?.access_token) {
        setAccessToken(data.access_token);
        clearAuthRestoreFailure();
        await fetchUserDataRef.current();
      }
      return data;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const completeMFA = useCallback(async (result: { access_token?: string }): Promise<void> => {
    if (!result?.access_token) return;
    setIsLoading(true);
    try {
      setAccessToken(result.access_token);
      clearAuthRestoreFailure();
      await fetchUserDataRef.current();
    } finally {
      setIsLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await apiLogout();
    authChannel?.postMessage('logout');
    clearAuthRestoreFailure();
    setPending2FACompanyId(null);
    performLogout();
  }, [performLogout]);

  useEffect(() => {
    if (!isAuthenticated || sessionTimeoutMinutes <= 0 || typeof window === 'undefined') return;
    lastActivityRef.current = Date.now();
    const markActive = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener('pointerdown', markActive, { passive: true });
    window.addEventListener('keydown', markActive, { passive: true });
    const intervalId = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= sessionTimeoutMinutes * 60_000) {
        toast.info('Sua sessão expirou por inatividade.');
        void logout();
      }
    }, 30_000);
    return () => {
      window.removeEventListener('pointerdown', markActive);
      window.removeEventListener('keydown', markActive);
      window.clearInterval(intervalId);
    };
  }, [isAuthenticated, sessionTimeoutMinutes, logout]);

  const register = useCallback(async (data: RegisterRequest): Promise<RegisterResponse> => {
    setIsLoading(true);
    try {
      const result = await apiRegister(data);
      if (result?.access_token) {
        setAccessToken(result.access_token);
        clearAuthRestoreFailure();
        await fetchUserDataRef.current();
      }
      return result;
    } catch (error) {
      console.error('Registration failed:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const verifyEmail = useCallback(async (email: string, code: string, password?: string): Promise<VerifyEmailResponse> => {
    setIsLoading(true);
    try {
      const result = await apiVerifyEmailCode(email, code, password);
      if (result?.access_token) {
        setAccessToken(result.access_token);
        clearAuthRestoreFailure();
        await fetchUserDataRef.current();
      }
      return result;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const refreshUserData = useCallback(async () => {
    await fetchUserDataRef.current();
  }, []);

  const selectCompany = useCallback(async (companyId: string) => {
    setIsLoading(true);
    try {
      const { access_token } = await switchContext(companyId);
      if (access_token) {
        setAccessToken(access_token);
      }
      localStorage.setItem('current_company_id', companyId);
      clearAgentsCache();
      clearAllPendingAppearance();
      publishTenantChange(companyId);
      wsManager.reconnect();
      settingsService.updatePreferences({ last_company_id: companyId }).catch(() => {
      });

      setPending2FACompanyId(null);
      setUser((prev) => (prev ? { ...prev, current_company_id: companyId } : prev));

      await fetchUserDataRef.current();
    } catch (error: any) {
      if (error?.response?.data?.data?.code === 'MFA_SETUP_REQUIRED') {
        setPending2FACompanyId(error?.response?.data?.data?.company_id || companyId);
      }
      console.error('Failed to switch context:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const dismiss2FARequirement = useCallback(() => {
    setPending2FACompanyId(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      companies,
      isAuthenticated,
      isLoading,
      login,
      completeMFA,
      logout,
      register,
      verifyEmail,
      refreshUserData,
      selectCompany,
      pending2FACompanyId,
      dismiss2FARequirement,
    }),
    [
      user,
      companies,
      isAuthenticated,
      isLoading,
      login,
      completeMFA,
      logout,
      register,
      verifyEmail,
      refreshUserData,
      selectCompany,
      pending2FACompanyId,
      dismiss2FARequirement,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export function useOptionalAuth(): AuthContextType | null {
  return useContext(AuthContext) ?? null;
}
