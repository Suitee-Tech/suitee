import { clsx } from "clsx";
import { History, Bell, Send, CheckCircle2 } from "lucide-react";
import { Button } from "../../ui/button";
import { ExpandableSidePanel } from "../../components/ExpandableSidePanel";
import { formatISODateBR } from "../../utils/format";

type ChargeAudit = {
  id: string;
  description: string;
  value: number;
  dueDate: string;
  status: string;
  referenceMonth: string;
  _source: 'charge' | 'transaction';
  _canNotify: boolean;
  _canMarkPaid: boolean;
  remindersSent: { sent_at: string; channels: string[]; recipient?: string; sent_by?: string; sent_by_label?: string }[];
};

interface ChargeAuditPanelProps {
  auditCharge: ChargeAudit;
  onClose: () => void;
  perms: { chargesWrite: boolean; financeWrite: boolean };
  notifyChargeMutation: { isPending: boolean };
  resolveSentByLabel: (sentBy?: string | null) => { label: string; sublabel?: string };
  handleSendChargeReminder: (id: string) => void;
  handleMarkAsPaid: (id: string) => void;
  formatCurrency: (val: number) => string;
}

export function ChargeAuditPanel({
  auditCharge,
  onClose,
  perms,
  notifyChargeMutation,
  resolveSentByLabel,
  handleSendChargeReminder,
  handleMarkAsPaid,
  formatCurrency,
}: ChargeAuditPanelProps) {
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
              <h2 className="text-lg font-bold text-foreground">Histórico da Cobrança</h2>
              <p className="text-sm text-muted-foreground">{auditCharge.description}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">{expandButton}{closeButton}</div>
        </div>
      )}
    >
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* Resumo */}
        <div className="bg-card p-5 rounded-xl border border-border shadow-sm grid grid-cols-2 gap-4">
          <div>
            <p className="text-caption text-muted-foreground uppercase tracking-wider mb-1">Valor</p>
            <p className="text-lg font-bold text-foreground">{formatCurrency(auditCharge.value || 0)}</p>
          </div>
          <div>
            <p className="text-caption text-muted-foreground uppercase tracking-wider mb-1">Vencimento</p>
            <p className="text-sm font-bold text-foreground">{formatISODateBR(auditCharge.dueDate) || auditCharge.dueDate}</p>
          </div>
          <div>
            <p className="text-caption text-muted-foreground uppercase tracking-wider mb-1">Status</p>
            <span className={clsx(
              "inline-flex items-center gap-1.5 py-0.5 px-2 rounded-full text-caption font-bold border uppercase tracking-wider",
              auditCharge.status === 'Pago' ? "bg-status-ok-soft text-status-ok border-status-ok/30" :
              auditCharge.status === 'A Vencer' ? "bg-status-info-soft text-status-info border-status-info/30" :
              auditCharge.status === 'Em Atraso' ? "bg-status-critical-soft text-status-critical border-status-critical/30" :
              auditCharge.status === 'Parcial' ? "bg-status-warning-soft text-status-warning border-status-warning/30" :
              "bg-muted text-muted-foreground border-border"
            )}>{auditCharge.status}</span>
          </div>
          <div>
            <p className="text-caption text-muted-foreground uppercase tracking-wider mb-1">Referência</p>
            <p className="text-sm font-bold text-foreground">{auditCharge.referenceMonth || '—'}</p>
          </div>
        </div>

        {/* Ações disponíveis no painel */}
        <div className="flex flex-wrap gap-2">
          {auditCharge._source === 'charge' && (
            <>
              {perms.chargesWrite && auditCharge._canNotify && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleSendChargeReminder(auditCharge.id)}
                  loading={notifyChargeMutation.isPending}
                  loadingText="Enviando…"
                ><Send className="w-3.5 h-3.5" /> Enviar Lembrete Agora</Button>
              )}
              {perms.financeWrite && auditCharge._canMarkPaid && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleMarkAsPaid(auditCharge.id)}
                  className="text-status-ok hover:text-status-ok bg-status-ok-soft hover:bg-status-ok/20 border-status-ok/30"
                ><CheckCircle2 className="w-3.5 h-3.5" /> Dar Baixa</Button>
              )}
            </>
          )}
        </div>

        {/* Timeline de lembretes */}
        <div>
          <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
            <Bell className="w-4 h-4 text-primary-600" /> Lembretes Enviados
            <span className="text-xs font-medium text-muted-foreground">({auditCharge.remindersSent.length})</span>
          </h3>
          {auditCharge.remindersSent.length === 0 ? (
            <div className="bg-card border border-dashed border-border rounded-xl p-6 text-center text-xs text-muted-foreground">
              Nenhum lembrete enviado para esta cobrança ainda.
            </div>
          ) : (
            <div className="space-y-2">
              {[...auditCharge.remindersSent]
                .sort((a, b) => (b.sent_at ?? '').localeCompare(a.sent_at ?? ''))
                .map((entry, idx) => {
                  // Prefer the snapshot label stamped at dispatch time over a live
                  // lookup. Falls back to the resolver when the entry pre-dates the
                  // label rollout (or when an integration writes a typed token only).
                  const resolved = resolveSentByLabel(entry.sent_by);
                  const actor = entry.sent_by_label
                    ? { label: entry.sent_by_label, sublabel: resolved.sublabel }
                    : resolved;
                  const sentAt = entry.sent_at ? new Date(entry.sent_at) : null;
                  return (
                    <div key={`${entry.sent_at}-${idx}`} className="bg-card border border-border p-4 rounded-xl shadow-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <span className="text-xs font-bold text-foreground">
                              {sentAt ? sentAt.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}
                            </span>
                            {entry.channels.map((ch) => (
                              <span key={ch} className="text-caption font-semibold text-primary-700 bg-primary-50 px-2 py-0.5 rounded-full border border-primary-200 uppercase tracking-wider">{ch}</span>
                            ))}
                          </div>
                          {entry.recipient && (
                            <p className="text-caption text-muted-foreground truncate">Para: <span className="font-medium text-foreground">{entry.recipient}</span></p>
                          )}
                          <p className="text-caption text-muted-foreground mt-1">
                            Disparado por: <span className="font-medium text-foreground">{actor.label}</span>
                            {actor.sublabel && <span className="text-muted-foreground italic ml-1">— {actor.sublabel}</span>}
                          </p>
                        </div>
                        <div className="text-muted-foreground shrink-0 mt-1">
                          <Bell className="w-4 h-4" />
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
