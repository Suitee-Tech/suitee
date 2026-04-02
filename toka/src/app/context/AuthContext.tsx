import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, Company, RegisterRequest, getCurrentUser, getUserCompanies, login as apiLogin, logout as apiLogout, register as apiRegister, switchContext } from '../services/auth.service';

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

const parseJwt = (token: string) => {
  try {
    return JSON.parse(atob(token.split('.')[1]));
  } catch (e) {
    return null;
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const fetchUserData = async () => {
    try {
      const [userData, companiesData] = await Promise.all([
        getCurrentUser(),
        getUserCompanies()
      ]);
      // Ensure companiesData is always an array
      const companies = Array.isArray(companiesData) ? companiesData : [];
      
      let currentCompanyId = localStorage.getItem('current_company_id');
      const token = localStorage.getItem('token');
      const decodedToken = token ? parseJwt(token) : null;
      const tokenTenantId = decodedToken?.tenant_id;

      // If we have a selected company but the token doesn't have it (or has a different one), switch context
      if (currentCompanyId && tokenTenantId !== currentCompanyId) {
          const targetCompany = companies.find(c => c.id === currentCompanyId);
          if (targetCompany) {
               console.log('Token tenant mismatch. Switching context to:', targetCompany.name);
               try {
                   const { access_token, refresh_token } = await switchContext(targetCompany.id);
                   localStorage.setItem('token', access_token);
                   localStorage.setItem('refreshToken', refresh_token);
                   // Update token variable for local logic if needed
               } catch (error) {
                   console.error('Failed to switch context to match selection:', error);
                   // If switch fails, maybe clear selection?
                   localStorage.removeItem('current_company_id');
                   currentCompanyId = null;
               }
          } else {
              // Company ID in storage not found in user companies
              localStorage.removeItem('current_company_id');
              currentCompanyId = null;
          }
      }

      // Auto-select logic: if no company selected but user has companies, select the first one
      if (!currentCompanyId && companies.length > 0) {
        try {
          const firstCompany = companies[0];
          console.log('Auto-selecting company:', firstCompany.name);
          const { access_token, refresh_token } = await switchContext(firstCompany.id);
          localStorage.setItem('token', access_token);
          localStorage.setItem('refreshToken', refresh_token);
          localStorage.setItem('current_company_id', firstCompany.id);
          currentCompanyId = firstCompany.id;
        } catch (error) {
          console.error('Auto-select company failed:', error);
        }
      } else if (currentCompanyId && !companies.find(c => c.id === currentCompanyId)) {
        // Validate existing selection
        console.warn('Current company ID not found in user companies, clearing selection');
        localStorage.removeItem('current_company_id');
        currentCompanyId = null;
        
        // Retry auto-select if possible
        if (companies.length > 0) {
            try {
                const firstCompany = companies[0];
                console.log('Auto-selecting fallback company:', firstCompany.name);
                const { access_token, refresh_token } = await switchContext(firstCompany.id);
                localStorage.setItem('token', access_token);
                localStorage.setItem('refreshToken', refresh_token);
                localStorage.setItem('current_company_id', firstCompany.id);
                currentCompanyId = firstCompany.id;
            } catch (error) {
                console.error('Auto-select fallback failed:', error);
            }
        }
      }
      
      const currentCompany = companies.find(c => c.id === currentCompanyId);
        
        setUser({ 
          ...userData, 
          companies: companies, 
          current_company_id: currentCompanyId || undefined,
          permission: currentCompany?.profile
        });
      setCompanies(companies);
      setIsAuthenticated(true);
    } catch (error) {
      console.error('Failed to fetch user data:', error);
      // Don't logout immediately on error, might be temporary network issue
      // But if 401, interceptor handles it
    }
  };

  useEffect(() => {
    const initAuth = async () => {
      const token = localStorage.getItem('token');
      if (token) {
        try {
          await fetchUserData();
        } catch (error) {
          console.error('Failed to init auth:', error);
          localStorage.removeItem('token');
          localStorage.removeItem('refreshToken');
          setUser(null);
          setCompanies([]);
          setIsAuthenticated(false);
        }
      }
      setIsLoading(false);
    };

    initAuth();
  }, []);

  const login = async (email: string, password: string) => {
    setIsLoading(true);
    try {
      const { access_token, refresh_token } = await apiLogin(email, password);
      localStorage.setItem('token', access_token);
      localStorage.setItem('refreshToken', refresh_token);
      
      await fetchUserData();
    } catch (error) {
      console.error('Login failed:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = () => {
    apiLogout();
    setUser(null);
    setCompanies([]);
    setIsAuthenticated(false);
    window.location.href = '/login';
  };

  const register = async (data: RegisterRequest) => {
    setIsLoading(true);
    try {
      const { access_token, refresh_token } = await apiRegister(data);
      localStorage.setItem('token', access_token);
      localStorage.setItem('refreshToken', refresh_token);
      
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
      const { access_token, refresh_token } = await switchContext(companyId);
      localStorage.setItem('token', access_token);
      localStorage.setItem('refreshToken', refresh_token);
      localStorage.setItem('current_company_id', companyId);
      
      // Update user state with new current company
      if (user) {
        setUser({ ...user, current_company_id: companyId });
      }
      
      // Optionally refresh user data to ensure everything is synced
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
