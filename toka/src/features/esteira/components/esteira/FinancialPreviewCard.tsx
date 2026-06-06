import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Calendar, Coins, Receipt, TrendingUp, Users } from "lucide-react";
import { financialPreviewService, FinancialPreview } from "../../../../shared/services/financialPreview.service";
import { formatMoneyBR } from "../../../../shared/utils/format";

interface FinancialPreviewCardProps {
 dealId: string;
 // Quando contractId existe, prefere a query por contrato (datas finais).
 contractId?: string;
}

/**
 * FinancialPreviewCard renderiza a projeção do ciclo financeiro de um
 * deal/contrato ANTES da assinatura: charges previstas, commissions
 * por broker, transfers mensais ao proprietário e totais.
 *
 * Não persiste nada — só consome /financial-preview/deals/:id (ou
 * /contracts/:id). Mesmo input → mesma saída (idempotente em leitura).
 * O backend reusa as funções puras buildCharges +
 * ResolveBrokerCommissionShares, então o que aparece aqui é
 * literalmente o que será materializado no contract.signed.
 */
export function FinancialPreviewCard({ dealId, contractId }: FinancialPreviewCardProps) {
 const { data, isLoading, isError, error } = useQuery<FinancialPreview>({
 queryKey: ["financial-preview", contractId ? { contractId } : { dealId }],
 queryFn: () => (contractId
 ? financialPreviewService.getByContract(contractId)
 : financialPreviewService.getByDeal(dealId)),
 staleTime: 30_000,
 // Don't retry a gateway timeout/overload — surface the error fast instead
 // of leaving "Calculando…" spinning while we re-hammer a slow backend.
 retry: (count: number, err: unknown) => {
 const status = (err as { response?: { status?: number } })?.response?.status;
 if (status === 503 || status === 504) return false;
 return count < 1;
 },
 });

 const fmt = (cents: number) => formatMoneyBR(cents / 100);

 const dateFmt = useMemo(() => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }), []);

 if (isLoading) {
 return (
 <div className="bg-card rounded-2xl border border-border p-6 text-sm text-muted-foreground">
 Calculando projeção financeira...
 </div>
 );
 }
 if (isError || !data) {
 return (
 <div className="bg-card rounded-2xl border border-status-critical/30 p-6 flex items-start gap-3 text-sm">
 <AlertCircle className="w-4 h-4 text-status-critical mt-0.5" />
 <div>
 <p className="font-bold text-status-critical">Não foi possível calcular a projeção</p>
 <p className="text-muted-foreground mt-1">
 {(error as Error)?.message ?? "Erro desconhecido ao consultar /financial-preview."}
 </p>
 </div>
 </div>
 );
 }

 // The API serializes empty projection lists as null (a nil Go slice marshals
 // to JSON null), so coalesce every list to [] before reading .length / .map.
 const charges = data.charges ?? [];
 const commissions = data.commissions ?? [];
 const transfers = data.transfers ?? [];
 const notes = data.notes ?? [];

 return (
 <div className="space-y-4">
 {/* Header com totais */}
 <div className="bg-card rounded-2xl border border-border p-5">
 <div className="flex items-start justify-between gap-4">
 <div>
 <h3 className="text-base font-bold text-foreground">Projeção financeira</h3>
 <p className="text-xs text-muted-foreground mt-1">
 Pré-visualização do ciclo que será emitido ao assinar — {data.deal_type === "RENT" ? "aluguel recorrente" : "venda"}.
 </p>
 </div>
 </div>
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
 <SummaryStat icon={Receipt} label="Cobranças" value={fmt(data.total_charges_cents)} count={charges.length} />
 <SummaryStat icon={Users} label="Comissões" value={fmt(data.total_commission_cents)} count={commissions.length} />
 <SummaryStat icon={TrendingUp} label="Repasses" value={fmt(data.total_transfers_cents)} count={transfers?.length ?? 0} />
 </div>
 {notes && notes.length > 0 && (
 <div className="mt-4 space-y-2">
 {notes.map((note, i) => (
 <div key={i} className="flex items-start gap-2 text-xs text-status-warning bg-status-warning-soft border border-status-warning/30 rounded-lg px-3 py-2">
 <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
 <span>{note}</span>
 </div>
 ))}
 </div>
 )}
 </div>

 {/* Charges */}
 {charges.length > 0 && (
 <Section icon={Receipt} title={`Cobranças (${charges.length})`}>
 <div className="divide-y divide-border">
 {charges.map((c) => (
 <div key={c.source_event_id} className="flex items-center justify-between gap-3 py-2 px-3 text-sm">
 <div className="min-w-0 flex-1">
 <p className="font-medium text-foreground truncate">{c.description}</p>
 <p className="text-xs text-muted-foreground">
 <Calendar className="inline w-3 h-3 mr-1" />
 {dateFmt.format(new Date(c.due_date))} · ref {c.reference_month}
 </p>
 </div>
 <span className="font-bold text-foreground whitespace-nowrap">{fmt(c.amount_cents)}</span>
 </div>
 ))}
 </div>
 </Section>
 )}

 {/* Commissions */}
 {commissions.length > 0 && (
 <Section icon={Users} title={`Comissões (${commissions.length})`}>
 <div className="divide-y divide-border">
 {commissions.map((c, i) => (
 <div key={`${c.broker_id || "broker"}-${i}`} className="flex items-center justify-between gap-3 py-2 px-3 text-sm">
 <div className="min-w-0 flex-1">
 <p className="font-medium text-foreground">{c.role || c.broker_id || "Broker"}</p>
 <p className="text-xs text-muted-foreground">{c.percentage.toFixed(1)}%</p>
 </div>
 <span className="font-bold text-foreground whitespace-nowrap">{fmt(c.amount_cents)}</span>
 </div>
 ))}
 </div>
 </Section>
 )}

 {/* Transfers (RENT) */}
 {transfers && transfers.length > 0 && (
 <Section icon={TrendingUp} title={`Repasses mensais ao proprietário (${transfers.length})`}>
 <div className="divide-y divide-border">
 {transfers.slice(0, 6).map((t) => (
 <div key={t.reference_month} className="flex items-center justify-between gap-3 py-2 px-3 text-sm">
 <div className="min-w-0 flex-1">
 <p className="font-medium text-foreground">Mês {t.reference_month}</p>
 <p className="text-xs text-muted-foreground">
 Bruto {fmt(t.gross_cents)} − taxa adm {t.admin_fee_pct.toFixed(1)}% ({fmt(t.admin_fee_cents)})
 </p>
 </div>
 <span className="font-bold text-status-ok whitespace-nowrap">{fmt(t.net_cents)}</span>
 </div>
 ))}
 {transfers.length > 6 && (
 <p className="text-xs text-muted-foreground px-3 py-2">
 + {transfers.length - 6} repasses adicionais até o fim do contrato.
 </p>
 )}
 </div>
 </Section>
 )}

 {data.gateway_disabled && (
 <p className="text-xs text-muted-foreground text-center">
 Cobranças não receberão checkout do gateway — modo manual ativo.
 </p>
 )}
 </div>
 );
}

interface SummaryStatProps {
 icon: typeof Receipt;
 label: string;
 value: string;
 count: number;
}
function SummaryStat({ icon: Icon, label, value, count }: SummaryStatProps) {
 return (
 <div className="bg-muted/40 rounded-xl border border-border p-3 flex items-center gap-3">
 <div className="w-9 h-9 rounded-lg bg-card border border-border flex items-center justify-center">
 <Icon className="w-4 h-4 text-primary-600" />
 </div>
 <div className="min-w-0">
 <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
 <p className="text-sm font-bold text-foreground">{value}</p>
 <p className="text-xs text-muted-foreground">{count} {count === 1 ? "item" : "itens"}</p>
 </div>
 </div>
 );
}

interface SectionProps {
 icon: typeof Coins;
 title: string;
 children: React.ReactNode;
}
function Section({ icon: Icon, title, children }: SectionProps) {
 return (
 <div className="bg-card rounded-2xl border border-border overflow-hidden">
 <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-muted/40">
 <Icon className="w-4 h-4 text-muted-foreground" />
 <h4 className="text-sm font-bold text-foreground">{title}</h4>
 </div>
 {children}
 </div>
 );
}
