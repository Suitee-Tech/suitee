import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { DocumentChecklistItem, ChecklistItemStatus, ChecklistTemplateId } from "../data";
import type { ChecklistRequestedFieldDTO } from "../services/deal.service";

type DealChecklistsContextValue = {
  dealChecklists: Record<string, DocumentChecklistItem[]>;
  updateChecklistFromDeal: (dealId: string, dealData: any) => void;
  initDealChecklist: (dealId: string, templateId: ChecklistTemplateId) => Promise<void>;
  addChecklistItem: (
    dealId: string,
    item: {
      name: string;
      category: DocumentChecklistItem["category"];
      required: boolean;
      description?: string;
      partyId?: string;
    },
  ) => Promise<void>;
  removeChecklistItem: (dealId: string, itemId: string) => Promise<void>;
  updateChecklistItemStatus: (
    dealId: string,
    itemId: string,
    status: ChecklistItemStatus,
    reason?: string,
  ) => Promise<void>;
  solicitChecklistItem: (
    dealId: string,
    itemId: string,
    partyId?: string,
    requestedFields?: ChecklistRequestedFieldDTO[],
  ) => Promise<void>;
  solicitAllPending: (dealId: string, partyId?: string) => Promise<void>;
};

const DealChecklistsContext = createContext<DealChecklistsContextValue | null>(null);

export function DealChecklistsProvider({
  dealChecklists,
  updateChecklistFromDeal,
  initDealChecklist,
  addChecklistItem,
  removeChecklistItem,
  updateChecklistItemStatus,
  solicitChecklistItem,
  solicitAllPending,
  children,
}: DealChecklistsContextValue & { children: ReactNode }) {
  const value = useMemo<DealChecklistsContextValue>(
    () => ({
      dealChecklists,
      updateChecklistFromDeal,
      initDealChecklist,
      addChecklistItem,
      removeChecklistItem,
      updateChecklistItemStatus,
      solicitChecklistItem,
      solicitAllPending,
    }),
    [
      addChecklistItem,
      dealChecklists,
      initDealChecklist,
      removeChecklistItem,
      solicitAllPending,
      solicitChecklistItem,
      updateChecklistFromDeal,
      updateChecklistItemStatus,
    ],
  );

  return <DealChecklistsContext.Provider value={value}>{children}</DealChecklistsContext.Provider>;
}

export function useDealChecklistsContext() {
  const ctx = useContext(DealChecklistsContext);
  if (!ctx) throw new Error("useDealChecklistsContext must be used within DealChecklistsProvider");
  return ctx;
}

