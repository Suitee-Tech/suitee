import {
  formatContractTypeLabel,
  formatDueDiligenceStatusLabel,
} from "../../../../../shared/contracts/contractSemantics";
import { getStageMeta } from "../../../../../shared/deals/dealStages";
import { partyRoleLabel } from "../../../../../shared/deals/partyLabels";
import { ANALYSIS_CRITERIA, ANALYSIS_CRITERION_LABELS, criteriaForParty, isCompanyPartyLike } from "../../../../../shared/documents/types";
import {
  DEFAULT_ANALYSIS_POLICY,
  computeHouseholdCompositions,
  resolvePartyCriterionRequirement,
  type AnalysisPolicyDTO,
  type AnalysisRequirement,
  type HouseholdComposition,
} from "../../../../../shared/documents/analysisPolicy";
import { documentMatchesCriterion, isScopedAnalysisEvidenceForParties } from "../../../../../shared/documents/analysisIntegration";
import { getCategoryMeta, getStatusMeta, normalizeBackendStatus } from "../../../../../shared/lib/documents";
import type {
  ChecklistItemDTO,
  DealAuditLogEntry,
  DealDTO,
  DueDiligence,
  DueDiligenceCriterionStatus,
  PartyDTO,
} from "../../../../../shared/services/deal.service";
import type { AnalysisCriterion, DocumentDTO } from "../../../../../shared/services/document.service";
import { formatCurrencyBRL, formatCurrencyBRL0 } from "../../../../../shared/utils/format";
import { formatCpfCnpj } from "../../../../../shared/utils/masks";

export type ReportTone = "ok" | "warning" | "critical" | "info" | "pending";

export interface AnalysisReportEvidence {
  id: string;
  name: string;
  statusLabel: string;
  uploadedById?: string;
  uploadedByName?: string;
  uploadedAtLabel?: string;
}

export interface AnalysisReportCriterion {
  criterion: AnalysisCriterion;
  label: string;
  requirement: AnalysisRequirement;
  hasValue: boolean;
  isWaived: boolean;
  isResolved: boolean;
  displayValue: string;
  reviewStatus: DueDiligenceCriterionStatus;
  reviewStatusLabel: string;
  tone: ReportTone;
  insight?: string;
  reviewedById?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewedAtLabel?: string;
  reviewNotes?: string;
  evidenceCount: number;
  evidenceNames: string[];
  evidences: AnalysisReportEvidence[];
}

export interface AnalysisReportParty {
  id: string;
  name: string;
  role: string;
  roleLabel: string;
  isPrimary: boolean;
  documentFormatted: string;
  email: string;
  sharePct?: number;
  overallStatus: string;
  overallStatusLabel: string;
  overallTone: ReportTone;
  filledCount: number;
  requiredCount: number;
  optionalCount: number;
  completedCount: number;
  waivedCount: number;
  approvedReviewCount: number;
  rejectedCount: number;
  lastUpdatedAtLabel?: string;
  lastUpdatedByName?: string;
  incomeCommitmentPct?: number;
  checklistApproved: number;
  checklistTotal: number;
  criteria: AnalysisReportCriterion[];
}

export interface AnalysisReportDimensionMetric {
  criterion: AnalysisCriterion;
  label: string;
  filledCount: number;
  evidencedCount: number;
  completedCount: number;
  waivedCount: number;
  approvedReviewCount: number;
  rejectedCount: number;
  totalParties: number;
  completionPct: number;
}

export interface AnalysisReportPendency {
  partyId: string;
  partyName: string;
  roleLabel: string;
  criterion: AnalysisCriterion;
  criterionLabel: string;
  reason: "missing_value" | "missing_evidence" | "rejected";
  reasonLabel: string;
}

export interface AnalysisReportGeneralDoc {
  id: string;
  name: string;
  categoryLabel: string;
  statusLabel: string;
  uploadedByName?: string;
  uploadedAtLabel?: string;
}

export interface AnalysisReportChecklistItem {
  id: string;
  name: string;
  partyName: string;
  status: ChecklistItemDTO["status"];
  statusLabel: string;
  tone: ReportTone;
  required: boolean;
  solicited: boolean;
  solicitedAtLabel?: string;
  uploadedAtLabel?: string;
  uploadedByName?: string;
  reviewedAtLabel?: string;
  validatorName?: string;
}

export interface AnalysisReportAuditEvent {
  id: string;
  timestamp: string;
  timestampLabel: string;
  actorId?: string;
  actorName: string;
  actionLabel: string;
  targetLabel: string;
  details?: string;
}

export interface AnalysisReportDealMeta {
  title?: string;
  property?: string;
  client?: string;
}

