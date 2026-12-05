import type { ReactNode } from "react";
import { AuthProvider } from "../../shared/context/AuthContext";
import { SessionRecoveryProvider } from "../../shared/context/SessionRecoveryContext";

export function AdminAuthProviders({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      {/* Recuperação de sessão por fora dos domínios: o ProtectedRoute usa o
          `isRecovering` daqui para segurar a página enquanto a sessão é
          renovada (aba parada por muito tempo). */}
      <SessionRecoveryProvider>{children}</SessionRecoveryProvider>
    </AuthProvider>
  );
}
