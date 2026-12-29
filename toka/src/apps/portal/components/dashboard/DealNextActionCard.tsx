/**
 * DealNextActionCard — Exibe a próxima ação pendente do deal:
 * documentos pendentes e/ou contrato disponível.
 */
import { Link } from "react-router";
import { AlertCircle, ChevronRight, FileText, Clock, RefreshCw } from "lucide-react";
import { Button } from "../../../../shared/ui/button";
import { formatCount } from "../../../../shared/utils/format";
import type { DealDTO } from "../../../../shared/services/deal.service";

export interface DealNextActionCardProps {
  activeDeal: DealDTO;
  pendingDocs: number;
  rejectedDocs?: number;
  isChecklistLoading: boolean;
  refreshChecklist: (dealId: string) => Promise<void>;
}

export function DealNextActionCard({
  activeDeal,
  pendingDocs,
  rejectedDocs = 0,
  isChecklistLoading,
  refreshChecklist,
}: DealNextActionCardProps) {
  const hasPendingProposal =
    activeDeal.status === "PROPOSAL" &&
    (activeDeal.proposals ?? []).some((p) => p.status === "SENT" || p.status === "COUNTER_OFFER");
  if (pendingDocs === 0 && activeDeal.status !== "CONTRACT" && !hasPendingProposal) return null;

  const docsLabel =
    rejectedDocs > 0
      ? pendingDocs > rejectedDocs
        ? `${rejectedDocs} para corrigir e ${formatCount(pendingDocs - rejectedDocs, "pendente", "pendentes")}`
        : `${formatCount(rejectedDocs, "documento precisa", "documentos precisam")} de correção`
      : formatCount(pendingDocs, "documento pendente", "documentos pendentes");
  const docsHint = rejectedDocs > 0 ? "Veja o motivo e reenvie para avançar" : "Envie para avançar na análise";

  return (
    <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
      <div className="flex items-center justify-between p-4 pb-3 border-b border-border">
        <h2 className="text-base font-bold text-foreground flex items-center gap-2">
          <AlertCircle className={`w-4 h-4 ${rejectedDocs > 0 ? "text-status-critical" : "text-status-warning"}`} />
          Sua próxima ação
        </h2>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (!activeDeal?.id) return;
            refreshChecklist(activeDeal.id).catch(() => {});
          }}
          disabled={isChecklistLoading}
          className="text-xs font-semibold text-muted-foreground h-7 px-2"
        >
          <RefreshCw className="w-3 h-3 mr-1" />
          {isChecklistLoading ? "Atualizando..." : "Atualizar"}
        </Button>
      </div>
      <div className="divide-y divide-border">
        {hasPendingProposal && (
          <Link
            to={`/portal/deals/${activeDeal.id}?etapa=PROPOSAL`}
            className="flex items-center justify-between p-4 hover:bg-muted/50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-status-info-soft flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 text-status-info" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">Proposta aguardando retorno</p>
                <p className="text-xs text-muted-foreground">Revise valores e condições para avançar</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground/60 shrink-0" />
          </Link>
        )}

        {pendingDocs > 0 && (
          <Link
            to={`/portal/deals/${activeDeal.id}?etapa=ANALYSIS`}
            className="flex items-center justify-between p-4 hover:bg-muted/50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${rejectedDocs > 0 ? "bg-status-critical-soft" : "bg-status-warning-soft"}`}>
                <FileText className={`w-4 h-4 ${rejectedDocs > 0 ? "text-status-critical" : "text-status-warning"}`} />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">{docsLabel}</p>
                <p className="text-xs text-muted-foreground">{docsHint}</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground/60 shrink-0" />
          </Link>
        )}

        {activeDeal.status === "CONTRACT" && (
          <Link
            to={"/portal/deals/" + activeDeal.id}
            className="flex items-center justify-between p-4 hover:bg-muted/50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 text-primary" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">Contrato disponível</p>
                <p className="text-xs text-muted-foreground">Pronto para assinatura</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground/60 shrink-0" />
          </Link>
        )}
      </div>
    </div>
  );
}
