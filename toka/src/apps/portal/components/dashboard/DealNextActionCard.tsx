/**
 * DealNextActionCard — Exibe a próxima ação pendente do deal:
 * documentos pendentes e/ou contrato disponível.
 */
import { Link } from "react-router";
import { AlertCircle, ChevronRight, FileText, Clock, RefreshCw } from "lucide-react";
import { Button } from "../../../../shared/ui/button";
import type { DealDTO } from "../../../../shared/services/deal.service";

export interface DealNextActionCardProps {
  activeDeal: DealDTO;
  pendingDocs: number;
  isChecklistLoading: boolean;
  refreshChecklist: (dealId: string) => Promise<void>;
}

export function DealNextActionCard({
  activeDeal,
  pendingDocs,
  isChecklistLoading,
  refreshChecklist,
}: DealNextActionCardProps) {
  if (pendingDocs === 0 && activeDeal.status !== "CONTRACT") return null;

  return (
    <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
      <div className="flex items-center justify-between p-4 pb-3 border-b border-border">
        <h2 className="text-base font-bold text-foreground flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-status-warning" />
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
        {pendingDocs > 0 && (
          <Link
            to={"/portal/deals/" + activeDeal.id}
            className="flex items-center justify-between p-4 hover:bg-muted/50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-status-warning-soft flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4 text-status-warning" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  {pendingDocs} documento{pendingDocs > 1 ? "s" : ""} pendente{pendingDocs > 1 ? "s" : ""}
                </p>
                <p className="text-xs text-muted-foreground">Envie para avançar</p>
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
