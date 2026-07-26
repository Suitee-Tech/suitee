import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useAuth } from "./AuthContext";
import { usePermissionsContext } from "./PermissionsContext";
import { useDataChangeRefresh } from "../hooks/useDataChangeRefresh";
import { unwrapApiData } from "../services/api";
import { keyService, type CreateKeyDTO, type Key } from "../services/key.service";

type KeysContextValue = {
  keys: Key[];
  addKey: (data: CreateKeyDTO) => Promise<void>;
  deleteKey: (id: string) => Promise<void>;
  checkoutKey: (id: string, person: string) => Promise<void>;
  checkinKey: (id: string) => Promise<void>;
};

const KeysContext = createContext<KeysContextValue | null>(null);

export function KeysProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  const [keys, setKeys] = useState<Key[]>([]);

  const fetchKeys = useCallback(async () => {
    try {
      const response = await keyService.getAll();
      const data = unwrapApiData<Key[]>(response);
      if (Array.isArray(data)) setKeys(data);
    } catch (error) {
      console.error("Erro ao buscar chaves:", error);
    }
  }, []);

  const addKey = useCallback(async (data: CreateKeyDTO) => {
    try {
      const response = await keyService.create(data);
      const newKey = unwrapApiData<Key>(response);
      setKeys((prev) => [newKey, ...prev]);
      toast.success("Chave cadastrada!");
    } catch (error) {
      console.error("Erro ao cadastrar chave:", error);
      toast.error("Erro ao cadastrar chave.");
    }
  }, []);

  const deleteKey = useCallback(async (id: string) => {
    try {
      await keyService.delete(id);
      setKeys((prev) => prev.filter((k) => k.id !== id));
      toast.success("Chave removida.");
    } catch (error) {
      console.error("Erro ao remover chave:", error);
      toast.error("Erro ao remover chave.");
    }
  }, []);

  const checkoutKey = useCallback(async (id: string, person: string) => {
    try {
      const response = await keyService.checkout(id, person);
      const updated = unwrapApiData<Key>(response);
      setKeys((prev) => prev.map((k) => (k.id === id ? updated : k)));
      toast.success("Chave retirada!");
    } catch (error) {
      console.error("Erro ao retirar chave:", error);
      toast.error("Erro ao retirar chave.");
    }
  }, []);

  const checkinKey = useCallback(async (id: string) => {
    try {
      const response = await keyService.checkin(id);
      const updated = unwrapApiData<Key>(response);
      setKeys((prev) => prev.map((k) => (k.id === id ? updated : k)));
      toast.success("Chave devolvida!");
    } catch (error) {
      console.error("Erro ao devolver chave:", error);
      toast.error("Erro ao devolver chave.");
    }
  }, []);

  useDataChangeRefresh(["keys"], fetchKeys, {
    enabled:
      isAuthenticated &&
      Boolean(user?.current_company_id || user?.companies?.[0]?.id) &&
      !permissionsLoading &&
      can("rentals:inspect"),
  });

  useEffect(() => {
    if (!isAuthenticated) {
      setKeys([]);
      return;
    }

    const companyId = user?.current_company_id || user?.companies?.[0]?.id;
    if (!companyId || permissionsLoading) return;

    setKeys([]);

    if (can("rentals:inspect")) {
      void fetchKeys();
    }
  }, [can, fetchKeys, isAuthenticated, permissionsLoading, user?.companies, user?.current_company_id]);

  const value = useMemo<KeysContextValue>(
    () => ({
      keys,
      addKey,
      deleteKey,
      checkoutKey,
      checkinKey,
    }),
    [addKey, checkinKey, checkoutKey, deleteKey, keys],
  );

  return <KeysContext.Provider value={value}>{children}</KeysContext.Provider>;
}

export function useKeysContext() {
  const ctx = useContext(KeysContext);
  if (!ctx) throw new Error("useKeysContext must be used within KeysProvider");
  return ctx;
}
