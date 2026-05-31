import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Transaction } from "../types/transaction";
import type { Charge, CreateChargeDTO, MarkPaidDTO, UpdateChargeDTO } from "../services/charge.service";
import type { OwnerTransfer, CreateTransferDTO } from "../services/transfer.service";
import type { Collection, CreateCollectionDTO, UpdateCollectionDTO, AddActionDTO } from "../services/collection.service";

type FinanceContextValue = {
  transactions: Transaction[];
  addTransaction: (t: Transaction) => Promise<void>;
  updateTransaction: (id: string, updates: Partial<Transaction>) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;

  charges: Charge[];
  overdueCharges: Charge[];
  addCharge: (data: CreateChargeDTO) => Promise<void>;
  markChargePaid: (id: string, data: MarkPaidDTO) => Promise<void>;
  updateCharge: (id: string, data: UpdateChargeDTO) => Promise<void>;
  cancelCharge: (id: string, reason: string) => Promise<void>;
  notifyCharge: (id: string) => Promise<void>;

  transfers: OwnerTransfer[];
  addTransfer: (data: CreateTransferDTO) => Promise<void>;
  approveTransfer: (id: string) => Promise<void>;
  processTransfer: (id: string) => Promise<void>;

  collections: Collection[];
  addCollection: (data: CreateCollectionDTO) => Promise<void>;
  updateCollection: (id: string, data: UpdateCollectionDTO) => Promise<void>;
  addCollectionAction: (id: string, data: AddActionDTO) => Promise<void>;
  processDelinquency: () => Promise<any>;
};

const FinanceContext = createContext<FinanceContextValue | null>(null);

export function FinanceProvider({
  transactions,
  addTransaction,
  updateTransaction,
  deleteTransaction,
  charges,
  overdueCharges,
  addCharge,
  markChargePaid,
  updateCharge,
  cancelCharge,
  notifyCharge,
  transfers,
  addTransfer,
  approveTransfer,
  processTransfer,
  collections,
  addCollection,
  updateCollection,
  addCollectionAction,
  processDelinquency,
  children,
}: FinanceContextValue & { children: ReactNode }) {
  const value = useMemo<FinanceContextValue>(
    () => ({
      transactions,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      charges,
      overdueCharges,
      addCharge,
      markChargePaid,
      updateCharge,
      cancelCharge,
      notifyCharge,
      transfers,
      addTransfer,
      approveTransfer,
      processTransfer,
      collections,
      addCollection,
      updateCollection,
      addCollectionAction,
      processDelinquency,
    }),
    [
      addCharge,
      addCollection,
      addCollectionAction,
      addTransaction,
      addTransfer,
      approveTransfer,
      cancelCharge,
      charges,
      collections,
      deleteTransaction,
      markChargePaid,
      notifyCharge,
      overdueCharges,
      processDelinquency,
      processTransfer,
      transactions,
      transfers,
      updateCharge,
      updateCollection,
      updateTransaction,
    ],
  );

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinanceContext() {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error("useFinanceContext must be used within FinanceProvider");
  return ctx;
}
