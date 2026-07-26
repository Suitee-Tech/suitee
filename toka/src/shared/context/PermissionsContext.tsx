import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useDataChangeRefresh } from "../hooks/useDataChangeRefresh";

export type PermissionsPayload = {
  functional_role: string;
  profile: string;
  permissions: string[];
};

export type PermissionsUserLike =
  | {
      current_company_id?: string;
      permission?: string;
      functional_role?: string;
    }
  | null
  | undefined;

type PermissionsContextValue = {
  functionalRole: string | null;
  profile: string | null;
  permissions: Set<string>;
  can: (permissionId: string) => boolean;
  isLoading: boolean;
  refresh: () => Promise<void>;
};

export const PermissionsContext = createContext<PermissionsContextValue>({
  functionalRole: null,
  profile: null,
  permissions: new Set(),
  can: () => false,
  isLoading: true,
  refresh: async () => {},
});

export function usePermissionsContext() {
  return useContext(PermissionsContext);
}

export function PermissionsProvider({
  children,
  user,
  getMyPermissions,
}: {
  children: ReactNode;
  user: PermissionsUserLike;
  getMyPermissions?: () => Promise<PermissionsPayload>;
}) {
  const [functionalRole, setFunctionalRole] = useState<string | null>(null);
  const [profile, setProfile] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!getMyPermissions || !user || !user.current_company_id) {
      setFunctionalRole(null);
      setProfile(null);
      setPermissions(new Set());
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const data = await getMyPermissions();
      setFunctionalRole(data.functional_role);
      setProfile(data.profile);
      setPermissions(new Set(data.permissions));
    } catch (error) {
      console.error("Failed to fetch permissions", error);
      setFunctionalRole(null);
      setProfile(null);
      setPermissions(new Set());
    } finally {
      setIsLoading(false);
    }
  }, [getMyPermissions, user]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useDataChangeRefresh(["permissions", "members", "settings", "companies"], refresh, {
    enabled: Boolean(getMyPermissions && user?.current_company_id),
  });

  const can = useCallback(
    (permissionId: string) => {
      if (
        profile === "owner" ||
        profile === "admin" ||
        user?.permission === "owner" ||
        user?.permission === "admin" ||
        functionalRole === "admin" ||
        user?.functional_role === "admin"
      ) {
        return true;
      }
      return permissions.has(permissionId);
    },
    [functionalRole, permissions, profile, user],
  );

  return (
    <PermissionsContext.Provider value={{ functionalRole, profile, permissions, can, isLoading, refresh }}>
      {children}
    </PermissionsContext.Provider>
  );
}
