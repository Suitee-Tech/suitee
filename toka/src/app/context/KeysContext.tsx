import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Key, CreateKeyDTO } from "../services/key.service";

type KeysContextValue = {
  keys: Key[];
  addKey: (data: CreateKeyDTO) => Promise<void>;
  deleteKey: (id: string) => Promise<void>;
  checkoutKey: (id: string, person: string) => Promise<void>;
  checkinKey: (id: string) => Promise<void>;
};

const KeysContext = createContext<KeysContextValue | null>(null);

export function KeysProvider({
  keys,
  addKey,
  deleteKey,
  checkoutKey,
  checkinKey,
  children,
}: KeysContextValue & { children: ReactNode }) {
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
