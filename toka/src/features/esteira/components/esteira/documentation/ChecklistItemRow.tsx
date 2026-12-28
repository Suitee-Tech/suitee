import {
  AlertTriangle,
  CheckCircle,
  Clock,
  FileText,
  Link2,
  MoreHorizontal,
  Send,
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
import type { DocumentDTO } from "../../../../../shared/services/document.service";
import { formatISODateBR } from "../../../../../shared/utils/format";
import { CHECKLIST_STATUS_META, getChecklistStatusKey } from "./documentationUtils";

interface ChecklistItemRowProps {
  item: DocumentChecklistItem;
  partyLabel: string | null;
  showPartyLabel?: boolean;
  guaranteeConflictLabel?: string | null;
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
}

export function ChecklistItemRow({
  item,
  partyLabel,
  showPartyLabel = false,
  guaranteeConflictLabel = null,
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
}: ChecklistItemRowProps) {
  const statusKey = getChecklistStatusKey(item);
  const statusMeta = CHECKLIST_STATUS_META[statusKey];
  const isApproved = statusKey === "approved";
  const isUploaded = statusKey === "analysis";
  const isRejected = statusKey === "rejected";
  const isPending = statusKey === "pending" || statusKey === "solicited";
  const requested = statusKey === "solicited";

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
  ) : requested ? (
    <Send className="h-3.5 w-3.5" />
  ) : (
    <UploadCloud className="h-4 w-4" />
  );

  return (
    <div className="flex flex-col gap-2 border-b border-border/60 py-3 last:border-0">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span
            className={clsx(
              "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
              statusMeta.iconWrap,
            )}
          >
            {statusIcon}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="break-words text-sm font-semibold leading-snug text-foreground">{item.name}</p>
              {item.ocrValidated && (
                <Badge variant="info" className="gap-0.5">
                  <Sparkles className="h-2.5 w-2.5" /> IA
                </Badge>
              )}
            </div>
            {item.description && (
              <p className="mt-0.5 text-caption text-muted-foreground">{item.description}</p>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
              <Badge variant="neutral">{CHECKLIST_CATEGORY_LABELS[item.category]}</Badge>
              {item.required && <Badge variant="warning">Obrigatório</Badge>}
              {showPartyLabel && partyLabel && (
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
              {requested && item.solicitedAt && <span>Solicitado em {formatISODateBR(item.solicitedAt)}</span>}
              {isUploaded && item.uploadedAt && <span>Enviado em {formatISODateBR(item.uploadedAt)}</span>}
              {isApproved && item.reviewedAt && <span>Aprovado em {formatISODateBR(item.reviewedAt)}</span>}
            </div>
            {item.fileName && (
              <p className="mt-1 truncate text-micro text-foreground/80" title={item.fileName}>
                {item.fileName}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Badge variant={statusMeta.badgeVariant}>{statusMeta.label}</Badge>
          {isPending && (
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1"
              title={requested ? "Reenviar solicitação ao cliente" : undefined}
              onClick={onSolicit}
            >
              <Send className="h-3.5 w-3.5" /> {requested ? "Lembrar" : "Solicitar"}
            </Button>
          )}
          {isRejected && (
            <Button size="sm" className="h-8 gap-1" onClick={onSolicit}>
              <Send className="h-3.5 w-3.5" /> Solicitar novamente
            </Button>
          )}
          {item.requestMode === "form" && !isUploaded && !isPending && !isRejected && (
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
            <DropdownMenuContent align="end" className="w-56">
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
              {isPending && (
                <DropdownMenuItem onSelect={onSolicit}>
                  <Send className="mr-2 h-4 w-4" />{" "}
                  {requested ? "Reenviar solicitação" : "Solicitar"}
                </DropdownMenuItem>
              )}
              {isRejected && (
                <DropdownMenuItem onSelect={onSolicit}>
                  <Send className="mr-2 h-4 w-4" /> Solicitar novamente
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

      {isUploaded && (
        <div className="flex flex-wrap items-center gap-1.5 pl-9">
          <Button
            size="sm"
            className="h-8 gap-1.5"
            disabled={item.requestMode !== "form" && extractionProcessing}
            title={
              item.requestMode === "form"
                ? "Abrir respostas enviadas pelo cliente"
                : !linkedDocument
                  ? "Reconcilia o documento no painel e dispara a IA"
                  : "Abrir leitura OCR e conferir dados antes de aprovar"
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
          {item.requestMode !== "form" && item.fileUrl && (
            <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={onOpenFile}>
              <FileText className="h-3.5 w-3.5" /> Ver arquivo
            </Button>
          )}
        </div>
      )}

      {isApproved && item.requestMode !== "form" && item.fileUrl && (
        <div className="flex flex-wrap items-center gap-1.5 pl-9">
          <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={onOpenFile}>
            <FileText className="h-3.5 w-3.5" /> Ver arquivo
          </Button>
        </div>
      )}

      {guaranteeConflictLabel && (
        <div className="ml-9 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-status-warning/25 bg-status-warning-soft/60 px-2.5 py-1.5 text-caption text-status-warning">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              Garantia ativa é <strong>{guaranteeConflictLabel}</strong> — item de fiador pode não ser necessário.
            </span>
          </span>
          <button
            type="button"
            onClick={onRemove}
            className="shrink-0 text-xs font-bold underline underline-offset-2 hover:opacity-80"
          >
            Remover do checklist
          </button>
        </div>
      )}

      {isRejected && item.rejectionReason && (
        <p className="ml-9 rounded-lg border border-status-critical/25 bg-status-critical-soft/50 px-2.5 py-1 text-caption font-medium text-status-critical">
          Motivo da recusa: {item.rejectionReason}
        </p>
      )}
    </div>
  );
}