export interface AnalysisReportData {
  dealId: string;
  dealCode: string;
  fileSlug: string;
  generatedAtLabel: string;
  dealType: DealDTO["type"];
  dealTypeLabel: string;
  dealStatusLabel: string;
  dealValueFormatted: string;
  propertyLabel: string;
  clientLabel: string;
  verdict: {
    code: string;
    label: string;
    tone: ReportTone;
    summary: string;
  };
  governance: {
    generatedAtIso: string;
    generatedByName: string;
    serverStatus: string;
    serverStatusLabel: string;
    lastUpdatedLabel?: string;
    lastUpdatedByName?: string;
    resolvedCount: number;
    waivedCount: number;
    approvedReviewCount: number;
    inReviewCount: number;
    rejectedCount: number;
    pendingReviewCount: number;
  };
  kpis: {
    partiesCount: number;
    totalCriteria: number;
    optionalCriteria: number;
    filledCriteria: number;
    completedCriteria: number;
    completionPct: number;
    filledPct: number;
    evidencesCount: number;
    generalDocsCount: number;
    checklistTotal: number;
    checklistApproved: number;
    checklistPct: number;
    averageScore: number | null;
    totalMonthlyIncomeFormatted: string;
    declaredIncomeParties: number;
  };
  scoreTiers: {
    favorable: number;
    moderate: number;
    risk: number;
    missing: number;
  };
  cndTiers: {
    regular: number;
    attention: number;
    waived: number;
    missing: number;
  };
  legalTiers: {
    approved: number;
    attention: number;
    waived: number;
    missing: number;
  };
  checklistBreakdown: {
    total: number;
    approved: number;
    uploaded: number;
    solicitedPending: number;
    pending: number;
    rejected: number;
    required: number;
    requiredApproved: number;
  };
  dimensionReadiness: AnalysisReportDimensionMetric[];
  householdCompositions: HouseholdComposition[];
  parties: AnalysisReportParty[];
  pendencies: AnalysisReportPendency[];
  generalDocuments: AnalysisReportGeneralDoc[];
  checklistItems: AnalysisReportChecklistItem[];
  auditTimeline: AnalysisReportAuditEvent[];
}

const CRITERION_REVIEW_LABELS: Record<DueDiligenceCriterionStatus, string> = {
  pending: "Pendente",
  in_review: "Em análise",
  approved: "Aprovado",
  rejected: "Reprovado",
  waived: "Dispensado",
};

function formatDateTimeLocalBR(value?: string | Date | null): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function resolveActorName(
  rawId?: string | null,
  usersById?: Record<string, string>,
): string | undefined {
  const id = (rawId ?? "").trim();
  if (!id) return undefined;
  const matched = usersById?.[id]?.trim();
  if (matched) return matched;
  if (id.toLowerCase() === "system") return "Sistema";
  if (id.includes("@")) return id;
  return `Usuário #${id.slice(0, 8)}`;
}

function criterionValueFor(dd: DueDiligence | undefined, criterion: AnalysisCriterion): string | number | undefined {
  if (!dd) return undefined;
  if (criterion === "score") return dd.score_serasa;
  if (criterion === "cnd") return dd.cnd_status;
  if (criterion === "legal_opinion") return dd.legal_opinion;
  return dd.monthly_income;
}

