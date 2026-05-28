import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Calendar, CheckCircle2, CircleDot, Coins, FileText, Plus } from "lucide-react";
import { DealDTO } from "../../services/deal.service";
import {
 Charge,
 chargeService,
 type CreateChargeDTO,
} from "../../services/charge.service";
import { Button } from "../ui/button";
import { formatMoneyBR } from "../../utils/format";
import { FinancialPreviewCard } from "./FinancialPreviewCard";
import { GatewayStatusBanner } from "../finance/GatewayStatusBanner";
import { MarkPaidModal } from "../MarkPaidModal";
import { NovaCobrancaModal } from "../NovaCobrancaModal";
import { useCRM } from "../../context/CRMContext";

interface FinanceiroTabProps {
 dealDetails: DealDTO | null;
 onRefresh: () => void;
}

/**
 * FinanceiroTab é a aba unificada da jornada financeira no contexto
 * da esteira. Decide:
 *
 *   - Pré-CONVERTED (status NEGOTIATION/PROPOSAL/ANALYSIS/CONTRACT):
 *     renderiza FinancialPreviewCard com a projeção do que será
 *     emitido ao assinar (charges, commissions, transfers projetados).
 *
 *   - Pós-CONVERTED: lista charges reais já materializadas pelo
 *     contract.signed handler, com botões inline para "Marcar Paga"
 *     (dispara o ciclo downstream via MarkPaid → invoice.paid +
 *     Transfer mensal idempotente) e "Cobrança Extra".
 *
 * Banner GatewayStatusBanner sempre visível para que o operador saiba
 * antecipadamente que pagamentos serão registrados manualmente.
 */
export function FinanceiroTab({ dealDetails, onRefresh }: FinanceiroTabProps) {
 const queryClient = useQueryClient();
 const isConverted = dealDetails?.status === "CONVERTED";
 const [showMarkPaid, setShowMarkPaid] = useState<Charge | null>(null);
 const [showNovaCobranca, setShowNovaCobranca] = useState(false);
 const { contracts: crmContracts } = useCRM();

 // Procura o contract id (a partir do CRM context que indexa por dealId).
 // Quando ausente (deal sem contrato ainda) usamos só dealId para o preview.
 const contractId = useMemo(() => {
 if (!dealDetails) return undefined;
 const found = crmContracts.find((c: any) => c.deal_id === dealDetails.id || c.dealId === dealDetails.id);
 return found?.id;
 }, [dealDetails, crmContracts]);

 const chargesQuery = useQuery<{ data: Charge[] }>({
 queryKey: ["charges", { contract_id: contractId, deal_id: dealDetails?.id }],
 queryFn: () => {
 if (contractId) return chargeService.getAll({ contract_id: contractId });
 if (dealDetails?.id) return chargeService.getAll({ deal_id: dealDetails.id });
 return Promise.resolve({ data: [], meta: undefined } as any);
 },
 enabled: !!(contractId || dealDetails?.id) && isConverted,
 });

 const charges = chargesQuery.data?.data ?? [];

 const handleMarkPaid = async (
 chargeId: string,
 form: { payment_method: string; paid_amount: number; paid_at?: string },
 ) => {
 await chargeService.markPaid(chargeId, form as any);
 toast.success("Cobrança marcada como paga. Ciclo downstream disparado.");
 // Invalidações reativas: ao pagar, a Commission vai PAID, um Transfer
 // mensal é criado e PayoutOrders podem ser materializadas. Limpamos
 // todas as queries relacionadas para a aba refletir o downstream.
 await Promise.all([
 queryClient.invalidateQueries({ queryKey: ["charges"] }),
 queryClient.invalidateQueries({ queryKey: ["commissions"] }),
 queryClient.invalidateQueries({ queryKey: ["transfers"] }),
 queryClient.invalidateQueries({ queryKey: ["payouts"] }),
 ]);
 onRefresh();
 setShowMarkPaid(null);
 };

 if (!dealDetails) {
 return <div className="p-6 text-sm text-muted-foreground">Carregando deal...</div>;
 }

 return (
 <div className="space-y-4">
 <GatewayStatusBanner />

 {!isConverted ? (
 // Pré-CONVERTED → projeção
 <FinancialPreviewCard dealId={dealDetails.id} contractId={contractId} />
 ) : (
 // Pós-CONVERTED → realidade
 <>
 <div className="flex items-center justify-between">
 <div>
 <h3 className="text-base font-bold text-foreground flex items-center gap-2">
 <CheckCircle2 className="w-4 h-4 text-status-ok" />
 Ciclo financeiro emitido
 </h3>
 <p className="text-xs text-muted-foreground mt-1">
 Cobranças geradas no contract.signed. Marque pagas para disparar comissão, repasse e payout.
 </p>
 </div>
 {contractId && (
 <Button size="sm" variant="outline" onClick={() => setShowNovaCobranca(true)} className="gap-1.5">
 <Plus className="w-3.5 h-3.5" /> Cobrança extra
 </Button>
 )}
 </div>

 {chargesQuery.isLoading ? (
 <div className="bg-card rounded-2xl border border-border p-6 text-sm text-muted-foreground">
 Carregando cobranças...
 </div>
 ) : charges.length === 0 ? (
 <div className="bg-card rounded-2xl border border-border p-6 text-sm text-muted-foreground flex items-center gap-2">
 <FileText className="w-4 h-4" />
 Nenhuma cobrança encontrada para este contrato ainda.
 </div>
 ) : (
 <div className="bg-card rounded-2xl border border-border overflow-hidden">
 <div className="divide-y divide-border">
 {charges.map((c) => (
 <ChargeRow key={c.id} charge={c} onPay={() => setShowMarkPaid(c)} />
 ))}
 </div>
 </div>
 )}
 </>
 )}

 {showMarkPaid && (
 <MarkPaidModal
 chargeId={showMarkPaid.id}
 defaultAmount={showMarkPaid.total_amount}
 onClose={() => setShowMarkPaid(null)}
 onSave={handleMarkPaid}
 />
 )}
 {showNovaCobranca && contractId && (
 <NovaCobrancaModal
 contracts={crmContracts.filter((c: any) => c.id === contractId)}
 onClose={() => setShowNovaCobranca(false)}
 onSave={async (data) => {
 // FinanceiroTab abre o modal apenas no modo create (default) —
 // o onSave recebe `CreateChargeDTO | UpdateChargeDTO` na
 // assinatura genérica, mas aqui é sempre create. Narrow
 // explícito para evitar o erro de contract_id opcional do
 // tipo Update.
 await chargeService.create(data as CreateChargeDTO);
 toast.success("Cobrança criada.");
 await queryClient.invalidateQueries({ queryKey: ["charges"] });
 }}
 />
 )}
 </div>
 );
}

