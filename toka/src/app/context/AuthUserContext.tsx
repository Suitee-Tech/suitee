import type { ReactNode } from "react";
import { AuthUserProvider as SharedAuthUserProvider } from "../../shared/context/AuthUserContext";
import { useAuth } from "./AuthContext";

export { useAuthUser, type AuthUserLike } from "../../shared/context/AuthUserContext";

export function AuthUserProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return <SharedAuthUserProvider user={user}>{children}</SharedAuthUserProvider>;
}
