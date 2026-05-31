import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { DealStage } from "../types/esteiraDeal";

type EsteiraDealPipelineContextValue = {
  moveDeal: (id: string, toStage: DealStage) => Promise<void>;
  deleteDeal: (id: string) => Promise<void>;
};

const EsteiraDealPipelineContext = createContext<EsteiraDealPipelineContextValue | null>(null);

export function EsteiraDealPipelineProvider({
  moveDeal,
  deleteDeal,
  children,
}: EsteiraDealPipelineContextValue & { children: ReactNode }) {
  const value = useMemo<EsteiraDealPipelineContextValue>(() => ({ moveDeal, deleteDeal }), [deleteDeal, moveDeal]);
  return <EsteiraDealPipelineContext.Provider value={value}>{children}</EsteiraDealPipelineContext.Provider>;
}

export function useEsteiraDealPipelineContext() {
  const ctx = useContext(EsteiraDealPipelineContext);
  if (!ctx) throw new Error("useEsteiraDealPipelineContext must be used within EsteiraDealPipelineProvider");
  return ctx;
}
