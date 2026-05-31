import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrapApiData } from "../services/api";
import { notifyApiError } from "../services/errorToast";
import { useAuth } from "./AuthContext";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import {
  dealService,
  type AddChecklistItemDTO,
  type AddProposalDTO,
  type AddSignerDTO,
  type ChecklistItemDTO,
  type ChecklistRequestedFieldDTO,
  type CreateDealDTO,
  type CreatePartyDTO,
  type DealDTO,
  type PartyRole,
  type UpdateChecklistItemStatusDTO,
  type UpdateDealStatusDTO,
  type UpdateDueDiligenceDTO,
  type UpdatePartyDTO,
  type UpdateSignerDTO,
  type UpdateSignerStatusDTO,
} from "../services/deal.service";
import { dealQueryKey, dealsListQueryKey, fetchDeal, fetchDealsList } from "../queries/deals";

type DealsContextValue = {
  dealDTOs: DealDTO[];
  fetchDealById: (id: string) => Promise<DealDTO>;
  createDeal: (dto: CreateDealDTO) => Promise<DealDTO>;
  deleteDeal: (id: string) => Promise<void>;
  updateDealStatus: (id: string, dto: UpdateDealStatusDTO) => Promise<DealDTO | null>;
  addProposal: (dealId: string, dto: AddProposalDTO) => Promise<DealDTO | null>;
  updateDueDiligence: (dealId: string, dto: UpdateDueDiligenceDTO) => Promise<DealDTO | null>;
  updatePartyDueDiligence: (dealId: string, partyId: string, dto: UpdateDueDiligenceDTO) => Promise<DealDTO | null>;
  addSigner: (dealId: string, dto: AddSignerDTO) => Promise<DealDTO | null>;
  updateSignerStatus: (dealId: string, signerId: string, dto: UpdateSignerStatusDTO) => Promise<DealDTO | null>;
  updateSigner: (dealId: string, signerId: string, dto: UpdateSignerDTO) => Promise<DealDTO | null>;
  inviteSigner: (dealId: string, signerId: string) => Promise<void>;
  addParty: (dealId: string, dto: CreatePartyDTO) => Promise<DealDTO | null>;
  removeParty: (dealId: string, partyId: string) => Promise<DealDTO | null>;
  setPartyPrimary: (dealId: string, partyId: string) => Promise<DealDTO | null>;
  updatePartyRole: (dealId: string, partyId: string, role: PartyRole) => Promise<DealDTO | null>;
  updateParty: (dealId: string, partyId: string, dto: UpdatePartyDTO) => Promise<DealDTO | null>;
  initChecklist: (dealId: string, dto: { items: Array<{ name: string; category: ChecklistItemDTO["category"]; required: boolean; description?: string }> }) => Promise<DealDTO | null>;
  addChecklistItem: (dealId: string, dto: AddChecklistItemDTO) => Promise<DealDTO | null>;
  removeChecklistItem: (dealId: string, itemId: string) => Promise<DealDTO | null>;
  updateChecklistItemStatus: (dealId: string, itemId: string, dto: UpdateChecklistItemStatusDTO) => Promise<DealDTO | null>;
  solicitChecklistItem: (dealId: string, itemId: string, partyId?: string, requestedFields?: ChecklistRequestedFieldDTO[]) => Promise<DealDTO | null>;
};

const DealsContext = createContext<DealsContextValue | null>(null);

