import { clsx } from "clsx";
import { Button } from "../../../../shared/ui/button";
import type { DealDTO } from "../../../../shared/services/deal.service";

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
  const latestProposal = proposals.length > 0 ? proposals[proposals.length - 1] : null;

  return (
    <div className="mt-3 p-4 bg-muted/50 border border-border rounded-2xl">
      {latestProposal ? (
        <div className="bg-card border border-border rounded-xl p-4 shadow-sm">
          <h4 className="text-sm font-bold text-foreground mb-2">Proposta Atual</h4>
          <div className="space-y-1 mb-4">
            <p className="text-label text-muted-foreground flex justify-between">
              <span>Valor:</span>
              <span className="font-semibold text-foreground">
                {latestProposal.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
              </span>
            </p>
            <p className="text-label text-muted-foreground flex justify-between">
              <span>Pagamento:</span>
              <span className="font-semibold text-foreground">{latestProposal.payment_method}</span>
            </p>
            <p className="text-label text-muted-foreground flex justify-between">
              <span>Status:</span>
              <span
                className={clsx(
                  "text-caption font-bold px-2 py-0.5 rounded",
                  proposalStatusConfig[latestProposal.status as ProposalStatus]?.className ?? "bg-muted text-foreground/80",
                )}
              >
                {proposalStatusConfig[latestProposal.status as ProposalStatus]?.label ?? latestProposal.status}
              </span>
            </p>
            {latestProposal.status === "COUNTER_OFFER" && latestProposal.counter_value != null && (
              <p className="text-label text-muted-foreground flex justify-between">
                <span>Contraproposta:</span>
                <span className="font-semibold text-status-warning">
                  {latestProposal.counter_value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                </span>
              </p>
            )}
            {latestProposal.notes && (
              <p className="text-xs text-muted-foreground mt-2 bg-muted/50 p-2 rounded-xl italic">
                "{latestProposal.notes}"
              </p>
            )}
          </div>

          {latestProposal.status === "ACCEPTED" ? (
            <div className="p-3 rounded-xl bg-status-ok-soft text-status-ok text-label font-semibold">
              Proposta aceita. A equipe foi notificada.
            </div>
          ) : latestProposal.status === "REJECTED" ? (
            <div className="p-3 rounded-xl bg-status-critical-soft text-status-critical text-label font-semibold">
              Proposta rejeitada. A equipe foi notificada.
            </div>
          ) : latestProposal.status === "SENT" || latestProposal.status === "COUNTER_OFFER" ? (
            <div className="flex gap-2">
              <Button
                onClick={() => onAcceptProposal(latestProposal.id)}
                disabled={isSubmittingProposal}
                className="flex-1 h-10 text-label font-bold text-white bg-status-ok rounded-xl hover:bg-status-ok/90 transition-colors"
              >
                {isSubmittingProposal ? "Aguarde..." : "Aceitar"}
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
                    <p className="text-label font-bold text-foreground">
                      {p.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                    </p>
                    <span
                      className={clsx(
                        "text-caption font-bold px-2 py-0.5 rounded",
                        proposalStatusConfig[p.status as ProposalStatus]?.className ?? "bg-muted text-foreground/80",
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
                      {p.counter_value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                    </p>
                  )}
                  {p.notes && (
                    <p className="text-xs text-muted-foreground mt-1 italic">"{p.notes}"</p>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