interface ChargeRowProps {
 charge: Charge;
 onPay: () => void;
}
function ChargeRow({ charge, onPay }: ChargeRowProps) {
 const statusTone = chargeStatusTone(charge.status);
 const due = charge.due_date ? new Date(charge.due_date).toLocaleDateString("pt-BR") : "—";
 const canPay = charge.status !== "PAID" && charge.status !== "CANCELLED";
 return (
 <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
 <div className="min-w-0 flex-1">
 <p className="font-medium text-foreground truncate">{charge.description}</p>
 <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
 <Calendar className="w-3 h-3" /> {due} · ref {charge.reference_month}
 <CircleDot className={`w-3 h-3 ${statusTone.dot}`} />
 <span className={statusTone.text}>{statusTone.label}</span>
 </p>
 </div>
 <div className="flex items-center gap-3 flex-shrink-0">
 <span className="font-bold text-foreground whitespace-nowrap">
 <Coins className="inline w-3 h-3 mr-1 text-muted-foreground" />
 {formatMoneyBR(charge.total_amount)}
 </span>
 {canPay && (
 <Button size="sm" variant="secondary" onClick={onPay} className="text-xs">
 Marcar paga
 </Button>
 )}
 </div>
 </div>
 );
}

function chargeStatusTone(status: string) {
 switch (status?.toUpperCase()) {
 case "PAID":
 return { label: "Pago", dot: "fill-status-ok text-status-ok", text: "text-status-ok" };
 case "OVERDUE":
 return { label: "Em atraso", dot: "fill-status-critical text-status-critical", text: "text-status-critical" };
 case "PARTIALLY_PAID":
 return { label: "Parcialmente pago", dot: "fill-status-warning text-status-warning", text: "text-status-warning" };
 case "CANCELLED":
 return { label: "Cancelada", dot: "fill-muted-foreground text-muted-foreground", text: "text-muted-foreground" };
 default:
 return { label: "Pendente", dot: "fill-primary-500 text-primary-500", text: "text-primary-600" };
 }
}
