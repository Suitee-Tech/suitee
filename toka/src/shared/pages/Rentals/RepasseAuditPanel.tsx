import { clsx } from "clsx";
import { History, Download, CheckCircle2, Banknote } from "lucide-react";
import { Button } from "../../ui/button";
import { ExpandableSidePanel } from "../../components/ExpandableSidePanel";
import { formatCurrencyBRL } from "../../utils/format";

type RepasseAudit = {
  id: string;
  month: string;
  grossRent: number;
  adminFee: number;
  utilityDeductions: number;
  maintenanceDeductions: number;
  netRepasse: number;
  status: string;
  action: string | null;
  history?: { at: string; action: string; actor?: string; actor_label?: string; note?: string }[];
};

interface RepasseAuditPanelProps {
  auditTransfer: RepasseAudit;
  onClose: () => void;
  perms: { financeApproveTransfer: boolean };
  approveTransferMutation: { isPending: boolean };
  processTransferMutation: { isPending: boolean };
  resolveSentByLabel: (sentBy?: string | null) => { label: string; sublabel?: string };
  handleApproveRepasse: (id: string) => Promise<boolean>;
  handleProcessRepasse: (id: string) => void;
  handleDownloadRepasseReceipt: (id: string) => void;
}

export function RepasseAuditPanel({
  auditTransfer,
  onClose,
  perms,
  approveTransferMutation,
  processTransferMutation,
  resolveSentByLabel,
  handleApproveRepasse,
  handleProcessRepasse,
  handleDownloadRepasseReceipt,
}: RepasseAuditPanelProps) {
  const formatCurrency = (val: number) => formatCurrencyBRL(val);

  return (
    <ExpandableSidePanel
      open={true}
      onClose={onClose}
      defaultSize="xl"
      expandedSize="full"
      bgClass="bg-muted"
      renderHeader={({ expandButton, closeButton }) => (
        <div className="bg-card px-6 py-4 border-b border-border flex items-center justify-between z-10 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-status-info-soft text-status-info rounded-lg">
              <History className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-foreground">Histórico do Repasse</h2>
              <p className="text-sm text-muted-foreground">Competência {auditTransfer.month || '—'}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">{expandButton}{closeButton}</div>
        </div>
      )}
    >
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* Resumo financeiro */}
        <div className="bg-card p-5 rounded-xl border border-border shadow-sm grid grid-cols-2 gap-4">
          <div>
            <p className="text-caption text-muted-foreground uppercase tracking-wider mb-1">Bruto</p>
            <p className="text-sm font-bold text-foreground">{formatCurrency(auditTransfer.grossRent)}</p>
          </div>
          <div>
            <p className="text-caption text-muted-foreground uppercase tracking-wider mb-1">Taxa Admin.</p>
            <p className="text-sm font-bold text-status-critical">-{formatCurrency(auditTransfer.adminFee)}</p>
          </div>
          <div>
            <p className="text-caption text-muted-foreground uppercase tracking-wider mb-1">Deduções</p>
            <p className="text-sm font-bold text-status-critical">-{formatCurrency(auditTransfer.utilityDeductions + auditTransfer.maintenanceDeductions)}</p>
          </div>
          <div>
            <p className="text-caption text-muted-foreground uppercase tracking-wider mb-1">Líquido</p>
            <p className="text-lg font-bold text-status-ok">{formatCurrency(auditTransfer.netRepasse)}</p>
          </div>
          <div className="col-span-2">
            <p className="text-caption text-muted-foreground uppercase tracking-wider mb-1">Status</p>
            <span className={clsx(
              "inline-flex items-center gap-1.5 py-0.5 px-2 rounded-full text-caption font-bold border uppercase tracking-wider",
              auditTransfer.status === 'Processado'
                ? "bg-status-ok-soft text-status-ok border-status-ok/30"
                : auditTransfer.status === 'Aprovado'
                  ? "bg-status-info-soft text-status-info border-status-info/30"
                  : auditTransfer.status === 'Pendente'
                    ? "bg-status-warning-soft text-status-warning border-status-warning/30"
                    : "bg-muted text-muted-foreground border-border"
            )}>{auditTransfer.status}</span>
          </div>
        </div>

        {/* Ações rápidas */}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleDownloadRepasseReceipt(auditTransfer.id)}
          ><Download className="w-3.5 h-3.5" /> Baixar PDF</Button>
          {perms.financeApproveTransfer && auditTransfer.action === 'approve' && (
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                if (await handleApproveRepasse(auditTransfer.id)) onClose();
              }}
              disabled={approveTransferMutation.isPending}
              className="text-status-ok hover:text-status-ok bg-status-ok-soft hover:bg-status-ok/20 border-status-ok/30"
            ><CheckCircle2 className="w-3.5 h-3.5" /> Aprovar</Button>
          )}
          {perms.financeApproveTransfer && auditTransfer.action === 'process' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onClose();
                handleProcessRepasse(auditTransfer.id);
              }}
              disabled={processTransferMutation.isPending}
              className="text-status-ok hover:text-status-ok bg-status-ok-soft hover:bg-status-ok/20 border-status-ok/30"
            ><Banknote className="w-3.5 h-3.5" /> Processar com comprovante</Button>
          )}
        </div>

        {/* Timeline */}
        <div>
          <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
            <History className="w-4 h-4 text-primary-600" /> Linha do Tempo
            <span className="text-xs font-medium text-muted-foreground">({auditTransfer.history?.length ?? 0})</span>
          </h3>
          {(!auditTransfer.history || auditTransfer.history.length === 0) ? (
            <div className="bg-card border border-dashed border-border rounded-xl p-6 text-center text-xs text-muted-foreground">
              Sem histórico registrado para este repasse.
            </div>
          ) : (
            <div className="space-y-2">
              {[...auditTransfer.history]
                .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
                .map((entry, idx) => {
                  const at = entry.at ? new Date(entry.at) : null;
                  const resolved = resolveSentByLabel(entry.actor ? (entry.actor === 'system' ? 'system' : `user:${entry.actor}`) : null);
                  const actor = entry.actor_label
                    ? { label: entry.actor_label, sublabel: resolved.sublabel }
                    : resolved;
                  const actionLabel = entry.action === 'created' ? 'Criado'
                    : entry.action === 'approved' ? 'Aprovado'
                    : entry.action === 'processed' ? 'Processado'
                    : entry.action === 'cancelled' ? 'Cancelado'
                    : entry.action;
                  const dotColor = entry.action === 'processed' ? 'bg-status-ok'
                    : entry.action === 'approved' ? 'bg-status-info'
                    : entry.action === 'cancelled' ? 'bg-status-critical'
                    : 'bg-muted-foreground';
                  return (
                    <div key={`${entry.at}-${idx}`} className="bg-card border border-border p-4 rounded-xl shadow-sm">
                      <div className="flex items-start gap-3">
                        <div className={clsx("w-2 h-2 rounded-full mt-1.5 shrink-0", dotColor)} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="text-sm font-bold text-foreground">{actionLabel}</span>
                            <span className="text-caption text-muted-foreground">
                              {at ? at.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}
                            </span>
                          </div>
                          <p className="text-caption text-muted-foreground">Por: <span className="font-medium text-foreground">{actor.label}</span></p>
                          {entry.note && <p className="text-caption text-muted-foreground italic mt-1">{entry.note}</p>}
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      </div>
    </ExpandableSidePanel>
  );
}
