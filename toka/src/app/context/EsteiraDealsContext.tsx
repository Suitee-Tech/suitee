import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { EsteiraDeal } from "../types/esteiraDeal";

type EsteiraDealsContextValue = {
  deals: EsteiraDeal[];
};

const EsteiraDealsContext = createContext<EsteiraDealsContextValue | null>(null);

export function EsteiraDealsProvider({
  deals,
  children,
}: {
  deals: EsteiraDeal[];
  children: ReactNode;
}) {
  const value = useMemo<EsteiraDealsContextValue>(() => ({ deals }), [deals]);
  return <EsteiraDealsContext.Provider value={value}>{children}</EsteiraDealsContext.Provider>;
}

export function useEsteiraDealsContext() {
  const ctx = useContext(EsteiraDealsContext);
  if (!ctx) throw new Error("useEsteiraDealsContext must be used within EsteiraDealsProvider");
  return ctx;
}
