import { useEffect, type ReactNode } from "react";
import { AuthProvider, useOptionalAuth } from "../../shared/context/AuthContext";
import { SessionRecoveryProvider } from "../../shared/context/SessionRecoveryContext";
import { setThemeAuthSession } from "../../shared/context/ThemeContext";

function ThemeAuthBridge() {
  const auth = useOptionalAuth();
  const isAuthenticated = Boolean(auth?.isAuthenticated && auth?.user);
  const userId = auth?.user?.id;
  const companyId = auth?.user?.current_company_id;

  useEffect(() => {
    setThemeAuthSession(isAuthenticated ? { id: userId, current_company_id: companyId } : null);
  }, [isAuthenticated, userId, companyId]);

  useEffect(
    () => () => {
      setThemeAuthSession(null);
    },
    [],
  );

  return null;
}

export function AdminAuthProviders({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <ThemeAuthBridge />
      {/* Recuperação de sessão por fora dos domínios: o ProtectedRoute usa o
          `isRecovering` daqui para segurar a página enquanto a sessão é
          renovada (aba parada por muito tempo). */}
      <SessionRecoveryProvider>{children}</SessionRecoveryProvider>
    </AuthProvider>
  );
}
