import { useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, ShieldCheck } from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../../../../shared/ui/button";
import type { DealDTO, ChecklistItemDTO } from "../../../../shared/services/deal.service";
import type { PortalPartyFieldsUpdateRequest } from "../../services/portal.service";
import { getPortalAnalysisTrackingSummary } from "../../pages/PortalDealDetail.presentation";
import { ChecklistRow } from "./ChecklistRow";

type PortalChecklistFilter = "all" | "action" | "uploaded" | "approved";

function itemActionPriority(item: ChecklistItemDTO): number {
  if (item.status === "REJECTED") return 0;
  if (item.status === "PENDING") return 1;
  if (item.status === "UPLOADED") return 2;
  return 3;
}

export function StageAnalysis({
  deal,
  checklist,
  checklistError,
  onRetry,
  onUpload,
  onUpdatePartyFields,
}: {
  deal: DealDTO;
  checklist: ChecklistItemDTO[];
  checklistError: boolean;
  onRetry: () => void;
  onUpload: (id: string, file: File) => void;
  onUpdatePartyFields: (id: string, req: PortalPartyFieldsUpdateRequest) => Promise<void>;
}) {
  const [filter, setFilter] = useState<PortalChecklistFilter>("all");

  if (checklistError) {
    return (
      <div className="mt-3 flex items-start justify-between gap-3 rounded-2xl border border-status-warning/25 bg-status-warning-soft/60 p-4">
        <div className="flex min-w-0 items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold text-foreground">Documentos indisponíveis</p>
            <p className="mt-0.5 text-label text-muted-foreground">
              Não foi possível carregar as pendências desta análise.
            </p>
          </div>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onRetry} className="shrink-0 bg-card">
          Tentar novamente
        </Button>
      </div>
    );
  }

  const myPartyId = deal.my_party_id;
  const accessiblePartyIds = new Set<string>();
  if (myPartyId) {
    accessiblePartyIds.add(myPartyId);
    for (const party of deal.parties ?? []) {
      if (party.representation?.representative_party_id === myPartyId && party.id) {
        accessiblePartyIds.add(party.id);
      }
    }
  }
  const relevantItems = checklist
    .filter(
      (c) =>
        c.category === "financeiro" ||
        c.category === "pessoal" ||
        c.category === "imovel" ||
        c.category === "juridico" ||
        c.category === "outros",
    )
    .filter((c) => !c.party_id || !myPartyId || accessiblePartyIds.has(c.party_id))
    .sort((a, b) => itemActionPriority(a) - itemActionPriority(b));

  const tracking = getPortalAnalysisTrackingSummary(deal, relevantItems);

  if (relevantItems.length === 0) {
    const emptyLabel =
      deal.due_diligence?.status === "APPROVED" || deal.status === "CONTRACT" || deal.status === "CONVERTED"
        ? "Análise documental concluída."
        : deal.status === "ANALYSIS"
          ? "A documentação está em análise pela imobiliária."
          : "Aguardando documentos para iniciar a análise.";
    return (
      <div className="mt-3 p-3 bg-muted/50 rounded-2xl">
        <p className="text-label text-muted-foreground">{emptyLabel}</p>
      </div>
    );
  }

  const actionCount = tracking.rejected + tracking.pending;
  const filteredItems = relevantItems.filter((item) => {
    if (filter === "action") return item.status === "PENDING" || item.status === "REJECTED";
    if (filter === "uploaded") return item.status === "UPLOADED";
    if (filter === "approved") return item.status === "APPROVED";
    return true;
  });

  const headline =
    tracking.phase === "correction_needed"
      ? "Ajustes solicitados em seus documentos"
      : tracking.phase === "awaiting_client"
        ? `Falta enviar ${tracking.pending} ${tracking.pending === 1 ? "documento" : "documentos"}`
        : tracking.phase === "completed"
          ? "Documentação e análise concluídas"
          : "Documentos em conferência pela imobiliária";

  const subheadline =
    tracking.phase === "correction_needed"
      ? "Confira o motivo indicado nos itens em destaque e reenvie para continuar."
      : tracking.phase === "awaiting_client"
        ? "Envie os itens pendentes abaixo para liberar a conferência e o contrato."
        : tracking.phase === "completed"
          ? "Tudo aprovado por aqui. Seus documentos seguem disponíveis para consulta."
          : "Recebemos seus envios e nossa equipe está validando as informações e análises.";

  const pct = (value: number) => (tracking.total > 0 ? `${(value / tracking.total) * 100}%` : "0%");

  const steps = [
    {
      label: "1. Seus envios",
      done: tracking.pending === 0 && tracking.rejected === 0,
      active: tracking.pending > 0 || tracking.rejected > 0,
    },
    {
      label: "2. Conferência",
      done: tracking.approved === tracking.total && tracking.total > 0,
      active: tracking.uploaded > 0 && tracking.pending === 0 && tracking.rejected === 0,
    },
    {
      label: "3. Due Diligence",
      done: tracking.dueDiligenceStatus === "APPROVED" || deal.status === "CONTRACT" || deal.status === "CONVERTED",
      active:
        tracking.pending === 0 &&
        tracking.rejected === 0 &&
        tracking.dueDiligenceStatus !== "APPROVED" &&
        deal.status === "ANALYSIS",
    },
    {
      label: "4. Contrato",
      done: deal.status === "CONTRACT" || deal.status === "CONVERTED",
      active: false,
    },
  ];

  return (
    <div className="mt-3 space-y-3">
      <section className="rounded-2xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className={clsx(
                "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl",
                tracking.phase === "correction_needed"
                  ? "bg-status-critical-soft text-status-critical"
                  : tracking.phase === "awaiting_client"
                    ? "bg-status-warning-soft text-status-warning"
                    : tracking.phase === "completed"
                      ? "bg-status-ok-soft text-status-ok"
                      : "bg-status-info-soft text-status-info",
              )}
            >
              {tracking.phase === "completed" ? (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              ) : tracking.phase === "under_review" ? (
                <Clock className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">{headline}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{subheadline}</p>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-border bg-muted px-2.5 py-0.5 text-micro font-bold tabular-nums text-foreground">
            {`${tracking.approved}/${tracking.total} ${tracking.approved === 1 ? "aprovado" : "aprovados"}`}
          </span>
        </div>

        <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-muted">
          <span className="block bg-status-ok transition-all" style={{ width: pct(tracking.approved) }} />
          <span className="block bg-status-info transition-all" style={{ width: pct(tracking.uploaded) }} />
          <span className="block bg-status-critical transition-all" style={{ width: pct(tracking.rejected) }} />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {steps.map((step) => (
            <div
              key={step.label}
              className={clsx(
                "rounded-xl border px-2.5 py-1.5 text-micro font-semibold transition-colors",
                step.done
                  ? "border-status-ok/30 bg-status-ok-soft/60 text-status-ok"
                  : step.active
                    ? "border-primary/30 bg-primary/10 text-primary"
                    : "border-border/70 bg-muted/30 text-muted-foreground",
              )}
            >
              {step.done ? `✓ ${step.label}` : step.label}
            </div>
          ))}
        </div>

        {relevantItems.length > 2 && (
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border/70 pt-3">
            {[
              { id: "all" as const, label: `Todos (${relevantItems.length})` },
              { id: "action" as const, label: `A resolver (${actionCount})` },
              { id: "uploaded" as const, label: `Em análise (${tracking.uploaded})` },
              { id: "approved" as const, label: `Aprovados (${tracking.approved})` },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilter(chip.id)}
                className={clsx(
                  "rounded-full border px-2.5 py-1 text-micro font-bold transition-colors",
                  filter === chip.id
                    ? "border-primary/30 bg-primary/10 text-primary"
                    : "border-border bg-muted/40 text-muted-foreground hover:bg-muted",
                )}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </section>

      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-muted/30 p-4 text-center text-xs text-muted-foreground">
          Nenhum item com este filtro.{" "}
          <button type="button" onClick={() => setFilter("all")} className="font-bold text-primary hover:underline">
            Mostrar todos
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredItems.map((item) => (
            <ChecklistRow
              key={item.id}
              item={item}
              onUpload={onUpload}
              onUpdatePartyFields={onUpdatePartyFields}
              dealParties={deal.parties}
            />
          ))}
        </div>
      )}
    </div>
  );
}
