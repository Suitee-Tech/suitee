import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "./AuthContext";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { contractService } from "../services/contract.service";
import type { Contract } from "../types";

type ContractsContextValue = {
  contracts: Contract[];
  refreshContracts: () => Promise<void>;
  addContract: (contract: Contract) => void;
};

const ContractsContext = createContext<ContractsContextValue | null>(null);

export function ContractsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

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

  useEffect(() => {
    if (!isAuthenticated) {
      setContracts([]);
      return;
    }

    const companyId = user?.current_company_id || user?.companies?.[0]?.id;
    if (!companyId || permissionsLoading) return;

    setContracts([]);
    if (can("contracts:read")) {
      void refreshContracts();
    }
  }, [can, isAuthenticated, permissionsLoading, refreshContracts, user?.companies, user?.current_company_id]);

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
