import { useEffect, useState, type ReactNode } from "react";
import {
  CheckCircle,
  ChevronDown,
  Clock,
  FileText,
  Link2,
  MoreHorizontal,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { clsx } from "clsx";
import { Badge } from "../../../../../shared/ui/badge";
import { Button } from "../../../../../shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../../../shared/ui/dropdown-menu";
import { CHECKLIST_CATEGORY_LABELS, type DocumentChecklistItem } from "../../../../../shared/data";
import { getDocumentAnalysisLinks } from "../../../../../shared/documents/analysisIntegration";
import { ANALYSIS_CRITERION_LABELS, type AnalysisCriterion } from "../../../../../shared/documents/types";
import type { ChecklistStatsDTO, PartyDTO } from "../../../../../shared/services/deal.service";
import { PARTY_ROLE_LABELS } from "../../../../../shared/deals/partyLabels";
import type { DocumentDTO } from "../../../../../shared/services/document.service";
import { formatISODateBR } from "../../../../../shared/utils/format";
import {
  PENDING_RISK_META,
  type DocStatusFilter,
  type PendingReviewFilter,
  type PendingReviewGroup,
  type PendingReviewItem,
} from "./documentationUtils";

export function DocumentationSummary({
  stats,
  checklist,
  partiesCount,
  requestableTotal,
  activeFilter,
  dueDiligenceApproved = false,
  onFilter,
  onConfigure,
  onBatch,
  onGoToAnalysis,
  onGoToSignature,
}: {
  stats?: ChecklistStatsDTO;
  checklist: DocumentChecklistItem[];
  partiesCount: number;
  requestableTotal: number;
  activeFilter: DocStatusFilter;
  dueDiligenceApproved?: boolean;
  onFilter: (filter: DocStatusFilter) => void;
  onConfigure: () => void;
  onBatch: () => void;
  onGoToAnalysis?: () => void;
  onGoToSignature?: () => void;
}) {
  if (checklist.length === 0) return null;

  const requiredItems = checklist.filter((i) => i.required);
  const effective: ChecklistStatsDTO = stats ?? {
    total: checklist.length,
    required: requiredItems.length,
    approved: checklist.filter((i) => i.status === "approved").length,
    required_approved: requiredItems.filter((i) => i.status === "approved").length,
    pending: checklist.filter((i) => i.status === "pending").length,
    uploaded: checklist.filter((i) => i.status === "uploaded").length,
    rejected: checklist.filter((i) => i.status === "rejected").length,
    required_complete:
      requiredItems.length === 0 || requiredItems.every((i) => i.status === "approved"),
  };

  const required = requiredItems.length || effective.required;
  const reqApproved = requiredItems.filter((i) => i.status === "approved").length;
  const reqUploaded = requiredItems.filter((i) => i.status === "uploaded").length;
  const reqPending = requiredItems.filter((i) => i.status === "pending").length;
  const reqRejected = requiredItems.filter((i) => i.status === "rejected").length;
  const pendingCount = checklist.filter((i) => i.status === "pending" && !i.solicited).length;
  const solicitedCount = checklist.filter((i) => i.status === "pending" && !!i.solicited).length;
  const complete = required === 0 || reqApproved >= required;
  const remaining = Math.max(0, required - reqApproved);
  const pct = (value: number) => (required > 0 ? `${(value / required) * 100}%` : "0%");

  const chips: Array<{ id: DocStatusFilter; label: string; count: number; dot: string }> = [
    { id: "analysis", label: "Em análise", count: effective.uploaded, dot: "bg-status-info" },
    { id: "rejected", label: "Rejeitados", count: effective.rejected, dot: "bg-status-critical" },
    { id: "pending", label: "A solicitar", count: pendingCount, dot: "bg-status-warning" },
    { id: "solicited", label: "Solicitados", count: solicitedCount, dot: "bg-status-info" },
    { id: "approved", label: "Aprovados", count: effective.approved, dot: "bg-status-ok" },
  ];

  return (
    <section
      className={clsx(
        "rounded-2xl border p-5 shadow-sm",
        complete ? "border-status-ok/30 bg-status-ok-soft" : "border-border bg-card",
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">Documentação do negócio</p>
          <h3 className="mt-1 text-title-lg font-bold text-foreground">
            {complete ? "Documentação obrigatória completa" : `${reqApproved} de ${required} obrigatórios aprovados`}
          </h3>
          <p className="mt-1 text-caption text-muted-foreground">
            {effective.total} documentos · {partiesCount} {partiesCount === 1 ? "parte" : "partes"} ·{" "}
            {Math.max(0, effective.total - effective.approved)} ainda não aprovados
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={onConfigure} className="gap-1.5">
            <Settings2 className="h-3.5 w-3.5" /> Configurar pacotes
          </Button>
          {requestableTotal > 0 ? (
            <Button size="sm" onClick={onBatch} className="gap-1.5">
              <Send className="h-3.5 w-3.5" /> Solicitar {requestableTotal}
            </Button>
          ) : effective.uploaded > 0 ? (
            <Button variant="outline" size="sm" onClick={() => onFilter("analysis")} className="gap-1.5">
              <Clock className="h-3.5 w-3.5" /> Conferir {effective.uploaded} em análise
            </Button>
          ) : complete && !dueDiligenceApproved && onGoToAnalysis ? (
            <Button size="sm" onClick={onGoToAnalysis} className="gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" /> Ir para Análise
            </Button>
          ) : complete && onGoToSignature ? (
            <Button size="sm" onClick={onGoToSignature} className="gap-1.5">
              <CheckCircle className="h-3.5 w-3.5" /> Ir para Assinatura
            </Button>
          ) : solicitedCount > 0 ? (
            <Button variant="outline" size="sm" onClick={() => onFilter("solicited")} className="gap-1.5">
              <Clock className="h-3.5 w-3.5" /> Ver {solicitedCount} solicitados
            </Button>
          ) : (
            <Button size="sm" disabled className="gap-1.5">
              <CheckCircle className="h-3.5 w-3.5" /> Tudo em dia
            </Button>
          )}
        </div>
      </div>

      <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-muted">
        <span className="block bg-status-ok" style={{ width: pct(reqApproved) }} />
        <span className="block bg-status-info" style={{ width: pct(reqUploaded) }} />
        <span className="block bg-status-warning" style={{ width: pct(reqPending) }} />
        <span className="block bg-status-critical" style={{ width: pct(reqRejected) }} />
      </div>
      <p className="mt-1.5 text-micro text-muted-foreground">
        Barra dos {required} documentos obrigatórios · {reqApproved} aprovados, {reqUploaded} em análise, {reqPending}{" "}
        pendentes, {reqRejected} rejeitados{solicitedCount > 0 ? ` · ${solicitedCount} já solicitados` : ""}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {chips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => onFilter(activeFilter === chip.id ? "all" : chip.id)}
            className={clsx(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              activeFilter === chip.id
                ? "border-primary bg-primary text-primary-foreground shadow-token-xs"
                : "border-border bg-card text-foreground/85 hover:bg-muted hover:text-foreground",
            )}
          >
            <span
              className={clsx(
                "h-1.5 w-1.5 rounded-full",
                activeFilter === chip.id ? "bg-primary-foreground" : chip.dot,
              )}
            />
            {chip.count} {chip.label}
          </button>
        ))}
        {activeFilter !== "all" && (
          <button
            type="button"
            onClick={() => onFilter("all")}
            className="text-caption font-semibold text-primary hover:underline"
          >
            Limpar filtro
          </button>
        )}
      </div>

      <div
        className={clsx(
          "mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-caption leading-relaxed",
          complete
            ? "border-status-ok/20 bg-status-ok-soft text-status-ok"
            : "border-status-warning/20 bg-status-warning-soft text-status-warning",
        )}
      >
        <span className="flex items-start gap-2">
          {complete ? (
            <CheckCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span>
            {complete
              ? dueDiligenceApproved
                ? "Documentação completa e análise aprovada — pronto para assinatura."
                : "Documentação obrigatória aprovada. Próximo passo: concluir a Análise (Due Diligence)."
              : `Faltam ${remaining} obrigatórios.${reqUploaded ? ` ${reqUploaded} aguardando sua conferência.` : ""}${
                  reqRejected ? ` ${reqRejected} rejeitado(s) aguardando reenvio.` : ""
                }${solicitedCount ? ` ${solicitedCount} já solicitados ao cliente.` : ""}`}
          </span>
        </span>
        {complete && !dueDiligenceApproved && onGoToAnalysis && (
          <button type="button" onClick={onGoToAnalysis} className="text-micro font-bold underline">
            Abrir Análise →
          </button>
        )}
      </div>
    </section>
  );
}

export function PendingReviewsQueue({
  groups,
  counts,
  filter,
  onFilter,
  onReviewOcr,
  onReviewForm,
  onReprocessOcr,
}: {
  groups: PendingReviewGroup[];
  counts: { all: number; divergence: number; low: number; failed: number; form: number };
  filter: PendingReviewFilter;
  onFilter: (filter: PendingReviewFilter) => void;
  onReviewOcr: (item: PendingReviewItem) => void;
  onReviewForm: (item: PendingReviewItem) => void;
  onReprocessOcr?: (item: PendingReviewItem) => void | Promise<void>;
}) {
  if (counts.all === 0) return <></>;

  const filters: Array<{ key: PendingReviewFilter; label: string; count: number }> = [
    { key: "all", label: "Pendentes", count: counts.all },
    { key: "divergence", label: "Divergências", count: counts.divergence },
    { key: "low", label: "Baixa confiança", count: counts.low },
    { key: "failed", label: "Falha / sem dados", count: counts.failed },
    { key: "form", label: "Formulário", count: counts.form },
  ];

  return (
    <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-foreground">Revisões pendentes</h4>
            <p className="text-caption text-muted-foreground">
              Leitura automática (OCR) e formulários aguardando conferência, agrupados por parte.
            </p>
          </div>
        </div>
        <Badge variant="info" className="shrink-0">
          {counts.all}
        </Badge>
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        {filters.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => onFilter(item.key)}
            className={clsx(
              "shrink-0 rounded-md border px-2 py-1 text-micro font-semibold transition-colors",
              filter === item.key
                ? "border-primary/20 bg-primary/10 text-primary"
                : "border-transparent text-muted-foreground hover:bg-muted",
            )}
            aria-pressed={filter === item.key}
          >
            {item.label} <span className="opacity-60">{item.count}</span>
          </button>
        ))}
      </div>

      {groups.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-border bg-card px-3 py-2 text-xs text-muted-foreground">
          Nenhuma revisão com este filtro.
        </p>
      ) : (
        <div className="mt-3 space-y-2.5">
          {groups.map((group) => (
            <section
              key={group.partyId || "unassigned"}
              className="overflow-hidden rounded-xl border border-border bg-card"
            >
              <div className="flex items-center gap-2 border-b border-border bg-muted/20 px-3 py-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/10 text-micro font-bold text-primary">
                  {group.partyName.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-foreground">{group.partyName}</p>
                  <p className="text-micro text-muted-foreground">
                    {group.partyRole
                      ? PARTY_ROLE_LABELS[group.partyRole as PartyDTO["role"]] ?? group.partyRole
                      : "Sem parte"}
                  </p>
                </div>
                <span className="text-micro font-semibold text-muted-foreground">
                  {group.items.length}
                </span>
              </div>
              <div className="divide-y divide-border/60">
                {group.items.map((item) => {
                  const meta = PENDING_RISK_META[item.risk];
                  return (
                    <div
                      key={item.key}
                      className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="break-words text-sm font-semibold text-foreground">{item.title}</p>
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                          {item.age && <span className="text-micro text-muted-foreground">{item.age}</span>}
                        </div>
                        <p className="mt-0.5 break-words text-caption text-muted-foreground">{item.summary}</p>
                        {item.technicalError && (
                          <details className="mt-1">
                            <summary className="cursor-pointer select-none text-micro text-muted-foreground hover:text-foreground">
                              Detalhes técnicos
                            </summary>
                            <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/60 p-2 text-micro text-muted-foreground">
                              {item.technicalError}
                            </pre>
                          </details>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-start justify-end gap-1.5">
                        {item.risk === "failed" && onReprocessOcr && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="gap-1.5"
                            onClick={() => void onReprocessOcr(item)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" /> Reprocessar
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1.5"
                          disabled={!item.party}
                          title={!item.party ? "Vincule o documento a uma parte para revisar" : undefined}
                          onClick={() => (item.kind === "ocr" ? onReviewOcr(item) : onReviewForm(item))}
                        >
                          {item.kind === "ocr" ? <Sparkles className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
                          Revisar
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export function PartyGroup({
  avatar,
  title,
  subtitle,
  total,
  approved,
  uploaded,
  rejected,
  required,
  requiredApproved,
  actions,
  defaultOpen,
  forceOpen,
  children,
}: {
  avatar: string;
  title: string;
  subtitle: string;
  total: number;
  approved: number;
  uploaded: number;
  rejected: number;
  required: number;
  requiredApproved: number;
  actions: ReactNode;
  defaultOpen: boolean;
  forceOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);

  const complete = required > 0 && requiredApproved === required;
  const pct = (value: number) => (total > 0 ? `${(value / total) * 100}%` : "0%");

  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-start gap-3 text-left"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/10 text-xs font-bold text-primary">
            {avatar}
          </span>
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-foreground">{title}</span>
              {total > 0 && (
                <Badge variant={rejected > 0 ? "critical" : complete ? "success" : "warning"}>
                  {rejected > 0 ? `${rejected} rejeitado${rejected > 1 ? "s" : ""}` : complete ? "Completo" : "Em andamento"}
                </Badge>
              )}
            </span>
            {subtitle && <span className="mt-0.5 block truncate text-caption text-muted-foreground">{subtitle}</span>}
            <span className="mt-2 flex flex-wrap items-center gap-2">
              <span className="flex h-1.5 w-28 overflow-hidden rounded-full bg-muted">
                <span className="block bg-status-ok" style={{ width: pct(approved) }} />
                <span className="block bg-status-info" style={{ width: pct(uploaded) }} />
                <span className="block bg-status-critical" style={{ width: pct(rejected) }} />
              </span>
              <span className="text-caption font-medium text-muted-foreground">
                {approved}/{total} aprovados{uploaded > 0 ? ` · ${uploaded} em análise` : ""}
              </span>
            </span>
          </span>
          <ChevronDown
            className={clsx("mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
          />
        </button>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">{actions}</div>
      </div>
      {open && <div className="flex-1 border-t border-border px-4 pb-2">{children}</div>}
    </section>
  );
}

export function ChecklistItemRow({
  item,
  partyLabel,
  linkedDocument,
  suggestedCriterion,
  extractionProcessing,
  extractionReady,
  canValidateDocuments,
  onOpenFile,
  onOpenReview,
  onOpenFormReview,
  onLinkToAnalysis,
  onApprove,
  onReject,
  onSolicit,
  onRemove,
}: {
  item: DocumentChecklistItem;
  partyLabel: string | null;
  linkedDocument?: DocumentDTO;
  suggestedCriterion?: AnalysisCriterion | null;
  extractionProcessing: boolean;
  extractionReady: boolean;
  canValidateDocuments: boolean;
  onOpenFile: () => void;
  onOpenReview: () => void;
  onOpenFormReview: () => void;
  onLinkToAnalysis?: (criterion: AnalysisCriterion) => void;
  onApprove: () => void;
  onReject: () => void;
  onSolicit: () => void;
  onRemove: () => void;
}) {
  const isApproved = item.status === "approved";
  const isUploaded = item.status === "uploaded";
  const isRejected = item.status === "rejected";
  const isPending = item.status === "pending";
  const requested = isPending && !!item.solicited;
  const analysisLinks = linkedDocument && item.partyId
    ? getDocumentAnalysisLinks(linkedDocument).filter((l) => l.party_id === item.partyId)
    : [];
  const canQuickLink =
    Boolean(onLinkToAnalysis && suggestedCriterion && item.partyId && (isUploaded || isApproved) && item.requestMode !== "form" && item.fileUrl) &&
    !analysisLinks.some((l) => l.criterion === suggestedCriterion);

  const statusIcon = isApproved ? (
    <CheckCircle className="h-4 w-4" />
  ) : isUploaded ? (
    <Clock className="h-4 w-4" />
  ) : isRejected ? (
    <XCircle className="h-4 w-4" />
  ) : (
    <UploadCloud className="h-4 w-4" />
  );

  const statusClass = isApproved
    ? "bg-status-ok-soft text-status-ok"
    : isUploaded
      ? "bg-status-info-soft text-status-info"
      : isRejected
        ? "bg-status-critical-soft text-status-critical"
        : "bg-status-warning-soft text-status-warning";

  const statusBadge = isApproved ? (
    <Badge variant="success">Aprovado</Badge>
  ) : isUploaded ? (
    <Badge variant="info">Em análise</Badge>
  ) : isRejected ? (
    <Badge variant="critical">Rejeitado</Badge>
  ) : requested ? (
    <Badge variant="info">Solicitado</Badge>
  ) : (
    <Badge variant="warning">A solicitar</Badge>
  );

  return (
    <div className="flex flex-col gap-2.5 border-b border-border/60 py-3 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className={clsx("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full", statusClass)}>
          {statusIcon}
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="break-words text-sm font-semibold text-foreground">{item.name}</p>
            {item.ocrValidated && (
              <Badge variant="info" className="gap-0.5">
                <Sparkles className="h-2.5 w-2.5" /> IA
              </Badge>
            )}
            {statusBadge}
          </div>
          {item.description && (
            <p className="mt-0.5 text-caption text-muted-foreground">{item.description}</p>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
            <Badge variant="neutral">{CHECKLIST_CATEGORY_LABELS[item.category]}</Badge>
            {item.required && <Badge variant="warning">Obrigatório</Badge>}
            {partyLabel && (
              <Badge variant="outline" className="max-w-full truncate">
                {partyLabel}
              </Badge>
            )}
            {item.requestMode === "form" && <Badge variant="info">Apenas preenchimento</Badge>}
            {analysisLinks.map((link) => (
              <Badge key={`${link.party_id}:${link.criterion}`} variant="success" className="gap-1">
                <Link2 className="h-2.5 w-2.5" />
                Análise: {ANALYSIS_CRITERION_LABELS[link.criterion]}
              </Badge>
            ))}
            {item.fileName && (
              <span className="max-w-[220px] truncate text-micro text-foreground/80" title={item.fileName}>
                {item.fileName}
              </span>
            )}
            {requested && item.solicitedAt && <span>Solicitado em {formatISODateBR(item.solicitedAt)}</span>}
            {isUploaded && item.uploadedAt && <span>Enviado em {formatISODateBR(item.uploadedAt)}</span>}
            {isApproved && item.reviewedAt && <span>Aprovado em {formatISODateBR(item.reviewedAt)}</span>}
          </div>
          {isRejected && item.rejectionReason && (
            <p className="mt-1.5 rounded-lg border border-status-critical/25 bg-status-critical-soft/50 px-2.5 py-1 text-caption font-medium text-status-critical">
              Motivo da recusa: {item.rejectionReason}
            </p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:justify-end">
        {isUploaded && (
          <Button
            size="sm"
            variant="outline"
            className="h-8 gap-1"
            disabled={item.requestMode !== "form" && extractionProcessing}
            title={
              !linkedDocument && item.requestMode !== "form"
                ? "Reconcilia o documento no painel e dispara a IA"
                : undefined
            }
            onClick={() => {
              if (item.requestMode === "form") onOpenFormReview();
              else onOpenReview();
            }}
          >
            {item.requestMode === "form" ? <FileText className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
            {item.requestMode === "form"
              ? "Revisar campos"
              : extractionProcessing
                ? "IA processando…"
                : extractionReady
                  ? "Revisar dados"
                  : linkedDocument
                    ? "Extrair com IA"
                    : "Reparar e extrair"}
          </Button>
        )}

        {(isUploaded || isApproved) && item.requestMode !== "form" && item.fileUrl && (
          <Button size="sm" variant="outline" className="h-8 gap-1" onClick={onOpenFile}>
            <FileText className="h-3.5 w-3.5" /> Ver arquivo
          </Button>
        )}

        {isUploaded && item.requestMode !== "form" && (
          <>
            <Button
              size="sm"
              className="h-8 gap-1"
              disabled={!canValidateDocuments}
              title={!canValidateDocuments ? "Você não tem permissão para validar documentos." : undefined}
              onClick={onApprove}
            >
              <CheckCircle className="h-3.5 w-3.5" /> Aprovar
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 border-status-critical/30 text-status-critical hover:bg-status-critical-soft"
              disabled={!canValidateDocuments}
              title={!canValidateDocuments ? "Você não tem permissão para validar documentos." : undefined}
              onClick={onReject}
            >
              <XCircle className="h-3.5 w-3.5" /> Reprovar
            </Button>
          </>
        )}

        {isPending && (
          <Button size="sm" variant="outline" className="h-8 gap-1" onClick={onSolicit}>
            <Send className="h-3.5 w-3.5" /> {requested ? "Reenviar" : "Solicitar"}
          </Button>
        )}

        {isRejected && (
          <Button size="sm" className="h-8 gap-1" onClick={onSolicit}>
            <Send className="h-3.5 w-3.5" /> Solicitar novamente
          </Button>
        )}

        {item.requestMode === "form" && !isUploaded && (
          <Button size="sm" variant="outline" className="h-8 gap-1" onClick={onOpenFormReview}>
            <FileText className="h-3.5 w-3.5" /> Ver campos
          </Button>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Ações de ${item.name}`}>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {item.requestMode === "form" && (
              <DropdownMenuItem onSelect={onOpenFormReview}>
                <FileText className="mr-2 h-4 w-4" /> {isUploaded ? "Revisar campos" : "Ver campos"}
              </DropdownMenuItem>
            )}
            {!isApproved && item.requestMode !== "form" && canValidateDocuments && (
              <DropdownMenuItem onSelect={onApprove}>
                <CheckCircle className="mr-2 h-4 w-4" /> Aprovar
              </DropdownMenuItem>
            )}
            {(isUploaded || isPending) && canValidateDocuments && (
              <DropdownMenuItem onSelect={onReject}>
                <XCircle className="mr-2 h-4 w-4" /> Rejeitar e pedir correção
              </DropdownMenuItem>
            )}
            {(isPending || isRejected) && (
              <DropdownMenuItem onSelect={onSolicit}>
                <Send className="mr-2 h-4 w-4" />{" "}
                {isRejected ? "Solicitar novamente" : requested ? "Reenviar solicitação" : "Solicitar"}
              </DropdownMenuItem>
            )}
            {item.fileUrl && (
              <DropdownMenuItem onSelect={onOpenFile}>
                <FileText className="mr-2 h-4 w-4" /> Ver arquivo
              </DropdownMenuItem>
            )}
            {canQuickLink && suggestedCriterion && onLinkToAnalysis && (
              <DropdownMenuItem onSelect={() => onLinkToAnalysis(suggestedCriterion)}>
                <Link2 className="mr-2 h-4 w-4" /> Associar à Análise ({ANALYSIS_CRITERION_LABELS[suggestedCriterion]})
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-status-critical" onSelect={onRemove}>
              <Trash2 className="mr-2 h-4 w-4" /> Remover
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
