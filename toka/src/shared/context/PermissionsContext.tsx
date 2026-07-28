import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useDataChangeRefresh } from "../hooks/useDataChangeRefresh";
import { useRequestScopeGuard } from "../hooks/useRequestScopeGuard";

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
const EMPTY_PERMISSIONS = new Set<string>();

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
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const refreshSequenceRef = useRef(0);
  const currentScope = user?.current_company_id ?? "";
  const beginScopedRequest = useRequestScopeGuard(currentScope);

  const refresh = useCallback(async () => {
    const isCurrentScope = beginScopedRequest();
    const sequence = refreshSequenceRef.current + 1;
    refreshSequenceRef.current = sequence;
    const isCurrent = () => isCurrentScope() && sequence === refreshSequenceRef.current;

    if (!getMyPermissions || !currentScope) {
      if (!isCurrent()) return;
      setFunctionalRole(null);
      setProfile(null);
      setPermissions(new Set());
      setLoadedScope(currentScope);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const data = await getMyPermissions();
      if (!isCurrent()) return;
      setFunctionalRole(data.functional_role);
      setProfile(data.profile);
      setPermissions(new Set(data.permissions));
      setLoadedScope(currentScope);
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Failed to fetch permissions", error);
      setFunctionalRole(null);
      setProfile(null);
      setPermissions(new Set());
      setLoadedScope(currentScope);
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
  }, [beginScopedRequest, currentScope, getMyPermissions]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useDataChangeRefresh(["permissions", "members", "settings", "companies"], refresh, {
    enabled: Boolean(getMyPermissions && user?.current_company_id),
  });

  const hasCurrentScope = loadedScope === currentScope;
  const effectiveFunctionalRole = hasCurrentScope ? functionalRole : null;
  const effectiveProfile = hasCurrentScope ? profile : null;
  const effectivePermissions = hasCurrentScope ? permissions : EMPTY_PERMISSIONS;
  const effectiveIsLoading = !hasCurrentScope || isLoading;

  const can = useCallback(
    (permissionId: string) => {
      if (!hasCurrentScope) return false;
      if (
        effectiveProfile === "owner" ||
        effectiveProfile === "admin" ||
        user?.permission === "owner" ||
        user?.permission === "admin" ||
        effectiveFunctionalRole === "admin" ||
        user?.functional_role === "admin"
      ) {
        return true;
      }
      return effectivePermissions.has(permissionId);
    },
    [effectiveFunctionalRole, effectivePermissions, effectiveProfile, hasCurrentScope, user],
  );

  return (
    <PermissionsContext.Provider
      value={{
        functionalRole: effectiveFunctionalRole,
        profile: effectiveProfile,
        permissions: effectivePermissions,
        can,
        isLoading: effectiveIsLoading,
        refresh,
      }}
    >
      {children}
    </PermissionsContext.Provider>
  );
}