export function DealsProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  const dealsQuery = useQuery({
    queryKey: dealsListQueryKey(),
    queryFn: () => fetchDealsList(),
    enabled: isAuthenticated && !!user?.current_company_id && !permissionsLoading && can("deals:read"),
  });

  const dealDTOs = useMemo(() => dealsQuery.data ?? [], [dealsQuery.data]);

  const fetchDealById = useCallback(
    async (id: string) => {
      return queryClient.fetchQuery({
        queryKey: dealQueryKey(id),
        queryFn: () => fetchDeal(id),
      });
    },
    [queryClient],
  );

  useEffect(() => {
    if (dealsQuery.isError && dealsQuery.error) {
      notifyApiError(dealsQuery.error, { context: "Carregar negócios" });
    }
  }, [dealsQuery.error, dealsQuery.isError]);

  // Reset cached deals state when the active company changes so leads/deals from
  // the previous tenant are not visible while the next fetch is in flight.
  const previousCompanyId = useRef<string | undefined>(user?.current_company_id);
  useEffect(() => {
    const next = user?.current_company_id;
    const prev = previousCompanyId.current;
    if (prev && next && prev !== next) {
      queryClient.removeQueries({ queryKey: ["deals"] });
      queryClient.removeQueries({ queryKey: ["deal"] });
    }
    previousCompanyId.current = next;
  }, [queryClient, user?.current_company_id]);

  useEffect(() => {
    if (isAuthenticated) return;
    queryClient.removeQueries({ queryKey: ["deals"] });
    queryClient.removeQueries({ queryKey: ["deal"] });
  }, [isAuthenticated, queryClient]);

  const upsertDeal = useCallback(
    (next: DealDTO) => {
      queryClient.setQueryData<DealDTO>(dealQueryKey(next.id), next);
      queryClient.setQueriesData<DealDTO[]>({ queryKey: ["deals"] }, (prev) => {
        if (!Array.isArray(prev)) return prev;
        const idx = prev.findIndex((d) => d.id === next.id);
        if (idx === -1) return [next, ...prev];
        const copy = prev.slice();
        copy[idx] = next;
        return copy;
      });
    },
    [queryClient],
  );

  const invalidateDeal = useCallback(
    async (dealId: string) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: dealQueryKey(dealId) }),
        queryClient.invalidateQueries({ queryKey: dealsListQueryKey() }),
      ]);
    },
    [queryClient],
  );

  const createDeal = useCallback(
    async (dto: CreateDealDTO) => {
      const res = await dealService.create(dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(deal.id);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const deleteDeal = useCallback(
    async (id: string) => {
      await dealService.delete(id);
      queryClient.removeQueries({ queryKey: dealQueryKey(id) });
      queryClient.setQueriesData<DealDTO[]>({ queryKey: ["deals"] }, (prev) => {
        if (!Array.isArray(prev)) return prev;
        return prev.filter((d) => d.id !== id);
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: dealQueryKey(id) }),
        queryClient.invalidateQueries({ queryKey: dealsListQueryKey() }),
      ]);
    },
    [queryClient],
  );

  const updateDealStatus = useCallback(
    async (id: string, dto: UpdateDealStatusDTO) => {
      const res = await dealService.updateStatus(id, dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(id);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const addProposal = useCallback(
    async (dealId: string, dto: AddProposalDTO) => {
      const res = await dealService.addProposal(dealId, dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const updateDueDiligence = useCallback(
    async (dealId: string, dto: UpdateDueDiligenceDTO) => {
      const res = await dealService.updateDueDiligence(dealId, dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const updatePartyDueDiligence = useCallback(
    async (dealId: string, partyId: string, dto: UpdateDueDiligenceDTO) => {
      const res = await dealService.updatePartyDueDiligence(dealId, partyId, dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const addSigner = useCallback(
    async (dealId: string, dto: AddSignerDTO) => {
      const res = await dealService.addSigner(dealId, dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const updateSignerStatus = useCallback(
    async (dealId: string, signerId: string, dto: UpdateSignerStatusDTO) => {
      const res = await dealService.updateSignerStatus(dealId, signerId, dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const updateSigner = useCallback(
    async (dealId: string, signerId: string, dto: UpdateSignerDTO) => {
      const res = await dealService.updateSigner(dealId, signerId, dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const inviteSigner = useCallback(async (dealId: string, signerId: string) => {
    await dealService.inviteSigner(dealId, signerId);
  }, []);

  const addParty = useCallback(
    async (dealId: string, dto: CreatePartyDTO) => {
      const res = await dealService.addParty(dealId, dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const removeParty = useCallback(
    async (dealId: string, partyId: string) => {
      const res = await dealService.removeParty(dealId, partyId);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const setPartyPrimary = useCallback(
    async (dealId: string, partyId: string) => {
      const res = await dealService.setPartyPrimary(dealId, partyId);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const updatePartyRole = useCallback(
    async (dealId: string, partyId: string, role: PartyRole) => {
      const res = await dealService.updatePartyRole(dealId, partyId, { role });
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const updateParty = useCallback(
    async (dealId: string, partyId: string, dto: UpdatePartyDTO) => {
      const res = await dealService.updateParty(dealId, partyId, dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const initChecklist = useCallback(
    async (dealId: string, dto: { items: Array<{ name: string; category: ChecklistItemDTO["category"]; required: boolean; description?: string }> }) => {
      const res = await dealService.initChecklist(dealId, dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const addChecklistItem = useCallback(
    async (dealId: string, dto: AddChecklistItemDTO) => {
      const res = await dealService.addChecklistItem(dealId, dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const removeChecklistItem = useCallback(
    async (dealId: string, itemId: string) => {
      const res = await dealService.removeChecklistItem(dealId, itemId);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const updateChecklistItemStatus = useCallback(
    async (dealId: string, itemId: string, dto: UpdateChecklistItemStatusDTO) => {
      const res = await dealService.updateChecklistItemStatus(dealId, itemId, dto);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const solicitChecklistItem = useCallback(
    async (dealId: string, itemId: string, partyId?: string, requestedFields?: ChecklistRequestedFieldDTO[]) => {
      const res = await dealService.solicitChecklistItem(dealId, itemId, partyId, requestedFields);
      const deal = unwrapApiData<DealDTO>(res);
      upsertDeal(deal);
      await invalidateDeal(dealId);
      return deal;
    },
    [invalidateDeal, upsertDeal],
  );

  const value = useMemo<DealsContextValue>(
    () => ({
      dealDTOs,
      fetchDealById,
      createDeal,
      deleteDeal,
      updateDealStatus,
      addProposal,
      updateDueDiligence,
      updatePartyDueDiligence,
      addSigner,
      updateSignerStatus,
      updateSigner,
      inviteSigner,
      addParty,
      removeParty,
      setPartyPrimary,
      updatePartyRole,
      updateParty,
      initChecklist,
      addChecklistItem,
      removeChecklistItem,
      updateChecklistItemStatus,
      solicitChecklistItem,
    }),
    [
      addChecklistItem,
      addParty,
      addProposal,
      addSigner,
      createDeal,
      dealDTOs,
      deleteDeal,
      fetchDealById,
      initChecklist,
      removeChecklistItem,
      removeParty,
      setPartyPrimary,
      solicitChecklistItem,
      updateChecklistItemStatus,
      updateDealStatus,
      updateDueDiligence,
      updateParty,
      updatePartyDueDiligence,
      updatePartyRole,
      updateSignerStatus,
      updateSigner,
      inviteSigner,
    ],
  );

  return <DealsContext.Provider value={value}>{children}</DealsContext.Provider>;
}

export function useDealsContext() {
  const ctx = useContext(DealsContext);
  if (!ctx) {
    throw new Error("useDealsContext must be used within DealsProvider");
  }
  return ctx;
}
