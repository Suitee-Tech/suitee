import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { portalService, PortalAuthResponse } from '../services/portal.service';
import { setAccessToken } from '../services/api';

export interface PortalUser {
  id: string;
  email?: string;
  phone?: string;
  name: string;
  role: string;
}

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
    setAccessToken(null);
    setUser(null);
    setIsAuthenticated(false);
    logoutInProgress.current = false;
    window.location.href = '/portal/login';
  }, []);

  const fetchUserData = async () => {
    try {
      const userData = await portalService.getCurrentUser();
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
        await fetchUserData();
      } catch {
        setAccessToken(null);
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
      setAccessToken(response.access_token);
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
