import type { ReactNode } from "react";
import { CurrentUserProvider as SharedCurrentUserProvider } from "../../shared/context/CurrentUserContext";
import { useAuth } from "./AuthContext";

export { useCurrentUser } from "../../shared/context/CurrentUserContext";

export function CurrentUserProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return <SharedCurrentUserProvider userId={user?.id}>{children}</SharedCurrentUserProvider>;
}
