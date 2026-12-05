import { createContext, useContext, useMemo, type ReactNode } from "react";

export type AuthUserLike = {
  id?: string;
  firstname?: string;
  lastname?: string;
  fullname?: string;
  email?: string;
  role?: string;
  permission?: string;
  avatar_url?: string;
  current_company_id?: string;
  companies?: Array<{ id: string }>;
} | null | undefined;

type AuthUserContextValue = {
  user: AuthUserLike;
};

const AuthUserContext = createContext<AuthUserContextValue | null>(null);

export function AuthUserProvider({ children, user }: { children: ReactNode; user: AuthUserLike }) {
  const value = useMemo(() => ({ user }), [user]);
  return <AuthUserContext.Provider value={value}>{children}</AuthUserContext.Provider>;
}

export function useAuthUser() {
  const ctx = useContext(AuthUserContext);
  if (!ctx) throw new Error("useAuthUser must be used within an AuthUserProvider");
  return ctx;
}

/** Versão segura para componentes que podem ser montados fora do AuthUserProvider (ex.: rotas isoladas ou testes). */
export function useOptionalAuthUser(): AuthUserLike {
  return useContext(AuthUserContext)?.user ?? null;
}
