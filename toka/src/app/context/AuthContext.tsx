import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { User, Company, RegisterRequest, getCurrentUser, getUserCompanies, login as apiLogin, logout as apiLogout, register as apiRegister, switchContext, refreshTokenRequest } from '../services/auth.service';
import { setAccessToken, getAccessToken } from '../services/api';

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

 const performLogout = useCallback(() => {
 if (logoutInProgress.current) return;
 logoutInProgress.current = true;
 setAccessToken(null);
 setUser(null);
 setCompanies([]);
 setIsAuthenticated(false);
 localStorage.removeItem('current_company_id');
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

 // Sophisticated retry logic for 429 Too Many Requests
 if (error?.response?.status === 429 && retryCount < 3) {
 // Exponential backoff: wait 1s, 2s, 4s before retrying
 const delay = Math.pow(2, retryCount) * 1000;
 console.log(`Rate limited. Retrying user data fetch in ${delay}ms...`);
 
 await new Promise(resolve => setTimeout(resolve, delay));
 await fetchUserData(retryCount + 1);
 return; // Important: exit current execution if retrying
 }
 }
 };

 useEffect(() => {
 // Portal routes have their own isolated auth context (PortalAuthContext).
 // The admin AuthContext must stay completely dormant on /portal/* to avoid:
 //   1. Consuming the portal's refresh-token cookie (rotation kills the portal session)
 //   2. Succeeding with a client-role JWT and incorrectly setting isAuthenticated=true
 //      (which would let clients through the admin ProtectedRoute)
 if (typeof window !== 'undefined' && window.location.pathname.startsWith('/portal')) {
 setAccessToken(null);
 setUser(null);
 setCompanies([]);
 setIsAuthenticated(false);
 setIsLoading(false);
 return;
 }

 const initAuth = async () => {
 // Silent refresh: try to get a new access token using the HTTP-only cookie
 try {
 const { access_token } = await refreshTokenRequest();
 setAccessToken(access_token);
 await fetchUserData();
 } catch {
 // No valid session — user needs to log in
 setAccessToken(null);
 setUser(null);
 setCompanies([]);
 setIsAuthenticated(false);
 }
 setIsLoading(false);
 };

 initAuth();
 }, []);

 const login = async (email: string, password: string) => {
 setIsLoading(true);
 try {
 const { access_token } = await apiLogin(email, password);
 setAccessToken(access_token);
 await fetchUserData();
 } catch (error) {
 console.error('Login failed:', error);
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