function hasFilledValue(value: string | number | undefined): boolean {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

function statusToTone(status: DueDiligenceCriterionStatus): ReportTone {
  if (status === "approved") return "ok";
  if (status === "in_review") return "info";
  if (status === "rejected") return "critical";
  if (status === "waived") return "info";
  return "pending";
}

function overallToTone(status: string): ReportTone {
  const upper = status.toUpperCase();
  if (upper === "APPROVED") return "ok";
  if (upper === "APPROVED_WITH_PENDING") return "warning";
  if (upper === "REJECTED") return "critical";
  return "pending";
}

function formatCriterionDisplayValue(
  criterion: AnalysisCriterion,
  raw: string | number | undefined,
  reviewStatus: DueDiligenceCriterionStatus,
): string {
  if (!hasFilledValue(raw)) {
    return reviewStatus === "waived" ? "Dispensado pela revisão" : "Não informado";
  }
  if (criterion === "score") return `${raw} pts`;
  if (criterion === "income") {
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? formatCurrencyBRL(num) : String(raw);
  }
  return String(raw).trim();
}

function classifyScore(raw: string | number | undefined): {
  tier: "favorable" | "moderate" | "risk" | "missing";
  insight?: string;
} {
  if (!hasFilledValue(raw)) return { tier: "missing" };
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return { tier: "missing" };
  if (n >= 700) return { tier: "favorable", insight: "Faixa favorável" };
  if (n >= 400) return { tier: "moderate", insight: "Faixa moderada" };
  return { tier: "risk", insight: "Risco elevado" };
}

function classifyCnd(
  raw: string | number | undefined,
  reviewStatus: DueDiligenceCriterionStatus,
): "regular" | "attention" | "waived" | "missing" {
  if (reviewStatus === "waived") return "waived";
  if (!hasFilledValue(raw)) return "missing";
  const normalized = String(raw).trim().toLowerCase();
  if (
    normalized === "ok" ||
    normalized === "regular" ||
    normalized.includes("negativa")
  ) {
    return normalized.includes("com pend") ? "attention" : "regular";
  }
  return "attention";
}

function classifyLegal(
  raw: string | number | undefined,
  reviewStatus: DueDiligenceCriterionStatus,
): "approved" | "attention" | "waived" | "missing" {
  if (reviewStatus === "waived") return "waived";
  if (!hasFilledValue(raw)) return "missing";
  const normalized = String(raw).trim().toLowerCase();
  if (normalized.includes("reprov") || normalized.includes("ressalva") || normalized.includes("complementar")) {
    return "attention";
  }
  if (normalized.includes("aprov") || normalized.includes("viavel") || normalized.includes("viável")) {
    return "approved";
  }
  return "approved";
}

function syntheticPartiesFromAggregate(dealDetails: DealDTO, aggregateDueDiligence?: DueDiligence): PartyDTO[] {
  if (dealDetails.parties && dealDetails.parties.length > 0) {
    const nonWitness = dealDetails.parties.filter((party) => party.role !== "witness");
    return nonWitness.length > 0 ? nonWitness : dealDetails.parties;
  }
  const dd = aggregateDueDiligence ?? dealDetails.due_diligence;
  if (!dd) return [];
  return [
    {
      id: "aggregate-party",
      name: dealDetails.type === "RENT" ? "Locatário principal" : "Comprador principal",
      email: "",
      role: dealDetails.type === "RENT" ? "tenant" : "buyer",
      is_primary: true,
      created_at: dealDetails.created_at,
      updated_at: dealDetails.updated_at,
      due_diligence: dd,
    },
  ];
}

function translateAuditAction(entry: DealAuditLogEntry): {
  actionLabel: string;
  targetLabel: string;
  details?: string;
} {
  const action = (entry.action ?? "").toLowerCase();
  const metaName =
    typeof entry.metadata?.item_name === "string" ? entry.metadata.item_name : undefined;
  const reason =
    typeof entry.metadata?.rejection_reason === "string" && entry.metadata.rejection_reason
      ? `Motivo: ${entry.metadata.rejection_reason}`
      : undefined;

  if (action === "checklist.approved") {
    return { actionLabel: "Documento aprovado", targetLabel: metaName || "Checklist", details: reason };
  }
  if (action === "checklist.rejected") {
    return { actionLabel: "Documento recusado", targetLabel: metaName || "Checklist", details: reason };
  }
  if (action === "checklist.uploaded") {
    return { actionLabel: "Documento enviado", targetLabel: metaName || "Checklist" };
  }
  if (action === "checklist.solicited") {
    return { actionLabel: "Documento solicitado ao cliente", targetLabel: metaName || "Checklist" };
  }
  if (action.includes("due_diligence")) {
    const nextStatus =
      typeof entry.after?.status === "string"
        ? formatDueDiligenceStatusLabel(entry.after.status)
        : undefined;
    return {
      actionLabel: "Atualização de Due Diligence",
      targetLabel: "Análise cadastral",
      details: nextStatus ? `Status: ${nextStatus}` : undefined,
    };
  }
  if (action === "deal.status_changed") {
    const afterStage =
      typeof entry.after?.status === "string" ? getStageMeta(entry.after.status as DealDTO["status"]).label : "";
    return {
      actionLabel: "Alteração de etapa",
      targetLabel: afterStage || "Esteira",
    };
  }
  return {
    actionLabel: entry.action || "Registro de auditoria",
    targetLabel: entry.entity_type || "Negócio",
  };
}

function translateHistoryNote(rawNote?: string): string {
  const note = (rawNote ?? "").trim();
  if (!note) return "Atualização na análise";
  const match = /^Due diligence criterion (\S+) updated to (\S+)$/i.exec(note);
  if (match) {
    const criterion = match[1] as AnalysisCriterion;
    const status = match[2] as DueDiligenceCriterionStatus;
    const critLabel = ANALYSIS_CRITERION_LABELS[criterion] ?? criterion;
    const stLabel = CRITERION_REVIEW_LABELS[status] ?? status;
    return `${critLabel} definido como ${stLabel}`;
  }
  if (note === "Party due diligence updated") return "Dados de análise da parte atualizados";
  if (note === "Due Diligence updated") return "Análise consolidada atualizada";
  if (note === "Analysis policy overrides updated") return "Regras de análise da pasta atualizadas";
  if (note.startsWith("Checklist item status updated to ")) {
    const status = note.replace("Checklist item status updated to ", "").trim();
    return `Status do checklist alterado para ${formatDueDiligenceStatusLabel(status)}`;
  }
  if (note === "Checklist item solicited") return "Documento do checklist solicitado ao cliente";
  if (note === "Checklist initialized") return "Checklist inicial configurado";
  if (note.startsWith("Checklist item added: ")) {
    return `Documento adicionado: ${note.replace("Checklist item added: ", "")}`;
  }
  return note;
}

/**
 * Constrói o modelo consolidado de relatório e infográfico da análise de Due Diligence
 * refletindo o estado real do momento e os metadados de governança/auditoria.
 */
export function buildAnalysisReportData({
  dealDetails,
  aggregateDueDiligence,
  documents,
  checklistItems,
  dealMeta,
  generatedBy,
  usersById,
  auditLogs = [],
  analysisPolicy = DEFAULT_ANALYSIS_POLICY,
  now = new Date(),
}: {
  dealDetails: DealDTO;
  aggregateDueDiligence?: DueDiligence;
  documents: DocumentDTO[];
  checklistItems?: ChecklistItemDTO[];
  dealMeta?: AnalysisReportDealMeta;
  generatedBy?: string;
  usersById?: Record<string, string>;
  auditLogs?: DealAuditLogEntry[];
  analysisPolicy?: AnalysisPolicyDTO;
  now?: Date;
}): AnalysisReportData {
  const partiesRaw = syntheticPartiesFromAggregate(dealDetails, aggregateDueDiligence);
  const effectiveChecklist = checklistItems ?? dealDetails.checklist ?? [];
  const activePartyIds = new Set(partiesRaw.map((party) => party.id));
  const roleOrder = dealDetails.type === "SALE"
    ? ["buyer", "owner", "guarantor", "spouse", "attorney", "legal_representative", "guardian", "curator"]
    : ["tenant", "owner", "guarantor", "spouse", "attorney", "legal_representative", "guardian", "curator"];

  const orderedParties = [...partiesRaw].sort((a, b) => {
    const idxA = roleOrder.indexOf(a.role);
    const idxB = roleOrder.indexOf(b.role);
    const rankA = idxA === -1 ? 99 : idxA;
    const rankB = idxB === -1 ? 99 : idxB;
    if (rankA !== rankB) return rankA - rankB;
    if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
    return (a.name ?? "").localeCompare(b.name ?? "", "pt-BR");
  });

  const checklistValidatorByItemId = new Map<string, string>();
  for (const log of auditLogs) {
    if (
      (log.action === "checklist.approved" || log.action === "checklist.rejected") &&
      log.entity_id &&
      !checklistValidatorByItemId.has(log.entity_id)
    ) {
      const name = resolveActorName(log.actor_id, usersById);
      if (name) checklistValidatorByItemId.set(log.entity_id, name);
    }
  }

  const pendencies: AnalysisReportPendency[] = [];
  const scoreValues: number[] = [];
  const scoreTiers = { favorable: 0, moderate: 0, risk: 0, missing: 0 };
  const cndTiers = { regular: 0, attention: 0, waived: 0, missing: 0 };
  const legalTiers = { approved: 0, attention: 0, waived: 0, missing: 0 };
  const auditTimeline: AnalysisReportAuditEvent[] = [];
  let totalMonthlyIncome = 0;
  let declaredIncomeParties = 0;

  let globalWaived = 0;
  let globalApprovedReview = 0;
  let globalInReview = 0;
  let globalRejectedReview = 0;
  let globalPendingReview = 0;

  let latestUpdateTs = 0;
  let latestUpdateLabel = "";
  let latestUpdateActor: string | undefined;

  const trackLatestUpdate = (iso?: string, actorName?: string) => {
    if (!iso) return;
    const ts = new Date(iso).getTime();
    if (Number.isNaN(ts)) return;
    if (ts >= latestUpdateTs) {
      latestUpdateTs = ts;
      latestUpdateLabel = formatDateTimeLocalBR(iso);
      if (actorName) latestUpdateActor = actorName;
    }
  };

  const parties: AnalysisReportParty[] = orderedParties.map((party) => {
    const dd = party.due_diligence;
    const roleLabel = partyRoleLabel(party.role);
    const partyName = party.name || party.email || roleLabel;
    const partyDocs = effectiveChecklist.filter((item) => item.party_id === party.id);
    const checklistApproved = partyDocs.filter((item) => item.status === "APPROVED").length;

    const isCompanyParty = isCompanyPartyLike(party);
    const scoreNum = Number(dd?.score_serasa);
    if (!isCompanyParty && hasFilledValue(dd?.score_serasa) && Number.isFinite(scoreNum) && scoreNum > 0) {
      scoreValues.push(scoreNum);
    }
    const scoreClass = isCompanyParty ? { tier: "missing" as const, label: "Não aplicável (PJ)" } : classifyScore(dd?.score_serasa);
    if (!isCompanyParty) {
      scoreTiers[scoreClass.tier]++;
    }

    const incomeNum = Number(dd?.monthly_income);
    let incomeCommitmentPct: number | undefined;
    if (!isCompanyParty && hasFilledValue(dd?.monthly_income) && Number.isFinite(incomeNum) && incomeNum > 0) {
      totalMonthlyIncome += incomeNum;
      declaredIncomeParties++;
      if (dealDetails.type === "RENT" && dealDetails.value > 0) {
        incomeCommitmentPct = Math.round((dealDetails.value / incomeNum) * 100);
      }
    }

    let partyLatestTs = 0;
    let partyLatestActor: string | undefined;

    const partyCriteria = criteriaForParty(party);
    const criteria: AnalysisReportCriterion[] = partyCriteria.map((criterion) => {
      const raw = criterionValueFor(dd, criterion);
      const filled = hasFilledValue(raw);
      const evidencesRaw = documents.filter((doc) =>
        documentMatchesCriterion(doc, party.id, criterion),
      );
      const evidences: AnalysisReportEvidence[] = evidencesRaw.map((doc) => {
        const upIso = doc.upload_date || doc.created_at;
        const upBy = resolveActorName(doc.uploaded_by, usersById);
        trackLatestUpdate(upIso, upBy);
        return {
          id: doc.id,
          name: doc.name,
          statusLabel: getStatusMeta(normalizeBackendStatus(doc.status)).label,
          uploadedById: doc.uploaded_by,
          uploadedByName: upBy,
          uploadedAtLabel: formatDateTimeLocalBR(upIso) || undefined,
        };
      });

      const reviewObj = dd?.criteria?.[criterion];
      const reviewStatus: DueDiligenceCriterionStatus =
        reviewObj?.status ??
        (filled && evidences.length > 0 ? "in_review" : "pending");
      const requirement = resolvePartyCriterionRequirement(dealDetails, party, criterion, analysisPolicy);
      const isOptional = requirement === "optional";
      const isWaived = reviewStatus === "waived";
      const isRejected = reviewStatus === "rejected";
      const isResolved = !isRejected && (isWaived || (filled && evidences.length > 0));

      if (!isOptional || isRejected) {
        if (reviewStatus === "waived") globalWaived++;
        else if (reviewStatus === "approved") globalApprovedReview++;
        else if (reviewStatus === "in_review") globalInReview++;
        else if (reviewStatus === "rejected") globalRejectedReview++;
        else globalPendingReview++;
      }

      const reviewedByName = resolveActorName(reviewObj?.reviewed_by, usersById);
      const reviewedAt = reviewObj?.reviewed_at;
      const reviewedAtLabel = reviewedAt ? formatDateTimeLocalBR(reviewedAt) : undefined;
      const reviewNotes = reviewObj?.notes?.trim() || undefined;

      if (reviewedAt) {
        trackLatestUpdate(reviewedAt, reviewedByName);
        const ts = new Date(reviewedAt).getTime();
        if (!Number.isNaN(ts) && ts >= partyLatestTs) {
          partyLatestTs = ts;
          partyLatestActor = reviewedByName;
        }
        auditTimeline.push({
          id: `crit-${party.id}-${criterion}-${reviewedAt}`,
          timestamp: reviewedAt,
          timestampLabel: reviewedAtLabel || reviewedAt,
          actorId: reviewObj?.reviewed_by,
          actorName: reviewedByName ?? "Operador",
          actionLabel: `${ANALYSIS_CRITERION_LABELS[criterion]} marcado como ${CRITERION_REVIEW_LABELS[reviewStatus]}`,
          targetLabel: `${partyName} (${roleLabel})`,
          details: reviewNotes,
        });
      }

      if (criterion === "cnd") cndTiers[classifyCnd(dd?.cnd_status, reviewStatus)]++;
      if (criterion === "legal_opinion") legalTiers[classifyLegal(dd?.legal_opinion, reviewStatus)]++;

      if (isRejected) {
        pendencies.push({
          partyId: party.id,
          partyName,
          roleLabel,
          criterion,
          criterionLabel: ANALYSIS_CRITERION_LABELS[criterion],
          reason: "rejected",
          reasonLabel: "Reprovado na revisão",
        });
      } else if (!isOptional && !isWaived && (!filled || evidences.length === 0)) {
        pendencies.push({
          partyId: party.id,
          partyName,
          roleLabel,
          criterion,
          criterionLabel: ANALYSIS_CRITERION_LABELS[criterion],
          reason: !filled ? "missing_value" : "missing_evidence",
          reasonLabel: !filled ? "Sem valor" : "Sem comprovante",
        });
      }

      let insight: string | undefined;
      if (criterion === "score" && "insight" in scoreClass) insight = scoreClass.insight;
      if (criterion === "income" && incomeCommitmentPct !== undefined) {
        insight = `Compromete ${incomeCommitmentPct}% do aluguel`;
      }

      return {
        criterion,
        label: ANALYSIS_CRITERION_LABELS[criterion],
        requirement,
        hasValue: filled,
        isWaived,
        isResolved,
        displayValue: formatCriterionDisplayValue(criterion, raw, reviewStatus),
        reviewStatus,
        reviewStatusLabel: CRITERION_REVIEW_LABELS[reviewStatus] ?? reviewStatus,
        tone: statusToTone(reviewStatus),
        insight,
        reviewedById: reviewObj?.reviewed_by,
        reviewedByName,
        reviewedAt,
        reviewedAtLabel,
        reviewNotes,
        evidenceCount: evidences.length,
        evidenceNames: evidences.map((doc) => doc.name),
        evidences,
      };
    });

    const requiredCriteriaList = criteria.filter((c) => c.requirement === "required");
    const optionalCount = criteria.length - requiredCriteriaList.length;
    const filledCount = requiredCriteriaList.filter((c) => c.hasValue || c.isWaived).length;
    const completedCount = requiredCriteriaList.filter((c) => c.isResolved).length;
    const waivedCount = requiredCriteriaList.filter((c) => c.isWaived).length;
    const approvedReviewCount = requiredCriteriaList.filter((c) => c.reviewStatus === "approved").length;
    const rejectedCount = criteria.filter((c) => c.reviewStatus === "rejected").length;
    const overallStatus = (dd?.status ?? "PENDING").toUpperCase();
    const partyUpdatedIso = dd?.updated_at || party.updated_at;
    trackLatestUpdate(partyUpdatedIso, partyLatestActor);

    return {
      id: party.id,
      name: partyName,
      role: party.role,
      roleLabel,
      isPrimary: Boolean(party.is_primary),
      documentFormatted: party.document ? formatCpfCnpj(party.document) : "Não informado",
      email: party.email || "",
      sharePct: party.share_pct,
      overallStatus,
      overallStatusLabel: formatDueDiligenceStatusLabel(overallStatus),
      overallTone: overallToTone(overallStatus),
      filledCount,
      requiredCount: requiredCriteriaList.length,
      optionalCount,
      completedCount,
      waivedCount,
      approvedReviewCount,
      rejectedCount,
      lastUpdatedAtLabel: formatDateTimeLocalBR(partyUpdatedIso) || undefined,
      lastUpdatedByName: partyLatestActor,
      incomeCommitmentPct,
      checklistApproved,
      checklistTotal: partyDocs.length,
      criteria,
    };
  });

  // Merge deal.history & server auditLogs into unified chronological auditTimeline
  for (const h of dealDetails.history ?? []) {
    const notesLower = (h.notes ?? "").toLowerCase();
    if (
      !notesLower.includes("diligence") &&
      !notesLower.includes("checklist") &&
      !notesLower.includes("análise") &&
      !notesLower.includes("analysis policy")
    ) {
      continue;
    }
    const actorName = resolveActorName(h.user_id, usersById) ?? "Operador";
    trackLatestUpdate(h.timestamp, actorName);
    const tsLabel = formatDateTimeLocalBR(h.timestamp) || h.timestamp;
    auditTimeline.push({
      id: `hist-${h.id || h.timestamp}`,
      timestamp: h.timestamp,
      timestampLabel: tsLabel,
      actorId: h.user_id,
      actorName,
      actionLabel: translateHistoryNote(h.notes),
      targetLabel: getStageMeta(h.status).label,
    });
  }

  for (const entry of auditLogs) {
    const actLower = (entry.action ?? "").toLowerCase();
    if (
      !actLower.includes("checklist") &&
      !actLower.includes("due_diligence") &&
      actLower !== "deal.status_changed"
    ) {
      continue;
    }
    const translated = translateAuditAction(entry);
    const actorName = resolveActorName(entry.actor_id, usersById) ?? (entry.actor_type || "Sistema");
    trackLatestUpdate(entry.created_at, actorName);
    auditTimeline.push({
      id: `audit-${entry.id}`,
      timestamp: entry.created_at,
      timestampLabel: formatDateTimeLocalBR(entry.created_at) || entry.created_at,
      actorId: entry.actor_id,
      actorName,
      actionLabel: translated.actionLabel,
      targetLabel: translated.targetLabel,
      details: translated.details,
    });
  }

  auditTimeline.sort((a, b) => {
    const ta = new Date(a.timestamp).getTime();
    const tb = new Date(b.timestamp).getTime();
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
  });

  const totalCriteria = parties.reduce((sum, p) => sum + p.requiredCount, 0);
  const optionalCriteria = parties.reduce((sum, p) => sum + p.optionalCount, 0);
  const filledCriteria = parties.reduce((sum, p) => sum + p.filledCount, 0);
  const completedCriteria = parties.reduce((sum, p) => sum + p.completedCount, 0);
  const completionPct = totalCriteria > 0 ? Math.round((completedCriteria / totalCriteria) * 100) : 100;
  const filledPct = totalCriteria > 0 ? Math.round((filledCriteria / totalCriteria) * 100) : 100;
  const householdCompositions = computeHouseholdCompositions(dealDetails);

  const generalDocuments: AnalysisReportGeneralDoc[] = documents
    .filter((doc) => !isScopedAnalysisEvidenceForParties(doc, activePartyIds))
    .map((doc) => ({
      id: doc.id,
      name: doc.name,
      categoryLabel: getCategoryMeta(doc.category).label,
      statusLabel: getStatusMeta(normalizeBackendStatus(doc.status)).label,
      uploadedByName: resolveActorName(doc.uploaded_by, usersById),
      uploadedAtLabel: formatDateTimeLocalBR(doc.upload_date || doc.created_at) || undefined,
    }));

  const evidencesCount = documents.length - generalDocuments.length;
  const checklistApproved = effectiveChecklist.filter((i) => i.status === "APPROVED").length;
  const checklistUploaded = effectiveChecklist.filter((i) => i.status === "UPLOADED").length;
  const checklistSolicitedPending = effectiveChecklist.filter(
    (i) => i.status === "PENDING" && Boolean(i.solicited),
  ).length;
  const checklistPending = effectiveChecklist.filter((i) => i.status === "PENDING").length;
  const checklistRejected = effectiveChecklist.filter((i) => i.status === "REJECTED").length;
  const checklistRequired = effectiveChecklist.filter((i) => i.required).length;
  const checklistRequiredApproved = effectiveChecklist.filter(
    (i) => i.required && i.status === "APPROVED",
  ).length;
  const checklistTotal = effectiveChecklist.length;
  const checklistPct = checklistTotal > 0 ? Math.round((checklistApproved / checklistTotal) * 100) : 0;

  const partyNameById = new Map(partiesRaw.map((p) => [p.id, p.name || partyRoleLabel(p.role)]));
  const formattedChecklistItems: AnalysisReportChecklistItem[] = effectiveChecklist.map((item) => {
    const st = item.status;
    const statusLabel =
      st === "APPROVED"
        ? "Aprovado"
        : st === "UPLOADED"
          ? "Em análise"
          : st === "REJECTED"
            ? "Recusado"
            : item.solicited
              ? "Solicitado"
              : "A solicitar";
    const tone: ReportTone =
      st === "APPROVED"
        ? "ok"
        : st === "UPLOADED"
          ? "info"
          : st === "REJECTED"
            ? "critical"
            : item.solicited
              ? "pending"
              : "warning";
    return {
      id: item.id,
      name: item.name,
      partyName: item.party_id ? partyNameById.get(item.party_id) ?? "Parte" : "Geral",
      status: item.status,
      statusLabel,
      tone,
      required: item.required,
      solicited: Boolean(item.solicited),
      solicitedAtLabel: formatDateTimeLocalBR(item.solicited_at) || undefined,
      uploadedAtLabel: formatDateTimeLocalBR(item.uploaded_at) || undefined,
      uploadedByName: resolveActorName(item.uploaded_by, usersById),
      reviewedAtLabel: formatDateTimeLocalBR(item.reviewed_at) || undefined,
      validatorName: checklistValidatorByItemId.get(item.id),
    };
  });

  const dimensionReadiness: AnalysisReportDimensionMetric[] = ANALYSIS_CRITERIA.map((criterion) => {
    const requiredMatches = parties
      .map((p) => p.criteria.find((c) => c.criterion === criterion))
      .filter((c): c is AnalysisReportCriterion => Boolean(c && c.requirement === "required"));
    const filledCount = requiredMatches.filter((c) => c.hasValue || c.isWaived).length;
    const evidencedCount = requiredMatches.filter((c) => c.evidenceCount > 0).length;
    const waivedCount = requiredMatches.filter((c) => c.isWaived).length;
    const approvedReviewCount = requiredMatches.filter((c) => c.reviewStatus === "approved").length;
    const rejectedCount = parties.filter(
      (p) => p.criteria.find((c) => c.criterion === criterion)?.reviewStatus === "rejected",
    ).length;
    const completedCount = requiredMatches.filter((c) => c.isResolved).length;
    const denom = requiredMatches.length;
    return {
      criterion,
      label: ANALYSIS_CRITERION_LABELS[criterion],
      filledCount,
      evidencedCount,
      completedCount,
      waivedCount,
      approvedReviewCount,
      rejectedCount,
      totalParties: denom,
      completionPct: denom > 0 ? Math.round((completedCount / denom) * 100) : 100,
    };
  });

  const serverStatus = (aggregateDueDiligence?.status ?? dealDetails.due_diligence?.status ?? "PENDING").toUpperCase();
  const hasAnyRejectedPartyOrCriterion =
    serverStatus === "REJECTED" ||
    globalRejectedReview > 0 ||
    parties.some((p) => p.overallStatus === "REJECTED");

  const verdictCode = hasAnyRejectedPartyOrCriterion
    ? "REJECTED"
    : pendencies.length > 0
      ? serverStatus === "APPROVED"
        ? "APPROVED_WITH_PENDING"
        : "PENDING"
      : parties.length > 0
        ? "APPROVED"
        : serverStatus;

  const verdictCopy: Record<string, { label: string; summary: string }> = {
    APPROVED: {
      label: "Aprovado",
      summary: "Todas as partes estão com os critérios atendidos (comprovados ou dispensados pela revisão).",
    },
    APPROVED_WITH_PENDING: {
      label: "Aprovado com pendências",
      summary: `Status geral aprovado no cadastro, mas restam ${pendencies.length} pendência(s) individual(is) entre os critérios das partes.`,
    },
    REJECTED: {
      label: "Reprovado",
      summary: "Há reprovação registrada na análise de crédito, certidões, parecer ou renda.",
    },
    PENDING: {
      label: "Em andamento",
      summary: `Restam ${pendencies.length} pendência(s) entre valores e comprovantes para concluir a análise.`,
    },
  };

  const averageScore =
    scoreValues.length > 0
      ? Math.round(scoreValues.reduce((acc, val) => acc + val, 0) / scoreValues.length)
      : null;

  const dealCode = dealDetails.display_id || dealDetails.id.slice(0, 8).toUpperCase();
  const safeSlug = dealCode.toLowerCase().replace(/[^a-z0-9-_]+/g, "-").replace(/^-+|-+$/g, "");
  const primaryParty = parties.find((p) => p.isPrimary) ?? parties[0];

  const dealTypeLabel =
    dealDetails.type === "SALE"
      ? "Compra e Venda"
      : dealDetails.type === "RENT"
        ? "Locação"
        : formatContractTypeLabel(dealDetails.type);

  trackLatestUpdate(dealDetails.due_diligence?.updated_at || dealDetails.updated_at);

  return {
    dealId: dealDetails.id,
    dealCode,
    fileSlug: `relatorio-analise-${safeSlug || "negocio"}`,
    generatedAtLabel: formatDateTimeLocalBR(now),
    dealType: dealDetails.type,
    dealTypeLabel,
    dealStatusLabel: getStageMeta(dealDetails.status).label,
    dealValueFormatted: formatCurrencyBRL0(dealDetails.value),
    propertyLabel: dealMeta?.property?.trim() || "Imóvel vinculado ao negócio",
    clientLabel: dealMeta?.client?.trim() || primaryParty?.name || "Partes do negócio",
    verdict: {
      code: verdictCode,
      label: verdictCopy[verdictCode]?.label ?? formatDueDiligenceStatusLabel(verdictCode),
      tone: overallToTone(verdictCode),
      summary: verdictCopy[verdictCode]?.summary ?? "",
    },
    governance: {
      generatedAtIso: now.toISOString(),
      generatedByName: generatedBy?.trim() || "Operador da imobiliária",
      serverStatus,
      serverStatusLabel: formatDueDiligenceStatusLabel(serverStatus),
      lastUpdatedLabel: latestUpdateLabel || formatDateTimeLocalBR(dealDetails.updated_at),
      lastUpdatedByName: latestUpdateActor,
      resolvedCount: completedCriteria,
      waivedCount: globalWaived,
      approvedReviewCount: globalApprovedReview,
      inReviewCount: globalInReview,
      rejectedCount: globalRejectedReview,
      pendingReviewCount: globalPendingReview,
    },
    kpis: {
      partiesCount: parties.length,
      totalCriteria,
      optionalCriteria,
      filledCriteria,
      completedCriteria,
      completionPct,
      filledPct,
      evidencesCount,
      generalDocsCount: generalDocuments.length,
      checklistTotal,
      checklistApproved,
      checklistPct,
      averageScore,
      totalMonthlyIncomeFormatted:
        declaredIncomeParties > 0 ? formatCurrencyBRL(totalMonthlyIncome) : "Não informada",
      declaredIncomeParties,
    },
    scoreTiers,
    cndTiers,
    legalTiers,
    checklistBreakdown: {
      total: checklistTotal,
      approved: checklistApproved,
      uploaded: checklistUploaded,
      solicitedPending: checklistSolicitedPending,
      pending: checklistPending,
      rejected: checklistRejected,
      required: checklistRequired,
      requiredApproved: checklistRequiredApproved,
    },
    dimensionReadiness,
    householdCompositions,
    parties,
    pendencies,
    generalDocuments,
    checklistItems: formattedChecklistItems,
    auditTimeline,
  };
}

/** Gera resumo executivo em texto para cópia rápida e compartilhamento. */
export function buildAnalysisReportSummaryText(report: AnalysisReportData): string {
  const lines = [
    `RELATÓRIO DE ANÁLISE & DUE DILIGENCE — ${report.dealCode}`,
    `Emitido por: ${report.governance.generatedByName} em ${report.generatedAtLabel}`,
    report.governance.lastUpdatedLabel
      ? `Última atualização registrada: ${report.governance.lastUpdatedLabel}${report.governance.lastUpdatedByName ? ` por ${report.governance.lastUpdatedByName}` : ""}`
      : "",
    `Negócio: ${report.dealTypeLabel} · ${report.dealValueFormatted} · Etapa: ${report.dealStatusLabel}`,
    `Imóvel: ${report.propertyLabel}`,
    `Situação real consolidada: ${report.verdict.label} (${report.kpis.completionPct}% resolvido — ${report.kpis.completedCriteria}/${report.kpis.totalCriteria} critérios${report.governance.waivedCount > 0 ? `, sendo ${report.governance.waivedCount} dispensado(s)` : ""})`,
    `Decisões de revisão: ${report.governance.approvedReviewCount} aprovado(s) · ${report.governance.waivedCount} dispensado(s) · ${report.governance.rejectedCount} reprovado(s) · ${report.governance.pendingReviewCount + report.governance.inReviewCount} em aberto`,
    `Checklist documental: ${report.checklistBreakdown.approved}/${report.checklistBreakdown.total} aprovados`,
    `Score médio: ${report.kpis.averageScore !== null ? `${report.kpis.averageScore} pts` : "—"} · Renda total declarada: ${report.kpis.totalMonthlyIncomeFormatted}`,
    "",
    "PARTES ANALISADAS:",
  ].filter(Boolean);

  for (const party of report.parties) {
    const updatedInfo = party.lastUpdatedAtLabel
      ? ` · Atualizado em ${party.lastUpdatedAtLabel}${party.lastUpdatedByName ? ` por ${party.lastUpdatedByName}` : ""}`
      : "";
    lines.push(
      `- ${party.name} (${party.roleLabel}) · CPF/CNPJ ${party.documentFormatted} · Status: ${party.overallStatusLabel} (${party.completedCount}/${party.requiredCount} obrigatórios atendidos${party.optionalCount > 0 ? ` · ${party.optionalCount} opcional(is)` : ""}${updatedInfo})`,
    );
    for (const c of party.criteria) {
      const auditMeta = c.reviewedAtLabel
        ? `revisado em ${c.reviewedAtLabel}${c.reviewedByName ? ` por ${c.reviewedByName}` : ""}`
        : undefined;
      const extras = [c.insight, `${c.evidenceCount} anexo(s)`, c.reviewStatusLabel, auditMeta]
        .filter(Boolean)
        .join(" · ");
      lines.push(`  • ${c.label}: ${c.displayValue} (${extras})`);
    }
  }

  if (report.pendencies.length > 0) {
    lines.push("", `PENDÊNCIAS (${report.pendencies.length}):`);
    for (const p of report.pendencies) {
      lines.push(`- ${p.partyName} (${p.roleLabel}) · ${p.criterionLabel}: ${p.reasonLabel}`);
    }
  }

  if (report.auditTimeline.length > 0) {
    lines.push("", `TRILHA DE AUDITORIA (${report.auditTimeline.length} registro(s)):`);
    for (const ev of report.auditTimeline.slice(0, 12)) {
      lines.push(`- ${ev.timestampLabel} · ${ev.actorName}: ${ev.actionLabel} (${ev.targetLabel})${ev.details ? ` — ${ev.details}` : ""}`);
    }
  }

  return lines.join("\n");
}
