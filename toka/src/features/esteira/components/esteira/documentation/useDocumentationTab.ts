import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { formatGuaranteeTypeLabel } from "../../../../../shared/components/contracts/ContractGuaranteeCard";
import { flags } from "../../../../../shared/config/flags";
import { useOptionalAuth } from "../../../../../shared/context/AuthContext";
import { useDealChecklistsContext } from "../../../../../shared/context/DealChecklistsContext";
import { useDealsContext } from "../../../../../shared/context/DealsContext";
import { usePermissionsContext } from "../../../../../shared/context/PermissionsContext";
import {
  DEFAULT_CHECKLIST_TEMPLATES,
  type ChecklistItemCategory,
  type ChecklistTemplateId,
  type DocumentChecklistItem,
} from "../../../../../shared/data";
import { PARTY_ROLE_LABELS } from "../../../../../shared/deals/partyLabels";
import { ANALYSIS_CRITERION_LABELS, type AnalysisCriterion } from "../../../../../shared/documents/types";
import { useDealGuarantee } from "../../../../../shared/hooks/useDealGuarantee";
import { checklistItemsForGuarantee } from "../../../../../shared/lib/guaranteePricing";
import { toGatewayUrl } from "../../../../../shared/services/api";
import {
  dealService,
  type ChecklistTemplateDTO,
  type DealDTO,
  type PartyDTO,
} from "../../../../../shared/services/deal.service";
import { documentService, type DocumentDTO } from "../../../../../shared/services/document.service";
import type { ConfigScopeOption } from "./ChecklistConfigSheet";
import { useChecklistRequests } from "./useChecklistRequests";
import {
  buildGroupedReviewQueue,
  canRequestChecklistItem,
  computeMissingGuaranteeDocs,
  findLinkedDocumentIn,
  normalizeChecklistTemplates,
  type ConfirmChecklistAction,
  type DocStatusFilter,
  type PendingReviewFilter,
} from "./documentationUtils";

