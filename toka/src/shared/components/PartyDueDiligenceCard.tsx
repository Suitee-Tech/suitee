import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentType,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type SVGProps,
} from "react";
import { NativeSelect } from "../ui/native-select";
import {
  BadgeCheck,
  Banknote,
  Check,
  ChevronDown,
  FileCheck2,
  FileText,
  Gauge,
  Link2,
  Loader2,
  Paperclip,
  Pencil,
  Save,
  Scale,
  Shield,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type {
  DealType,
  DueDiligenceCriterionReview,
  DueDiligenceCriterionStatus,
  PartyDTO,
  UpdateDueDiligenceDTO,
} from "../services/deal.service";
import type { DocumentChecklistItem } from "../data";
import type { AnalysisCriterion, DocumentDTO } from "../services/document.service";
import {
  documentMatchesCriterion,
  extractCriterionSuggestionFromDocument,
  findDocumentForChecklistItem,
  inferCriterionStatusFromValue,
  isChecklistLinkedDocument,
  suggestCriteriaForChecklistItem,
  type CriterionOcrSuggestion,
} from "../documents/analysisIntegration";
import {
  ANALYSIS_CRITERION_LABELS,
  criteriaForParty,
  isCompanyPartyLike,
} from "../documents/types";
import type { AnalysisRequirement } from "../documents/analysisPolicy";
import { useRequestScopeGuard } from "../hooks/useRequestScopeGuard";
import { notifyApiError } from "../services/errorToast";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { MoneyInput } from "../ui/money-input";
import { Skeleton } from "../ui/skeleton";
import { Textarea } from "../ui/textarea";
import { cn } from "../ui/utils";
import { formatISODateBR } from "../utils/format";

function presetChipClass(selected: boolean): string {
  return cn(
    "rounded-full border px-2.5 py-1 text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
    selected
      ? "border-primary bg-primary text-primary-foreground shadow-token-xs"
      : "border-border bg-card text-foreground/85 hover:border-primary/40 hover:bg-muted hover:text-foreground",
  );
}

type IconComponent = ComponentType<SVGProps<SVGSVGElement>>;
type EditScope = AnalysisCriterion | "all" | null;

const STATUS_META = {
  APPROVED: {
    label: "Aprovado",
    icon: BadgeCheck,
    className: "bg-status-ok-soft text-status-ok border-status-ok/20",
  },
  REJECTED: {
    label: "Reprovado",
    icon: XCircle,
    className: "bg-status-critical-soft text-status-critical border-status-critical/20",
  },
  PENDING: {
    label: "Pendente",
    icon: Shield,
    className: "bg-status-pending-soft text-status-pending border-status-pending/20",
  },
} as const;

const CRITERION_REVIEW_META: Record<
  DueDiligenceCriterionStatus,
  { label: string; className: string }
> = {
  pending: {
    label: "Pendente",
    className: "bg-status-pending-soft text-status-pending border-status-pending/20",
  },
  in_review: {
    label: "Em análise",
    className: "bg-status-info-soft text-status-info border-status-info/20",
  },
  approved: {
    label: "Aprovado",
    className: "bg-status-ok-soft text-status-ok border-status-ok/20",
  },
  rejected: {
    label: "Reprovado",
    className: "bg-status-critical-soft text-status-critical border-status-critical/20",
  },
  waived: {
    label: "Dispensado",
    className: "bg-muted text-foreground/85 border-border",
  },
};
export { ANALYSIS_CRITERIA, ANALYSIS_CRITERION_LABELS } from "../documents/types";

const CRITERION_META: Record<
  AnalysisCriterion,
  { label: string; description: string; emptyLabel: string; icon: IconComponent }
> = {
  score: {
    label: ANALYSIS_CRITERION_LABELS.score,
    description: "Consulta de crédito e risco financeiro",
    emptyLabel: "Score ainda não informado",
    icon: Gauge,
  },
  cnd: {
    label: ANALYSIS_CRITERION_LABELS.cnd,
    description: "Certidões e situação de regularidade",
    emptyLabel: "Situação da CND não informada",
    icon: FileCheck2,
  },
  legal_opinion: {
    label: ANALYSIS_CRITERION_LABELS.legal_opinion,
    description: "Conclusão e respaldo jurídico",
    emptyLabel: "Parecer ainda não informado",
    icon: Scale,
  },
  income: {
    label: ANALYSIS_CRITERION_LABELS.income,
    description: "Comprovantes de renda e capacidade financeira",
    emptyLabel: "Renda ainda não informada",
    icon: Banknote,
  },
};

export type AnalysisEvidenceByCriterion = Partial<Record<AnalysisCriterion, DocumentDTO[]>>;

const MIN_MONTHLY_INCOME = 1;
const MAX_MONTHLY_INCOME = 1_000_000;

function parseBRLInput(digits: string): number | undefined {
  if (!digits) return undefined;
  const value = Number(digits);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 || value >= 10 ? 0 : 1)} ${units[index]}`;
}

function formatUploadDate(value?: string): string {
  if (!value) return "";
  return formatISODateBR(value);
}

const CND_PRESETS = [
  "Negativa (Sem pendências)",
  "Positiva com efeito de negativa",
  "Positiva (Com pendências)",
  "Em emissão",
] as const;

const LEGAL_OPINION_PRESETS = [
  "Aprovado sem ressalvas",
  "Aprovado com ressalvas",
  "Documentação complementar solicitada",
  "Reprovado",
] as const;

function scoreAssessment(raw: string | number | undefined): { label: string; className: string } | null {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const score = Number(raw);
  if (!Number.isFinite(score) || score <= 0) return null;
  if (score >= 700) {
    return { label: "Favorável", className: "border-status-ok/25 bg-status-ok-soft text-status-ok" };
  }
  if (score >= 400) {
    return { label: "Moderado", className: "border-status-warning/25 bg-status-warning-soft text-status-warning" };
  }
  return { label: "Risco elevado", className: "border-status-critical/25 bg-status-critical-soft text-status-critical" };
}

function incomeCommitment(
  income: string | number | undefined,
  dealType?: DealType,
  dealValue?: number,
): { label: string; className: string } | null {
  const num = Number(income);
  if (!Number.isFinite(num) || num <= 0 || !dealValue || dealValue <= 0) return null;
  if (dealType === "RENT") {
    const ratio = Math.round((dealValue / num) * 100);
    if (ratio <= 30) {
      return {
        label: `Comprometimento de ${ratio}% do aluguel (ideal ≤ 30%)`,
        className: "border-status-ok/25 bg-status-ok-soft text-status-ok",
      };
    }
    return {
      label: `Comprometimento de ${ratio}% do aluguel (atenção > 30%)`,
      className: "border-status-warning/25 bg-status-warning-soft text-status-warning",
    };
  }
  return null;
}

type ChecklistCandidate = {
  item: DocumentChecklistItem;
  linkedDoc?: DocumentDTO;
  suggestedCriteria: AnalysisCriterion[];
  ocrSuggestion: CriterionOcrSuggestion | null;
};

type PartyDueDiligenceCardProps = {
  dealId: string;
  party: PartyDTO;
  dealType?: DealType;
  dealValue?: number;
  checklistDocuments?: DocumentChecklistItem[];
  dealDocuments?: DocumentDTO[];
  onOpenChecklistDocument?: (item: DocumentChecklistItem) => void;
  onLinkChecklistDocument?: (
    criterion: AnalysisCriterion,
    item: DocumentChecklistItem,
    linkedDoc?: DocumentDTO,
    ocrSuggestion?: CriterionOcrSuggestion | null,
  ) => Promise<void>;
  onApplyOcrSuggestion?: (suggestion: CriterionOcrSuggestion) => Promise<void>;
  linkingCriterionKey?: string | null;
  focusRequest?: { partyId: string; criterion: AnalysisCriterion; nonce: number } | null;
  onUpdatePartyDueDiligence: (dealId: string, partyId: string, data: UpdateDueDiligenceDTO) => Promise<unknown>;
  evidenceByCriterion?: AnalysisEvidenceByCriterion;
  evidenceLoading?: boolean;
  evidenceUnavailable?: boolean;
  uploadingCriterion?: AnalysisCriterion | null;
  deletingDocumentId?: string | null;
  onUploadEvidence?: (criterion: AnalysisCriterion, file: File) => Promise<void>;
  onOpenEvidence?: (document: DocumentDTO) => void;
  onRemoveEvidence?: (document: DocumentDTO, criterion?: AnalysisCriterion) => void;
  onUpdateCriterion?: (
    criterion: AnalysisCriterion,
    status: DueDiligenceCriterionStatus,
  ) => Promise<void>;
  criterionRequirements?: Partial<Record<AnalysisCriterion, AnalysisRequirement>>;
  inheritedFromLabel?: string;
  inheritedContextHint?: string;
  householdHint?: string;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export function PartyDueDiligenceCard({
  dealId,
  party,
  dealType,
  dealValue,
  checklistDocuments = [],
  dealDocuments = [],
  onOpenChecklistDocument,
  onLinkChecklistDocument,
  onApplyOcrSuggestion,
  linkingCriterionKey = null,
  focusRequest,
  onUpdatePartyDueDiligence,
  evidenceByCriterion = {},
  evidenceLoading = false,
  evidenceUnavailable = false,
  uploadingCriterion = null,
  deletingDocumentId = null,
  onUploadEvidence,
  onOpenEvidence,
  onRemoveEvidence,
  onUpdateCriterion,
  criterionRequirements,
  inheritedFromLabel,
  inheritedContextHint,
  householdHint,
  defaultOpen = true,
  open: controlledOpen,
  onOpenChange,
}: PartyDueDiligenceCardProps) {
  const [loading, setLoading] = useState(false);
  const [editScope, setEditScope] = useState<EditScope>(null);
  const [showChecklistDocs, setShowChecklistDocs] = useState(false);
  const [showOptionalCriteria, setShowOptionalCriteria] = useState(false);
  const [checklistTargets, setChecklistTargets] = useState<Record<string, AnalysisCriterion>>({});
  const [highlightedCriterion, setHighlightedCriterion] = useState<AnalysisCriterion | null>(null);
  const [reviewingCriterion, setReviewingCriterion] = useState<AnalysisCriterion | null>(null);
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen ?? internalOpen;
  const editing = editScope !== null;
  const editingAll = editScope === "all";

  const saveRequestPending = useRef(false);
  const highlightTimerRef = useRef<number | null>(null);
  const beginScopedRequest = useRequestScopeGuard(`${dealId}:${party.id}`);
  const generalStatusId = useId();
  const scoreInputRef = useRef<HTMLInputElement>(null);
  const cndInputRef = useRef<HTMLInputElement>(null);
  const opinionInputRef = useRef<HTMLTextAreaElement>(null);
  const incomeInputRef = useRef<HTMLInputElement>(null);

  const dd = party.due_diligence;
  const criterionReviews = dd?.criteria ?? {};
  const normalizedStatus = (dd?.status ?? "PENDING").toUpperCase() as keyof typeof STATUS_META;
  const statusMeta = STATUS_META[normalizedStatus] ?? STATUS_META.PENDING;
  const StatusIcon = statusMeta.icon;

  const serverScore = dd?.score_serasa != null ? String(dd.score_serasa) : "";
  const serverCnd = dd?.cnd_status ?? "";
  const serverOpinion = dd?.legal_opinion ?? "";
  const serverIncome = dd?.monthly_income != null ? String(dd.monthly_income) : "";
  const serverStatus = (dd?.status ?? "PENDING").toUpperCase();

  const [scoreSerasa, setScoreSerasa] = useState<string>(serverScore);
  const [cndStatus, setCndStatus] = useState<string>(serverCnd);
  const [legalOpinion, setLegalOpinion] = useState<string>(serverOpinion);
  const [monthlyIncome, setMonthlyIncome] = useState<string>(serverIncome);
  const [status, setStatus] = useState<string>(serverStatus);

  const resetDraftFromServer = useCallback(() => {
    setScoreSerasa(serverScore);
    setCndStatus(serverCnd);
    setLegalOpinion(serverOpinion);
    setMonthlyIncome(serverIncome);
    setStatus(serverStatus);
  }, [serverCnd, serverIncome, serverOpinion, serverScore, serverStatus]);

  const setOpen = (value: boolean) => {
    if (!value) {
      resetDraftFromServer();
      setEditScope(null);
    }
    onOpenChange?.(value);
    if (controlledOpen === undefined) setInternalOpen(value);
  };

  const highlightCriterionTemporarily = (criterion: AnalysisCriterion) => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    setHighlightedCriterion(criterion);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedCriterion(null);
      highlightTimerRef.current = null;
    }, 2200);
  };

  const focusCriterionInput = (criterion: AnalysisCriterion) => {
    window.setTimeout(() => {
      const target =
        criterion === "score"
          ? scoreInputRef.current
          : criterion === "cnd"
            ? cndInputRef.current
            : criterion === "legal_opinion"
              ? opinionInputRef.current
              : incomeInputRef.current;
      target?.focus();
    }, 30);
  };

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!focusRequest || focusRequest.partyId !== party.id) return;
    if (!isCriterionRequired(focusRequest.criterion)) {
      setShowOptionalCriteria(true);
    }
    highlightCriterionTemporarily(focusRequest.criterion);
    setEditScope((current) => (current === "all" ? "all" : focusRequest.criterion));
    focusCriterionInput(focusRequest.criterion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest, party.id]);

  useEffect(() => {
    saveRequestPending.current = false;
    setLoading(false);
    setEditScope(null);
  }, [dealId, party.id]);

  useEffect(() => {
    if (editing || loading) return;
    setScoreSerasa(serverScore);
    setCndStatus(serverCnd);
    setLegalOpinion(serverOpinion);
    setMonthlyIncome(serverIncome);
    setStatus(serverStatus);
  }, [serverScore, serverCnd, serverOpinion, serverIncome, serverStatus, editing, loading]);

  const run = async (
    data: UpdateDueDiligenceDTO,
    successMessage = "Análise da parte salva.",
    syncedCriteria: ReadonlyArray<[AnalysisCriterion, DueDiligenceCriterionStatus]> = [],
  ) => {
    if (saveRequestPending.current) return;
    const isCurrent = beginScopedRequest();
    saveRequestPending.current = true;
    setLoading(true);
    try {
      await onUpdatePartyDueDiligence(dealId, party.id, data);
      if (onUpdateCriterion) {
        for (const [criterion, nextStatus] of syncedCriteria) {
          await onUpdateCriterion(criterion, nextStatus);
        }
      }
      if (!isCurrent()) return;
      setEditScope(null);
      toast.success(successMessage);
    } catch (error) {
      if (!isCurrent()) return;
      notifyApiError(error, { context: "Atualizar análise da parte" });
    } finally {
      if (isCurrent()) {
        saveRequestPending.current = false;
        setLoading(false);
      }
    }
  };

  const reviewCriterion = async (
    criterion: AnalysisCriterion,
    nextStatus: DueDiligenceCriterionStatus,
  ) => {
    if (!onUpdateCriterion) return;
    setReviewingCriterion(criterion);
    try {
      await onUpdateCriterion(criterion, nextStatus);
    } finally {
      setReviewingCriterion(null);
    }
  };

  const values: Record<AnalysisCriterion, string | number | undefined> = {
    score: dd?.score_serasa,
    cnd: dd?.cnd_status,
    legal_opinion: dd?.legal_opinion,
    income: dd?.monthly_income,
  };

  const scoreNumeric = scoreSerasa.trim() ? Number(scoreSerasa.trim()) : undefined;
  const scoreError =
    scoreSerasa.trim() !== "" &&
    (scoreNumeric === undefined || !Number.isFinite(scoreNumeric) || scoreNumeric < 0 || scoreNumeric > 1000)
      ? "Informe um score entre 0 e 1000."
      : "";

  const incomeValue = parseBRLInput(monthlyIncome);
  const incomeError =
    monthlyIncome.trim() !== "" &&
    (incomeValue === undefined ||
      incomeValue < MIN_MONTHLY_INCOME ||
      incomeValue > MAX_MONTHLY_INCOME)
      ? "Informe um valor entre R$ 1 e R$ 1.000.000."
      : "";

  const dirtyByCriterion: Record<AnalysisCriterion, boolean> = {
    score: scoreSerasa.trim() !== serverScore.trim(),
    cnd: cndStatus.trim() !== serverCnd.trim(),
    legal_opinion: legalOpinion.trim() !== serverOpinion.trim(),
    income: monthlyIncome.trim() !== serverIncome.trim(),
  };
  const isAnyFieldDirty =
    dirtyByCriterion.score ||
    dirtyByCriterion.cnd ||
    dirtyByCriterion.legal_opinion ||
    dirtyByCriterion.income ||
    status !== serverStatus;

  const isCompanyParty = isCompanyPartyLike(party);
  const partyCriteria = criteriaForParty(party);
  const isCriterionRequired = (criterion: AnalysisCriterion): boolean =>
    (criterionRequirements?.[criterion] ?? "required") === "required";
  const requiredCriteria = partyCriteria.filter(isCriterionRequired);
  const optionalCriteria = partyCriteria.filter((criterion) => !isCriterionRequired(criterion));

  const hasValueForCriterion = (criterion: AnalysisCriterion): boolean => {
    const value = values[criterion];
    return value !== undefined && value !== null && String(value).trim() !== "";
  };

  const optionalHasActivity = optionalCriteria.some(
    (criterion) =>
      hasValueForCriterion(criterion) ||
      (evidenceByCriterion[criterion]?.length ?? 0) > 0 ||
      criterionReviews[criterion]?.status === "rejected",
  );
  const optionalExpanded = showOptionalCriteria || optionalHasActivity;

  const isCriterionCompleted = (criterion: AnalysisCriterion): boolean => {
    const hasValue = hasValueForCriterion(criterion);
    const rev = criterionReviews[criterion]?.status ?? "pending";
    if (rev === "rejected") return false;
    if (rev === "waived") return true;
    return hasValue && (evidenceByCriterion[criterion]?.length ?? 0) > 0;
  };

  const requiredFilledCount = requiredCriteria.filter(
    (criterion) => hasValueForCriterion(criterion) || criterionReviews[criterion]?.status === "waived",
  ).length;
  const requiredWaivedCount = requiredCriteria.filter(
    (criterion) => criterionReviews[criterion]?.status === "waived",
  ).length;
  const requiredCompletedCount = requiredCriteria.filter(isCriterionCompleted).length;
  const hasAnyRejected = partyCriteria.some(
    (criterion) => criterionReviews[criterion]?.status === "rejected",
  );
  const summaryCriteria = requiredCriteria.length > 0 ? requiredCriteria : partyCriteria;
  const completedCount = requiredCompletedCount;

  const handleCancelEdit = () => {
    if (loading) return;
    resetDraftFromServer();
    setEditScope(null);
  };

  useEffect(() => {
    if (!editScope) return;
    const onWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (!loading) {
        resetDraftFromServer();
        setEditScope(null);
      }
    };
    window.addEventListener("keydown", onWindowKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onWindowKeyDown, { capture: true });
  }, [editScope, loading, resetDraftFromServer]);

  const handleStartFullEdit = () => {
    if (loading) return;
    if (editScope === null) {
      resetDraftFromServer();
    }
    setEditScope("all");
  };

  const handleQuickEditCriterion = (criterion: AnalysisCriterion) => {
    if (loading) return;
    if (editScope && editScope !== "all" && editScope !== criterion && dirtyByCriterion[editScope]) {
      setEditScope("all");
    } else if (editScope !== "all") {
      resetDraftFromServer();
      setEditScope(criterion);
    }
    highlightCriterionTemporarily(criterion);
    focusCriterionInput(criterion);
  };

  const resolveSyncedCriteria = (
    targets: readonly AnalysisCriterion[],
    forceFromPending: boolean,
  ): Array<[AnalysisCriterion, DueDiligenceCriterionStatus]> => {
    if (!onUpdateCriterion) return [];
    const out: Array<[AnalysisCriterion, DueDiligenceCriterionStatus]> = [];
    for (const target of targets) {
      if (target !== "cnd" && target !== "legal_opinion") continue;
      const nextRaw = target === "cnd" ? cndStatus.trim() : legalOpinion.trim();
      const inferred = inferCriterionStatusFromValue(target, nextRaw);
      const currentStatus = criterionReviews[target]?.status ?? "pending";
      if (!inferred || inferred === currentStatus) continue;
      if (dirtyByCriterion[target] || (forceFromPending && currentStatus === "pending")) {
        out.push([target, inferred]);
      }
    }
    return out;
  };

  const handleSaveAll = () => {
    if (!isCompanyParty && (scoreError || incomeError)) return;
    const syncedCriteria = resolveSyncedCriteria(partyCriteria, false);
    void run(
      {
        score_serasa: !isCompanyParty && Number.isFinite(scoreNumeric) ? scoreNumeric : undefined,
        cnd_status: cndStatus.trim() || undefined,
        legal_opinion: legalOpinion.trim() || undefined,
        monthly_income: isCompanyParty ? undefined : incomeValue,
        status,
      },
      "Análise da parte salva.",
      syncedCriteria,
    );
  };

  const saveCriterionAdjustment = (criterion: AnalysisCriterion) => {
    if (criterion === "score" && scoreError) return;
    if (criterion === "income" && incomeError) return;

    const payload: UpdateDueDiligenceDTO = {
      score_serasa:
        criterion === "score"
          ? Number.isFinite(scoreNumeric)
            ? scoreNumeric
            : undefined
          : dd?.score_serasa,
      cnd_status: criterion === "cnd" ? cndStatus.trim() || undefined : dd?.cnd_status,
      legal_opinion: criterion === "legal_opinion" ? legalOpinion.trim() || undefined : dd?.legal_opinion,
      monthly_income: criterion === "income" ? incomeValue : dd?.monthly_income,
      status: serverStatus,
    };
    const syncedCriteria = resolveSyncedCriteria([criterion], true);
    void run(payload, `${CRITERION_META[criterion].label} salvo.`, syncedCriteria);
  };

  const isCriterionEditing = (criterion: AnalysisCriterion) =>
    editScope === "all" || editScope === criterion;

  const scoreBadge = scoreAssessment(isCriterionEditing("score") ? scoreSerasa : values.score);
  const incomeRatio = incomeCommitment(
    isCriterionEditing("income") ? incomeValue : values.income,
    dealType,
    dealValue,
  );

  const handleInlineKeyDown = (
    criterion: AnalysisCriterion,
    event: KeyboardEvent<HTMLElement>,
    allowEnterSave: boolean,
  ) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      handleCancelEdit();
      return;
    }
    if (allowEnterSave && event.key === "Enter" && editScope === criterion && !loading) {
      event.preventDefault();
      saveCriterionAdjustment(criterion);
    }
  };

  const renderInlineFooter = (criterion: AnalysisCriterion, hasError: boolean) => {
    if (editScope !== criterion) return null;
    const isDirty = dirtyByCriterion[criterion];
    return (
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5">
        <span className="text-caption text-muted-foreground">
          {isDirty ? "Alteração não salva" : "Enter salva · Esc cancela"}
        </span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={handleCancelEdit}
            className="h-8 px-3 text-xs font-semibold"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            size="sm"
            variant="default"
            loading={loading}
            loadingText="Salvando…"
            disabled={loading || hasError}
            onClick={() => saveCriterionAdjustment(criterion)}
            aria-label={`Salvar ${CRITERION_META[criterion].label}`}
            className="h-8 gap-1.5 px-3 text-xs font-semibold"
          >
            <Save className="h-3.5 w-3.5" />
            Salvar
          </Button>
        </div>
      </div>
    );
  };

  const renderInferredReviewHint = (
    criterion: "cnd" | "legal_opinion",
    draftValue: string,
  ) => {
    if (!onUpdateCriterion) return null;
    const inferred = inferCriterionStatusFromValue(criterion, draftValue);
    if (!inferred) return null;
    const toneClass =
      inferred === "approved"
        ? "border-status-ok/25 bg-status-ok-soft text-status-ok"
        : inferred === "rejected"
          ? "border-status-critical/25 bg-status-critical-soft text-status-critical"
          : "border-status-info/25 bg-status-info-soft text-status-info";
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-caption font-semibold",
          toneClass,
        )}
      >
        Revisão ao salvar: {CRITERION_REVIEW_META[inferred].label}
      </span>
    );
  };

  const criterionEditors: Record<AnalysisCriterion, ReactNode> = {
    score: (
      <div className="space-y-2">
        <Input
          ref={scoreInputRef}
          value={scoreSerasa}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, "").slice(0, 4);
            setScoreSerasa(digits);
          }}
          onKeyDown={(event) => handleInlineKeyDown("score", event, true)}
          placeholder="Ex: 750 (0 a 1000)"
          inputMode="numeric"
          aria-label="Score Serasa"
          aria-invalid={Boolean(scoreError)}
          disabled={loading}
        />
        {scoreError && <p className="text-caption font-medium text-status-critical">{scoreError}</p>}
        {!scoreError && scoreBadge && (
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-caption font-bold",
              scoreBadge.className,
            )}
          >
            Faixa: {scoreBadge.label}
          </span>
        )}
        {renderInlineFooter("score", Boolean(scoreError))}
      </div>
    ),
    cnd: (
      <div className="space-y-2">
        <Input
          ref={cndInputRef}
          value={cndStatus}
          onChange={(event) => setCndStatus(event.target.value)}
          onKeyDown={(event) => handleInlineKeyDown("cnd", event, true)}
          placeholder="Ex: Negativa"
          aria-label="Situação da CND"
          disabled={loading}
        />
        <div className="flex flex-wrap gap-1.5">
          {CND_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={loading}
              onClick={() => setCndStatus(preset)}
              className={presetChipClass(cndStatus.trim().toLowerCase() === preset.toLowerCase())}
            >
              {preset}
            </button>
          ))}
        </div>
        {renderInferredReviewHint("cnd", cndStatus)}
        {renderInlineFooter("cnd", false)}
      </div>
    ),
    legal_opinion: (
      <div className="space-y-2">
        <Textarea
          ref={opinionInputRef}
          value={legalOpinion}
          onChange={(event) => setLegalOpinion(event.target.value)}
          onKeyDown={(event) => handleInlineKeyDown("legal_opinion", event, false)}
          rows={3}
          placeholder="Descreva o parecer..."
          aria-label="Parecer jurídico"
          disabled={loading}
        />
        <div className="flex flex-wrap gap-1.5">
          {LEGAL_OPINION_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={loading}
              onClick={() => setLegalOpinion(preset)}
              className={presetChipClass(
                legalOpinion.trim().toLowerCase() === preset.toLowerCase(),
              )}
            >
              {preset}
            </button>
          ))}
        </div>
        {renderInferredReviewHint("legal_opinion", legalOpinion)}
        {renderInlineFooter("legal_opinion", false)}
      </div>
    ),
    income: (
      <div className="space-y-1.5">
        <MoneyInput
          ref={incomeInputRef}
          fractionDigits={0}
          withSymbol
          value={monthlyIncome ? Number(monthlyIncome) : undefined}
          onChange={(val) =>
            setMonthlyIncome(val != null && val > 0 ? String(Math.round(val)).slice(0, 9) : "")
          }
          onKeyDown={(event) => handleInlineKeyDown("income", event, true)}
          placeholder="R$ 0"
          aria-label="Renda mensal (R$)"
          aria-invalid={Boolean(incomeError)}
          aria-describedby={incomeError ? `due-diligence-income-${party.id}-error` : undefined}
          disabled={loading}
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-base shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
        />
        {incomeError && (
          <p
            id={`due-diligence-income-${party.id}-error`}
            className="mt-1 text-caption font-medium text-status-critical"
          >
            {incomeError}
          </p>
        )}
        {!incomeError && incomeRatio && (
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-caption font-bold",
              incomeRatio.className,
            )}
          >
            {incomeRatio.label}
          </span>
        )}
        {renderInlineFooter("income", Boolean(incomeError))}
      </div>
    ),
  };

  return (
    <article className="overflow-clip rounded-2xl border border-border bg-card shadow-sm">
      <header className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h5 className="min-w-0 break-words text-base font-bold leading-tight text-foreground">
              {party.name || party.email || party.id}
            </h5>
            {party.is_primary && (
              <Badge variant="neutral" className="rounded-full text-caption font-semibold text-foreground/85">
                Parte principal
              </Badge>
            )}
            {inheritedFromLabel && (
              <Badge
                variant="info"
                className="rounded-full text-caption font-semibold"
                title={inheritedContextHint}
              >
                {inheritedFromLabel}
              </Badge>
            )}
          </div>
          {party.email && <p className="mt-1 break-words text-caption text-muted-foreground">{party.email}</p>}
          {householdHint && (
            <p className="mt-1 text-caption font-medium text-primary/90">{householdHint}</p>
          )}
          <span
            className={`mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold ${statusMeta.className}`}
          >
            <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {statusMeta.label}
          </span>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge variant="neutral" className="rounded-full text-caption font-semibold text-foreground/85">
              {requiredCriteria.length > 0
                ? `${requiredFilledCount}/${requiredCriteria.length} obrig. · ${requiredCompletedCount}/${requiredCriteria.length} completos`
                : "Todos os critérios opcionais"}
              {requiredWaivedCount > 0 ? ` · ${requiredWaivedCount} disp.` : ""}
            </Badge>
            {optionalCriteria.length > 0 && (
              <Badge variant="neutral" className="rounded-full border-dashed text-caption font-medium text-muted-foreground">
                +{optionalCriteria.length} opc.
              </Badge>
            )}
            {summaryCriteria.map((criterion) => {
              const value = values[criterion];
              const hasValue =
                value !== undefined && value !== null && String(value).trim() !== "";
              const documents = evidenceByCriterion[criterion]?.length ?? 0;
              const revStatus = criterionReviews[criterion]?.status;
              const badgeText =
                revStatus === "waived"
                  ? "disp."
                  : revStatus === "rejected"
                    ? "✕"
                    : hasValue
                      ? documents > 0
                        ? "✓"
                        : evidenceLoading
                          ? "…"
                          : "!"
                      : "—";
              const badgeClass =
                revStatus === "rejected"
                  ? "text-status-critical"
                  : revStatus === "waived"
                    ? "text-primary"
                    : hasValue
                      ? documents > 0
                        ? "text-status-ok"
                        : evidenceLoading
                          ? "text-muted-foreground"
                          : "text-status-warning"
                      : "text-foreground/65";
              const chipTitle =
                revStatus === "waived"
                  ? "Dispensado pela revisão"
                  : revStatus === "rejected"
                    ? "Reprovado na revisão"
                    : hasValue && documents === 0
                      ? "Preenchido sem comprovante"
                      : hasValue
                        ? "Preenchido com comprovante"
                        : "Ainda não preenchido";
              return (
                <span
                  key={criterion}
                  title={chipTitle}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-0.5 text-caption font-semibold text-foreground/85"
                >
                  {ANALYSIS_CRITERION_LABELS[criterion]}
                  <span className={badgeClass} aria-hidden="true">
                    {badgeText}
                  </span>
                  {documents > 0 && (
                    <span className="tabular-nums text-primary">· {documents}</span>
                  )}
                </span>
              );
            })}
          </div>
        </div>

        <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-2 sm:w-auto">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setOpen(!isOpen)}
            disabled={loading}
            className="w-full gap-2 sm:w-auto"
            aria-expanded={isOpen}
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", isOpen && "rotate-180")} />
            {isOpen ? "Recolher análise" : "Abrir análise"}
          </Button>
          {isOpen && !editingAll && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleStartFullEdit}
              disabled={loading}
              className="w-full gap-2 sm:w-auto"
            >
              <Pencil className="h-4 w-4" />
              Editar análise
            </Button>
          )}
        </div>
      </header>

      {isOpen && (
        <>
          {editingAll && (
            <section
              aria-label="Edição completa da análise da parte"
              className="sticky top-0 z-10 flex flex-col gap-3 border-t border-primary/25 bg-primary/5 px-4 py-3 backdrop-blur-sm sm:flex-row sm:items-end sm:justify-between sm:px-5"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-3">
                <div className="space-y-1">
                  <label htmlFor={generalStatusId} className="block text-caption font-semibold text-foreground/80">
                    Status geral da parte
                  </label>
                  <NativeSelect
                    id={generalStatusId}
                    compact
                    value={status}
                    disabled={loading}
                    onChange={(event) => setStatus(event.target.value)}
                  >
                    <option value="PENDING">Pendente</option>
                    <option value="APPROVED">Aprovado</option>
                    <option value="REJECTED">Reprovado</option>
                  </NativeSelect>
                </div>
                <Badge
                  variant={isAnyFieldDirty ? "warning" : "info"}
                  className="rounded-full px-2.5 py-0.5 text-caption font-semibold"
                >
                  {isAnyFieldDirty ? "Alterações não salvas" : "Modo de edição"}
                </Badge>
              </div>

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleCancelEdit}
                  disabled={loading}
                  className="w-full sm:w-auto"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleSaveAll}
                  loading={loading}
                  loadingText="Salvando…"
                  disabled={loading || (!isCompanyParty && Boolean(scoreError || incomeError))}
                  className="w-full gap-1.5 sm:w-auto"
                >
                  <Save className="h-3.5 w-3.5" />
                  Salvar análise
                </Button>
              </div>
            </section>
          )}

          {(() => {
            const renderCriterionCard = (criterion: AnalysisCriterion, isOptional: boolean) => {
              const activeEditor = isCriterionEditing(criterion)
                ? criterionEditors[criterion]
                : undefined;
              const attachedDocs = evidenceByCriterion[criterion] ?? [];
              const checklistCandidates: ChecklistCandidate[] = checklistDocuments
                .map((docItem): ChecklistCandidate | null => {
                  const linkedDoc = findDocumentForChecklistItem(dealDocuments, docItem);
                  const alreadyAttached = attachedDocs.some(
                    (ev) =>
                      ev.id === linkedDoc?.id ||
                      ev.checklist_item_id === docItem.id ||
                      (documentMatchesCriterion(ev, party.id, criterion) &&
                        ev.file_url?.includes(`/checklist/${docItem.id}/download`)),
                  );
                  if (alreadyAttached) return null;
                  return {
                    item: docItem,
                    linkedDoc,
                    suggestedCriteria: suggestCriteriaForChecklistItem(docItem, partyCriteria),
                    ocrSuggestion: extractCriterionSuggestionFromDocument(linkedDoc, criterion),
                  };
                })
                .filter((entry): entry is ChecklistCandidate => entry !== null);

              const attachedOcrSuggestion =
                attachedDocs
                  .map((doc) => extractCriterionSuggestionFromDocument(doc, criterion))
                  .find((s): s is CriterionOcrSuggestion => s !== null) ?? null;

              return (
                <CriterionEvidenceCard
                  key={criterion}
                  criterion={criterion}
                  isOptional={isOptional}
                  value={values[criterion]}
                  insight={
                    criterion === "score"
                      ? scoreAssessment(values.score)
                      : criterion === "income"
                        ? incomeCommitment(values.income, dealType, dealValue)
                        : null
                  }
                  highlighted={highlightedCriterion === criterion || editScope === criterion}
                  documents={attachedDocs}
                  checklistCandidates={checklistCandidates}
                  attachedOcrSuggestion={attachedOcrSuggestion}
                  linkingCriterionKey={linkingCriterionKey}
                  loading={evidenceLoading}
                  unavailable={evidenceUnavailable}
                  uploading={uploadingCriterion === criterion}
                  deletingDocumentId={deletingDocumentId}
                  review={criterionReviews[criterion]}
                  onReview={onUpdateCriterion ? reviewCriterion : undefined}
                  reviewing={reviewingCriterion === criterion}
                  editor={activeEditor}
                  onQuickEdit={
                    !activeEditor ? () => handleQuickEditCriterion(criterion) : undefined
                  }
                  onUpload={onUploadEvidence}
                  onOpen={onOpenEvidence}
                  onRemove={
                    onRemoveEvidence ? (document) => onRemoveEvidence(document, criterion) : undefined
                  }
                  onLinkChecklistDocument={onLinkChecklistDocument}
                  onOpenChecklistDocument={onOpenChecklistDocument}
                  onApplyOcrSuggestion={onApplyOcrSuggestion}
                />
              );
            };

            return (
              <div className="space-y-3 border-t border-border bg-muted/20 p-4 sm:p-5">
                {requiredCriteria.length > 0 ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {requiredCriteria.map((criterion) => renderCriterionCard(criterion, false))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-border bg-card px-4 py-3 text-caption text-muted-foreground">
                    Nenhum critério obrigatório para este papel neste negócio. Você pode preencher
                    critérios opcionais abaixo quando necessário.
                  </p>
                )}

                {optionalCriteria.length > 0 && (
                  <div className="rounded-xl border border-dashed border-border bg-card/70">
                    <button
                      type="button"
                      onClick={() => setShowOptionalCriteria((prev) => !prev)}
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                      aria-expanded={optionalExpanded}
                    >
                      <span>
                        {optionalExpanded ? "Ocultar critérios opcionais" : "Mostrar critérios opcionais"}{" "}
                        ({optionalCriteria.map((c) => ANALYSIS_CRITERION_LABELS[c]).join(", ")})
                      </span>
                      <ChevronDown
                        className={cn(
                          "h-4 w-4 shrink-0 transition-transform",
                          optionalExpanded && "rotate-180",
                        )}
                      />
                    </button>
                    {optionalExpanded && (
                      <div className="grid grid-cols-1 gap-3 border-t border-border/70 p-3 sm:grid-cols-2">
                        {optionalCriteria.map((criterion) => renderCriterionCard(criterion, true))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {checklistDocuments.length > 0 && (
            <div className="border-t border-border bg-card px-4 py-3 sm:px-5">
              <button
                type="button"
                onClick={() => setShowChecklistDocs((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 text-left"
              >
                <span className="flex items-center gap-2 text-xs font-bold text-foreground">
                  <FileCheck2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Documentos enviados pela parte no checklist ({checklistDocuments.length})
                </span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 text-muted-foreground transition-transform",
                    showChecklistDocs && "rotate-180",
                  )}
                />
              </button>
              {showChecklistDocs && (
                <ul className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {checklistDocuments.map((docItem) => {
                    const linkedDoc = findDocumentForChecklistItem(dealDocuments, docItem);
                    const linkedCriteria = partyCriteria.filter((c) =>
                      (evidenceByCriterion[c] ?? []).some(
                        (ev) =>
                          ev.id === linkedDoc?.id ||
                          ev.checklist_item_id === docItem.id ||
                          (documentMatchesCriterion(ev, party.id, c) &&
                            ev.file_url?.includes(`/checklist/${docItem.id}/download`)),
                      ),
                    );
                    const unlinkedCriteria = partyCriteria.filter((c) => !linkedCriteria.includes(c));
                    const suggestedOrder = suggestCriteriaForChecklistItem(docItem, unlinkedCriteria);
                    const defaultTarget =
                      checklistTargets[docItem.id] && unlinkedCriteria.includes(checklistTargets[docItem.id])
                        ? checklistTargets[docItem.id]
                        : suggestedOrder[0] ?? unlinkedCriteria[0];
                    const ocrPreview = partyCriteria
                      .map((c) => extractCriterionSuggestionFromDocument(linkedDoc, c))
                      .find((s): s is CriterionOcrSuggestion => s !== null);
                    const isLinkingItem = Boolean(
                      linkingCriterionKey && linkingCriterionKey.endsWith(`:${docItem.id}`),
                    );

                    return (
                      <li
                        key={docItem.id}
                        className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-foreground" title={docItem.name}>
                              {docItem.name}
                            </p>
                            <p className="truncate text-micro text-muted-foreground">
                              {docItem.status === "approved" ? "Aprovado" : "Em análise"}
                              {docItem.fileName ? ` · ${docItem.fileName}` : ""}
                            </p>
                          </div>
                          {onOpenChecklistDocument && docItem.fileUrl && (
                            <Button
                              type="button"
                              size="sm"
                              variant="link"
                              className="h-auto shrink-0 p-0 text-xs font-bold"
                              onClick={() => onOpenChecklistDocument(docItem)}
                            >
                              Abrir
                            </Button>
                          )}
                        </div>

                        {(linkedCriteria.length > 0 || ocrPreview) && (
                          <div className="flex flex-wrap items-center gap-1">
                            {linkedCriteria.map((c) => (
                              <span
                                key={c}
                                className="inline-flex items-center gap-1 rounded-full border border-status-ok/30 bg-status-ok-soft px-2 py-0.5 text-micro font-semibold text-status-ok"
                              >
                                <Check className="h-2.5 w-2.5" />
                                Em {ANALYSIS_CRITERION_LABELS[c]}
                              </span>
                            ))}
                            {ocrPreview && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-micro font-semibold text-primary">
                                <Sparkles className="h-2.5 w-2.5" />
                                OCR {ANALYSIS_CRITERION_LABELS[ocrPreview.criterion]}: {ocrPreview.displayValue}
                              </span>
                            )}
                          </div>
                        )}

                        {onLinkChecklistDocument && defaultTarget && unlinkedCriteria.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-1.5">
                            <span className="text-micro font-medium text-muted-foreground">Critério:</span>
                            <NativeSelect
                              compact
                              value={defaultTarget}
                              disabled={isLinkingItem}
                              aria-label={`Critério para associar ${docItem.name}`}
                              onChange={(event) =>
                                setChecklistTargets((prev) => ({
                                  ...prev,
                                  [docItem.id]: event.target.value as AnalysisCriterion,
                                }))
                              }
                            >
                              {unlinkedCriteria.map((c) => (
                                <option key={c} value={c}>
                                  {ANALYSIS_CRITERION_LABELS[c]}
                                  {suggestedOrder.includes(c) ? " (sugerido)" : ""}
                                </option>
                              ))}
                            </NativeSelect>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="ml-auto h-7 gap-1 px-2 text-micro font-semibold text-primary hover:bg-primary/10"
                              disabled={isLinkingItem}
                              onClick={() => {
                                const ocrForTarget = extractCriterionSuggestionFromDocument(linkedDoc, defaultTarget);
                                const currentTargetVal = values[defaultTarget];
                                const shouldApplyOcr =
                                  ocrForTarget &&
                                  (currentTargetVal === undefined ||
                                    currentTargetVal === null ||
                                    String(currentTargetVal).trim() === "")
                                    ? ocrForTarget
                                    : null;
                                void onLinkChecklistDocument(defaultTarget, docItem, linkedDoc, shouldApplyOcr);
                              }}
                            >
                              {isLinkingItem ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Link2 className="h-3 w-3" />
                              )}
                              Associar à análise
                            </Button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {!editing && !hasAnyRejected && requiredCriteria.length > 0 && completedCount === requiredCriteria.length && normalizedStatus !== "APPROVED" && (
            <div className="flex flex-col gap-2 border-t border-border bg-status-ok-soft/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <p className="text-xs font-medium text-status-ok">
                Todos os critérios obrigatórios desta parte foram comprovados ou dispensados.
              </p>
              <Button
                type="button"
                size="sm"
                loading={loading}
                loadingText="Salvando…"
                onClick={() =>
                  void run(
                    {
                      score_serasa: isCompanyParty ? undefined : dd?.score_serasa,
                      cnd_status: dd?.cnd_status,
                      legal_opinion: dd?.legal_opinion,
                      monthly_income: isCompanyParty ? undefined : dd?.monthly_income,
                      status: "APPROVED",
                    },
                    "Análise da parte aprovada.",
                  )
                }
                className="w-full gap-1.5 sm:w-auto"
              >
                <BadgeCheck className="h-4 w-4" />
                Aprovar análise da parte
              </Button>
            </div>
          )}
        </>
      )}
    </article>
  );
}

function CriterionEvidenceCard({
  criterion,
  isOptional = false,
  value,
  insight,
  highlighted = false,
  documents,
  checklistCandidates = [],
  attachedOcrSuggestion = null,
  linkingCriterionKey = null,
  loading,
  unavailable,
  uploading,
  deletingDocumentId,
  onUpload,
  onOpen,
  onRemove,
  onLinkChecklistDocument,
  onOpenChecklistDocument,
  onApplyOcrSuggestion,
  review,
  onReview,
  reviewing,
  editor,
  onQuickEdit,
}: {
  criterion: AnalysisCriterion;
  isOptional?: boolean;
  value?: string | number;
  insight?: { label: string; className: string } | null;
  highlighted?: boolean;
  documents: DocumentDTO[];
  checklistCandidates?: ChecklistCandidate[];
  attachedOcrSuggestion?: CriterionOcrSuggestion | null;
  linkingCriterionKey?: string | null;
  loading: boolean;
  unavailable: boolean;
  uploading: boolean;
  deletingDocumentId: string | null;
  onUpload?: (criterion: AnalysisCriterion, file: File) => Promise<void>;
  onOpen?: (document: DocumentDTO) => void;
  onRemove?: (document: DocumentDTO) => void;
  onLinkChecklistDocument?: (
    criterion: AnalysisCriterion,
    item: DocumentChecklistItem,
    linkedDoc?: DocumentDTO,
    ocrSuggestion?: CriterionOcrSuggestion | null,
  ) => Promise<void>;
  onOpenChecklistDocument?: (item: DocumentChecklistItem) => void;
  onApplyOcrSuggestion?: (suggestion: CriterionOcrSuggestion) => Promise<void>;
  review?: DueDiligenceCriterionReview;
  onReview?: (
    criterion: AnalysisCriterion,
    status: DueDiligenceCriterionStatus,
  ) => Promise<void>;
  reviewing: boolean;
  editor?: ReactNode;
  onQuickEdit?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [applyingOcr, setApplyingOcr] = useState(false);
  const meta = CRITERION_META[criterion];
  const CriterionIcon = meta.icon;
  const hasValue = value !== undefined && value !== null && String(value).trim() !== "";
  const displayValue =
    criterion === "income" && typeof value === "number"
      ? value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
      : String(value);
  const uploadNoun = "comprovante";
  const reviewMeta = review ? CRITERION_REVIEW_META[review.status] : null;
  const isEditingCard = Boolean(editor);
  const recommendedCandidates = checklistCandidates.filter(
    (c) => c.suggestedCriteria.includes(criterion) || c.ocrSuggestion !== null,
  );
  const otherCandidates = checklistCandidates.filter(
    (c) => !c.suggestedCriteria.includes(criterion) && c.ocrSuggestion === null,
  );
  const topRecommendation = recommendedCandidates[0] ?? null;
  const isLinkingCandidate = (itemId: string) =>
    Boolean(linkingCriterionKey && linkingCriterionKey.endsWith(`:${criterion}:${itemId}`));

  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    if (!onUpload) return;
    event.preventDefault();
    event.stopPropagation();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!onUpload) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    if (!onUpload) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);
    const file = event.dataTransfer.files?.[0];
    if (file && !uploading) {
      void onUpload(criterion, file);
    }
  };

  return (
    <section
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        "flex min-w-0 flex-col rounded-xl border bg-card p-3.5 transition-colors",
        isDragOver
          ? "border-primary bg-primary/5 ring-2 ring-primary/20"
          : highlighted
            ? "border-primary ring-2 ring-primary/20"
            : "border-border",
      )}
      aria-label={`Critério ${meta.label}`}
    >
      <div className="space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <CriterionIcon className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <h6 className="text-sm font-bold text-foreground">{meta.label}</h6>
              {isOptional && (
                <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-micro font-semibold text-muted-foreground">
                  Opcional
                </span>
              )}
            </div>
          </div>
          <span
            className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-caption font-bold ${
              reviewMeta
                ? reviewMeta.className
                : hasValue
                  ? "border-status-ok/20 bg-status-ok-soft text-status-ok"
                  : "border-border bg-muted text-foreground/80"
            }`}
          >
            {reviewMeta?.label ?? (hasValue ? "Preenchido" : "Pendente")}
          </span>
        </div>
        <p className="text-micro leading-snug text-muted-foreground">{meta.description}</p>
      </div>

      {!isEditingCard && (
        <div className="mt-3 min-h-10 rounded-lg bg-muted/60 px-3 py-2">
          <div className="flex items-start justify-between gap-2">
            <p className={`min-w-0 break-words text-sm ${hasValue ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
              {hasValue ? displayValue : meta.emptyLabel}
            </p>
            {onQuickEdit && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={onQuickEdit}
                className="h-7 shrink-0 gap-1 px-2 text-caption font-semibold text-primary hover:bg-primary/10 hover:text-primary"
                aria-label={`${hasValue ? "Ajustar" : "Preencher"} ${meta.label}`}
              >
                <Pencil className="h-3 w-3" />
                {hasValue ? "Ajustar" : "Preencher"}
              </Button>
            )}
          </div>
          {insight && (
            <span
              className={cn(
                "mt-1.5 inline-flex items-center rounded-full border px-2.5 py-0.5 text-caption font-bold",
                insight.className,
              )}
            >
              {criterion === "score" ? `Faixa: ${insight.label}` : insight.label}
            </span>
          )}
          {!hasValue && attachedOcrSuggestion && onApplyOcrSuggestion && (
            <div className="mt-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={applyingOcr}
                onClick={() => {
                  setApplyingOcr(true);
                  void onApplyOcrSuggestion(attachedOcrSuggestion).finally(() => setApplyingOcr(false));
                }}
                className="h-7 gap-1 border-primary/30 bg-primary/5 px-2.5 text-micro font-semibold text-primary hover:bg-primary/10"
              >
                {applyingOcr ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                Aplicar do OCR ({attachedOcrSuggestion.displayValue})
              </Button>
            </div>
          )}
        </div>
      )}

      {isEditingCard && (
        <div className="mt-2.5 rounded-xl border border-primary/25 bg-card p-3 shadow-token-xs">
          {editor}
        </div>
      )}

      {onReview && !isEditingCard && (
        <div className="mt-2.5 flex items-center gap-1.5 text-caption">
          <div className="grid flex-1 grid-cols-3 gap-1.5">
            <button
              type="button"
              disabled={reviewing || review?.status === "approved"}
              onClick={() => void onReview(criterion, "approved")}
              aria-label={`Aprovar ${meta.label}`}
              className={cn(
                "inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-1.5 py-1.5 text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
                review?.status === "approved"
                  ? "border-status-ok/40 bg-status-ok-soft text-status-ok opacity-90"
                  : "border-border bg-card text-foreground/85 hover:border-status-ok/40 hover:bg-status-ok-soft hover:text-status-ok disabled:opacity-50",
              )}
            >
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Aprovar
            </button>
            <button
              type="button"
              disabled={reviewing || review?.status === "rejected"}
              onClick={() => void onReview(criterion, "rejected")}
              aria-label={`Reprovar ${meta.label}`}
              className={cn(
                "inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-1.5 py-1.5 text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
                review?.status === "rejected"
                  ? "border-status-critical/40 bg-status-critical-soft text-status-critical opacity-90"
                  : "border-border bg-card text-foreground/85 hover:border-status-critical/40 hover:bg-status-critical-soft hover:text-status-critical disabled:opacity-50",
              )}
            >
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Reprovar
            </button>
            <button
              type="button"
              disabled={reviewing || review?.status === "waived"}
              onClick={() => void onReview(criterion, "waived")}
              aria-label={`Dispensar ${meta.label}`}
              className={cn(
                "inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-1.5 py-1.5 text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
                review?.status === "waived"
                  ? "border-primary/40 bg-primary/10 text-primary opacity-90"
                  : "border-border bg-card text-foreground/85 hover:border-primary/40 hover:bg-primary/10 hover:text-primary disabled:opacity-50",
              )}
            >
              Dispensar
            </button>
          </div>
          {reviewing && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />}
        </div>
      )}
      {onReview && !isEditingCard && review?.status && review.status !== "pending" && (
        <div className="mt-1.5 flex items-center justify-between gap-2 text-micro text-muted-foreground">
          <span>
            {review.reviewed_at ? `Revisado em ${formatUploadDate(review.reviewed_at)}` : "Decisão registrada"}
          </span>
          <button
            type="button"
            disabled={reviewing}
            onClick={() => void onReview(criterion, "pending")}
            className="font-semibold text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
          >
            Reabrir
          </button>
        </div>
      )}
      {onReview && isEditingCard && (
        <p className="mt-2 text-caption text-muted-foreground">
          Salve ou cancele a edição acima para alterar a revisão deste critério.
        </p>
      )}
      {review?.status === "approved" && documents.length === 0 && (
        <p className="mt-1.5 rounded-lg border border-status-warning/25 bg-status-warning-soft px-2.5 py-1.5 text-caption font-semibold text-status-warning">
          Aprovado sem comprovante. Anexe para completar.
        </p>
      )}

      <div className="mt-3 flex-1 border-t border-border pt-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-foreground">Comprovantes</span>
          <span className="text-micro tabular-nums text-muted-foreground" aria-live="polite">
            {documents.length} {documents.length === 1 ? "arquivo" : "arquivos"}
          </span>
        </div>

        {loading ? (
          <div className="space-y-2" aria-label="Carregando evidências">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-4/5" />
          </div>
        ) : unavailable ? (
          <p className="rounded-lg border border-status-critical/20 bg-status-critical-soft px-3 py-2 text-xs text-status-critical">
            Não foi possível carregar os comprovantes.
          </p>
        ) : documents.length === 0 ? (
          <div className="space-y-2">
            <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
              {hasValue
                ? "Nenhum comprovante. Anexe o arquivo ou associe do checklist."
                : "Comece informando o valor, anexando um arquivo ou vinculando do checklist."}
            </p>
            {topRecommendation && onLinkChecklistDocument && (
              <div className="rounded-lg border border-primary/25 bg-primary/5 p-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1 text-micro font-bold text-primary">
                      <Sparkles className="h-3 w-3 shrink-0" />
                      Sugestão do checklist desta parte
                    </p>
                    <p className="mt-0.5 truncate text-xs font-semibold text-foreground" title={topRecommendation.item.name}>
                      {topRecommendation.item.name}
                    </p>
                    <p className="truncate text-micro text-muted-foreground">
                      {topRecommendation.item.status === "approved" ? "Aprovado" : "Em análise"}
                      {topRecommendation.item.fileName ? ` · ${topRecommendation.item.fileName}` : ""}
                    </p>
                    {topRecommendation.ocrSuggestion && (
                      <p className="mt-1 inline-flex items-center gap-1 rounded-full border border-primary/25 bg-card px-2 py-0.5 text-micro font-semibold text-primary">
                        OCR identificou: {topRecommendation.ocrSuggestion.displayValue}
                      </p>
                    )}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {!hasValue && topRecommendation.ocrSuggestion ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isLinkingCandidate(topRecommendation.item.id)}
                        onClick={() =>
                          void onLinkChecklistDocument(
                            criterion,
                            topRecommendation.item,
                            topRecommendation.linkedDoc,
                            topRecommendation.ocrSuggestion,
                          )
                        }
                        className="h-7 gap-1 px-2.5 text-micro font-semibold"
                      >
                        {isLinkingCandidate(topRecommendation.item.id) ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Link2 className="h-3 w-3" />
                        )}
                        Associar e aplicar {topRecommendation.ocrSuggestion.displayValue}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isLinkingCandidate(topRecommendation.item.id)}
                        onClick={() =>
                          void onLinkChecklistDocument(
                            criterion,
                            topRecommendation.item,
                            topRecommendation.linkedDoc,
                            null,
                          )
                        }
                        className="h-7 px-2.5 text-micro font-semibold"
                      >
                        Só associar
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isLinkingCandidate(topRecommendation.item.id)}
                      onClick={() =>
                        void onLinkChecklistDocument(
                          criterion,
                          topRecommendation.item,
                          topRecommendation.linkedDoc,
                          null,
                        )
                      }
                      className="h-7 gap-1 border-primary/35 bg-card px-2.5 text-micro font-semibold text-primary hover:bg-primary/10"
                    >
                      {isLinkingCandidate(topRecommendation.item.id) ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Link2 className="h-3 w-3" />
                      )}
                      Associar comprovante
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <ul className="space-y-1.5">
            {documents.map((document) => {
              const fromChecklist = isChecklistLinkedDocument(document);
              return (
                <li
                  key={document.id}
                  className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-2"
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onOpen?.(document)}
                      disabled={!onOpen}
                      className="block w-full truncate text-left text-xs font-semibold text-foreground hover:text-primary disabled:cursor-default disabled:hover:text-foreground"
                      title={document.name}
                    >
                      {document.name}
                    </button>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-micro text-muted-foreground">
                      {fromChecklist && (
                        <span className="inline-flex items-center gap-0.5 rounded-full border border-primary/20 bg-primary/10 px-1.5 py-0.25 text-micro font-semibold text-primary">
                          <Link2 className="h-2.5 w-2.5" />
                          Do checklist
                        </span>
                      )}
                      <span>
                        {[formatFileSize(document.file_size), formatUploadDate(document.upload_date)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                  </div>
                  {onRemove && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:bg-status-critical-soft hover:text-status-critical"
                      onClick={() => onRemove(document)}
                      loading={deletingDocumentId === document.id}
                      aria-label={
                        fromChecklist
                          ? `Desvincular ${document.name} de ${meta.label}`
                          : `Remover ${document.name} de ${meta.label}`
                      }
                      title={fromChecklist ? "Desvincular da análise (mantém no checklist)" : "Remover comprovante"}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {onLinkChecklistDocument && checklistCandidates.length > 0 && (
        <div className="mt-2.5">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setPickerOpen((prev) => !prev)}
            className="h-7 w-full justify-between px-2 text-micro font-semibold text-primary hover:bg-primary/5"
            aria-expanded={pickerOpen}
          >
            <span className="flex items-center gap-1.5">
              <Link2 className="h-3 w-3" />
              Vincular do checklist ({checklistCandidates.length})
            </span>
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", pickerOpen && "rotate-180")} />
          </Button>
          {pickerOpen && (
            <div className="mt-1.5 space-y-2 rounded-lg border border-border bg-muted/20 p-2">
              {[
                { title: `Recomendados para ${meta.label}`, list: recommendedCandidates },
                { title: "Outros documentos da parte", list: otherCandidates },
              ]
                .filter((group) => group.list.length > 0)
                .map((group) => (
                  <div key={group.title} className="space-y-1">
                    <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">
                      {group.title}
                    </p>
                    {group.list.map((cand) => (
                      <div
                        key={cand.item.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-2 py-1.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-foreground" title={cand.item.name}>
                            {cand.item.name}
                          </p>
                          <p className="truncate text-micro text-muted-foreground">
                            {cand.item.status === "approved" ? "Aprovado" : "Em análise"}
                            {cand.ocrSuggestion ? ` · OCR: ${cand.ocrSuggestion.displayValue}` : ""}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {onOpenChecklistDocument && cand.item.fileUrl && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-micro font-semibold"
                              onClick={() => onOpenChecklistDocument(cand.item)}
                            >
                              Ver
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 px-2 text-micro font-semibold text-primary hover:bg-primary/10"
                            disabled={isLinkingCandidate(cand.item.id)}
                            onClick={() => {
                              const shouldApply = !hasValue && cand.ocrSuggestion ? cand.ocrSuggestion : null;
                              void onLinkChecklistDocument(criterion, cand.item, cand.linkedDoc, shouldApply);
                            }}
                          >
                            {isLinkingCandidate(cand.item.id) ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Link2 className="h-3 w-3" />
                            )}
                            Associar
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {onUpload && (
        <div className="mt-3">
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void onUpload(criterion, file);
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="w-full gap-2 text-primary hover:bg-primary/10"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            aria-label={`${documents.length > 0 ? "Adicionar" : "Anexar"} ${uploadNoun} de ${meta.label}`}
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : isDragOver ? (
              <UploadCloud className="h-3.5 w-3.5" />
            ) : (
              <Paperclip className="h-3.5 w-3.5" />
            )}
            {uploading
              ? "Enviando…"
              : isDragOver
                ? "Solte o arquivo aqui"
                : documents.length > 0
                  ? `Adicionar ${uploadNoun}`
                  : `Anexar ${uploadNoun}`}
          </Button>
          <p className="mt-1.5 text-center text-micro text-muted-foreground">
            Arraste aqui ou clique · PDF, DOC, DOCX, JPG ou PNG · até 25 MB
          </p>
        </div>
      )}
    </section>
  );
}
