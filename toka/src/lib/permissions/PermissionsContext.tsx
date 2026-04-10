import React, { createContext, useContext, useEffect, useState, useCallback, ReactNode } from 'react';
import settingsService from '../../app/services/settings.service';
import { useAuth } from '../../app/context/AuthContext';

interface PermissionsContextValue {
  functionalRole: string | null;
  profile: string | null;
  permissions: Set<string>;
  can: (permissionId: string) => boolean;
  isLoading: boolean;
  refresh: () => Promise<void>;
}

const PermissionsContext = createContext<PermissionsContextValue>({
  functionalRole: null,
  profile: null,
  permissions: new Set(),
  can: () => false,
  isLoading: true,
  refresh: async () => {},
});

export const usePermissionsContext = () => useContext(PermissionsContext);

export const PermissionsProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [functionalRole, setFunctionalRole] = useState<string | null>(null);
  const [profile, setProfile] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const { user } = useAuth();

  const refresh = useCallback(async () => {
    if (!user || !user.current_company_id) {
      setFunctionalRole(null);
      setProfile(null);
      setPermissions(new Set());
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const data = await settingsService.getMyPermissions();
      setFunctionalRole(data.functional_role);
      setProfile(data.profile);
      setPermissions(new Set(data.permissions));
    } catch (error) {
      console.error('Failed to fetch permissions', error);
      setFunctionalRole(null);
      setProfile(null);
      setPermissions(new Set());
    } finally {
      setIsLoading(false);
    }
  }, [user?.current_company_id]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const can = useCallback(
    (permissionId: string) => {
      // Allow bypass if user is the tenant owner or a full admin profile
      if (profile === 'owner' || profile === 'admin' || user?.permission === 'owner' || user?.permission === 'admin' || functionalRole === 'admin' || (user as any)?.functional_role === 'admin') {
        return true;
      }
      return permissions.has(permissionId);
    },
    [permissions, profile, user?.permission, functionalRole, (user as any)?.functional_role]
  );

  return (
    <PermissionsContext.Provider value={{ functionalRole, profile, permissions, can, isLoading, refresh }}>
      {children}
    </PermissionsContext.Provider>
  );
};
