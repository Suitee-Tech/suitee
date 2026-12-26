import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Paperclip, Plus, Search, Send, Settings2, ShieldCheck, Trash2, UploadCloud, UserPlus } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { ConfirmDialog } from "../../../../shared/components/ConfirmDialog";
import { DocumentViewerDialog } from "../../../../shared/components/DocumentViewerDialog";
import { ReviewExtractedDataDialog } from "../../../../shared/components/ReviewExtractedDataDialog";
import { ReviewFormSubmissionDialog } from "../../../../shared/components/review/ReviewFormSubmissionDialog";
import { SignedDocumentsSection } from "../../../../shared/components/signature/SignedDocumentsSection";
import { flags } from "../../../../shared/config/flags";
import type { Contract } from "../../../../shared/contracts/types";
import { useDealChecklistsContext } from "../../../../shared/context/DealChecklistsContext";
import { useDealsContext } from "../../../../shared/context/DealsContext";
import { useOptionalAuth } from "../../../../shared/context/AuthContext";
import { usePermissionsContext } from "../../../../shared/context/PermissionsContext";
import { useDealGuarantee } from "../../../../shared/hooks/useDealGuarantee";
import { checklistItemsForGuarantee } from "../../../../shared/lib/guaranteePricing";
import { formatGuaranteeTypeLabel } from "../../../../shared/components/contracts/ContractGuaranteeCard";
import {
  DEFAULT_CHECKLIST_TEMPLATES,
  type ChecklistItemCategory,
  type ChecklistTemplateId,
  type DocumentChecklistItem,
} from "../../../../shared/data";
import { PARTY_ROLE_LABELS } from "../../../../shared/deals/partyLabels";
import { suggestCriteriaForChecklistItem } from "../../../../shared/documents/analysisIntegration";
import { ANALYSIS_CRITERION_LABELS, criteriaForParty, type AnalysisCriterion } from "../../../../shared/documents/types";
import { toGatewayUrl } from "../../../../shared/services/api";
import {
  dealService,
  type ChecklistRequestedFieldDTO,
  type ChecklistTemplateDTO,
  type DealDTO,
  type PartyDTO,
} from "../../../../shared/services/deal.service";
import { documentService, type DocumentDTO } from "../../../../shared/services/document.service";
import { Badge } from "../../../../shared/ui/badge";
import { Button } from "../../../../shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../../shared/ui/dropdown-menu";
import { ChecklistConfigSheet, type ConfigScopeOption } from "./documentation/ChecklistConfigSheet";
import { ChecklistLibraryPickerPanel, DealDocumentsSection } from "./documentation/ChecklistLibraryAndDealDocs";
import { ChecklistRejectionDialog } from "./documentation/ChecklistRejectionDialog";
import { BatchRequestDialog, SolicitChecklistDialog, type RequestedBaseFields } from "./documentation/ChecklistSolicitDialogs";
import { ChecklistItemRow, DocumentationSummary, PartyGroup, PendingReviewsQueue } from "./documentation/DocumentationSections";
import {
  buildGroupedReviewQueue,
  canRequestChecklistItem,
  findLinkedDocumentIn,
  isTemplateRecommendedForDealType,
  sortChecklistItemsForReview,
  sortTemplatesForDealType,
  type BatchRequestState,
  type ConfirmChecklistAction,
  type DocStatusFilter,
  type PendingReviewFilter,
} from "./documentation/documentationUtils";

type EsteiraTabId = "proposta" | "partes" | "documentacao" | "analise" | "contrato" | "financeiro";

