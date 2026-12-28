import { CheckCircle2, Clock, Loader2 } from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../../../../shared/ui/button";
import type { DealDTO } from "../../../../shared/services/deal.service";
import { ProposalNotesContent } from "../../../../shared/components/proposals/ProposalNotesContent";
import { getProposalAcceptanceSummary } from "../../lib/proposalAcceptance";
import {
  formatPortalDateTime,
  sortProposalsNewestFirst,
} from "../../pages/PortalDealDetail.presentation";

function formatDate(date: string | Date | undefined): string {
  if (!date) return "";
  try {
    return new Date(date).toLocaleDateString("pt-BR");
  } catch {
    return String(date);
  }
}

const proposalStatusConfig = {
  DRAFT: { label: "Rascunho", className: "bg-muted text-foreground/80" },
  SENT: { label: "Enviada", className: "bg-status-info-soft text-status-info" },
  ACCEPTED: { label: "Aceita", className: "bg-status-ok-soft text-status-ok" },
  REJECTED: { label: "Rejeitada", className: "bg-status-critical-soft text-status-critical" },
  COUNTER_OFFER: { label: "Contraproposta", className: "bg-status-warning-soft text-status-warning" },
} as const;

type ProposalStatus = keyof typeof proposalStatusConfig;

export function StageProposal({
  deal,
  onAcceptProposal,
  onRejectProposal,
  isSubmittingProposal,
}: {
  deal: DealDTO;
  onAcceptProposal: (id: string) => void;
  onRejectProposal: (id: string) => void;
  isSubmittingProposal: boolean;
}) {
  const proposals = deal.proposals || [];
  const latestProposal = proposals.length > 0 ? sortProposalsNewestFirst(proposals)[0] : null;
  const acceptance = getProposalAcceptanceSummary(latestProposal, deal);
  const isRequiredParty = acceptance.partyStatuses.some((p) => p.isMe);
  const canRespond =
    latestProposal != null &&
    (latestProposal.status === "SENT" || latestProposal.status === "COUNTER_OFFER") &&
    isRequiredParty &&
    !acceptance.myAccepted;
  const progressPercent =
    acceptance.requiredCount > 0
      ? Math.round((acceptance.acceptedCount / acceptance.requiredCount) * 100)
      : 0;

  return (
    <div className="mt-3 p-4 bg-muted/50 border border-border rounded-2xl">
      {latestProposal ? (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-foreground">Proposta Atual</h4>
            <span
              className={clsx(
                "text-caption font-bold px-2.5 py-0.5 rounded-full",
                proposalStatusConfig[latestProposal.status as ProposalStatus]?.className ??
                  "bg-muted text-foreground/80",
              )}
            >
              {proposalStatusConfig[latestProposal.status as ProposalStatus]?.label ??
                latestProposal.status}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-muted/40 border border-border/70 p-3">
            <div>
              <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">
                Valor
              </p>
              <p className="text-base font-bold text-foreground tabular-nums mt-0.5">
                {latestProposal.value.toLocaleString("pt-BR", {
                  style: "currency",
                  currency: "BRL",
                })}
              </p>
            </div>
            <div>
              <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">
                Pagamento
              </p>
              <p className="text-sm font-semibold text-foreground mt-0.5">
                {latestProposal.payment_method}
              </p>
            </div>
            {latestProposal.status === "COUNTER_OFFER" && latestProposal.counter_value != null && (
              <div className="sm:col-span-2 pt-2 border-t border-border/70 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Contraproposta</span>
                <span className="text-sm font-bold text-status-warning tabular-nums">
                  {latestProposal.counter_value.toLocaleString("pt-BR", {
                    style: "currency",
                    currency: "BRL",
                  })}
                </span>
              </div>
            )}
          </div>

          {latestProposal.notes && (
            <div>
              <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground mb-1.5">
                Condições da proposta
              </p>
              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <ProposalNotesContent
                  notes={latestProposal.notes}
                  collapsible
                  defaultExpanded
                  collapseLength={700}
                />
              </div>
            </div>
          )}

          {acceptance.requiredCount > 0 && (
            <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-foreground">Aceite das partes</p>
                <span className="text-caption font-semibold text-muted-foreground tabular-nums">
                  {acceptance.acceptedCount} de {acceptance.requiredCount}{" "}
                  {acceptance.acceptedCount === 1 ? "confirmou" : "confirmaram"}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={clsx(
                    "h-full rounded-full transition-all duration-300",
                    acceptance.allAccepted ? "bg-status-ok" : "bg-primary",
                  )}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <ul className="space-y-1.5">
                {acceptance.partyStatuses.map((party) => {
                  const acceptedLabel = party.acceptedAt
                    ? formatPortalDateTime(party.acceptedAt)
                    : null;
                  return (
                    <li
                      key={party.partyId}
                      className={clsx(
                        "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs border",
                        party.accepted
                          ? "border-status-ok/25 bg-status-ok-soft/40"
                          : "border-border/70 bg-card",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-foreground truncate">{party.name}</span>
                          {party.isMe && (
                            <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-micro font-bold text-primary">
                              Você
                            </span>
                          )}
                        </div>
                        <p className="text-micro text-muted-foreground">
                          {party.roleLabel}
                          {acceptedLabel ? ` · Aceitou em ${acceptedLabel}` : ""}
                        </p>
                      </div>
                      {party.accepted ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-status-ok-soft px-2 py-0.5 text-micro font-bold text-status-ok shrink-0">
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> Aceitou
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-status-warning-soft px-2 py-0.5 text-micro font-bold text-status-warning shrink-0">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          {party.isMe ? "Sua resposta" : "Aguardando"}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {acceptance.allAccepted || latestProposal.status === "ACCEPTED" ? (
            <div
              role="status"
              className="flex items-start gap-3 p-3.5 rounded-xl border border-status-ok/30 bg-status-ok-soft text-status-ok"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-bold">Proposta aceita por todas as partes</p>
                <p className="text-xs text-foreground/80 mt-0.5">
                  A equipe foi notificada e preparará a próxima etapa com base nos valores e condições acordados.
                </p>
              </div>
            </div>
          ) : acceptance.myAccepted &&
            (latestProposal.status === "SENT" || latestProposal.status === "COUNTER_OFFER") ? (
            <div
              role="status"
              className="flex items-start gap-3 p-3.5 rounded-xl border border-status-ok/30 bg-status-ok-soft/80 text-foreground"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-status-ok" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-status-ok">Seu aceite foi registrado</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {acceptance.pendingNames.length > 0
                    ? `Aguardando a confirmação de ${acceptance.pendingNames.join(", ")} para concluir esta proposta.`
                    : "A equipe foi notificada e acompanha a confirmação das demais partes."}
                </p>
              </div>
            </div>
          ) : latestProposal.status === "REJECTED" ? (
            <div className="p-3 rounded-xl bg-status-critical-soft text-status-critical text-label font-semibold">
              Proposta rejeitada. A equipe foi notificada.
            </div>
          ) : canRespond ? (
            <div className="space-y-2 pt-1">
              <p className="text-xs text-muted-foreground">
                Revise o valor e as condições acima antes de confirmar seu aceite.
              </p>
              <div className="flex gap-2">
                <Button
                  onClick={() => onAcceptProposal(latestProposal.id)}
                  disabled={isSubmittingProposal}
                  className="flex-1 h-10 text-label font-bold text-white bg-status-ok rounded-xl hover:bg-status-ok/90 transition-colors gap-1.5"
                >
                  {isSubmittingProposal ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      Registrando aceite...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      Aceitar proposta
                    </>
                  )}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => onRejectProposal(latestProposal.id)}
                  disabled={isSubmittingProposal}
                  className="flex-1 h-10 text-label font-bold text-foreground/80 rounded-xl border-border hover:bg-muted/50 transition-colors"
                >
                  Contraproposta
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-label text-muted-foreground">Aguardando o envio da primeira proposta.</p>
      )}

      {proposals.length > 0 && (
        <div className="mt-3 space-y-2">
          <p className="text-xs font-bold text-foreground/80">Histórico</p>
          <div className="space-y-2">
            {proposals
              .slice()
              .reverse()
              .map((p, idx) => (
                <div key={p.id ?? idx} className="bg-card border border-border rounded-xl p-3 shadow-sm">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-label font-bold text-foreground tabular-nums">
                      {p.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                    </p>
                    <span
                      className={clsx(
                        "text-caption font-bold px-2 py-0.5 rounded",
                        proposalStatusConfig[p.status as ProposalStatus]?.className ??
                          "bg-muted text-foreground/80",
                      )}
                    >
                      {proposalStatusConfig[p.status as ProposalStatus]?.label ?? p.status}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {p.payment_method} · {formatDate(p.created_at)}
                  </p>
                  {p.status === "COUNTER_OFFER" && p.counter_value != null && (
                    <p className="text-xs font-semibold text-status-warning mt-1">
                      Contraproposta:{" "}
                      {p.counter_value.toLocaleString("pt-BR", {
                        style: "currency",
                        currency: "BRL",
                      })}
                    </p>
                  )}
                  {p.notes && (
                    <div className="mt-2 rounded-lg border border-border/70 bg-muted/30 p-2.5">
                      <ProposalNotesContent
                        notes={p.notes}
                        collapsible
                        defaultExpanded={false}
                        collapseLength={180}
                      />
                    </div>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
