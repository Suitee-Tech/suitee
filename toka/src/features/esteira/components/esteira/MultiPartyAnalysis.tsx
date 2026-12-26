import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { useOptionalAuth } from "../../../../shared/context/AuthContext";
import { AlertCircle, CheckCircle2, FileBarChart2, FileText, FolderCheck, Loader2, Paperclip, PenTool, RefreshCw, ShieldCheck, SlidersHorizontal, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { ANALYSIS_CRITERIA, PartyDueDiligenceCard, type AnalysisEvidenceByCriterion } from "../../../../shared/components/PartyDueDiligenceCard";
import {
  documentMatchesCriterion,
  inferCriterionStatusFromValue,
  isChecklistLinkedDocument,
  isScopedAnalysisEvidenceForParties,
  type CriterionOcrSuggestion,
} from "../../../../shared/documents/analysisIntegration";
import { ANALYSIS_CRITERION_LABELS, criteriaForParty } from "../../../../shared/documents/types";
import {
  computeHouseholdCompositions,
  getPartyCriterionRequirements,
  getSpouseInheritanceInfo,
  resolvePartyCriterionRequirement,
} from "../../../../shared/documents/analysisPolicy";
import { useAnalysisPolicy } from "../../../../shared/hooks/useAnalysisPolicy";
import { useDealGuarantee } from "../../../../shared/hooks/useDealGuarantee";
import { formatGuaranteeTypeLabel } from "../../../../shared/components/contracts/ContractGuaranteeCard";
import { formatCurrencyBRL } from "../../../../shared/utils/format";
import { DocumentViewerDialog } from "../../../../shared/components/DocumentViewerDialog";
import { MetricValue } from "../../../../shared/ui/metric-value";
import type { DocumentChecklistItem } from "../../../../shared/data";
import { partyRoleLabel } from "../../../../shared/deals/partyLabels";
import { useRequestScopeGuard } from "../../../../shared/hooks/useRequestScopeGuard";
import { getCategoryMeta, getStatusMeta, normalizeBackendStatus } from "../../../../shared/lib/documents";
import { toGatewayUrl, unwrapApiData } from "../../../../shared/services/api";
import {
  dealService,
  type ChecklistItemDTO,
  type DealAuditLogEntry,
  type DealDTO,
  type DueDiligence,
  type DueDiligenceCriterionStatus,
  type PartyDTO,
  type UpdateDueDiligenceDTO,
} from "../../../../shared/services/deal.service";
import { documentService, type AnalysisCriterion, type DocumentDTO } from "../../../../shared/services/document.service";
import { settingsService } from "../../../../shared/services/settings.service";
import { Badge } from "../../../../shared/ui/badge";
import { Button } from "../../../../shared/ui/button";
import { StatusPill, type StatusTone } from "./PanelPrimitives";
import { AnalysisReportModal } from "./analysisReport/AnalysisReportModal";
import { buildAnalysisReportData, type AnalysisReportDealMeta } from "./analysisReport/analysisReportModel";

const MAX_ANALYSIS_FILE_SIZE = 25 * 1024 * 1024;

const CRITERION_UPLOAD_META: Record<
  AnalysisCriterion,
  { label: string; category: "comprovante" | "fiscal" | "juridico" }
> = {
  score: { label: "Score", category: "comprovante" },
  cnd: { label: "CND", category: "fiscal" },
  legal_opinion: { label: "Parecer", category: "juridico" },
  income: { label: "Renda", category: "comprovante" },
};

function evaluatePartyCriterion(
  party: PartyDTO,
  criterion: AnalysisCriterion,
  documents: DocumentDTO[],
) {
  const dd = party.due_diligence;
  const value =
    criterion === "score"
      ? dd?.score_serasa
      : criterion === "cnd"
        ? dd?.cnd_status
        : criterion === "legal_opinion"
          ? dd?.legal_opinion
          : dd?.monthly_income;
  const hasValue = value !== undefined && value !== null && String(value).trim() !== "";
  const evidenceCount = documents.filter((document) =>
    documentMatchesCriterion(document, party.id, criterion),
  ).length;
  const reviewStatus: DueDiligenceCriterionStatus = dd?.criteria?.[criterion]?.status ?? "pending";
  const isWaived = reviewStatus === "waived";
  const isRejected = reviewStatus === "rejected";
  const isResolved = !isRejected && (isWaived || (hasValue && evidenceCount > 0));
  return {
    hasValue,
    evidenceCount,
    reviewStatus,
    isWaived,
    isRejected,
    isResolved,
  };
}

function toChecklistDocumentView(item: ChecklistItemDTO): DocumentChecklistItem {
  return {
    id: item.id,
    name: item.name,
    category: item.category as DocumentChecklistItem["category"],
    partyId: item.party_id,
    status: item.status.toLowerCase() as DocumentChecklistItem["status"],
    required: item.required,
    description: item.description,
    fileUrl: item.file_url,
    fileName: item.file_name,
    uploadedAt: item.uploaded_at,
    reviewedAt: item.reviewed_at,
  };
}

export function MultiPartyAnalysis({
  dealDetails,
  aggregateDueDiligence,
  dealMeta,
  generatedBy,
  usersById,
  onUpdatePartyDueDiligence,
  onUpdateCriterion,
  onGoToTab,
  onOpenParameters,
}: {
  dealDetails: DealDTO;
  aggregateDueDiligence?: DueDiligence;
  dealMeta?: AnalysisReportDealMeta;
  generatedBy?: string;
  usersById?: Record<string, string>;
  onUpdatePartyDueDiligence: (
    dealId: string,
    partyId: string,
    data: UpdateDueDiligenceDTO,
  ) => Promise<unknown>;
  onUpdateCriterion: (
    partyId: string,
    criterion: AnalysisCriterion,
    status: DueDiligenceCriterionStatus,
  ) => Promise<void>;
  onGoToTab?: (tab: "proposta" | "partes" | "documentacao" | "analise" | "contrato" | "financeiro") => void;
  onOpenParameters?: () => void;
}) {
  const analysisTenantId = useOptionalAuth()?.user?.current_company_id ?? dealDetails.tenant_id ?? "no-tenant";
  const analysisPolicy = useAnalysisPolicy();
  const relevantParties = useMemo(
    () => (dealDetails.parties ?? []).filter((party) => party.role !== "witness"),
    [dealDetails.parties],
  );
  const [documents, setDocuments] = useState<DocumentDTO[]>([]);
  const [dealDocuments, setDealDocuments] = useState<DocumentDTO[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(true);
  const [documentsError, setDocumentsError] = useState(false);
  const [linkingKeys, setLinkingKeys] = useState<Set<string>>(() => new Set());
  const [showPending, setShowPending] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportSnapshotAt, setReportSnapshotAt] = useState<Date | null>(null);
  const [liveDealSnapshot, setLiveDealSnapshot] = useState<DealDTO | null>(null);
  const [reportAuditLogs, setReportAuditLogs] = useState<DealAuditLogEntry[]>([]);
  const [reportMemberUsers, setReportMemberUsers] = useState<Record<string, string>>({});
  const [refreshingReport, setRefreshingReport] = useState(false);
  const [pendingFilter, setPendingFilter] = useState<
    "all" | "missing_value" | "missing_evidence" | "rejected"
  >("all");
  const [openPartyId, setOpenPartyId] = useState<string | null>(() => {
    const firstPending = relevantParties.find((party) =>
      criteriaForParty(party).some((criterion) => {
        if (resolvePartyCriterionRequirement(dealDetails, party, criterion, analysisPolicy) !== "required") {
          return false;
        }
        return !evaluatePartyCriterion(party, criterion, []).isResolved;
      }),
    );
    return firstPending?.id ?? relevantParties[0]?.id ?? null;
  });
  const [focusRequest, setFocusRequest] = useState<{
    partyId: string;
    criterion: AnalysisCriterion;
    nonce: number;
  } | null>(null);
  const [uploadingKeys, setUploadingKeys] = useState<Set<string>>(() => new Set());
  const [deletingDocumentId, setDeletingDocumentId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ url: string; title?: string } | null>(null);
  const uploadPending = useRef(new Set<string>());
  const beginScopedRequest = useRequestScopeGuard(dealDetails.id);
  const queryClient = useContext(QueryClientContext);

  const loadDocuments = async () => {
    const isCurrent = beginScopedRequest();
    setDocumentsLoading(true);
    setDocumentsError(false);
    try {
      const [analysisRes, allRes] = await Promise.all([
        documentService.getByEntity(dealDetails.id, "analysis"),
        typeof documentService?.getAllByDeal === "function"
          ? documentService.getAllByDeal(dealDetails.id).catch(() => ({ data: [] as DocumentDTO[] }))
          : Promise.resolve({ data: [] as DocumentDTO[] }),
      ]);
      if (!isCurrent()) return;
      setDocuments(analysisRes?.data ?? []);
      setDealDocuments(allRes?.data ?? []);
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Não foi possível carregar os documentos da análise", error);
      setDocuments([]);
      setDealDocuments([]);
      setDocumentsError(true);
    } finally {
      if (isCurrent()) setDocumentsLoading(false);
    }
  };

  useEffect(() => {
    uploadPending.current.clear();
    setUploadingKeys(new Set());
    setLinkingKeys(new Set());
    setDeletingDocumentId(null);
    setDealDocuments([]);
    setViewer(null);
    setShowPending(false);
    setReportOpen(false);
    setReportSnapshotAt(null);
    setLiveDealSnapshot(null);
    setReportAuditLogs([]);
    setReportMemberUsers({});
    setRefreshingReport(false);
    setPendingFilter("all");
    setFocusRequest(null);
    const firstPending = relevantParties.find((party) =>
      criteriaForParty(party).some((criterion) => {
        if (resolvePartyCriterionRequirement(dealDetails, party, criterion, analysisPolicy) !== "required") {
          return false;
        }
        return !evaluatePartyCriterion(party, criterion, []).isResolved;
      }),
    );
    setOpenPartyId(firstPending?.id ?? relevantParties[0]?.id ?? null);
    void loadDocuments();
    // loadDocuments is scoped by dealDetails.id and guarded against stale responses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealDetails.id]);

  useEffect(() => {
    setLiveDealSnapshot(null);
  }, [dealDetails]);

  const refreshReportSnapshot = async () => {
    const isCurrent = beginScopedRequest();
    setReportSnapshotAt(new Date());
    setRefreshingReport(true);
    try {
      const [dealRes, docsRes, auditRes, membersRes] = await Promise.allSettled([
        typeof dealService?.getById === "function"
          ? dealService.getById(dealDetails.id)
          : Promise.resolve(null),
        typeof documentService?.getByEntity === "function"
          ? documentService.getByEntity(dealDetails.id, "analysis")
          : Promise.resolve(null),
        typeof dealService?.getAuditLog === "function"
          ? dealService.getAuditLog(dealDetails.id, 100)
          : Promise.resolve([]),
        dealDetails.tenant_id && typeof settingsService?.listCompanyMembers === "function"
          ? settingsService.listCompanyMembers(dealDetails.tenant_id)
          : Promise.resolve([]),
      ]);
      if (!isCurrent()) return;

      const unwrappedDeal =
        dealRes.status === "fulfilled" && dealRes.value
          ? unwrapApiData<DealDTO>(dealRes.value)
          : null;
      if (unwrappedDeal?.id) {
        setLiveDealSnapshot(unwrappedDeal);
      }
      if (docsRes.status === "fulfilled" && Array.isArray(docsRes.value?.data)) {
        setDocuments(docsRes.value.data);
        setDocumentsError(false);
      }
      const unwrappedAudit =
        auditRes.status === "fulfilled" && auditRes.value
          ? unwrapApiData<DealAuditLogEntry[]>(auditRes.value)
          : null;
      if (Array.isArray(unwrappedAudit)) {
        setReportAuditLogs(unwrappedAudit);
      }
      if (membersRes.status === "fulfilled" && Array.isArray(membersRes.value)) {
        const nextUsers: Record<string, string> = {};
        for (const member of membersRes.value) {
          const memberId = member.account_id;
          const memberName = (member.name || member.email || "").trim();
          if (memberId && memberName) {
            nextUsers[memberId] = memberName;
          }
        }
        setReportMemberUsers(nextUsers);
      }
      setReportSnapshotAt(new Date());
    } finally {
      if (isCurrent()) {
        setRefreshingReport(false);
      }
    }
  };

  const handleOpenReport = () => {
    setReportSnapshotAt(new Date());
    setReportOpen(true);
    void refreshReportSnapshot();
  };

  const uploadDocument = async (
    file: File,
    scope?: { partyId: string; partyName: string; criterion: AnalysisCriterion },
  ) => {
    if (file.size > MAX_ANALYSIS_FILE_SIZE) {
      toast.error("O arquivo excede o limite de 25 MB.");
      return;
    }

    const key = scope ? `${scope.partyId}:${scope.criterion}` : "general";
    if (uploadPending.current.has(key)) return;

    const isCurrent = beginScopedRequest();
    uploadPending.current.add(key);
    setUploadingKeys((current) => new Set(current).add(key));
    try {
      const criterionMeta = scope ? CRITERION_UPLOAD_META[scope.criterion] : null;
      const created = await documentService.upload(file, {
        name: file.name,
        category: criterionMeta?.category ?? "comprovante",
        entity_id: dealDetails.id,
        entity_type: "analysis",
        analysis_party_id: scope?.partyId,
        analysis_criterion: scope?.criterion,
        source: "toca-deal",
        notes: scope
          ? `Evidência de ${criterionMeta?.label} da parte ${scope.partyName}`
          : "Documento geral da análise de Due Diligence",
      });
      if (!isCurrent()) return;
      if (created?.id) {
        setDocuments((current) => [created, ...current.filter((document) => document.id !== created.id)]);
      } else {
        await loadDocuments();
      }
      await queryClient?.invalidateQueries({ queryKey: ["deal-all-documents", analysisTenantId, dealDetails.id] });
      setDocumentsError(false);
      toast.success(scope ? `Evidência de ${criterionMeta?.label} anexada.` : "Documento geral anexado à análise.");
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Não foi possível anexar o documento da análise", error);
      toast.error(scope ? "Não foi possível anexar a evidência." : "Não foi possível anexar o documento geral.");
    } finally {
      uploadPending.current.delete(key);
      if (isCurrent()) {
        setUploadingKeys((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
      }
    }
  };

  const openDocument = async (document: DocumentDTO) => {
    const isCurrent = beginScopedRequest();
    try {
      const url = await documentService.getPresignedDownloadUrl(document.id);
      if (!isCurrent()) return;
      if (!url) {
        toast.error("Arquivo ainda não disponível.");
        return;
      }
      setViewer({ url, title: document.name });
    } catch {
      if (isCurrent()) toast.error("Não foi possível abrir o comprovante.");
    }
  };

  const mergeDocumentIntoLists = (updated: DocumentDTO) => {
    setDealDocuments((current) => [updated, ...current.filter((item) => item.id !== updated.id)]);
    const stillInAnalysis =
      updated.entity_type === "analysis" ||
      Boolean(updated.analysis_party_id && updated.analysis_criterion) ||
      (updated.analysis_links?.length ?? 0) > 0;
    setDocuments((current) =>
      stillInAnalysis
        ? [updated, ...current.filter((item) => item.id !== updated.id)]
        : current.filter((item) => item.id !== updated.id),
    );
  };

  const applySuggestionToParty = async (
    party: PartyDTO,
    suggestion: CriterionOcrSuggestion,
  ) => {
    const dd = party.due_diligence;
    const payload: UpdateDueDiligenceDTO = {
      score_serasa:
        suggestion.criterion === "score" && suggestion.numericValue !== undefined
          ? suggestion.numericValue
          : dd?.score_serasa,
      cnd_status:
        suggestion.criterion === "cnd" ? suggestion.rawValue : dd?.cnd_status,
      legal_opinion: dd?.legal_opinion,
      monthly_income:
        suggestion.criterion === "income" && suggestion.numericValue !== undefined
          ? suggestion.numericValue
          : dd?.monthly_income,
      status: (dd?.status ?? "PENDING").toUpperCase(),
    };
    await onUpdatePartyDueDiligence(dealDetails.id, party.id, payload);
    const inferredStatus = inferCriterionStatusFromValue(suggestion.criterion, suggestion.rawValue);
    if (inferredStatus && inferredStatus !== (dd?.criteria?.[suggestion.criterion]?.status ?? "pending")) {
      await onUpdateCriterion(party.id, suggestion.criterion, inferredStatus);
    }
  };

  const linkChecklistDocument = async (
    party: PartyDTO,
    criterion: AnalysisCriterion,
    item: DocumentChecklistItem,
    linkedDoc?: DocumentDTO,
    ocrSuggestion?: CriterionOcrSuggestion | null,
  ) => {
    const key = `${party.id}:${criterion}:${item.id}`;
    if (linkingKeys.has(key)) return;
    const isCurrent = beginScopedRequest();
    setLinkingKeys((current) => new Set(current).add(key));
    try {
      const response = await dealService.linkAnalysisEvidence(dealDetails.id, party.id, {
        checklist_item_id: item.id,
        document_id: linkedDoc?.id,
        criterion,
      });
      if (!isCurrent()) return;
      const updatedDoc = unwrapApiData<DocumentDTO>(response);
      if (updatedDoc?.id) {
        mergeDocumentIntoLists(updatedDoc);
      } else {
        await loadDocuments();
      }
      if (ocrSuggestion) {
        await applySuggestionToParty(party, ocrSuggestion);
      }
      await Promise.all([
        queryClient?.invalidateQueries({ queryKey: ["deal-all-documents", analysisTenantId, dealDetails.id] }),
        queryClient?.invalidateQueries({ queryKey: ["deal-extraction-docs", analysisTenantId, dealDetails.id] }),
      ]);
      toast.success(
        ocrSuggestion
          ? `${ANALYSIS_CRITERION_LABELS[criterion]} associado e preenchido via OCR (${ocrSuggestion.displayValue}).`
          : `Documento associado ao critério ${ANALYSIS_CRITERION_LABELS[criterion]}.`,
      );
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Não foi possível associar o documento à análise", error);
      toast.error("Não foi possível associar o documento ao critério.");
    } finally {
      if (isCurrent()) {
        setLinkingKeys((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
      }
    }
  };

  const removeDocument = async (
    document: DocumentDTO,
    scope?: { partyId: string; criterion: AnalysisCriterion },
  ) => {
    if (deletingDocumentId) return;
    const isCurrent = beginScopedRequest();
    setDeletingDocumentId(document.id);
    try {
      if (isChecklistLinkedDocument(document) && scope) {
        const response = await dealService.unlinkAnalysisEvidence(
          dealDetails.id,
          scope.partyId,
          scope.criterion,
          document.id,
        );
        if (!isCurrent()) return;
        const updatedDoc = unwrapApiData<DocumentDTO>(response);
        if (updatedDoc?.id) {
          mergeDocumentIntoLists(updatedDoc);
        } else {
          setDocuments((current) => current.filter((item) => item.id !== document.id));
        }
        await Promise.all([
          queryClient?.invalidateQueries({ queryKey: ["deal-all-documents", analysisTenantId, dealDetails.id] }),
          queryClient?.invalidateQueries({ queryKey: ["deal-extraction-docs", analysisTenantId, dealDetails.id] }),
        ]);
        toast.success("Vínculo removido da análise (arquivo preservado no checklist).");
      } else {
        await documentService.delete(document.id);
        if (!isCurrent()) return;
        setDocuments((current) => current.filter((item) => item.id !== document.id));
        await queryClient?.invalidateQueries({ queryKey: ["deal-all-documents", analysisTenantId, dealDetails.id] });
        toast.success("Comprovante removido.");
      }
    } catch {
      if (isCurrent()) toast.error("Não foi possível remover o comprovante.");
    } finally {
      if (isCurrent()) setDeletingDocumentId(null);
    }
  };

  const roleOrder = dealDetails.type === "SALE"
    ? ["buyer", "owner", "guarantor", "spouse", "attorney", "legal_representative", "guardian", "curator"]
    : ["tenant", "owner", "guarantor", "spouse", "attorney", "legal_representative", "guardian", "curator"];
  const partiesByRole = relevantParties.reduce<Record<string, typeof relevantParties>>((groups, party) => {
    groups[party.role] = [...(groups[party.role] ?? []), party];
    return groups;
  }, {});
  const orderedRoles = [...roleOrder, ...Object.keys(partiesByRole).filter((role) => !roleOrder.includes(role))];
  const activePartyIds = new Set(relevantParties.map((party) => party.id));
  const generalDocuments = documents.filter(
    (document) => !isScopedAnalysisEvidenceForParties(document, activePartyIds),
  );
  const scopedDocumentsCount = documents.length - generalDocuments.length;
  const criterionEvaluations = relevantParties.flatMap((party) =>
    criteriaForParty(party).map((criterion) => {
      const requirement = resolvePartyCriterionRequirement(dealDetails, party, criterion, analysisPolicy);
      return {
        party,
        criterion,
        requirement,
        ...evaluatePartyCriterion(party, criterion, documents),
      };
    }),
  );
  const requiredEvaluations = criterionEvaluations.filter((item) => item.requirement === "required");
  const optionalCount = criterionEvaluations.length - requiredEvaluations.length;
  const pendingCriteria = criterionEvaluations
    .filter((item) => item.isRejected || (item.requirement === "required" && !item.isResolved))
    .map((item) => ({
      ...item,
      reason: (item.isRejected
        ? "rejected"
        : !item.hasValue
          ? "missing_value"
          : "missing_evidence") as "missing_value" | "missing_evidence" | "rejected",
    }));
  const waivedCount = requiredEvaluations.filter((item) => item.isWaived).length;
  const rejectedCount = pendingCriteria.filter((item) => item.reason === "rejected").length;
  const missingValueCount = pendingCriteria.filter((item) => item.reason === "missing_value").length;
  const missingEvidenceCount = pendingCriteria.filter((item) => item.reason === "missing_evidence").length;
  const filledCriteria = requiredEvaluations.filter((item) => item.hasValue || item.isWaived).length;
  const totalCriteria = requiredEvaluations.length;
  const completedCriteria = requiredEvaluations.filter((item) => item.isResolved).length;
  const householdCompositions = useMemo(
    () => computeHouseholdCompositions(dealDetails),
    [dealDetails],
  );
  const guaranteeQuery = useDealGuarantee(dealDetails.id, dealDetails.type === "RENT");
  const activeGuarantee = guaranteeQuery.data?.active ?? null;
  const incomeMultiple = activeGuarantee?.income_multiple || guaranteeQuery.data?.policy?.default_income_multiple || 3.0;
  const packageAmountReais =
    activeGuarantee && activeGuarantee.package_cents > 0
      ? activeGuarantee.package_cents / 100
      : dealDetails.value ?? 0;
  const requiredPackageIncome = packageAmountReais * incomeMultiple;
  const householdByMemberId = useMemo(() => {
    const map = new Map<string, (typeof householdCompositions)[number]>();
    for (const group of householdCompositions) {
      for (const id of group.memberIds) map.set(id, group);
    }
    return map;
  }, [householdCompositions]);
  const aggregateStatus = (aggregateDueDiligence?.status ?? "PENDING").toUpperCase();
  const hasAnyRejected =
    aggregateStatus === "REJECTED" ||
    rejectedCount > 0 ||
    relevantParties.some((party) => (party.due_diligence?.status ?? "").toUpperCase() === "REJECTED");
  const effectiveStatus =
    hasAnyRejected
      ? "REJECTED"
      : pendingCriteria.length > 0
        ? aggregateStatus === "APPROVED"
          ? "APPROVED_WITH_PENDING"
          : "PENDING"
        : "APPROVED";
  const aggregateTone: StatusTone =
    effectiveStatus === "APPROVED"
      ? "ok"
      : effectiveStatus === "REJECTED"
        ? "critical"
        : effectiveStatus === "APPROVED_WITH_PENDING"
          ? "warning"
          : "pending";
  const aggregateLabel: Record<string, string> = {
    APPROVED: "Aprovado",
    APPROVED_WITH_PENDING: "Aprovado com pendências",
    REJECTED: "Reprovado",
    PENDING: "Em andamento",
  };

  const checklistItems = useMemo(() => dealDetails.checklist ?? [], [dealDetails.checklist]);
  const checklistApprovedCount = checklistItems.filter((item) => item.status === "APPROVED").length;
  const visiblePendingCriteria = pendingCriteria.filter((item) => {
    if (pendingFilter === "all") return true;
    return item.reason === pendingFilter;
  });
  const pct = (count: number) => (totalCriteria > 0 ? `${Math.round((count / totalCriteria) * 100)}%` : "0%");

  const openChecklistDocument = (item: DocumentChecklistItem) => {
    const fileUrl =
      item.fileUrl || (dealDetails.id && item.id ? `/api/v1/deals/${dealDetails.id}/checklist/${item.id}/download` : "");
    if (!fileUrl) {
      toast.error("Arquivo ainda não disponível.");
      return;
    }
    setViewer({ url: toGatewayUrl(fileUrl), title: item.name });
  };

  const mergedUsersById = useMemo(
    () => ({ ...(usersById ?? {}), ...reportMemberUsers }),
    [reportMemberUsers, usersById],
  );
  const reportDeal = liveDealSnapshot ?? dealDetails;
  const reportData = useMemo(
    () =>
      reportOpen
        ? buildAnalysisReportData({
            dealDetails: reportDeal,
            aggregateDueDiligence: liveDealSnapshot?.due_diligence ?? aggregateDueDiligence,
            documents,
            checklistItems: reportDeal.checklist ?? checklistItems,
            dealMeta,
            generatedBy,
            usersById: mergedUsersById,
            auditLogs: reportAuditLogs,
            analysisPolicy,
            now: reportSnapshotAt ?? new Date(),
          })
        : null,
    [
      aggregateDueDiligence,
      analysisPolicy,
      checklistItems,
      dealMeta,
      documents,
      generatedBy,
      liveDealSnapshot,
      mergedUsersById,
      reportAuditLogs,
      reportDeal,
      reportOpen,
      reportSnapshotAt,
    ],
  );

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <header className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <h3 className="text-label font-bold uppercase tracking-wide text-foreground">Resumo da análise</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenParameters && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onOpenParameters}
                className="h-8 gap-1.5 text-xs font-semibold"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Regras
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleOpenReport}
              className="h-8 gap-1.5 text-xs font-semibold"
            >
              <FileBarChart2 className="h-3.5 w-3.5" />
              Exportar relatório
            </Button>
            {checklistItems.length > 0 && onGoToTab && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onGoToTab("documentacao")}
                className="h-8 gap-1.5 text-xs font-semibold"
              >
                <FolderCheck className="h-3.5 w-3.5" />
                Checklist: {checklistApprovedCount}/{checklistItems.length} aprovados
              </Button>
            )}
            {effectiveStatus === "APPROVED" && onGoToTab && (
              <Button
                type="button"
                size="sm"
                onClick={() => onGoToTab("contrato")}
                className="h-8 gap-1.5 text-xs font-semibold"
              >
                <PenTool className="h-3.5 w-3.5" />
                Ir para Assinatura
              </Button>
            )}
            <StatusPill tone={aggregateTone}>{aggregateLabel[effectiveStatus] ?? effectiveStatus}</StatusPill>
          </div>
        </header>
        <div className="grid grid-cols-1 gap-px bg-border sm:grid-cols-2 xl:grid-cols-4">
          <AnalysisSummaryMetric label="Partes analisadas" value={String(relevantParties.length)} helper="por papel no negócio" />
          <AnalysisSummaryMetric
            label="Obrigatórios informados"
            value={totalCriteria > 0 ? `${filledCriteria}/${totalCriteria}` : "0/0"}
            helper={`${waivedCount > 0 ? `${waivedCount} disp. · ` : ""}${optionalCount > 0 ? `${optionalCount} opcional(is)` : "pela política da pasta"}`}
          />
          <AnalysisSummaryMetric
            label="Critérios completos"
            value={totalCriteria > 0 ? `${completedCriteria}/${totalCriteria}` : "OK"}
            helper="comprovado ou dispensado"
          />
          <AnalysisSummaryMetric label="Comprovantes anexados" value={String(scopedDocumentsCount)} helper="por parte e critério" />
        </div>
        {totalCriteria > 0 && (
          <div className="border-t border-border px-4 py-3 sm:px-5">
            <div className="flex h-2 overflow-hidden rounded-full bg-muted">
              <span className="block bg-status-ok" style={{ width: pct(completedCriteria) }} />
              <span className="block bg-status-warning" style={{ width: pct(missingEvidenceCount) }} />
            </div>
            <p className="mt-1.5 text-caption text-muted-foreground">
              {completedCriteria} atendido(s)
              {waivedCount > 0 ? ` (${waivedCount} dispensado(s))` : ""}
              {missingEvidenceCount > 0 ? ` · ${missingEvidenceCount} aguardando comprovante` : ""}
              {missingValueCount > 0 ? ` · ${missingValueCount} sem valor` : ""}
              {optionalCount > 0 ? ` · ${optionalCount} opcional(is) fora da conta` : ""}
            </p>
          </div>
        )}

        <div className="flex flex-col gap-2 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="flex items-center gap-1.5 text-caption text-muted-foreground">
            {pendingCriteria.length === 0 ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-status-ok" />
                Todos os critérios foram comprovados ou dispensados pela revisão.
              </>
            ) : (
              `${pendingCriteria.length} pendência(s): ${missingValueCount} sem valor · ${missingEvidenceCount} sem comprovante${rejectedCount > 0 ? ` · ${rejectedCount} reprovado(s)` : ""}.`
            )}
          </p>
          {pendingCriteria.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full gap-2 sm:w-auto"
              onClick={() => setShowPending((value) => !value)}
            >
              {showPending ? "Ocultar pendências" : `Ver pendências (${pendingCriteria.length})`}
            </Button>
          )}
        </div>

        {showPending && pendingCriteria.length > 0 && (
          <div className="border-t border-border bg-card">
            <div className="flex flex-wrap gap-1.5 border-b border-border/60 bg-muted/20 px-4 py-2.5 sm:px-5">
              {[
                { id: "all" as const, label: `Todas (${pendingCriteria.length})` },
                { id: "missing_value" as const, label: `Sem valor (${missingValueCount})` },
                { id: "missing_evidence" as const, label: `Sem comprovante (${missingEvidenceCount})` },
                ...(rejectedCount > 0
                  ? [{ id: "rejected" as const, label: `Reprovados (${rejectedCount})` }]
                  : []),
              ].map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setPendingFilter(chip.id)}
                  className={`rounded-full border px-3 py-1 text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    pendingFilter === chip.id
                      ? "border-primary bg-primary text-primary-foreground shadow-token-xs"
                      : "border-border bg-card text-foreground/85 hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
            <ul className="divide-y divide-border">
              {visiblePendingCriteria.map(({ party, criterion, reason }) => {
                const reasonText =
                  reason === "rejected"
                    ? "Reprovado na revisão"
                    : reason === "missing_evidence"
                      ? "Sem comprovante"
                      : "Sem valor";
                const actionText =
                  reason === "rejected"
                    ? "Revisar"
                    : reason === "missing_evidence"
                      ? "Anexar comprovante"
                      : "Preencher agora";
                return (
                  <li
                    key={`${party.id}:${criterion}`}
                    className="flex flex-col gap-2 px-4 py-2 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-foreground">{party.name}</span>
                      <Badge variant="neutral" className="rounded-full text-caption font-semibold text-foreground/85">
                        {ANALYSIS_CRITERION_LABELS[criterion]}
                      </Badge>
                      <span
                        className={`text-caption font-semibold ${
                          reason === "missing_evidence" ? "text-status-warning" : "text-status-critical"
                        }`}
                      >
                        {reasonText}
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 self-start text-primary hover:bg-primary/10 sm:self-auto"
                      onClick={() => {
                        setOpenPartyId(party.id);
                        setFocusRequest({ partyId: party.id, criterion, nonce: Date.now() });
                        document
                          .getElementById(`analysis-party-${party.id}`)
                          ?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                    >
                      {actionText}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      {householdCompositions.length > 0 && (
        <section className="rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3 sm:px-5">
          <p className="text-micro font-bold uppercase tracking-wide text-primary">
            Composição do núcleo familiar (locação)
            {activeGuarantee ? ` · ${formatGuaranteeTypeLabel(activeGuarantee.type, activeGuarantee.subtype)}` : ""}
          </p>
          <div
            className={`mt-2 grid grid-cols-1 gap-2 ${
              householdCompositions.length > 1 ? "sm:grid-cols-2" : ""
            }`}
          >
            {householdCompositions.map((group) => {
              const meetsPackageMultiple =
                requiredPackageIncome > 0 && group.combinedIncome > 0
                  ? group.combinedIncome >= requiredPackageIncome
                  : null;
              return (
                <div
                  key={group.principalId}
                  className="rounded-xl border border-primary/15 bg-card px-3.5 py-2.5 text-caption"
                >
                  <p className="font-semibold text-foreground">
                    {group.memberNames.join(" + ")}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    Renda composta:{" "}
                    <strong className="text-foreground">
                      {group.combinedIncome > 0 ? formatCurrencyBRL(group.combinedIncome) : "Não informada"}
                    </strong>
                    {group.rentCommitmentPct !== null ? ` (${group.rentCommitmentPct}% do aluguel)` : ""}
                    {group.averageScore !== null ? ` · Score médio: ${group.averageScore} pts` : ""}
                  </p>
                  {requiredPackageIncome > 0 && (
                    <p
                      className={`mt-1 text-micro font-medium ${
                        meetsPackageMultiple === true
                          ? "text-status-ok"
                          : meetsPackageMultiple === false
                            ? "text-status-warning"
                            : "text-muted-foreground"
                      }`}
                    >
                      {meetsPackageMultiple === true
                        ? `Atende à meta de ${incomeMultiple}× o pacote (${formatCurrencyBRL(requiredPackageIncome)}).`
                        : meetsPackageMultiple === false
                          ? `Abaixo de ${incomeMultiple}× o pacote (${formatCurrencyBRL(requiredPackageIncome)}) — considere adicionar segundo proponente ou migrar para Seguro-Fiança / Garantia Digital.`
                          : `Meta de renda (${incomeMultiple}× o pacote): ${formatCurrencyBRL(requiredPackageIncome)}.`}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          {onGoToTab && requiredPackageIncome > 0 && householdCompositions.some((g) => g.combinedIncome > 0 && g.combinedIncome < requiredPackageIncome) && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => onGoToTab("partes")}>
                Adicionar proponente
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => onGoToTab("contrato")}>
                Revisar modalidade de garantia
              </Button>
            </div>
          )}
          <p className="mt-2 text-micro text-muted-foreground">
            Cada cônjuge mantém análise independente por CPF, mas compõe renda e score em conjunto para avaliação da locação.
          </p>
        </section>
      )}

      {filledCriteria === 0 && scopedDocumentsCount === 0 && relevantParties.length > 0 && !openPartyId && (
        <div className="flex flex-col gap-2 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Comece pelo Score da primeira parte. Preencha o valor e anexe o comprovante no mesmo card.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="w-full gap-2 sm:w-auto"
            onClick={() => {
              setOpenPartyId(relevantParties[0].id);
              setFocusRequest({ partyId: relevantParties[0].id, criterion: "score", nonce: Date.now() });
              document
                .getElementById(`analysis-party-${relevantParties[0].id}`)
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            Abrir primeira parte
          </Button>
        </div>
      )}

      <div className="space-y-4">
        {orderedRoles.map((role) => {
          const roleParties = partiesByRole[role] ?? [];
          if (roleParties.length === 0) return null;
          const roleEvaluations = roleParties.flatMap((party) =>
            criteriaForParty(party)
              .filter(
                (criterion) =>
                  resolvePartyCriterionRequirement(dealDetails, party, criterion, analysisPolicy) === "required",
              )
              .map((criterion) => evaluatePartyCriterion(party, criterion, documents)),
          );
          const roleFilled = roleEvaluations.filter((e) => e.hasValue || e.isWaived).length;
          const roleTotal = roleEvaluations.length;
          const roleCompleted = roleEvaluations.filter((e) => e.isResolved).length;

          return (
            <section key={role} className="overflow-hidden rounded-2xl border border-border bg-muted/20">
              <header className="flex flex-col gap-2 border-b border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Users className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-label font-bold uppercase tracking-wide text-foreground">{partyRoleLabel(role)}</h4>
                      <Badge variant="neutral" className="rounded-full text-caption font-bold tabular-nums text-foreground/85">
                        {roleParties.length}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-caption text-muted-foreground">
                      Análises e documentos das partes com este papel
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                  {roleTotal > 0 ? `${roleFilled} de ${roleTotal} obrig. · ${roleCompleted} completos` : "Todos os critérios opcionais"}
                </span>
              </header>
              <div className="space-y-3 p-3 sm:p-4">
                {roleParties.map((party) => {
                  const evidenceByCriterion = ANALYSIS_CRITERIA.reduce<AnalysisEvidenceByCriterion>(
                    (byCriterion, criterion) => {
                      byCriterion[criterion] = documents.filter((document) =>
                        documentMatchesCriterion(document, party.id, criterion),
                      );
                      return byCriterion;
                    },
                    {},
                  );

                  const partyChecklistDocs = checklistItems
                    .filter(
                      (item) =>
                        (item.file_url || item.storage_key) &&
                        (item.status === "UPLOADED" || item.status === "APPROVED") &&
                        (item.party_id === party.id || (!item.party_id && party.is_primary)),
                    )
                    .map(toChecklistDocumentView);

                  const combinedDealDocs = [
                    ...dealDocuments,
                    ...documents.filter((d) => !dealDocuments.some((ddDoc) => ddDoc.id === d.id)),
                  ];

                  const partyRequirements = getPartyCriterionRequirements(dealDetails, party, analysisPolicy);
                  const spouseInfo = getSpouseInheritanceInfo(dealDetails, party, analysisPolicy);
                  const householdGroup = householdByMemberId.get(party.id);
                  const householdHint = householdGroup
                    ? `Núcleo familiar: renda composta ${
                        householdGroup.combinedIncome > 0
                          ? formatCurrencyBRL(householdGroup.combinedIncome)
                          : "em preenchimento"
                      }${
                        householdGroup.rentCommitmentPct !== null
                          ? ` (${householdGroup.rentCommitmentPct}% do aluguel)`
                          : ""
                      }${
                        householdGroup.averageScore !== null
                          ? ` · score médio ${householdGroup.averageScore} pts`
                          : ""
                      }`
                    : undefined;

                  return (
                    <div key={party.id} id={`analysis-party-${party.id}`}>
                      <PartyDueDiligenceCard
                        dealId={dealDetails.id}
                        party={party}
                        dealType={dealDetails.type}
                        dealValue={dealDetails.value}
                        criterionRequirements={partyRequirements}
                        inheritedFromLabel={spouseInfo?.label}
                        inheritedContextHint={spouseInfo?.contextHint}
                        householdHint={householdHint}
                        checklistDocuments={partyChecklistDocs}
                        dealDocuments={combinedDealDocs}
                        onOpenChecklistDocument={openChecklistDocument}
                        onLinkChecklistDocument={(criterion, item, linkedDoc, ocrSuggestion) =>
                          linkChecklistDocument(party, criterion, item, linkedDoc, ocrSuggestion)
                        }
                        onApplyOcrSuggestion={async (suggestion) => {
                          try {
                            await applySuggestionToParty(party, suggestion);
                            toast.success(
                              `${ANALYSIS_CRITERION_LABELS[suggestion.criterion]} preenchido via OCR (${suggestion.displayValue}).`,
                            );
                          } catch (error) {
                            console.error("Não foi possível aplicar a sugestão de OCR", error);
                            toast.error("Não foi possível aplicar a sugestão de OCR.");
                          }
                        }}
                        linkingCriterionKey={
                          Array.from(linkingKeys).find((k) => k.startsWith(`${party.id}:`)) ?? null
                        }
                        focusRequest={focusRequest}
                        open={openPartyId === party.id}
                        onOpenChange={(open) => setOpenPartyId(open ? party.id : null)}
                        onUpdatePartyDueDiligence={onUpdatePartyDueDiligence}
                        onUpdateCriterion={(criterion, status) =>
                          onUpdateCriterion(party.id, criterion, status)
                        }
                        evidenceByCriterion={evidenceByCriterion}
                        evidenceLoading={documentsLoading}
                        evidenceUnavailable={documentsError}
                        uploadingCriterion={
                          ANALYSIS_CRITERIA.find((criterion) => uploadingKeys.has(`${party.id}:${criterion}`)) ?? null
                        }
                        deletingDocumentId={deletingDocumentId}
                        onUploadEvidence={(criterion, file) =>
                          uploadDocument(file, {
                            partyId: party.id,
                            partyName: party.name || party.email || party.id,
                            criterion,
                          })
                        }
                        onOpenEvidence={(document) => void openDocument(document)}
                        onRemoveEvidence={(document, criterion) =>
                          void removeDocument(document, criterion ? { partyId: party.id, criterion } : undefined)
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <AnalysisAttachments
        documents={generalDocuments}
        loading={documentsLoading}
        error={documentsError}
        uploading={uploadingKeys.has("general")}
        deletingDocumentId={deletingDocumentId}
        onUpload={(file) => uploadDocument(file)}
        onOpen={openDocument}
        onRemove={removeDocument}
        onRetry={loadDocuments}
      />

      {documentsError && (
        <div className="flex flex-col gap-3 rounded-xl border border-status-critical/20 bg-status-critical-soft px-4 py-3 sm:flex-row sm:items-center sm:justify-between" role="alert">
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-status-critical" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-foreground">Evidências temporariamente indisponíveis</p>
              <p className="text-caption text-muted-foreground">Os resultados continuam visíveis, mas os anexos não puderam ser carregados.</p>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void loadDocuments()} className="w-full gap-2 sm:w-auto">
            <RefreshCw className="h-3.5 w-3.5" />
            Tentar novamente
          </Button>
        </div>
      )}

      {viewer && (
        <DocumentViewerDialog
          open
          onOpenChange={(open) => !open && setViewer(null)}
          url={viewer.url}
          title={viewer.title}
        />
      )}

      {reportData && (
        <AnalysisReportModal
          open={reportOpen}
          onOpenChange={setReportOpen}
          report={reportData}
          refreshing={refreshingReport}
          onRefreshSnapshot={() => void refreshReportSnapshot()}
        />
      )}
    </div>
  );
}

function AnalysisSummaryMetric({ label, value, helper }: { label: string; value: string; helper: string }) {
  return (
    <div className="min-w-0 bg-card px-4 py-3 sm:px-5">
      <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
      <MetricValue value={value} size="sm" wrapperClassName="mt-0.5" className="text-foreground" />
      <p className="text-micro text-muted-foreground">{helper}</p>
    </div>
  );
}

/** Documentos gerais, sem vínculo com uma parte ou quesito específico. */
function AnalysisAttachments({
  documents,
  loading,
  error,
  uploading,
  deletingDocumentId,
  onUpload,
  onOpen,
  onRemove,
  onRetry,
}: {
  documents: DocumentDTO[];
  loading: boolean;
  error: boolean;
  uploading: boolean;
  deletingDocumentId: string | null;
  onUpload: (file: File) => Promise<void>;
  onOpen: (document: DocumentDTO) => Promise<void>;
  onRemove: (document: DocumentDTO) => Promise<void>;
  onRetry: () => Promise<void>;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <header className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Paperclip className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-label font-bold uppercase tracking-wide text-foreground">Documentos de apoio</h3>
              <span className="text-caption tabular-nums text-muted-foreground">{documents.length}</span>
            </div>
            <p className="mt-0.5 text-caption text-muted-foreground">
              Use esta área apenas para documentos que apoiam a análise inteira.
            </p>
          </div>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void onUpload(file);
          }}
        />
        <Button
          size="sm"
          variant="outline"
          className="w-full gap-2 text-primary hover:bg-primary/10 sm:w-auto"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />}
          {uploading ? "Enviando…" : "Anexar documento de apoio"}
        </Button>
      </header>
      <div className="px-4 py-3 sm:px-5">
        {loading && <p className="text-xs text-muted-foreground">Carregando documentos…</p>}
        {!loading && error && (
          <div className="flex flex-col gap-2 rounded-xl border border-status-critical/20 bg-status-critical-soft px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between" role="alert">
            <span className="text-xs font-semibold text-status-critical">Não foi possível carregar os documentos gerais.</span>
            <Button type="button" size="sm" variant="ghost" className="h-8 gap-1.5" onClick={() => void onRetry()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Tentar novamente
            </Button>
          </div>
        )}
        {!loading && !error && documents.length === 0 && (
          <p className="rounded-xl border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
            Nenhum documento de apoio anexado.
          </p>
        )}
        {!loading && !error && documents.length > 0 && (
          <ul className="space-y-2">
            {documents.map((document) => {
              const category = getCategoryMeta(document.category);
              const status = getStatusMeta(normalizeBackendStatus(document.status));
              return (
                <li key={document.id} className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground" title={document.name}>{document.name}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-caption font-semibold ${category.badgeClass}`}>
                          {category.label}
                        </span>
                        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-caption font-semibold ${status.badgeClass}`}>
                          {status.label}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center justify-end gap-1">
                    <Button type="button" variant="link" size="sm" onClick={() => void onOpen(document)} className="h-auto p-0 text-xs font-bold">
                      Abrir
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => void onRemove(document)}
                      loading={deletingDocumentId === document.id}
                      className="h-8 w-8 text-muted-foreground hover:bg-status-critical-soft hover:text-status-critical"
                      aria-label={`Remover ${document.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
