import { useState, useMemo } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  X,
  Maximize2,
  Minimize2,
  FileText,
  Calendar,
  Copy,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Pencil,
  Send,
  Receipt,
  DollarSign,
  Home,
  User,
  Building2,
  ListTree,
  History as HistoryIcon,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Charge } from "../services/charge.service";
import { mapChargeStatus, availableChargeActions, ChargeAction } from "../utils/charge";

export { ChargeDetailDrawer, type ChargeDetailContractInfo } from "../../shared/components/ChargeDetailDrawer";

interface ChargeDetailContractInfoApp {
  id?: string;
  property_title?: string;
  client?: string;
}

interface ChargeDetailDrawerProps {
  charge: Charge | null;
  contract?: ChargeDetailContractInfoApp;
  // Resolvers opcionais — quando a UI tem CRMContext disponível, evita
  // exibir UUIDs crus na seção "Contraparte".
  ownerLabel?: string;
  tenantLabel?: string;
  propertyLabel?: string;
  onClose: () => void;
  onAction: (action: ChargeAction, charge: Charge) => void;
}

const formatBRL = (cents: number | undefined) => {
  if (cents === undefined || cents === null || isNaN(cents)) return "—";
  return cents.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
};

const formatDate = (iso?: string) => {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  } catch {
    return iso.split("T")[0];
  }
};

const formatDateTime = (iso?: string) => {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
};

const CHARGE_TYPE_LABEL: Record<string, string> = {
  RENT: "Aluguel",
  MAINTENANCE: "Manutenção",
  CONDOMINIO: "Condomínio",
  IPTU: "IPTU",
  FEE: "Taxa Administrativa",
  OTHER: "Outros",
  SALE: "Venda",
  UTILITY: "Concessionária",
};

const StatusPill = ({ status }: { status: string }) => {
  const label = mapChargeStatus(status);
  const style = useMemo(() => {
    switch (label) {
      case "Pago":
        return "bg-status-ok-soft text-status-ok border-status-ok/30";
      case "Em Atraso":
        return "bg-status-critical-soft text-status-critical border-status-critical/30";
      case "Cancelada":
        return "bg-muted text-muted-foreground border-border";
      default:
        return "bg-status-warning-soft text-status-warning border-status-warning/30";
    }
  }, [label]);
  const Icon = label === "Pago" ? CheckCircle2 : label === "Cancelada" ? XCircle : AlertTriangle;
  return (
    <span className={clsx("inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border", style)}>
      <Icon className="w-3.5 h-3.5" /> {label}
    </span>
  );
};

const ACTION_META: Record<ChargeAction, { label: string; icon: typeof DollarSign; variant?: "default" | "destructive" | "outline" | "warning" }> = {
  pay: { label: "Marcar Pago", icon: DollarSign, variant: "default" },
  edit: { label: "Editar", icon: Pencil, variant: "outline" },
  cancel: { label: "Cancelar", icon: XCircle, variant: "destructive" },
  notify: { label: "Notificar", icon: Send, variant: "outline" },
  receipt: { label: "Recibo", icon: Receipt, variant: "outline" },
};

