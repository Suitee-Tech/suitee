import { CheckCircle2, Lock, Send } from "lucide-react";
import type { DealGuarantee, GuaranteeWorkflowStatus } from "../../../../../shared/services/guarantee.service";
import {
  formatGuaranteeStatusLabel,
  formatGuaranteeTypeLabel,
} from "../../../../../shared/components/contracts/ContractGuaranteeCard";
import { Button } from "../../../../../shared/ui/button";
import { NativeSelect } from "../../../../../shared/ui/native-select";
import { WORKFLOW_STATUS_OPTIONS } from "./guaranteeFormState";

interface GuaranteeWorkflowPanelProps {
  active: DealGuarantee | null;
  history: DealGuarantee[];
  showWorkflow: boolean;
  showHistory: boolean;
  canWrite: boolean;
  canApprove: boolean;
  workflowBusy: boolean;
  validNextStatuses: GuaranteeWorkflowStatus[];
  canActivateNow: boolean;
  canSubmitProviderNow: boolean;
  nextStatus: GuaranteeWorkflowStatus;
  onChangeNextStatus: (status: GuaranteeWorkflowStatus) => void;
  statusNote: string;
  onChangeStatusNote: (note: string) => void;
  bureauDoc: string;
  onChangeBureauDoc: (doc: string) => void;
  onSubmitProvider: () => void;
  onActivate: () => void;
  onTransition: () => void;
  onBureauCheck: () => void;
}

function formatInactivatedReason(reason?: string): string {
  if (!reason) return "";
  const normalized = reason.trim();
  if (normalized.startsWith("replaced_by_")) {
    const nextType = normalized.slice("replaced_by_".length);
    return `Substituída por ${formatGuaranteeTypeLabel(nextType)}`;
  }
  return normalized.replace(/_/g, " ");
}

export function GuaranteeWorkflowPanel({
  active,
  history,
  showWorkflow,
  showHistory,
  canWrite,
  canApprove,
  workflowBusy,
  validNextStatuses,
  canActivateNow,
  canSubmitProviderNow,
  nextStatus,
  onChangeNextStatus,
  statusNote,
  onChangeStatusNote,
  bureauDoc,
  onChangeBureauDoc,
  onSubmitProvider,
  onActivate,
  onTransition,
  onBureauCheck,
}: GuaranteeWorkflowPanelProps) {
  return (
    <>
      {active && showWorkflow && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
              Ações manuais da garantia (Fase 1)
            </h4>
            <span className="inline-flex items-center gap-1 text-micro text-muted-foreground">
              <Lock className="size-3" /> Notas internas e bureau nunca aparecem no portal do cliente
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={workflowBusy || !canWrite || !canSubmitProviderNow}
              onClick={onSubmitProvider}
            >
              <Send className="size-3.5" />
              Enviar para análise (manual)
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={workflowBusy || !canWrite || !canActivateNow || !canApprove}
              title={!canApprove ? "Requer alçada de aprovação" : !canActivateNow ? "Indisponível para o status atual" : undefined}
              onClick={onActivate}
            >
              <CheckCircle2 className="size-3.5" />
              Ativar garantia
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-xs font-semibold text-foreground">Atualizar status</p>
              <NativeSelect
                value={nextStatus}
                onChange={(e) => onChangeNextStatus(e.target.value as GuaranteeWorkflowStatus)}
                disabled={workflowBusy || !canWrite}
              >
                {WORKFLOW_STATUS_OPTIONS.map((opt) => {
                  const allowedTransition = validNextStatuses.includes(opt.value);
                  return (
                    <option
                      key={opt.value}
                      value={opt.value}
                      disabled={!allowedTransition || Boolean(opt.approverOnly && !canApprove)}
                    >
                      {opt.label}
                      {opt.approverOnly && !canApprove
                        ? " (requer alçada de aprovação)"
                        : !allowedTransition
                          ? " (transição indisponível)"
                          : ""}
                    </option>
                  );
                })}
              </NativeSelect>
              {(nextStatus === "APROVADA_COM_RESSALVA" || nextStatus === "RECUSADA") && (
                <input
                  type="text"
                  value={statusNote}
                  onChange={(e) => onChangeStatusNote(e.target.value)}
                  disabled={workflowBusy || !canWrite}
                  placeholder={nextStatus === "RECUSADA" ? "Motivo interno (oculto no portal)" : "Descrição da ressalva"}
                  className="w-full rounded-lg border border-border bg-card px-3 py-1.5 text-xs"
                />
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={workflowBusy || !canWrite || !validNextStatuses.includes(nextStatus)}
                onClick={onTransition}
              >
                Aplicar status
              </Button>
            </div>

            <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-xs font-semibold text-foreground">Consulta de bureau (manual)</p>
              <input
                type="text"
                value={bureauDoc}
                onChange={(e) => onChangeBureauDoc(e.target.value)}
                disabled={workflowBusy || !canWrite}
                placeholder="CPF/CNPJ consultado (opcional)"
                className="w-full rounded-lg border border-border bg-card px-3 py-1.5 text-xs"
              />
              <Button type="button" size="sm" variant="outline" disabled={workflowBusy || !canWrite} onClick={onBureauCheck}>
                Registrar consulta
              </Button>
            </div>
          </div>
        </div>
      )}

      {showHistory && history.length > 0 && (
        <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Histórico de garantias anteriores
          </h4>
          <ul className="space-y-1.5 text-xs">
            {history.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-card px-3 py-2">
                <span className="font-medium text-foreground">
                  {formatGuaranteeTypeLabel(item.type, item.subtype)}
                </span>
                <span className="text-muted-foreground">
                  {formatGuaranteeStatusLabel(item.workflow_status)}
                  {item.inactivated_reason ? ` · ${formatInactivatedReason(item.inactivated_reason)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