/** Aba de Documentação e conferência de documentos na Esteira Digital. */
export function DocumentationTab({
  dealDetails,
  latestContract,
  onGoToTab,
}: {
  dealDetails: DealDTO | null;
  latestContract?: Contract | null;
  onGoToTab?: (tab: EsteiraTabId) => void;
}) {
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
  const guaranteeQuery = useDealGuarantee(dealId, dealDetails?.type === "RENT");
  const activeGuarantee = guaranteeQuery.data?.active ?? null;
  const suggestedGuaranteeDocs = useMemo(
    () => (activeGuarantee ? checklistItemsForGuarantee(activeGuarantee.type, activeGuarantee.subtype) : []),
    [activeGuarantee],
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
  const [rejectingItem, setRejectingItem] = useState<{
    id: string;
    name: string;
    partyLabel: string | null;
  } | null>(null);
  const [rejectingBusy, setRejectingBusy] = useState(false);
  const [viewer, setViewer] = useState<{ url: string; title?: string } | null>(null);
  const [requesting, setRequesting] = useState<{
    itemId: string;
    itemName: string;
    partyId?: string;
    sourceIsGeneral: boolean;
  } | null>(null);
  const [solicitTargetMode, setSolicitTargetMode] = useState<"single" | "all">("single");
  const [solicitTargetPartyIds, setSolicitTargetPartyIds] = useState<string[]>([]);
  const [solicitSubmitting, setSolicitSubmitting] = useState(false);
  const [requestedBase, setRequestedBase] = useState<RequestedBaseFields>({
    full_name: { enabled: false, required: true },
    cpf: { enabled: false, required: true },
    birth_date: { enabled: false, required: true },
    phone: { enabled: false, required: true },
  });
  const [requestedMode, setRequestedMode] = useState<"upload" | "form">("upload");
  const [requestedCustom, setRequestedCustom] = useState<ChecklistRequestedFieldDTO[]>([]);
  const [showAdvancedKey, setShowAdvancedKey] = useState(false);
  const [openPicker, setOpenPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerSelected, setPickerSelected] = useState<Record<string, boolean>>({});
  const [selectedTemplateByParty, setSelectedTemplateByParty] = useState<Record<string, ChecklistTemplateId | "">>({});
  const [selectedTemplateGeneral, setSelectedTemplateGeneral] = useState<ChecklistTemplateId | "">("");
  const [confirmAction, setConfirmAction] = useState<ConfirmChecklistAction | null>(null);
  const [statusFilter, setStatusFilter] = useState<DocStatusFilter>("all");
  const [search, setSearch] = useState("");
  const [configOpen, setConfigOpen] = useState(false);
  const [batchRequest, setBatchRequest] = useState<BatchRequestState | null>(null);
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
    const normalized = raw.map((t) => ({
      id: t.id,
      label: t.label,
      items: t.items.map((i) => ({
        name: i.name,
        category: i.category,
        required: i.required,
        description: i.description,
        request_mode: (i as any).request_mode ?? (i as any).requestMode ?? undefined,
        requested_fields: (i as any).requested_fields ?? (i as any).requestedFields ?? undefined,
      })),
    }));
    return sortTemplatesForDealType(normalized, dealDetails?.type);
  }, [dealDetails?.type, templatesQuery.data]);

  const allDocuments = extractionDocsQuery.data?.data ?? [];
  const checklist = dealChecklists[dealId] || [];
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

  const openSolicitDialog = (item: DocumentChecklistItem) => {
    const base: RequestedBaseFields = {
      full_name: { enabled: false, required: true },
      cpf: { enabled: false, required: true },
      birth_date: { enabled: false, required: true },
      phone: { enabled: false, required: true },
    };
    const custom: ChecklistRequestedFieldDTO[] = [];
    for (const f of item.requestedFields ?? []) {
      const k = (f?.key ?? "").trim();
      if (k === "full_name") base.full_name = { enabled: true, required: !!f.required };
      else if (k === "cpf") base.cpf = { enabled: true, required: !!f.required };
      else if (k === "birth_date") base.birth_date = { enabled: true, required: !!f.required };
      else if (k === "phone") base.phone = { enabled: true, required: !!f.required };
      else if (k) {
        custom.push({
          key: k,
          label: (f.label ?? k).trim() || k,
          type: (f.type ?? "text").trim() || "text",
          required: !!f.required,
        });
      }
    }
    setRequestedBase(base);
    setRequestedCustom(custom);
    setRequestedMode(item.requestMode ?? "upload");
    const sourceIsGeneral = !item.partyId;
    setSolicitTargetMode(sourceIsGeneral && parties.length > 0 ? "all" : "single");
    setSolicitTargetPartyIds(parties.map((p) => p.id));
    setRequesting({
      itemId: item.id,
      itemName: item.name,
      partyId: item.partyId,
      sourceIsGeneral,
    });
  };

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

  const confirmSolicit = async () => {
    if (!dealId || !requesting) return;
    const isAllMode = requesting.sourceIsGeneral && solicitTargetMode === "all" && parties.length > 0;
    if (isAllMode && solicitTargetPartyIds.length === 0) {
      toast.error("Selecione ao menos uma parte para enviar a solicitação.");
      return;
    }
    if (!isAllMode && requestedMode === "form" && !requesting.partyId) {
      toast.error("Solicitações de apenas preenchimento exigem uma parte-alvo do negócio.");
      return;
    }
    const slug = (v: string) =>
      v.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    const fields: ChecklistRequestedFieldDTO[] = [];
    if (isAllMode || requesting.partyId) {
      if (requestedBase.full_name.enabled)
        fields.push({ key: "full_name", label: "Nome completo", type: "text", required: requestedBase.full_name.required });
      if (requestedBase.cpf.enabled)
        fields.push({ key: "cpf", label: "CPF", type: "text", required: requestedBase.cpf.required });
      if (requestedBase.birth_date.enabled)
        fields.push({ key: "birth_date", label: "Data de nascimento", type: "date", required: requestedBase.birth_date.required });
      if (requestedBase.phone.enabled)
        fields.push({ key: "phone", label: "Telefone/WhatsApp", type: "text", required: requestedBase.phone.required });
      for (const f of requestedCustom) {
        const label = (f.label ?? "").trim();
        const key = (f.key ?? "").trim() || slug(label);
        if (!label || !key) continue;
        fields.push({ key, label, type: (f.type ?? "text").trim() || "text", required: !!f.required });
      }
    }
    setSolicitSubmitting(true);
    try {
      if (isAllMode) {
        await solicitItemForParties(
          dealId,
          requesting.itemId,
          solicitTargetPartyIds,
          fields.length ? fields : undefined,
          requestedMode,
        );
      } else {
        await solicitChecklistItem(
          dealId,
          requesting.itemId,
          requesting.partyId || undefined,
          fields.length ? fields : undefined,
          requestedMode,
        );
      }
      setRequesting(null);
    } catch {
      // Erro já notificado pelo contexto.
    } finally {
      setSolicitSubmitting(false);
    }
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

  const handleRejectConfirm = async (reason: string) => {
    if (!rejectingItem || !dealId) return;
    setRejectingBusy(true);
    try {
      await updateChecklistItemStatus(dealId, rejectingItem.id, "rejected", reason);
      toast.success("Documento rejeitado e devolvido para correção.");
      setRejectingItem(null);
    } catch {
      // Erro já notificado pelo contexto.
    } finally {
      setRejectingBusy(false);
    }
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

    const existingNames = new Set(
      checklist
        .filter((i) => (partyKey ? i.partyId === partyKey : !i.partyId))
        .map((i) => normalize(i.name)),
    );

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

  const hasParties = parties.length > 0;

  const openBatchRequest = (partyId?: string) => {
    const scoped = checklist.filter((item) => {
      if (!canRequestChecklistItem(item, hasParties)) return false;
      if (partyId === undefined) return true;
      if (partyId === "") return !item.partyId;
      return item.partyId === partyId;
    });
    if (scoped.length === 0) {
      toast.info("Não há documentos pendentes para solicitar neste escopo.");
      return;
    }
    setBatchRequest({
      partyId,
      label:
        partyId === undefined
          ? "todas as partes"
          : partyId === ""
            ? "Geral"
            : `${PARTY_ROLE_LABELS[partyRoleById[partyId] as PartyDTO["role"]] ?? partyRoleById[partyId]} — ${partyNameById[partyId] ?? partyId}`,
      items: scoped,
    });
  };

  const confirmBatchRequest = async (selectedIds: string[], distributeGeneralToPartyIds?: string[]) => {
    if (!batchRequest || !dealId) return;
    if (distributeGeneralToPartyIds && distributeGeneralToPartyIds.length > 0) {
      await solicitAllPending(dealId, batchRequest.partyId, selectedIds, distributeGeneralToPartyIds);
    } else {
      await solicitAllPending(dealId, batchRequest.partyId, selectedIds);
    }
    setBatchRequest(null);
  };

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
  if (!activeScope) return null;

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

  const openChecklistItemFile = (item: DocumentChecklistItem) => {
    const fileUrl =
      item.fileUrl || (dealId && item.id ? `/api/v1/deals/${dealId}/checklist/${item.id}/download` : "");
    if (!fileUrl) {
      toast.error("Arquivo ainda não disponível.");
      return;
    }
    setViewer({ url: toGatewayUrl(fileUrl), title: item.name });
  };

  const handleApplyGuaranteeDocs = async () => {
    if (
      !dealId ||
      !activeGuarantee ||
      suggestedGuaranteeDocs.length === 0 ||
      applyingGuaranteeDocsRef.current
    ) {
      return;
    }
    applyingGuaranteeDocsRef.current = true;
    setApplyingGuaranteeDocs(true);
    try {
      const existingNames = new Set(
        checklist.map((item) => item.name.trim().toLowerCase()),
      );
      const guarantorParty = parties.find((p) => p.role === "guarantor");
      let added = 0;
      for (const doc of suggestedGuaranteeDocs) {
        if (existingNames.has(doc.name.trim().toLowerCase())) continue;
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
        existingNames.add(doc.name.trim().toLowerCase());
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

  return (
    <div className="space-y-5">
      {dealDetails?.type === "RENT" && activeGuarantee && suggestedGuaranteeDocs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm">
          <div className="flex items-start gap-2.5 min-w-0">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-foreground">
                Checklist sugerido — {formatGuaranteeTypeLabel(activeGuarantee.type, activeGuarantee.subtype)}
              </p>
              <p className="text-micro text-muted-foreground">
                Adiciona apenas itens faltantes ({suggestedGuaranteeDocs.length} no pacote), sem remover documentos já aprovados.
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            loading={applyingGuaranteeDocs}
            onClick={handleApplyGuaranteeDocs}
            className="shrink-0"
          >
            Aplicar documentos da garantia
          </Button>
        </div>
      )}

      {checklist.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
          <div className="mx-auto max-w-xl text-center">
            <UploadCloud className="mx-auto mb-3 h-10 w-10 text-muted-foreground/60" />
            <h3 className="text-base font-bold text-foreground">Checklist de Documentos</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Escolha o destinatário e aplique um pacote inicial de documentos ou monte um checklist personalizado.
            </p>
          </div>

          {isMultiParty && (
            <div className="mx-auto mt-4 max-w-xl">
              <p className="mb-1.5 text-center text-micro font-bold uppercase tracking-wide text-muted-foreground">
                Aplicar pacote em
              </p>
              <div className="flex flex-wrap justify-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEmptyTargetPartyId("")}
                  className={clsx(
                    "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                    emptyTargetPartyId === ""
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-card text-muted-foreground hover:bg-muted",
                  )}
                >
                  Geral
                </button>
                {parties.map((party) => {
                  const active = emptyTargetPartyId === party.id;
                  return (
                    <button
                      key={party.id}
                      type="button"
                      onClick={() => setEmptyTargetPartyId(party.id)}
                      className={clsx(
                        "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                        active
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-muted-foreground hover:bg-muted",
                      )}
                    >
                      {PARTY_ROLE_LABELS[party.role] ?? party.role} — {party.name || party.email || party.id}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mx-auto mt-4 grid max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2">
            {templates.map((tpl) => {
              const recommended = isTemplateRecommendedForDealType(tpl.id, dealDetails?.type);
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    if (!dealId) return;
                    if (!emptyTargetPartyId) {
                      void initDealChecklist(dealId, tpl.id as ChecklistTemplateId);
                    } else {
                      void applyTemplate(tpl.id as ChecklistTemplateId, emptyTargetPartyId, "append");
                    }
                  }}
                  className={clsx(
                    "flex flex-col justify-between rounded-xl border px-4 py-3 text-left transition-colors hover:border-primary/40 hover:bg-primary/5",
                    recommended ? "border-primary/30 bg-primary/5" : "border-border bg-muted/40",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-bold text-foreground">{tpl.label}</span>
                    {recommended && <Badge variant="info">Recomendado</Badge>}
                  </div>
                  <span className="mt-1 text-xs text-muted-foreground">
                    {tpl.items.length} documentos ({tpl.items.filter((item) => item.required).length} obrigatórios)
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button variant="outline" size="sm" onClick={() => openConfig(emptyTargetPartyId || null)}>
              <Settings2 className="h-3.5 w-3.5" /> Configurar pacotes
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                openConfig(emptyTargetPartyId || null);
                setIsAddingItem(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Criar checklist personalizado
            </Button>
            {parties.length === 0 && onGoToTab && (
              <Button variant="ghost" size="sm" onClick={() => onGoToTab("partes")}>
                <UserPlus className="h-3.5 w-3.5" /> Cadastrar partes primeiro
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
          <DocumentationSummary
            stats={dealDetails?.checklist_stats}
            checklist={checklist}
            partiesCount={Math.max(parties.length, 1)}
            requestableTotal={requestableTotal}
            activeFilter={statusFilter}
            dueDiligenceApproved={(dealDetails?.due_diligence?.status ?? "").toUpperCase() === "APPROVED"}
            onFilter={setStatusFilter}
            onConfigure={() => openConfig()}
            onBatch={() => openBatchRequest()}
            onGoToAnalysis={onGoToTab ? () => onGoToTab("analise") : undefined}
            onGoToSignature={onGoToTab ? () => onGoToTab("contrato") : undefined}
          />

          <PendingReviewsQueue
            groups={visibleReviewGroups}
            counts={reviewCounts}
            filter={reviewFilter}
            onFilter={setReviewFilter}
            onReviewOcr={(item) => {
              if (item.document && item.party) {
                setReview({ party: item.party, document: item.document, item: item.item });
              }
            }}
            onReviewForm={(item) => {
              if (item.party && item.item) {
                setFormReview({ party: item.party, item: item.item });
              }
            }}
            onReprocessOcr={async (item) => {
              if (!item.document) return;
              try {
                await documentService.reExtract(item.document.id);
                toast.success("OCR reenfileirado. A revisão será atualizada quando terminar.");
                await refreshExtractionDocs();
              } catch {
                toast.error("Não foi possível reenfileirar o OCR.");
              }
            }}
          />

          {review && (
            <ReviewExtractedDataDialog
              open={!!review}
              onOpenChange={(o) => {
                if (!o) setReview(null);
              }}
              dealId={dealId}
              party={review.party}
              document={review.document}
              extraction={review.document.extraction}
              item={review.item}
              suggestedAnalysisCriterion={
                review.item
                  ? suggestCriteriaForChecklistItem(
                      review.item,
                      criteriaForParty(review.party),
                    )[0] ?? null
                  : null
              }
              onLinkToAnalysis={
                review.item && review.party
                  ? (criterion) => linkItemToAnalysis(review.item!, review.party.id, criterion, review.document)
                  : undefined
              }
              onApprove={
                review.item && canValidateDocuments
                  ? async () => {
                      await updateChecklistItemStatus(dealId, review.item!.id, "approved");
                      toast.success("Documento aprovado.");
                      await refreshExtractionDocs();
                      try {
                        await fetchDealById(dealId);
                      } catch {
                        /* refresh best-effort */
                      }
                    }
                  : undefined
              }
              onRequestCorrection={
                review.item && canValidateDocuments
                  ? async (reason) => {
                      await updateChecklistItemStatus(dealId, review.item!.id, "rejected", reason);
                      toast.success("Correção solicitada ao cliente.");
                      await refreshExtractionDocs();
                      try {
                        await fetchDealById(dealId);
                      } catch {
                        /* refresh best-effort */
                      }
                    }
                  : undefined
              }
              onReprocess={async () => {
                if (!review.document) return;
                await documentService.reExtract(review.document.id);
                toast.success("Extração de IA reenfileirada.");
                setReview(null);
                await refreshExtractionDocs();
              }}
              onApplied={async () => {
                toast.success("Dados aplicados à parte.");
                await refreshExtractionDocs();
                try {
                  await fetchDealById(dealId);
                } catch {
                  /* refresh best-effort */
                }
              }}
            />
          )}

          {formReview && (
            <ReviewFormSubmissionDialog
              open={!!formReview}
              onOpenChange={(o) => {
                if (!o) setFormReview(null);
              }}
              dealId={dealId}
              party={formReview.party}
              item={formReview.item}
              onReviewed={async () => {
                toast.success("Formulário revisado.");
                setFormReview(null);
                await fetchDealById(dealId);
                await refreshExtractionDocs();
              }}
            />
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h3 className="text-title font-bold text-foreground">Pendências por parte</h3>
              <p className="text-caption text-muted-foreground">
                A parte é o eixo: veja o que falta, priorize conferências e aja no contexto.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar documento…"
                  aria-label="Buscar documento no checklist"
                  className="h-9 w-full rounded-lg border border-border bg-card pl-8 pr-3 text-xs text-foreground outline-none focus:border-primary sm:w-56"
                />
              </div>
              <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => openConfig()}>
                <Settings2 className="h-3.5 w-3.5" /> Configurar
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {groups.map((group) => {
              const visible = sortChecklistItemsForReview(
                group.items.filter((item) => statusMatches(item) && searchMatches(item)),
              );
              if ((statusFilter !== "all" || search.trim()) && visible.length === 0) return null;
              const approved = group.items.filter((item) => item.status === "approved").length;
              const uploaded = group.items.filter((item) => item.status === "uploaded").length;
              const rejected = group.items.filter((item) => item.status === "rejected").length;
              const required = group.items.filter((item) => item.required).length;
              const requiredApproved = group.items.filter((item) => item.required && item.status === "approved").length;
              const requestable = group.items.filter((item) => canRequestChecklistItem(item, hasParties)).length;

              return (
                <PartyGroup
                  key={group.key}
                  avatar={group.avatar}
                  title={group.title}
                  subtitle={group.subtitle}
                  total={group.items.length}
                  approved={approved}
                  uploaded={uploaded}
                  rejected={rejected}
                  required={required}
                  requiredApproved={requiredApproved}
                  defaultOpen={group.key === "general" || group.items.some((item) => item.status !== "approved")}
                  forceOpen={statusFilter !== "all" || !!search.trim()}
                  actions={
                    <>
                      {requestable > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 border-primary/20 bg-primary/10 text-xs font-bold text-primary hover:bg-primary/15 hover:text-primary"
                          onClick={() => openBatchRequest(group.partyId)}
                        >
                          <Send className="h-3.5 w-3.5" /> Solicitar {requestable}
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={`Ações de ${group.title}`}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuItem onSelect={() => openConfig(group.partyId)}>
                            <Settings2 className="mr-2 h-4 w-4" /> Configurar pacotes
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              setSelectedPartyId(group.partyId);
                              setIsAddingItem(true);
                              setConfigOpen(true);
                            }}
                          >
                            <Plus className="mr-2 h-4 w-4" /> Adicionar documento
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              setSelectedPartyId(group.partyId);
                              setOpenPicker(true);
                            }}
                          >
                            <Paperclip className="mr-2 h-4 w-4" /> Selecionar da biblioteca
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-status-critical"
                            onSelect={() => setConfirmAction({ kind: "clear", partyId: group.partyId || null })}
                          >
                            <Trash2 className="mr-2 h-4 w-4" /> Limpar checklist
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </>
                  }
                >
                  {visible.length === 0 ? (
                    <p className="py-3 text-xs text-muted-foreground">Nenhum documento neste escopo.</p>
                  ) : (
                    visible.map((item) => {
                      const linkedDocument = item.requestMode === "form" ? undefined : findLinkedDocument(item);
                      const extractionProcessing =
                        !!linkedDocument &&
                        (!!extractionBusy[linkedDocument.id] ||
                          linkedDocument.extraction_status === "pending" ||
                          linkedDocument.extraction_status === "processing");
                      const extractionReady =
                        !!linkedDocument &&
                        linkedDocument.extraction_status === "completed" &&
                        (linkedDocument.extraction?.fields?.length ?? 0) > 0;
                      const partyLabel = item.partyId
                        ? `${PARTY_ROLE_LABELS[partyRoleById[item.partyId] as PartyDTO["role"]] ?? partyRoleById[item.partyId]} — ${partyNameById[item.partyId] ?? item.partyId}`
                        : null;
                      const itemParty = item.partyId ? parties.find((p) => p.id === item.partyId) : undefined;
                      const suggestedCriterion = itemParty
                        ? suggestCriteriaForChecklistItem(item, criteriaForParty(itemParty))[0] ?? null
                        : null;

                      return (
                        <ChecklistItemRow
                          key={item.id}
                          item={item}
                          partyLabel={partyLabel}
                          linkedDocument={linkedDocument}
                          suggestedCriterion={suggestedCriterion}
                          extractionProcessing={extractionProcessing}
                          extractionReady={extractionReady}
                          canValidateDocuments={canValidateDocuments}
                          onOpenFile={() => openChecklistItemFile(item)}
                          onOpenReview={() => void openDocumentReview(item)}
                          onOpenFormReview={() => openFormReview(item)}
                          onLinkToAnalysis={
                            item.partyId
                              ? (criterion) => void linkItemToAnalysis(item, item.partyId!, criterion, linkedDocument).catch(() => {})
                              : undefined
                          }
                          onApprove={() => {
                            void updateChecklistItemStatus(dealId, item.id, "approved")
                              .then(() => toast.success(`"${item.name}" aprovado.`))
                              .catch(() => {});
                          }}
                          onReject={() =>
                            setRejectingItem({
                              id: item.id,
                              name: item.name,
                              partyLabel,
                            })
                          }
                          onSolicit={() => openSolicitDialog(item)}
                          onRemove={() =>
                            setConfirmAction({ kind: "remove-item", itemId: item.id, itemName: item.name })
                          }
                        />
                      );
                    })
                  )}
                </PartyGroup>
              );
            })}

            {visibleCount === 0 && (
              <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
                Nenhum documento encontrado com esses filtros.
              </div>
            )}
          </div>
        </>
      )}

      <SignedDocumentsSection contract={latestContract ?? null} title="Contrato assinado" />
      <DealDocumentsSection dealId={dealId} />

      <ChecklistLibraryPickerPanel
        open={openPicker}
        onClose={() => setOpenPicker(false)}
        selectedPartyId={selectedPartyId}
        targetLabel={activeScope.title}
        templates={templates}
        pickerQuery={pickerQuery}
        onPickerQueryChange={setPickerQuery}
        pickerSelected={pickerSelected}
        onPickerSelectedChange={setPickerSelected}
        onCancel={() => {
          setPickerSelected({});
          setPickerQuery("");
          setOpenPicker(false);
        }}
        onApply={() => void applyPickerSelection()}
      />

      <ChecklistConfigSheet
        open={configOpen}
        onOpenChange={setConfigOpen}
        dealType={dealDetails?.type}
        scopes={configScopes}
        activeScope={activeScope}
        selectedPartyId={selectedPartyId}
        onSelectPartyId={setSelectedPartyId}
        templates={templates}
        isAddingItem={isAddingItem}
        onSetAddingItem={setIsAddingItem}
        newItemName={newItemName}
        onNewItemNameChange={setNewItemName}
        newItemCategory={newItemCategory}
        onNewItemCategoryChange={setNewItemCategory}
        newItemRequired={newItemRequired}
        onNewItemRequiredChange={setNewItemRequired}
        newItemMode={newItemMode}
        onNewItemModeChange={setNewItemMode}
        addAndSolicitAllParties={addAndSolicitAllParties}
        onAddAndSolicitAllPartiesChange={setAddAndSolicitAllParties}
        partiesCount={parties.length}
        onAddItem={() => void handleAddItem()}
        onOpenPicker={() => setOpenPicker(true)}
        onApplyTemplate={applyTemplate}
        onConfirmAction={setConfirmAction}
      />

      <ConfirmDialog
        open={!!confirmAction}
        title={
          confirmAction?.kind === "replace"
            ? "Substituir checklist"
            : confirmAction?.kind === "remove-item"
              ? "Remover item do checklist"
              : "Limpar checklist"
        }
        description={
          confirmAction?.kind === "replace"
            ? "Isso vai remover os documentos atuais desse escopo e aplicar o novo modelo."
            : confirmAction?.kind === "remove-item"
              ? `Remover "${confirmAction.itemName}" deste checklist? Esta ação não pode ser desfeita.`
              : "Isso vai remover os documentos atuais desse escopo."
        }
        confirmLabel={
          confirmAction?.kind === "replace"
            ? "Substituir"
            : confirmAction?.kind === "remove-item"
              ? "Remover"
              : "Limpar"
        }
        cancelLabel="Cancelar"
        variant={confirmAction?.kind === "replace" ? "warning" : "danger"}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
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
        }}
      />

      {viewer && (
        <DocumentViewerDialog
          open={!!viewer}
          onOpenChange={(o) => !o && setViewer(null)}
          url={viewer.url}
          title={viewer.title}
        />
      )}

      <SolicitChecklistDialog
        open={!!requesting}
        itemName={requesting?.itemName}
        sourceIsGeneral={requesting?.sourceIsGeneral}
        targetMode={solicitTargetMode}
        onTargetModeChange={setSolicitTargetMode}
        selectedPartyIds={solicitTargetPartyIds}
        onSelectedPartyIdsChange={setSolicitTargetPartyIds}
        partyId={requesting?.partyId}
        parties={parties}
        requestedMode={requestedMode}
        onRequestedModeChange={setRequestedMode}
        onPartyChange={(nextPartyId) =>
          setRequesting((r) => (r ? { ...r, partyId: nextPartyId } : r))
        }
        requestedBase={requestedBase}
        onRequestedBaseChange={setRequestedBase}
        requestedCustom={requestedCustom}
        onRequestedCustomChange={setRequestedCustom}
        showAdvancedKey={showAdvancedKey}
        onShowAdvancedKeyChange={setShowAdvancedKey}
        submitting={solicitSubmitting}
        onClose={() => setRequesting(null)}
        onConfirm={confirmSolicit}
        onGoToParties={
          onGoToTab
            ? () => {
                setRequesting(null);
                onGoToTab("partes");
              }
            : undefined
        }
      />

      <BatchRequestDialog
        batchRequest={batchRequest}
        parties={parties}
        partyNameById={partyNameById}
        onClose={() => setBatchRequest(null)}
        onConfirm={confirmBatchRequest}
      />

      <ChecklistRejectionDialog
        open={!!rejectingItem}
        itemName={rejectingItem?.name ?? ""}
        partyLabel={rejectingItem?.partyLabel}
        submitting={rejectingBusy}
        onClose={() => setRejectingItem(null)}
        onConfirm={handleRejectConfirm}
      />
    </div>
  );
}
