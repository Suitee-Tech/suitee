import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Contract } from "../types";

type ContractsContextValue = {
  contracts: Contract[];
  setContracts: React.Dispatch<React.SetStateAction<Contract[]>>;
  refreshContracts: () => Promise<void>;
};

const ContractsContext = createContext<ContractsContextValue | null>(null);

export function ContractsProvider({
  contracts,
  setContracts,
  refreshContracts,
  children,
}: ContractsContextValue & { children: ReactNode }) {
  const value = useMemo<ContractsContextValue>(
    () => ({
      contracts,
      setContracts,
      refreshContracts,
    }),
    [contracts, refreshContracts, setContracts],
  );

  return <ContractsContext.Provider value={value}>{children}</ContractsContext.Provider>;
}

export function useContractsContext() {
  const ctx = useContext(ContractsContext);
  if (!ctx) throw new Error("useContractsContext must be used within ContractsProvider");
  return ctx;
}
