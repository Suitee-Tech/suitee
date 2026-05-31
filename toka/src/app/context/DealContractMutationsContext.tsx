import { createContext, useContext, useMemo, type ReactNode } from "react";

type DealContractMutationsContextValue = {
  createContractFromDeal: (dealId: string, data: any) => Promise<any>;
};

const DealContractMutationsContext = createContext<DealContractMutationsContextValue | null>(null);

export function DealContractMutationsProvider({
  createContractFromDeal,
  children,
}: DealContractMutationsContextValue & { children: ReactNode }) {
  const value = useMemo<DealContractMutationsContextValue>(() => ({ createContractFromDeal }), [createContractFromDeal]);
  return <DealContractMutationsContext.Provider value={value}>{children}</DealContractMutationsContext.Provider>;
}

export function useDealContractMutationsContext() {
  const ctx = useContext(DealContractMutationsContext);
  if (!ctx) throw new Error("useDealContractMutationsContext must be used within DealContractMutationsProvider");
  return ctx;
}