/** Hook de estado, queries e ações da guia Documentos da Esteira Digital. */
export function useDocumentationTab(dealDetails: DealDTO | null) {
  const {
    dealChecklists,
    initDealChecklist,
    addChecklistItem,
    removeChecklistItem,
    updateChecklistItemStatus,
    solicitChecklistItem,
    solicitItemForParties,
    solicitAllPending,
  } = useDealChecklistsContext();
  const { fetchDealById } = useDealsContext();
  const { can, functionalRole, isLoading: permissionsLoading } = usePermissionsContext();
  const canValidateDocuments =
    !permissionsLoading && functionalRole !== null && can("documents:validate");

  const dealId = dealDetails?.id || "";
  const parties = dealDetails?.parties ?? [];
  const isMultiParty = flags.multiPartyUI && parties.length > 0;
  const checklist = useMemo(() => dealChecklists[dealId] ?? [], [dealChecklists, dealId]);

  const guaranteeQuery = useDealGuarantee(dealId, dealDetails?.type === "RENT");
  const activeGuarantee = guaranteeQuery.data?.active ?? null;
  const activeGuaranteeLabel = activeGuarantee
    ? formatGuaranteeTypeLabel(activeGuarantee.type, activeGuarantee.subtype)
    : null;
  const suggestedGuaranteeDocs = useMemo(
    () => (activeGuarantee ? checklistItemsForGuarantee(activeGuarantee.type, activeGuarantee.subtype) : []),
    [activeGuarantee],
  );
  const missingGuaranteeDocs = useMemo(
    () => computeMissingGuaranteeDocs(suggestedGuaranteeDocs, checklist),
    [suggestedGuaranteeDocs, checklist],
  );

  const [applyingGuaranteeDocs, setApplyingGuaranteeDocs] = useState(false);
  const applyingGuaranteeDocsRef = useRef(false);
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemCategory, setNewItemCategory] = useState<ChecklistItemCategory>("pessoal");
  const [newItemRequired, setNewItemRequired] = useState(true);
  const [newItemMode, setNewItemMode] = useState<"upload" | "form">("upload");
  const [addAndSolicitAllParties, setAddAndSolicitAllParties] = useState(false);
  const [selectedPartyId, setSelectedPartyId] = useState<string>("");
  const [emptyTargetPartyId, setEmptyTargetPartyId] = useState<string>("");
  const [viewer, setViewer] = useState<{ url: string; title?: string } | null>(null);
  const [openPicker, setOpenPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerSelected, setPickerSelected] = useState<Record<string, boolean>>({});
  const [selectedTemplateByParty, setSelectedTemplateByParty] = useState<Record<string, ChecklistTemplateId | "">>({});
  const [selectedTemplateGeneral, setSelectedTemplateGeneral] = useState<ChecklistTemplateId | "">("");
  const [confirmAction, setConfirmAction] = useState<ConfirmChecklistAction | null>(null);
  const [statusFilter, setStatusFilter] = useState<DocStatusFilter>("all");
  const [search, setSearch] = useState("");
  const [configOpen, setConfigOpen] = useState(false);
  const [review, setReview] = useState<{ party: PartyDTO; document: DocumentDTO; item?: DocumentChecklistItem } | null>(
    null,
  );
  const [formReview, setFormReview] = useState<{ party: PartyDTO; item: DocumentChecklistItem } | null>(null);
  const [reviewFilter, setReviewFilter] = useState<PendingReviewFilter>("all");
  const [extractionBusy, setExtractionBusy] = useState<Record<string, boolean>>({});

  const tenantId = useOptionalAuth()?.user?.current_company_id ?? dealDetails?.tenant_id ?? "no-tenant";
  const extractionDocsQuery = useQuery({
    queryKey: ["deal-extraction-docs", tenantId, dealId],
    queryFn: () => documentService.getByEntity(dealId, "deal"),
    enabled: !!dealId,
    refetchInterval: (query) => {
      const docs = query.state.data?.data ?? [];
      return docs.some((doc) => doc.extraction_status === "pending" || doc.extraction_status === "processing")
        ? 5000
        : false;
    },
  });

  const queryClient = useQueryClient();
  const refreshExtractionDocs = async () => {
    const [result] = await Promise.all([
      extractionDocsQuery.refetch(),
      queryClient.invalidateQueries({ queryKey: ["deal-all-documents", tenantId, dealId] }),
    ]);
    return result;
  };

  const templatesQuery = useQuery({
    queryKey: ["checklist-templates", tenantId],
    queryFn: () => dealService.listChecklistTemplates(),
    staleTime: 5 * 60_000,
  });

  const templates: ChecklistTemplateDTO[] = useMemo(() => {
    const raw =
      templatesQuery.data && templatesQuery.data.length > 0
        ? templatesQuery.data
        : (DEFAULT_CHECKLIST_TEMPLATES as unknown as ChecklistTemplateDTO[]);
    return normalizeChecklistTemplates(raw, dealDetails?.type);
  }, [dealDetails?.type, templatesQuery.data]);

  const allDocuments = extractionDocsQuery.data?.data ?? [];
  const findLinkedDocument = (item: DocumentChecklistItem): DocumentDTO | undefined =>
    findLinkedDocumentIn(allDocuments, item);

  const partyNameById = parties.reduce<Record<string, string>>((acc, p) => {
    acc[p.id] = p.name || p.email || p.lead_id || p.id;
    return acc;
  }, {});
  const partyRoleById = parties.reduce<Record<string, string>>((acc, p) => {
    acc[p.id] = p.role;
    return acc;
  }, {});

  const requests = useChecklistRequests({
    dealId,
    checklist,
    parties,
    partyNameById,
    partyRoleById,
    solicitChecklistItem,
    solicitItemForParties,
    solicitAllPending,
    updateChecklistItemStatus,
  });

  const { groups: reviewQueueGroups, counts: reviewCounts } = buildGroupedReviewQueue({
    allDocuments,
    checklist,
    parties,
  });
  const visibleReviewGroups = reviewQueueGroups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          reviewFilter === "all" ||
          item.risk === reviewFilter ||
          (reviewFilter === "failed" && item.risk === "empty"),
      ),
    }))
    .filter((group) => group.items.length > 0);

  const openFormReview = (item: DocumentChecklistItem) => {
    if (!item.partyId) {
      toast.error("Vincule uma parte a este formulário antes de revisar os campos.");
      return;
    }
    const target = parties.find((party) => party.id === item.partyId);
    if (!target) {
      toast.error("Parte do formulário não encontrada.");
      return;
    }
    setFormReview({ party: target, item });
  };

  const linkItemToAnalysis = async (
    item: DocumentChecklistItem,
    partyId: string,
    criterion: AnalysisCriterion,
    linkedDoc?: DocumentDTO,
  ) => {
    if (!dealId || !partyId) return;
    try {
      await dealService.linkAnalysisEvidence(dealId, partyId, {
        checklist_item_id: item.id,
        document_id: linkedDoc?.id,
        criterion,
      });
      await Promise.all([
        refreshExtractionDocs(),
        queryClient.invalidateQueries({ queryKey: ["deal-analysis-documents", tenantId, dealId] }),
      ]);
      toast.success(`Documento associado ao critério ${ANALYSIS_CRITERION_LABELS[criterion]} na Análise.`);
    } catch (err) {
      toast.error("Não foi possível associar o documento à análise.");
      throw err;
    }
  };

  const requestExtraction = async (doc: DocumentDTO) => {
    setExtractionBusy((prev) => ({ ...prev, [doc.id]: true }));
    try {
      await documentService.reExtract(doc.id);
      toast.success("Extração de IA solicitada. Os campos aparecerão nesta tela.");
      await refreshExtractionDocs();
    } catch {
      toast.error("Não foi possível solicitar a extração de IA.");
    } finally {
      setExtractionBusy((prev) => ({ ...prev, [doc.id]: false }));
    }
  };

  const openDocumentReview = async (item: DocumentChecklistItem) => {
    let doc = findLinkedDocument(item);
    if (!doc) {
      try {
        toast.success("Reconciliando o documento do checklist…");
        await dealService.backfillChecklistDocuments();
        const refreshed = await refreshExtractionDocs();
        doc = findLinkedDocumentIn(refreshed.data?.data ?? [], item);
      } catch {
        toast.error("Não foi possível reconciliar o documento. Reenvie o arquivo ou tente novamente.");
        return;
      }
      if (!doc) {
        toast.error("Documento do checklist não encontrado após a reconciliação.");
        return;
      }
    }
    const target =
      parties.find((party) => party.id === item.partyId) ??
      parties.find((p) => p.id === doc!.extraction?.applied_party_id) ??
      (parties.length === 1 ? parties[0] : undefined);
    if (!target) {
      toast.error("Parte do documento não identificada.");
      return;
    }
    const hasFields = doc.extraction_status === "completed" && (doc.extraction?.fields?.length ?? 0) > 0;
    if (hasFields) {
      setReview({ party: target, document: doc, item });
      return;
    }
    if (doc.extraction_status === "pending" || doc.extraction_status === "processing") {
      toast.success("A IA já está processando este documento.");
      return;
    }
    await requestExtraction(doc);
  };

  const handleAddItem = async () => {
    if (!newItemName.trim() || !dealId) return;
    const created = await addChecklistItem(dealId, {
      name: newItemName.trim(),
      category: newItemCategory,
      required: newItemRequired,
      partyId: selectedPartyId || undefined,
      requestMode: newItemMode,
    });
    if (!selectedPartyId && addAndSolicitAllParties && parties.length > 0 && created?.id) {
      try {
        await solicitItemForParties(
          dealId,
          created.id,
          parties.map((p) => p.id),
          undefined,
          newItemMode,
        );
      } catch {
        // Erro já notificado pelo contexto.
      }
    }
    setNewItemName("");
    setNewItemCategory("pessoal");
    setNewItemRequired(true);
    setNewItemMode("upload");
    setAddAndSolicitAllParties(false);
    setIsAddingItem(false);
  };

  const applyTemplate = async (
    templateId: ChecklistTemplateId,
    partyId: string | null,
    mode: "append" | "replace",
    options?: { solicitAfter?: boolean },
  ) => {
    if (!dealId) return;
    const template = templates.find((t) => t.id === templateId);
    if (!template) {
      toast.error("Modelo de checklist não encontrado.");
      return;
    }
    const normalize = (s: string) => s.trim().toLowerCase();
    const partyKey = partyId ?? "";
    const current = checklist.filter((i) => (partyKey ? i.partyId === partyKey : !i.partyId));

    if (mode === "replace") {
      for (const item of current) {
        await removeChecklistItem(dealId, item.id);
      }
      setReview(null);
      setFormReview(null);
      await refreshExtractionDocs();
    }

    const existingNames = new Set(current.map((i) => normalize(i.name)));
    let added = 0;
    for (const item of template.items) {
      const key = normalize(item.name);
      if (existingNames.has(key) && mode === "append") continue;
      await addChecklistItem(dealId, {
        name: item.name,
        category: item.category,
        required: item.required,
        description: item.description,
        partyId: partyKey || undefined,
        requestMode: item.request_mode ?? undefined,
        requestedFields: item.requested_fields,
      });
      existingNames.add(key);
      added++;
    }

    if (options?.solicitAfter) {
      try {
        const refreshed = await fetchDealById(dealId);
        const candidates = (refreshed?.checklist ?? []).filter((item) => {
          if (item.status !== "PENDING" || item.solicited) return false;
          if (item.request_mode === "form" && !item.party_id) return false;
          return partyKey ? item.party_id === partyKey : !item.party_id;
        });
        let sentCount = 0;
        for (const item of candidates) {
          try {
            await dealService.solicitChecklistItem(
              dealId,
              item.id,
              item.party_id,
              item.requested_fields,
              item.request_mode,
            );
            sentCount++;
          } catch {
            // segue solicitando os demais itens disponíveis
          }
        }
        await fetchDealById(dealId);
        toast.success(
          sentCount > 0
            ? `Pacote "${template.label}" aplicado e ${sentCount} item(ns) solicitado(s) ao cliente.`
            : `Pacote "${template.label}" aplicado (${added} novos itens).`,
        );
      } catch {
        toast.success(`Checklist "${template.label}" aplicado (${added} itens).`);
      }
      return;
    }

    toast.success(
      mode === "replace"
        ? `Checklist "${template.label}" aplicado (${added} itens).`
        : `Checklist "${template.label}" complementado (${added} itens).`,
    );
  };

  const applyPickerSelection = async () => {
    if (!dealId) return;
    const partyKey = selectedPartyId || "";
    const normalize = (s: string) => s.trim().toLowerCase();
    const existing = new Set(
      checklist
        .filter((i) => (partyKey ? i.partyId === partyKey : !i.partyId))
        .map((i) => normalize(i.name)),
    );
    const selectedKeys = Object.entries(pickerSelected)
      .filter(([, v]) => v)
      .map(([k]) => k);
    let added = 0;
    for (const key of selectedKeys) {
      const [tplId, name] = key.split("::");
      const tpl = templates.find((t) => t.id === tplId);
      const item = tpl?.items.find((i) => i.name === name);
      if (!item || existing.has(normalize(item.name))) continue;
      await addChecklistItem(dealId, {
        name: item.name,
        category: item.category,
        required: item.required,
        description: item.description,
        partyId: partyKey || undefined,
        requestMode: item.request_mode ?? undefined,
        requestedFields: item.requested_fields,
      });
      existing.add(normalize(item.name));
      added++;
    }
    toast.success(`${added} documento(s) adicionado(s) ao checklist.`);
    setPickerSelected({});
    setPickerQuery("");
    setOpenPicker(false);
  };

  const clearPartyChecklist = async (partyId: string | null) => {
    if (!dealId) return;
    const partyKey = partyId ?? "";
    const current = checklist.filter((i) => (partyKey ? i.partyId === partyKey : !i.partyId));
    for (const item of current) {
      await removeChecklistItem(dealId, item.id);
    }
    setReview(null);
    setFormReview(null);
    await refreshExtractionDocs();
    toast.success("Checklist removido.");
  };

  const handleApplyGuaranteeDocs = async () => {
    if (!dealId || !activeGuarantee || missingGuaranteeDocs.length === 0 || applyingGuaranteeDocsRef.current) {
      return;
    }
    applyingGuaranteeDocsRef.current = true;
    setApplyingGuaranteeDocs(true);
    try {
      const guarantorParty = parties.find((p) => p.role === "guarantor");
      let added = 0;
      for (const doc of missingGuaranteeDocs) {
        const targetPartyId = doc.forGuarantor && guarantorParty ? guarantorParty.id : undefined;
        await addChecklistItem(
          dealId,
          {
            name: doc.name,
            category: doc.category,
            required: doc.required,
            description: doc.description,
            ...(targetPartyId ? { partyId: targetPartyId } : {}),
          },
          { silent: true },
        );
        added += 1;
      }
      const toastId = `guarantee-checklist-${dealId}`;
      if (added === 0) {
        toast.info("Todos os documentos dessa garantia já estão no checklist.", { id: toastId });
      } else {
        toast.success(`${added} documento(s) da garantia adicionado(s) ao checklist.`, { id: toastId });
      }
    } catch {
      toast.error("Erro ao adicionar documentos da garantia.", { id: `guarantee-checklist-err-${dealId}` });
    } finally {
      applyingGuaranteeDocsRef.current = false;
      setApplyingGuaranteeDocs(false);
    }
  };

  const executeConfirmAction = async () => {
    const action = confirmAction;
    if (!action) return;
    try {
      if (action.kind === "remove-item") {
        await removeChecklistItem(dealId, action.itemId);
        if (review?.item?.id === action.itemId) setReview(null);
        if (formReview?.item?.id === action.itemId) setFormReview(null);
        await refreshExtractionDocs();
      } else if (action.kind === "clear") {
        await clearPartyChecklist(action.partyId);
      } else {
        await applyTemplate(action.templateId, action.partyId, "replace");
      }
      setConfirmAction(null);
    } catch (e) {
      toast.error("Não foi possível aplicar a alteração no checklist.");
      throw e;
    }
  };

  const statusMatches = (item: DocumentChecklistItem) => {
    if (statusFilter === "all") return true;
    if (statusFilter === "analysis") return item.status === "uploaded";
    if (statusFilter === "pending") return item.status === "pending" && !item.solicited;
    if (statusFilter === "solicited") return item.status === "pending" && !!item.solicited;
    return item.status === statusFilter;
  };

  const searchMatches = (item: DocumentChecklistItem) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return item.name.toLowerCase().includes(q) || (item.description ?? "").toLowerCase().includes(q);
  };

  const openConfig = (partyId?: string | null) => {
    setSelectedPartyId(partyId ?? "");
    setIsAddingItem(false);
    setConfigOpen(true);
  };

  const openAddItemFor = (partyId: string) => {
    setSelectedPartyId(partyId);
    setIsAddingItem(true);
    setConfigOpen(true);
  };

  const openChecklistItemFile = (item: DocumentChecklistItem) => {
    const fileUrl =
      item.fileUrl || (dealId && item.id ? `/api/v1/deals/${dealId}/checklist/${item.id}/download` : "");
    if (!fileUrl) {
      toast.error("Arquivo ainda não disponível.");
      return;
    }
    setViewer({ url: toGatewayUrl(fileUrl), title: item.name });
  };

  const hasParties = parties.length > 0;
  const requestableTotal = checklist.filter((item) => canRequestChecklistItem(item, hasParties)).length;

  const configScopes: ConfigScopeOption[] = [
    {
      key: "general",
      partyId: null,
      initial: "G",
      tabLabel: "Geral",
      title: "Geral",
      subtitle: "Itens que não pertencem a uma parte específica",
      items: checklist.filter((item) => !item.partyId),
      templateId: selectedTemplateGeneral,
      setTemplateId: setSelectedTemplateGeneral,
    },
    ...(isMultiParty
      ? parties.map((party) => ({
          key: party.id,
          partyId: party.id,
          initial: (partyNameById[party.id] ?? "?").charAt(0).toUpperCase(),
          tabLabel: partyNameById[party.id] ?? party.id,
          title: `${PARTY_ROLE_LABELS[party.role] ?? party.role} — ${partyNameById[party.id] ?? party.id}`,
          subtitle: party.email ?? "",
          items: checklist.filter((item) => item.partyId === party.id),
          templateId: selectedTemplateByParty[party.id] ?? "",
          setTemplateId: (value: ChecklistTemplateId | "") =>
            setSelectedTemplateByParty((prev) => ({ ...prev, [party.id]: value })),
        }))
      : []),
  ];

  const activeScope = configScopes.find((scope) => (scope.partyId ?? "") === selectedPartyId) ?? configScopes[0];

  const groups = [
    {
      key: "general",
      partyId: "" as const,
      avatar: "G",
      title: "Geral",
      subtitle: isMultiParty ? "Itens que não pertencem a uma parte específica" : "Checklist do negócio",
      items: isMultiParty ? checklist.filter((i) => !i.partyId) : checklist,
    },
    ...(isMultiParty
      ? parties.map((p) => ({
          key: p.id,
          partyId: p.id,
          avatar: (partyNameById[p.id] ?? "?").charAt(0).toUpperCase(),
          title: `${PARTY_ROLE_LABELS[p.role] ?? p.role} — ${partyNameById[p.id] ?? p.id}`,
          subtitle: p.email ?? "",
          items: checklist.filter((i) => i.partyId === p.id),
        }))
      : []),
  ];

  const visibleCount = groups.reduce(
    (total, group) => total + group.items.filter((item) => statusMatches(item) && searchMatches(item)).length,
    0,
  );

  return {
    dealId,
    parties,
    hasParties,
    isMultiParty,
    checklist,
    templates,
    canValidateDocuments,
    activeGuarantee,
    activeGuaranteeLabel,
    missingGuaranteeDocs,
    applyingGuaranteeDocs,
    handleApplyGuaranteeDocs,
    initDealChecklist,
    updateChecklistItemStatus,
    fetchDealById,
    refreshExtractionDocs,
    findLinkedDocument,
    partyNameById,
    partyRoleById,
    visibleReviewGroups,
    reviewCounts,
    reviewFilter,
    setReviewFilter,
    review,
    setReview,
    formReview,
    setFormReview,
    extractionBusy,
    openFormReview,
    openDocumentReview,
    linkItemToAnalysis,
    openChecklistItemFile,
    statusFilter,
    setStatusFilter,
    search,
    setSearch,
    statusMatches,
    searchMatches,
    configOpen,
    setConfigOpen,
    openConfig,
    openAddItemFor,
    configScopes,
    activeScope,
    groups,
    visibleCount,
    requestableTotal,
    isAddingItem,
    setIsAddingItem,
    newItemName,
    setNewItemName,
    newItemCategory,
    setNewItemCategory,
    newItemRequired,
    setNewItemRequired,
    newItemMode,
    setNewItemMode,
    addAndSolicitAllParties,
    setAddAndSolicitAllParties,
    selectedPartyId,
    setSelectedPartyId,
    emptyTargetPartyId,
    setEmptyTargetPartyId,
    handleAddItem,
    applyTemplate,
    openPicker,
    setOpenPicker,
    pickerQuery,
    setPickerQuery,
    pickerSelected,
    setPickerSelected,
    applyPickerSelection,
    confirmAction,
    setConfirmAction,
    executeConfirmAction,
    viewer,
    setViewer,
    requests,
  };
}
