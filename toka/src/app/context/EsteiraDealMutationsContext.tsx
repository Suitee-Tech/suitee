import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { CreatePartyDTO } from "../services/deal.service";
import type { EsteiraDeal } from "../types/esteiraDeal";

type EsteiraDealMutationsContextValue = {
  addDeal: (deal: Omit<EsteiraDeal, "id" | "date"> & { parties?: CreatePartyDTO[] }) => Promise<void>;
  updateDeal: (id: string, updates: Partial<EsteiraDeal>) => Promise<void>;
};

const EsteiraDealMutationsContext = createContext<EsteiraDealMutationsContextValue | null>(null);

export function EsteiraDealMutationsProvider({
  addDeal,
  updateDeal,
  children,
}: EsteiraDealMutationsContextValue & { children: ReactNode }) {
  const value = useMemo<EsteiraDealMutationsContextValue>(() => ({ addDeal, updateDeal }), [addDeal, updateDeal]);
  return <EsteiraDealMutationsContext.Provider value={value}>{children}</EsteiraDealMutationsContext.Provider>;
}

export function useEsteiraDealMutationsContext() {
  const ctx = useContext(EsteiraDealMutationsContext);
  if (!ctx) throw new Error("useEsteiraDealMutationsContext must be used within EsteiraDealMutationsProvider");
  return ctx;
}
