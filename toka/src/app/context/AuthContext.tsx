import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { User, Company, RegisterRequest, getCurrentUser, getUserCompanies, login as apiLogin, logout as apiLogout, register as apiRegister, switchContext } from '../services/auth.service';
import { clearAgentsCache } from '../lib/agentsCache';
import api, { getAccessToken, setAccessToken } from '../services/api';
import { settingsService } from '../services/settings.service';
import { notifyApiError } from '../services/errorToast';

interface AuthContextType {
 user: User | null;
 companies: Company[];
 isAuthenticated: boolean;
 isLoading: boolean;
 login: (email: string, password: string) => Promise<void>;
 logout: () => void;
 register: (data: RegisterRequest) => Promise<void>;
 refreshUserData: () => Promise<void>;
 selectCompany: (companyId: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Cross-tab logout synchronization
const authChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('auth') : null;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
 const [user, setUser] = useState<User | null>(null);
 const [companies, setCompanies] = useState<Company[]>([]);
 const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
 const [isLoading, setIsLoading] = useState<boolean>(true);
 const logoutInProgress = useRef(false);
 const fetchInProgress = useRef<Promise<void> | null>(null);

 const performLogout = useCallback(() => {
 if (logoutInProgress.current) return;
 logoutInProgress.current = true;
 setAccessToken(null);
 setUser(null);
 setCompanies([]);
 setIsAuthenticated(false);
 localStorage.removeItem('current_company_id');
 // Limpa caches de sessão (corretores) para não contaminar a próxima sessão.
 clearAgentsCache();
 logoutInProgress.current = false;
 window.location.href = '/login';
 }, []);

 // Listen for logout from other tabs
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
      // Execute os requests sequencialmente ou reduza o número de requests paralelos
      // para evitar o erro 429 (Too Many Requests)
      const userData = await getCurrentUser();

      // Hard guard: clients (functional_role = "cliente") must NEVER be
      // authenticated through the admin context. If a client's JWT somehow
      // lands here, clear the session and kick them to the portal login.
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

 // Auto-select or validate company context
 if (currentCompanyId && !companyList.find(c => c.id === currentCompanyId)) {
 localStorage.removeItem('current_company_id');
 currentCompanyId = null;
 }

 // No localStorage value: try server-side last_company_id (sync between devices)
 if (!currentCompanyId && companyList.length > 0) {
 try {
 const prefs = await settingsService.getPreferences();
 const remembered = prefs.last_company_id;
 if (remembered && companyList.find(c => c.id === remembered)) {
 currentCompanyId = remembered;
 localStorage.setItem('current_company_id', remembered);
 }
 } catch {
 // ignore — fall back to first company
 }
 }

 if (!currentCompanyId && companyList.length > 0) {
 // Auto-select first company
 try {
 const firstCompany = companyList[0];
 const { access_token } = await switchContext(firstCompany.id);
 setAccessToken(access_token);
 localStorage.setItem('current_company_id', firstCompany.id);
 currentCompanyId = firstCompany.id;
 } catch (error) {
 console.error('Auto-select company failed:', error);
 throw error;
 }
 } else if (currentCompanyId) {
 // Ensure token matches selected company
 try {
 const { access_token } = await switchContext(currentCompanyId);
 setAccessToken(access_token);
 } catch (error) {
 console.error('Failed to switch context:', error);
 localStorage.removeItem('current_company_id');
 currentCompanyId = null;
 throw error;
 }
 }

 const currentCompany = companyList.find(c => c.id === currentCompanyId);

 setUser({
 ...userData,
 companies: companyList,
 current_company_id: currentCompanyId || undefined,
 permission: currentCompany?.profile
 });
 setCompanies(companyList);
 setIsAuthenticated(true);
 } catch (error: any) {
 console.error('Failed to fetch user data:', error);

  const status = error?.response?.status;
  if (status === 401 || status === 404) {
    performLogout();
    return;
  }

 // Sophisticated retry logic for 429 Too Many Requests
 if (error?.response?.status === 429 && retryCount < 3) {
 // Exponential backoff: wait 1s, 2s, 4s before retrying
 const delay = Math.pow(2, retryCount) * 1000;
 await new Promise(resolve => setTimeout(resolve, delay));
 fetchInProgress.current = null;
 await fetchUserData(retryCount + 1);
 return; // Important: exit current execution if retrying
 }
 throw error;
 }
 })().finally(() => {
  fetchInProgress.current = null;
 });
 return fetchInProgress.current;
 };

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
     const existing = getAccessToken()
     if (existing) {
       await fetchUserData()
       return
     }

     const r = await api.post<any>('/auth/refresh', {})
     const data = r.data?.data || r.data
     const token = data?.access_token
     if (token) {
       setAccessToken(token)
       await fetchUserData()
     } else {
       setAccessToken(null)
     }
   } catch {
     setAccessToken(null)
     setUser(null)
     setCompanies([])
     setIsAuthenticated(false)
   } finally {
     setIsLoading(false)
   }
 })()
 }, []);

 const login = async (email: string, password: string) => {
 setIsLoading(true);
 try {
 const { access_token } = await apiLogin(email, password);
 setAccessToken(access_token);
 await fetchUserData();
 } catch (error) {
 throw error;
 } finally {
 setIsLoading(false);
 }
 };

 const logout = async () => {
 await apiLogout();
 // Broadcast logout to other tabs
 authChannel?.postMessage('logout');
 performLogout();
 };

 const register = async (data: RegisterRequest) => {
 setIsLoading(true);
 try {
 const { access_token } = await apiRegister(data);
 setAccessToken(access_token);
 await fetchUserData();
 } catch (error) {
 console.error('Registration failed:', error);
 throw error;
 } finally {
 setIsLoading(false);
 }
 };

 const refreshUserData = async () => {
 await fetchUserData();
 };

 const selectCompany = async (companyId: string) => {
 setIsLoading(true);
 try {
 const { access_token } = await switchContext(companyId);
 setAccessToken(access_token);
 localStorage.setItem('current_company_id', companyId);
 settingsService.updatePreferences({ last_company_id: companyId }).catch(() => {
 // best-effort; do not block UX
 });

 if (user) {
 setUser({ ...user, current_company_id: companyId });
 }

 await fetchUserData();
 } catch (error) {
 console.error('Failed to switch context:', error);
 throw error;
 } finally {
 setIsLoading(false);
 }
 };

 return (
 <AuthContext.Provider value={{ user, companies, isAuthenticated, isLoading, login, logout, register, refreshUserData, selectCompany }}>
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
