import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { notifyApiError } from "../services/errorToast";
import {
  DEFAULT_CHECKLIST_TEMPLATES,
  type ChecklistItemStatus,
  type ChecklistTemplateId,
  type DocumentChecklistItem,
} from "../data";
import type {
  ChecklistItemDTO,
  ChecklistRequestedFieldDTO,
  DealDTO,
  InitChecklistDTO,
  AddChecklistItemDTO,
  UpdateChecklistItemStatusDTO,
} from "../services/deal.service";

type DealChecklistsContextValue = {
  dealChecklists: Record<string, DocumentChecklistItem[]>;
  updateChecklistFromDeal: (dealId: string, dealData: DealDTO | null | undefined) => void;
  initDealChecklist: (dealId: string, templateId: ChecklistTemplateId) => Promise<void>;
  addChecklistItem: (
    dealId: string,
    item: {
      name: string;
      category: DocumentChecklistItem["category"];
      required: boolean;
      description?: string;
      partyId?: string;
      requestMode?: "upload" | "form";
      requestedFields?: ChecklistRequestedFieldDTO[];
    },
    options?: { silent?: boolean },
  ) => Promise<DocumentChecklistItem | undefined>;
  removeChecklistItem: (dealId: string, itemId: string) => Promise<void>;
  updateChecklistItemStatus: (dealId: string, itemId: string, status: ChecklistItemStatus, reason?: string) => Promise<void>;
  solicitChecklistItem: (
    dealId: string,
    itemId: string,
    partyId?: string,
    requestedFields?: ChecklistRequestedFieldDTO[],
    requestMode?: "upload" | "form",
  ) => Promise<void>;
  solicitItemForParties: (
    dealId: string,
    itemId: string,
    partyIds: string[],
    requestedFields?: ChecklistRequestedFieldDTO[],
    requestMode?: "upload" | "form",
  ) => Promise<void>;
  solicitAllPending: (
    dealId: string,
    partyId?: string,
    itemIds?: string[],
    distributeGeneralToPartyIds?: string[],
  ) => Promise<void>;
};

const DealChecklistsContext = createContext<DealChecklistsContextValue | null>(null);

