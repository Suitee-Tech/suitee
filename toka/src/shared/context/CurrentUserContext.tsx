import { createContext, useContext, useMemo, type ReactNode } from "react";

type CurrentUserContextValue = {
  userId?: string;
};

const CurrentUserContext = createContext<CurrentUserContextValue | null>(null);

export function CurrentUserProvider({
  children,
  userId,
}: {
  children: ReactNode;
  userId?: string;
}) {
  const value = useMemo(() => ({ userId }), [userId]);
  return <CurrentUserContext.Provider value={value}>{children}</CurrentUserContext.Provider>;
}

export function useCurrentUser() {
  const ctx = useContext(CurrentUserContext);
  if (!ctx) throw new Error("useCurrentUser must be used within CurrentUserProvider");
  return ctx;
}
