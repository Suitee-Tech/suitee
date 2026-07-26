import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useDataChangeRefresh } from "../hooks/useDataChangeRefresh";
import { contractService } from "../services/contract.service";
import type { Contract } from "../contracts/types";

type ContractsContextValue = {
  contracts: Contract[];
  refreshContracts: () => Promise<void>;
  addContract: (contract: Contract) => void;
};

const ContractsContext = createContext<ContractsContextValue | null>(null);

export function ContractsProvider({
  children,
  isAuthenticated,
  companyId,
  canReadContracts,
  permissionsLoading,
}: {
  children: ReactNode;
  isAuthenticated: boolean;
  companyId?: string;
  canReadContracts: boolean;
  permissionsLoading: boolean;
}) {
  const [contracts, setContracts] = useState<Contract[]>([]);

  const refreshContracts = useCallback(async () => {
    try {
      const apiContracts = await contractService.getAll();
      if (Array.isArray(apiContracts)) {
        setContracts(apiContracts);
      } else {
        setContracts([]);
      }
    } catch (error) {
      console.error("Erro ao buscar contratos:", error);
      setContracts([]);
    }
  }, []);

  const addContract = useCallback((contract: Contract) => {
    setContracts((prev) => {
      const idx = prev.findIndex((c) => c.id === contract.id);
      if (idx >= 0) {
        return prev.map((c) => (c.id === contract.id ? contract : c));
      }
      return [...prev, contract];
    });
  }, []);

  useDataChangeRefresh(["contracts"], refreshContracts, {
    enabled: isAuthenticated && Boolean(companyId) && !permissionsLoading && canReadContracts,
  });

  useEffect(() => {
    if (!isAuthenticated) {
      setContracts([]);
      return;
    }
    if (!companyId || permissionsLoading) return;

    setContracts([]);
    if (canReadContracts) {
      void refreshContracts();
    }
  }, [canReadContracts, companyId, isAuthenticated, permissionsLoading, refreshContracts]);

  const value = useMemo<ContractsContextValue>(
    () => ({
      contracts,
      refreshContracts,
      addContract,
    }),
    [addContract, contracts, refreshContracts],
  );

  return <ContractsContext.Provider value={value}>{children}</ContractsContext.Provider>;
}

export function useContractsContext() {
  const ctx = useContext(ContractsContext);
  if (!ctx) throw new Error("useContractsContext must be used within ContractsProvider");
  return ctx;
}