export function DealChecklistsProvider({
  children,
  isAuthenticated,
  companyId,
  canReadDeals,
  permissionsLoading,
  dealDTOs,
  fetchDealById,
  initChecklist,
  addChecklistItem: addChecklistItemDTO,
  removeChecklistItem: removeChecklistItemDTO,
  updateChecklistItemStatus: updateChecklistItemStatusDTO,
  solicitChecklistItem: solicitChecklistItemDTO,
}: {
  children: ReactNode;
  isAuthenticated: boolean;
  companyId?: string;
  canReadDeals: boolean;
  permissionsLoading: boolean;
  dealDTOs: DealDTO[];
  fetchDealById: (dealId: string) => Promise<DealDTO | null | undefined>;
  initChecklist: (dealId: string, data: InitChecklistDTO) => Promise<DealDTO | null | undefined>;
  addChecklistItem: (dealId: string, data: AddChecklistItemDTO) => Promise<DealDTO | null | undefined>;
  removeChecklistItem: (dealId: string, itemId: string) => Promise<DealDTO | null | undefined>;
  updateChecklistItemStatus: (
    dealId: string,
    itemId: string,
    data: UpdateChecklistItemStatusDTO,
  ) => Promise<DealDTO | null | undefined>;
  solicitChecklistItem: (
    dealId: string,
    itemId: string,
    partyId?: string,
    requestedFields?: ChecklistRequestedFieldDTO[],
    requestMode?: "upload" | "form",
  ) => Promise<DealDTO | null | undefined>;
}) {
  const [dealChecklists, setDealChecklists] = useState<Record<string, DocumentChecklistItem[]>>({});

  const mapChecklistDtoToLocal = useCallback(
    (dto: ChecklistItemDTO): DocumentChecklistItem => ({
      id: dto.id,
      name: dto.name,
      category: dto.category as DocumentChecklistItem["category"],
      partyId: dto.party_id,
      status: dto.status.toLowerCase() as ChecklistItemStatus,
      required: dto.required,
      description: dto.description,
      requestMode: dto.request_mode,
      requestedFields: dto.requested_fields,
      rejectionReason: dto.rejection_reason,
      uploadedAt: dto.uploaded_at,
      reviewedAt: dto.reviewed_at,
      solicited: dto.solicited,
      solicitedAt: dto.solicited_at,
      fileUrl: dto.file_url,
      fileName: dto.file_name,
      formSubmission: dto.form_submission
        ? {
            values: dto.form_submission.values ?? {},
            requestedFields: dto.form_submission.requested_fields,
            submittedBy: dto.form_submission.submitted_by,
            submittedAt: dto.form_submission.submitted_at,
          }
        : undefined,
    }),
    [],
  );

  const updateChecklistFromDeal = useCallback(
    (dealId: string, dealData: DealDTO | null | undefined) => {
      if (!dealData?.checklist) return;
      setDealChecklists((prev) => ({
        ...prev,
        [dealId]: (dealData.checklist as ChecklistItemDTO[]).map(mapChecklistDtoToLocal),
      }));
    },
    [mapChecklistDtoToLocal],
  );

  const initDealChecklist = useCallback(
    async (dealId: string, templateId: ChecklistTemplateId) => {
      const template = DEFAULT_CHECKLIST_TEMPLATES.find((t) => t.id === templateId);
      if (!template) return;

      try {
        const deal = await initChecklist(dealId, {
          items: template.items.map((item) => ({
            name: item.name,
            category: item.category,
            required: item.required,
            description: item.description,
            request_mode: item.requestMode,
            requested_fields: item.requestedFields,
          })),
        });
        if (deal) updateChecklistFromDeal(dealId, deal);
        toast.success(`Checklist "${template.label}" aplicado com ${template.items.length} documentos.`);
      } catch (error) {
        console.error("Erro ao inicializar checklist:", error);
        const items: DocumentChecklistItem[] = template.items.map((item, i) => ({
          id: `chk-${dealId}-${Date.now()}-${i}`,
          name: item.name,
          category: item.category,
          status: "pending",
          required: item.required,
          description: item.description,
          requestMode: item.requestMode,
          requestedFields: item.requestedFields,
        }));
        setDealChecklists((prev) => ({ ...prev, [dealId]: items }));
        toast.success(`Checklist "${template.label}" aplicado localmente (${items.length} documentos).`);
      }
    },
    [initChecklist, updateChecklistFromDeal],
  );

  const addChecklistItem = useCallback(
    async (
      dealId: string,
      item: {
        name: string;
        category: DocumentChecklistItem["category"];
        required: boolean;
        description?: string;
        partyId?: string;
        requestMode?: "upload" | "form";
        requestedFields?: ChecklistRequestedFieldDTO[];
      },
      options?: { silent?: boolean },
    ): Promise<DocumentChecklistItem | undefined> => {
      try {
        const previousIds = new Set((dealChecklists[dealId] || []).map((i) => i.id));
        const deal = await addChecklistItemDTO(dealId, {
          name: item.name,
          category: item.category,
          party_id: item.partyId,
          required: item.required,
          description: item.description,
          request_mode: item.requestMode,
          requested_fields: item.requestedFields,
        });
        if (deal) updateChecklistFromDeal(dealId, deal);
        if (!options?.silent) {
          toast.success(`"${item.name}" adicionado ao checklist.`);
        }
        const normName = item.name.trim().toLowerCase();
        const createdDto =
          deal?.checklist?.find((c) => !previousIds.has(c.id)) ??
          [...(deal?.checklist ?? [])]
            .reverse()
            .find((c) => (item.partyId ? c.party_id === item.partyId : !c.party_id) && c.name.trim().toLowerCase() === normName);
        return createdDto ? mapChecklistDtoToLocal(createdDto) : undefined;
      } catch (error) {
        console.error("Erro ao adicionar item:", error);
        const newItem: DocumentChecklistItem = {
          id: `chk-${dealId}-${Date.now()}`,
          name: item.name,
          category: item.category,
          partyId: item.partyId,
          status: "pending",
          required: item.required,
          description: item.description,
          requestMode: item.requestMode,
          requestedFields: item.requestedFields,
        };
        setDealChecklists((prev) => ({
          ...prev,
          [dealId]: [...(prev[dealId] || []), newItem],
        }));
        if (!options?.silent) {
          toast.success(`"${item.name}" adicionado localmente.`);
        }
        return newItem;
      }
    },
    [addChecklistItemDTO, dealChecklists, mapChecklistDtoToLocal, updateChecklistFromDeal],
  );

  const removeChecklistItem = useCallback(
    async (dealId: string, itemId: string) => {
      // Remoção otimista: o item sai da lista imediatamente (fila e cards
      // reagem na hora), sem esperar o round-trip da API/refresh do deal.
      const removedItem = (dealChecklists[dealId] ?? []).find((i) => i.id === itemId);
      setDealChecklists((prev) => ({
        ...prev,
        [dealId]: (prev[dealId] || []).filter((i) => i.id !== itemId),
      }));

      try {
        const deal = await removeChecklistItemDTO(dealId, itemId);
        if (deal) {
          // O endpoint devolve o deal inteiro; blindamos a lista contra um
          // payload que ainda traga o item (ID divergente/legado), senão o
          // update otimista era desfeito na mesma hora.
          updateChecklistFromDeal(dealId, {
            ...deal,
            checklist: (deal.checklist ?? []).filter((i) => i.id !== itemId),
          });
        }
      } catch (error) {
        console.error("Erro ao remover item:", error);
        if (removedItem) {
          setDealChecklists((prev) => ({
            ...prev,
            [dealId]: [
              removedItem,
              ...(prev[dealId] || []).filter((i) => i.id !== itemId),
            ],
          }));
        }
      }
    },
    [dealChecklists, removeChecklistItemDTO, updateChecklistFromDeal],
  );

  const updateChecklistItemStatus = useCallback(
    async (dealId: string, itemId: string, status: ChecklistItemStatus, reason?: string) => {
      const statusMap: Record<string, string> = {
        pending: "PENDING",
        uploaded: "UPLOADED",
        approved: "APPROVED",
        rejected: "REJECTED",
      };
      try {
        const deal = await updateChecklistItemStatusDTO(dealId, itemId, {
          status: (statusMap[status] || status.toUpperCase()) as any,
          rejection_reason: reason,
        });
        if (deal) updateChecklistFromDeal(dealId, deal);
      } catch (error) {
        console.error("Erro ao atualizar status:", error);
        if (!dealId.startsWith("NEG-")) {
          notifyApiError(error, { context: "Atualizar status do documento" });
          throw error;
        }
        setDealChecklists((prev) => ({
          ...prev,
          [dealId]: (prev[dealId] || []).map((i) =>
            i.id === itemId
              ? {
                  ...i,
                  status,
                  rejectionReason: status === "rejected" ? reason : undefined,
                  reviewedAt:
                    status === "approved" || status === "rejected" ? new Date().toISOString() : i.reviewedAt,
                  uploadedAt: status === "uploaded" ? new Date().toISOString() : i.uploadedAt,
                }
              : i,
          ),
        }));
      }
    },
    [updateChecklistItemStatusDTO, updateChecklistFromDeal],
  );

  const solicitChecklistItem = useCallback(
    async (
      dealId: string,
      itemId: string,
      partyId?: string,
      requestedFields?: ChecklistRequestedFieldDTO[],
      requestMode?: "upload" | "form",
    ) => {
      try {
        const deal = await solicitChecklistItemDTO(dealId, itemId, partyId, requestedFields, requestMode);
        if (deal) updateChecklistFromDeal(dealId, deal);
        toast.success("Solicitação enviada ao cliente via Portal.");
      } catch (error) {
        console.error("Erro ao solicitar item:", error);
        if (!dealId.startsWith("NEG-")) {
          notifyApiError(error, { context: "Solicitar documento" });
          throw error;
        }
        setDealChecklists((prev) => ({
          ...prev,
          [dealId]: (prev[dealId] || []).map((i) =>
            i.id === itemId
              ? {
                  ...i,
                  partyId: partyId ?? i.partyId,
                  requestedFields: requestedFields ?? i.requestedFields,
                  requestMode: requestMode ?? i.requestMode,
                  solicited: true,
                  solicitedAt: new Date().toISOString(),
                }
              : i,
          ),
        }));
        toast.success("Solicitação registrada localmente.");
      }
    },
    [solicitChecklistItemDTO, updateChecklistFromDeal],
  );

  const distributeGeneralItemLocally = useCallback(
    (
      dealId: string,
      sourceItem: DocumentChecklistItem,
      targetPartyIds: string[],
      requestedFields?: ChecklistRequestedFieldDTO[],
      requestMode?: "upload" | "form",
    ): number => {
      const now = new Date().toISOString();
      const normName = sourceItem.name.trim().toLowerCase();
      let distributed = 0;
      setDealChecklists((prev) => {
        const list = [...(prev[dealId] || [])];
        let reusedSource = Boolean(sourceItem.partyId);
        targetPartyIds.forEach((partyId, index) => {
          const existingIdx = list.findIndex(
            (i) => i.partyId === partyId && i.name.trim().toLowerCase() === normName,
          );
          if (existingIdx >= 0) {
            const existing = list[existingIdx];
            if (existing.status === "uploaded" || existing.status === "approved") return;
            list[existingIdx] = {
              ...existing,
              requestedFields: requestedFields ?? existing.requestedFields,
              requestMode: requestMode ?? existing.requestMode,
              solicited: true,
              solicitedAt: now,
            };
            distributed++;
            return;
          }
          if (!reusedSource && !sourceItem.partyId) {
            const srcIdx = list.findIndex((i) => i.id === sourceItem.id);
            if (srcIdx >= 0) {
              list[srcIdx] = {
                ...list[srcIdx],
                partyId,
                requestedFields: requestedFields ?? list[srcIdx].requestedFields,
                requestMode: requestMode ?? list[srcIdx].requestMode,
                solicited: true,
                solicitedAt: now,
              };
              reusedSource = true;
              distributed++;
              return;
            }
          }
          list.push({
            ...sourceItem,
            id: `chk-${dealId}-${Date.now()}-${index}`,
            partyId,
            status: "pending",
            requestedFields: requestedFields ?? sourceItem.requestedFields,
            requestMode: requestMode ?? sourceItem.requestMode,
            solicited: true,
            solicitedAt: now,
          });
          distributed++;
        });
        return { ...prev, [dealId]: list };
      });
      return distributed;
    },
    [],
  );

  const distributeGeneralItemPersisted = useCallback(
    async (
      dealId: string,
      sourceItem: DocumentChecklistItem,
      targetPartyIds: string[],
      requestedFields: ChecklistRequestedFieldDTO[] | undefined,
      requestMode: "upload" | "form" | undefined,
      snapshot: DocumentChecklistItem[],
      knownIds: Set<string>,
    ): Promise<{ solicitedCount: number; errorCount: number; lastError: unknown }> => {
      const normName = sourceItem.name.trim().toLowerCase();
      const existingByParty = new Map<string, DocumentChecklistItem>();
      for (const item of snapshot) {
        if (item.partyId && item.name.trim().toLowerCase() === normName) {
          existingByParty.set(item.partyId, item);
        }
      }

      let reusedSource = Boolean(sourceItem.partyId);
      let solicitedCount = 0;
      let errorCount = 0;
      let lastError: unknown = null;

      for (const partyId of targetPartyIds) {
        const existing = existingByParty.get(partyId);
        if (existing) {
          if (existing.status === "uploaded" || existing.status === "approved") continue;
          try {
            await solicitChecklistItemDTO(dealId, existing.id, partyId, requestedFields, requestMode);
            solicitedCount++;
          } catch (error) {
            errorCount++;
            lastError = error;
          }
          continue;
        }

        if (!reusedSource && !sourceItem.partyId) {
          try {
            await solicitChecklistItemDTO(dealId, sourceItem.id, partyId, requestedFields, requestMode);
            reusedSource = true;
            solicitedCount++;
          } catch (error) {
            errorCount++;
            lastError = error;
          }
          continue;
        }

        try {
          const addedDeal = await addChecklistItemDTO(dealId, {
            name: sourceItem.name,
            category: sourceItem.category,
            party_id: partyId,
            required: sourceItem.required,
            description: sourceItem.description,
            request_mode: requestMode ?? sourceItem.requestMode,
            requested_fields: requestedFields ?? sourceItem.requestedFields,
          });
          const createdDto =
            addedDeal?.checklist?.find((c) => !knownIds.has(c.id) && c.party_id === partyId) ??
            [...(addedDeal?.checklist ?? [])]
              .reverse()
              .find((c) => c.party_id === partyId && c.name.trim().toLowerCase() === normName);
          if (!createdDto?.id) {
            errorCount++;
            continue;
          }
          knownIds.add(createdDto.id);
          await solicitChecklistItemDTO(dealId, createdDto.id, partyId, requestedFields, requestMode);
          solicitedCount++;
        } catch (error) {
          errorCount++;
          lastError = error;
        }
      }

      return { solicitedCount, errorCount, lastError };
    },
    [addChecklistItemDTO, solicitChecklistItemDTO],
  );

  const solicitItemForParties = useCallback(
    async (
      dealId: string,
      itemId: string,
      partyIds: string[],
      requestedFields?: ChecklistRequestedFieldDTO[],
      requestMode?: "upload" | "form",
    ) => {
      const uniquePartyIds = Array.from(new Set(partyIds.map((id) => id.trim()).filter(Boolean)));
      if (uniquePartyIds.length === 0) {
        toast.info("Selecione ao menos uma parte para enviar a solicitação.");
        return;
      }

      let currentItems = dealChecklists[dealId] || [];
      let sourceItem = currentItems.find((i) => i.id === itemId);
      if (!sourceItem && !dealId.startsWith("NEG-")) {
        const refreshed = await fetchDealById(dealId);
        if (refreshed) {
          updateChecklistFromDeal(dealId, refreshed);
          currentItems = (refreshed.checklist ?? []).map(mapChecklistDtoToLocal);
          sourceItem = currentItems.find((i) => i.id === itemId);
        }
      }
      if (!sourceItem) {
        toast.error("Documento não encontrado no checklist.");
        return;
      }

      if (dealId.startsWith("NEG-")) {
        const distributed = distributeGeneralItemLocally(
          dealId,
          sourceItem,
          uniquePartyIds,
          requestedFields,
          requestMode,
        );
        toast.success(`Solicitação registrada localmente para ${distributed} parte(s).`);
        return;
      }

      const knownIds = new Set(currentItems.map((i) => i.id));
      const { solicitedCount, errorCount, lastError } = await distributeGeneralItemPersisted(
        dealId,
        sourceItem,
        uniquePartyIds,
        requestedFields,
        requestMode,
        currentItems,
        knownIds,
      );

      if (solicitedCount === 0 && lastError) {
        notifyApiError(lastError, { context: "Solicitar documento para as partes" });
        throw lastError;
      }

      try {
        const updatedDeal = await fetchDealById(dealId);
        updateChecklistFromDeal(dealId, updatedDeal);
      } catch {
        distributeGeneralItemLocally(dealId, sourceItem, uniquePartyIds, requestedFields, requestMode);
      }

      if (errorCount > 0) {
        toast.warning(`Solicitação enviada para ${solicitedCount} parte(s); ${errorCount} não puderam ser enviadas.`);
      } else {
        toast.success(
          `Solicitação enviada simultaneamente para ${solicitedCount} ${solicitedCount === 1 ? "parte" : "partes"}.`,
        );
      }
    },
    [
      dealChecklists,
      distributeGeneralItemLocally,
      distributeGeneralItemPersisted,
      fetchDealById,
      mapChecklistDtoToLocal,
      updateChecklistFromDeal,
    ],
  );

  const solicitAllPending = useCallback(
    async (
      dealId: string,
      partyId?: string,
      itemIds?: string[],
      distributeGeneralToPartyIds?: string[],
    ) => {
      const items = dealChecklists[dealId] || [];
      const uniqueGeneralTargets = Array.from(
        new Set((distributeGeneralToPartyIds ?? []).map((id) => id.trim()).filter(Boolean)),
      );
      const selectedSet = itemIds && itemIds.length > 0 ? new Set(itemIds) : null;
      const pendingItems = items.filter((i) => {
        if (selectedSet && !selectedSet.has(i.id)) return false;
        if (i.status !== "pending" || i.solicited) return false;
        // Solicitações form-only exigem parte-alvo (a menos que sejam distribuídas às partes).
        if (i.requestMode === "form" && !i.partyId && uniqueGeneralTargets.length === 0) return false;
        if (partyId === undefined) return true;
        if (partyId === "") return !i.partyId;
        return i.partyId === partyId;
      });

      const knownIds = new Set(items.map((i) => i.id));
      let successCount = 0;
      for (const item of pendingItems) {
        if (!item.partyId && uniqueGeneralTargets.length > 0) {
          if (dealId.startsWith("NEG-")) {
            successCount += distributeGeneralItemLocally(
              dealId,
              item,
              uniqueGeneralTargets,
              item.requestedFields,
              item.requestMode,
            );
          } else {
            const res = await distributeGeneralItemPersisted(
              dealId,
              item,
              uniqueGeneralTargets,
              item.requestedFields,
              item.requestMode,
              items,
              knownIds,
            );
            successCount += res.solicitedCount;
          }
          continue;
        }
        try {
          // Consistência kit x individual: a solicitação em lote carrega a
          // MESMA configuração do item (campos + modo), preservando o que o
          // operador definiu item a item — inclusive form-only.
          await solicitChecklistItemDTO(dealId, item.id, item.partyId, item.requestedFields, item.requestMode);
          successCount++;
        } catch {
          //
        }
      }

      if (successCount === 0 && pendingItems.length > 0 && !dealId.startsWith("NEG-")) {
        toast.error("Não foi possível enviar as solicitações selecionadas.");
        return;
      }

      try {
        const deal = await fetchDealById(dealId);
        updateChecklistFromDeal(dealId, deal);
      } catch {
        const now = new Date().toISOString();
        setDealChecklists((prev) => ({
          ...prev,
          [dealId]: (prev[dealId] || []).map((i) => {
            if (selectedSet && !selectedSet.has(i.id)) return i;
            const matches =
              i.status === "pending" &&
              !i.solicited &&
              (partyId === undefined ? true : partyId === "" ? !i.partyId : i.partyId === partyId);
            if (matches) return { ...i, solicited: true, solicitedAt: now };
            return i;
          }),
        }));
      }

      toast.success(`${successCount || "Todas as"} solicitações enviadas ao cliente.`);
    },
    [
      dealChecklists,
      distributeGeneralItemLocally,
      distributeGeneralItemPersisted,
      fetchDealById,
      solicitChecklistItemDTO,
      updateChecklistFromDeal,
    ],
  );

  useEffect(() => {
    if (!isAuthenticated || !companyId || permissionsLoading) {
      setDealChecklists({});
      return;
    }
    setDealChecklists({});
  }, [companyId, isAuthenticated, permissionsLoading]);

  useEffect(() => {
    if (!isAuthenticated || !companyId || permissionsLoading) return;
    if (!canReadDeals) return;

    const next: Record<string, DocumentChecklistItem[]> = {};
    for (const d of dealDTOs) {
      if (d.checklist && Array.isArray(d.checklist) && d.checklist.length > 0) {
        next[d.id] = (d.checklist as ChecklistItemDTO[]).map(mapChecklistDtoToLocal);
      }
    }
    if (Object.keys(next).length === 0) return;

    setDealChecklists((prev) => ({ ...prev, ...next }));
  }, [canReadDeals, companyId, dealDTOs, isAuthenticated, mapChecklistDtoToLocal, permissionsLoading]);

  const value = useMemo<DealChecklistsContextValue>(
    () => ({
      dealChecklists,
      updateChecklistFromDeal,
      initDealChecklist,
      addChecklistItem,
      removeChecklistItem,
      updateChecklistItemStatus,
      solicitChecklistItem,
      solicitItemForParties,
      solicitAllPending,
    }),
    [
      addChecklistItem,
      dealChecklists,
      initDealChecklist,
      removeChecklistItem,
      solicitAllPending,
      solicitChecklistItem,
      solicitItemForParties,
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
