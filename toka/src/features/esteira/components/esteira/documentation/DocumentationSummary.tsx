import { CheckCircle, Clock, Send, ShieldCheck } from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../../../../../shared/ui/button";
import type { DocumentChecklistItem } from "../../../../../shared/data";
import {
  CHECKLIST_STATUS_META,
  computeChecklistSummaryMetrics,
  type DocStatusFilter,
} from "./documentationUtils";

interface DocumentationSummaryProps {
  checklist: DocumentChecklistItem[];
  partiesCount: number;
  requestableTotal: number;
  activeFilter: DocStatusFilter;
  dueDiligenceApproved?: boolean;
  onFilter: (filter: DocStatusFilter) => void;
  onBatch: () => void;
  onGoToAnalysis?: () => void;
  onGoToSignature?: () => void;
}

/** Resumo consolidado da documentação com barra de progresso em base única e filtros claros. */
export function DocumentationSummary({
  checklist,
  partiesCount,
  requestableTotal,
  activeFilter,
  dueDiligenceApproved = false,
  onFilter,
  onBatch,
  onGoToAnalysis,
  onGoToSignature,
}: DocumentationSummaryProps) {
  if (checklist.length === 0) return null;

  const m = computeChecklistSummaryMetrics(checklist);
  const pct = (value: number) => (m.barTotal > 0 ? `${(value / m.barTotal) * 100}%` : "0%");
  const scopeLabel = m.usesRequiredScope ? "obrigatórios" : "documentos";

  const barBreakdown = [
    m.barApproved > 0 ? `${m.barApproved} aprovado${m.barApproved > 1 ? "s" : ""}` : null,
    m.barAnalysis > 0 ? `${m.barAnalysis} em análise` : null,
    m.barSolicited > 0 ? `${m.barSolicited} solicitado${m.barSolicited > 1 ? "s" : ""}` : null,
    m.barPending > 0 ? `${m.barPending} a solicitar` : null,
    m.barRejected > 0 ? `${m.barRejected} rejeitado${m.barRejected > 1 ? "s" : ""}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const allChips: Array<{ id: Exclude<DocStatusFilter, "all">; label: string; count: number; dot: string }> = [
    { id: "analysis", label: "Em análise", count: m.analysis, dot: CHECKLIST_STATUS_META.analysis.dot },
    { id: "rejected", label: m.rejected === 1 ? "Rejeitado" : "Rejeitados", count: m.rejected, dot: CHECKLIST_STATUS_META.rejected.dot },
    { id: "pending", label: "A solicitar", count: m.pending, dot: CHECKLIST_STATUS_META.pending.dot },
    { id: "solicited", label: m.solicited === 1 ? "Solicitado" : "Solicitados", count: m.solicited, dot: CHECKLIST_STATUS_META.solicited.dot },
    { id: "approved", label: m.approved === 1 ? "Aprovado" : "Aprovados", count: m.approved, dot: CHECKLIST_STATUS_META.approved.dot },
  ];
  const visibleChips = allChips.filter((chip) => chip.count > 0 || activeFilter === chip.id);

  return (
    <section
      className={clsx(
        "rounded-2xl border p-4 shadow-sm",
        m.complete ? "border-status-ok/30 bg-status-ok-soft" : "border-border bg-card",
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">
            Documentação do negócio
          </p>
          <h3 className="mt-0.5 text-title-lg font-bold text-foreground">
            {m.complete
              ? "Documentação obrigatória completa"
              : `${m.barApproved} de ${m.barTotal} ${scopeLabel} aprovados`}
          </h3>
          <p className="mt-0.5 text-caption text-muted-foreground">
            {m.total} {m.total === 1 ? "documento" : "documentos"}
            {m.usesRequiredScope && m.optionalCount > 0
              ? ` (${m.optionalCount} ${m.optionalCount === 1 ? "opcional" : "opcionais"})`
              : ""}
            {" · "}
            {partiesCount} {partiesCount === 1 ? "parte" : "partes"}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2">
          {requestableTotal > 0 ? (
            <Button size="sm" onClick={onBatch} className="gap-1.5">
              <Send className="h-3.5 w-3.5" /> Solicitar {requestableTotal}
            </Button>
          ) : m.analysis > 0 ? (
            <Button size="sm" variant="outline" onClick={() => onFilter("analysis")} className="gap-1.5">
              <Clock className="h-3.5 w-3.5" /> Conferir {m.analysis} em análise
            </Button>
          ) : m.complete && !dueDiligenceApproved && onGoToAnalysis ? (
            <Button size="sm" onClick={onGoToAnalysis} className="gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" /> Ir para Análise
            </Button>
          ) : m.complete && onGoToSignature ? (
            <Button size="sm" onClick={onGoToSignature} className="gap-1.5">
              <CheckCircle className="h-3.5 w-3.5" /> Ir para Assinatura
            </Button>
          ) : m.solicited > 0 ? (
            <Button variant="outline" size="sm" onClick={() => onFilter("solicited")} className="gap-1.5">
              <Clock className="h-3.5 w-3.5" /> Ver {m.solicited} {m.solicited === 1 ? "solicitado" : "solicitados"}
            </Button>
          ) : (
            <Button size="sm" disabled className="gap-1.5">
              <CheckCircle className="h-3.5 w-3.5" /> Tudo em dia
            </Button>
          )}
        </div>
      </div>

      <div
        className="mt-3.5 flex h-2 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`Progresso dos ${m.barTotal} ${scopeLabel}: ${barBreakdown}`}
      >
        <span className={clsx("block", CHECKLIST_STATUS_META.approved.bar)} style={{ width: pct(m.barApproved) }} />
        <span className={clsx("block", CHECKLIST_STATUS_META.analysis.bar)} style={{ width: pct(m.barAnalysis) }} />
        <span className={clsx("block", CHECKLIST_STATUS_META.solicited.bar)} style={{ width: pct(m.barSolicited) }} />
        <span className={clsx("block", CHECKLIST_STATUS_META.pending.bar)} style={{ width: pct(m.barPending) }} />
        <span className={clsx("block", CHECKLIST_STATUS_META.rejected.bar)} style={{ width: pct(m.barRejected) }} />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-micro text-muted-foreground">
        <span>
          Base: {m.barTotal} {scopeLabel}
          {barBreakdown ? ` · ${barBreakdown}` : ""}
        </span>
        {m.complete && !dueDiligenceApproved && onGoToAnalysis && (
          <button type="button" onClick={onGoToAnalysis} className="font-bold text-status-ok hover:underline">
            Abrir Análise →
          </button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar documentos por status">
        <button
          type="button"
          aria-pressed={activeFilter === "all"}
          onClick={() => onFilter("all")}
          className={clsx(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            activeFilter === "all"
              ? "border-primary bg-primary text-primary-foreground shadow-token-xs"
              : "border-border bg-card text-foreground/85 hover:bg-muted hover:text-foreground",
          )}
        >
          Todos {m.total}
        </button>
        {visibleChips.map((chip) => {
          const isActive = activeFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => onFilter(isActive ? "all" : chip.id)}
              className={clsx(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isActive
                  ? "border-primary bg-primary text-primary-foreground shadow-token-xs"
                  : "border-border bg-card text-foreground/85 hover:bg-muted hover:text-foreground",
              )}
            >
              <span
                className={clsx(
                  "h-1.5 w-1.5 rounded-full",
                  isActive ? "bg-primary-foreground" : chip.dot,
                )}
              />
              {chip.count} {chip.label}
            </button>
          );
        })}
      </div>

      {!m.complete && m.remaining > 0 && (
        <p className="mt-2.5 flex items-center gap-1.5 text-caption text-muted-foreground">
          <Clock className="h-3.5 w-3.5 shrink-0 text-status-warning" />
          <span>
            {m.remaining === 1 ? "Falta" : "Faltam"}{" "}
            <strong className="text-foreground">{m.remaining}</strong>{" "}
            {m.remaining === 1 ? (m.usesRequiredScope ? "obrigatório" : "documento") : scopeLabel}{" "}
            para concluir esta etapa
            {m.barAnalysis > 0 ? ` (${m.barAnalysis} aguardando sua conferência).` : "."}
          </span>
        </p>
      )}
      {m.complete && (
        <p className="mt-2.5 flex items-center gap-1.5 text-caption text-status-ok">
          <CheckCircle className="h-3.5 w-3.5 shrink-0" />
          <span>
            {dueDiligenceApproved
              ? "Documentação completa e análise aprovada — pronto para assinatura."
              : "Documentação obrigatória aprovada. Próximo passo: concluir a Análise (Due Diligence)."}
          </span>
        </p>
      )}
    </section>
  );
}