function ChargeDetailDrawerApp({ charge, contract, ownerLabel, tenantLabel, propertyLabel, onClose, onAction }: ChargeDetailDrawerProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const copyId = () => {
    if (!charge?.id) return;
    navigator.clipboard.writeText(charge.id).then(() => toast.success("ID copiado"));
  };

  const actions = charge ? availableChargeActions(charge.status) : [];

  return (
    <AnimatePresence>
      {charge && (
        <>
          <motion.div
            key="charge-drawer-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-foreground/50 backdrop-blur-sm z-40"
          />
          <motion.div
            key="charge-drawer-panel"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 200 }}
            className={clsx(
              "fixed inset-y-0 right-0 bg-card shadow-2xl z-50 flex flex-col border-l border-border transition-[max-width] duration-300 ease-in-out",
              isExpanded ? "w-full max-w-full" : "w-full max-w-lg"
            )}
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-border flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-xl font-bold text-foreground flex items-center gap-2">
                  <FileText className="w-5 h-5 text-primary-600" />
                  Detalhes da Cobrança
                </h2>
                <button
                  type="button"
                  onClick={copyId}
                  className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors group"
                  title="Copiar ID"
                >
                  <span className="font-mono truncate max-w-[260px]">{charge.id}</span>
                  <Copy className="w-3 h-3 opacity-50 group-hover:opacity-100" />
                </button>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsExpanded((v) => !v)}
                  title={isExpanded ? "Recolher painel" : "Expandir painel"}
                >
                  {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                  <span className="hidden sm:inline">{isExpanded ? "Recolher" : "Expandir"}</span>
                </Button>
                <Button variant="ghost" size="icon" onClick={onClose} aria-label="Fechar">
                  <X className="w-5 h-5" />
                </Button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-muted-foreground mb-1">Descrição</p>
                  <p className="text-base font-bold text-foreground break-words">{charge.description || "(sem descrição)"}</p>
                </div>
                <StatusPill status={charge.status} />
              </div>

              {/* Key facts grid */}
              <div className="grid grid-cols-2 gap-4">
                <FactCell
                  icon={ListTree}
                  label="Tipo"
                  value={CHARGE_TYPE_LABEL[charge.type] || charge.type}
                />
                <FactCell
                  icon={FileText}
                  label="Contrato"
                  value={contract?.property_title || charge.contract_id || "Avulso"}
                />
                <FactCell
                  icon={Calendar}
                  label="Vencimento"
                  value={formatDate(charge.due_date)}
                />
                <FactCell
                  icon={Calendar}
                  label="Mês de Referência"
                  value={charge.reference_month || "—"}
                />
                {charge.paid_at && (
                  <FactCell
                    icon={CheckCircle2}
                    label="Data do Pagamento"
                    value={formatDateTime(charge.paid_at)}
                    accent="ok"
                  />
                )}
                {charge.payment_method && (
                  <FactCell
                    icon={DollarSign}
                    label="Método"
                    value={charge.payment_method.toUpperCase()}
                  />
                )}
              </div>

              {/* Value block */}
              <div className="bg-muted rounded-xl p-5 border border-border space-y-3">
                <RowKV label="Valor Original" value={formatBRL(charge.amount)} />
                {charge.late_fee > 0 && <RowKV label="Multa" value={formatBRL(charge.late_fee)} accent="warning" />}
                {charge.interest > 0 && <RowKV label="Juros" value={formatBRL(charge.interest)} accent="warning" />}
                {charge.discount > 0 && <RowKV label="Desconto" value={`- ${formatBRL(charge.discount)}`} accent="ok" />}
                <div className="h-px bg-border w-full" />
                <RowKV label="Total" value={formatBRL(charge.total_amount)} totalStyle />
                {charge.paid_amount !== undefined && (
                  <RowKV label="Pago" value={formatBRL(charge.paid_amount)} accent="ok" />
                )}
              </div>

              {/* Contraparte */}
              <Section title="Contraparte">
                <FactCell icon={User} label="Inquilino" value={tenantLabel || contract?.client || charge.tenant_party_id} />
                <FactCell icon={Home} label="Imóvel" value={propertyLabel || contract?.property_title || charge.property_id} />
                <FactCell icon={Building2} label="Proprietário" value={ownerLabel || charge.owner_id} />
              </Section>

              {/* Line items */}
              {charge.line_items && charge.line_items.length > 0 && (
                <Section title="Composição (Line Items)">
                  <div className="rounded-xl border border-border overflow-hidden">
                    {charge.line_items.map((li, i) => (
                      <div
                        key={`${li.source_id || i}-${li.description}`}
                        className={clsx(
                          "flex items-center justify-between px-3 py-2 text-sm",
                          i !== 0 && "border-t border-border"
                        )}
                      >
                        <span className="text-foreground">{li.description}</span>
                        <span className="font-mono font-bold text-foreground">{formatBRL(li.amount_cents / 100)}</span>
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              {/* Reminders */}
              {charge.reminders_sent && charge.reminders_sent.length > 0 && (
                <Section title={`Lembretes Enviados (${charge.reminders_sent.length})`}>
                  <div className="space-y-2">
                    {charge.reminders_sent.map((r, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                        <HistoryIcon className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <div>
                          <span className="font-bold text-foreground">{formatDateTime(r.sent_at)}</span>
                          {r.channels?.length > 0 && <span> · {r.channels.join(", ")}</span>}
                          {r.sent_by_label && <span> · por {r.sent_by_label}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              {/* Metadados */}
              <Section title="Metadados">
                <FactCell icon={Calendar} label="Criado em" value={formatDateTime(charge.created_at)} />
                <FactCell icon={Calendar} label="Atualizado em" value={formatDateTime(charge.updated_at)} />
              </Section>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-border bg-muted/30 flex items-center justify-between flex-wrap gap-2">
              <Button variant="ghost" onClick={onClose}>
                Fechar
              </Button>
              <div className="flex items-center gap-2 flex-wrap justify-end">
                {actions.length === 0 ? (
                  <span className="text-xs text-muted-foreground italic">Nenhuma ação disponível para este status</span>
                ) : (
                  actions.map((a) => {
                    const meta = ACTION_META[a];
                    const Icon = meta.icon;
                    return (
                      <Button
                        key={a}
                        variant={meta.variant || "default"}
                        size="sm"
                        onClick={() => onAction(a, charge)}
                      >
                        <Icon className="w-4 h-4" /> {meta.label}
                      </Button>
                    );
                  })
                )}
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

void ChargeDetailDrawerApp;

function FactCell({
  icon: Icon,
  label,
  value,
  accent,
}: {
  icon: typeof DollarSign;
  label: string;
  value: React.ReactNode;
  accent?: "ok" | "warning" | "critical";
}) {
  const color =
    accent === "ok"
      ? "text-status-ok"
      : accent === "warning"
      ? "text-status-warning"
      : accent === "critical"
      ? "text-status-critical"
      : "text-foreground";
  return (
    <div>
      <p className="text-xs font-bold text-muted-foreground mb-1">{label}</p>
      <div className={clsx("flex items-center gap-2 text-sm font-bold", color)}>
        <Icon className={clsx("w-4 h-4 shrink-0", accent ? color : "text-primary-600")} />
        <span className="truncate" title={typeof value === "string" ? value : undefined}>{value || "—"}</span>
      </div>
    </div>
  );
}

function RowKV({
  label,
  value,
  accent,
  totalStyle,
}: {
  label: string;
  value: React.ReactNode;
  accent?: "ok" | "warning";
  totalStyle?: boolean;
}) {
  const color = accent === "ok" ? "text-status-ok" : accent === "warning" ? "text-status-warning" : "text-foreground";
  return (
    <div className={clsx("flex justify-between items-center", totalStyle ? "text-base" : "text-sm")}>
      <span className={clsx(totalStyle ? "font-bold text-foreground" : "text-muted-foreground")}>{label}</span>
      <span className={clsx("font-bold", totalStyle ? "text-primary-600 text-xl" : color)}>{value}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">{title}</h3>
      <div className="grid grid-cols-2 gap-4">{children}</div>
    </div>
  );
}
