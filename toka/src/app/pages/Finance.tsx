import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router";
import {
 DRAFT_TTL_MS,
 LANCAMENTO_DRAFT_VERSION,
 LancamentoDraftEnvelopeSchema,
 STORAGE_KEY as LANCAMENTO_STORAGE_KEY,
} from "./Finance/schema";
import {
 useFinanceFilters,
 useLancamentoDraft,
 type FinanceModule,
} from "./Finance/state";
import {
 TrendingDown,
 Clock,
 AlertCircle,
 Search,
 ChevronDown,
 Eye,
 X,
 Maximize2,
 Minimize2,
 Calendar,
 FileText,
 CreditCard,
 Settings,
 Plus,
 CheckCircle2,
 Info,
 DollarSign,
 Zap,
 Hand,
 Check,
 Filter,
 Users,
 Pencil,
 Download,
 History,
 Wallet
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { PayoutOrderTable } from "../components/PayoutOrderTable";
import { ChargeReceiptModal } from "../components/ChargeReceiptModal";
import { Receipt, MoreHorizontal, Send, XCircle, QrCode } from "lucide-react";
import { useCRM, Transaction } from "../context/CRMContext";
import { ContractStatus } from "../types";
import { formatPropertyAddress } from "../data";
import { clsx } from "clsx";
import { toast } from "sonner";
import { TransactionEditModal } from "../components/TransactionEditModal";
import { NovaCobrancaModal } from "../components/NovaCobrancaModal";
import { GatewayStatusBanner } from "../components/finance/GatewayStatusBanner";
import { NovoRepasseModal } from "../components/NovoRepasseModal";
import { MarkPaidModal } from "../components/MarkPaidModal";
import { ChargeDetailDrawer } from "../components/ChargeDetailDrawer";
import { CancelarCobrancaDialog } from "../components/CancelarCobrancaDialog";
import { ComissoesTab } from "./Finance/ComissoesTab";
import {
  Dialog as QrDialog,
  DialogContent as QrDialogContent,
  DialogDescription as QrDialogDescription,
  DialogTitle as QrDialogTitle,
} from "../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { ExportReportModal, ExportConfig } from "../components/ExportReportModal";
import { AuditTrailPanel } from "../components/AuditTrailPanel";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { invoiceService } from "../services/invoice.service";
import { brokerService } from "../services/broker.service";
import { tenantFinancialSettingsService } from "../services/tenantFinancialSettings.service";
import { commissionRulesService } from "../services/commissionRules.service";
import { commissionService } from "../services/commission.service";
import { Invoice, InvoiceStatus } from "../types";
import { Charge, CreateChargeDTO, MarkPaidDTO } from "../services/charge.service";
import { mapChargeStatus, availableChargeActions, canEditCharge } from "../utils/charge";
import { OwnerTransfer, CreateTransferDTO } from "../services/transfer.service";
import { EmptyState } from "../components/ui/EmptyState";
import { SkeletonRow } from "../components/finance/SkeletonRow";
import { Button } from "../components/ui/button";
import { useFocusMode } from "../context/FocusModeContext";
import { Can } from "../../lib/permissions/Can";
import { formatMoneyBR, parseMoneyBR } from "../utils/format";
import {
 normalizeStatus,
 statusBadgeVariant,
} from "../lib/lancamentos/status";

const StatusBadge = ({ status, isVia }: { status: string, isVia?: string }) => {
 // Fonte única: o util resolve UPPER do backend (PENDING/PAID/OVERDUE),
 // os labels PT-BR do legado ('Pendente'/'Pago'/'Em Atraso'/'Concluído')
 // e InvoiceStatus.* em um status canônico, e devolve os tokens do
 // design system. Visualmente idêntico ao branch if/else anterior;
 // qualquer extensão futura (parcial, processado, aprovado, cancelado)
 // ganha estilo automaticamente.
 const canonical = normalizeStatus("charge", status);
 const variant = canonical ? statusBadgeVariant(canonical) : null;
 const bg = variant?.bg ?? "bg-muted";
 const text = variant?.text ?? "text-muted-foreground";
 const border = variant?.border ?? "border-border";
 // Mantém o conjunto de ícones original do Finance: clock para
 // pendente, check para pago. Outros estados ficam sem ícone (vencido
 // depende da cor crítica, cancelado é mudo).
 let icon = null;
 if (variant?.iconName === "clock") icon = <Clock className="w-3 h-3 mr-1" />;
 else if (variant?.iconName === "check") icon = <CheckCircle2 className="w-3 h-3 mr-1" />;

 return (
 <div className="flex items-center gap-2">
 <span className={`inline-flex items-center px-2 py-1 rounded-md text-xs font-semibold border ${bg} ${text} ${border}`}>
 {icon}
 {status}
 </span>
 {isVia && (
 <span className="inline-flex items-center px-2 py-1 rounded-md text-xs font-semibold bg-primary-50 text-primary-700 border border-primary-100">
 <CreditCard className="w-3 h-3 mr-1" />
 {isVia}
 </span>
 )}
 </div>
 );
};

export function Finance() {
 const { contracts, deals, addTransaction, transactions: contextTransactions, updateTransaction: contextUpdateTx, deleteTransaction,
 charges, overdueCharges, addCharge, markChargePaid, updateCharge, cancelCharge, notifyCharge, properties,
 transfers, addTransfer, approveTransfer, processTransfer,
 // leads: owner_id em PropertyDTO.owners[] é, hoje, um lead.id — o
 // mesmo pattern de resolução usado em PropertyDetails.tsx para
 // traduzir id → nome amigável.
 leads
 } = useCRM();
 const { focusMode } = useFocusMode();
 const navigate = useNavigate();
 // Phase 6 — real-data sources que substituem o hardcoded em participantes:
 //  - brokers: dropdown de nomes que existem mesmo no CRM
 //  - commissionRulesByRole: % padrão por role (captador/visitador/fechamento)
 //  - tenantDefaults: % padrão de comissão SALE/RENT (substitui 6/100 chumbado)
 const [brokers, setBrokers] = useState<Array<{ id: string; name: string }>>([]);
 const [commissionRulesByRole, setCommissionRulesByRole] = useState<Record<string, number>>({});
 const [tenantDefaults, setTenantDefaults] = useState<{ rent: number; sale: number }>({ rent: 100, sale: 6 });

 useEffect(() => {
   (async () => {
     try {
       const [brokerList, rules, settings] = await Promise.all([
         brokerService.getAll().catch(() => []),
         commissionRulesService.get().catch(() => []),
         tenantFinancialSettingsService.get().catch(() => null),
       ]);
       const normalizedBrokers: Array<{ id: string; name: string }> = Array.isArray(brokerList)
         ? brokerList.map((b: any) => ({ id: b.id || b.broker_id || '', name: b.name || b.display_name || 'Sem nome' }))
         : [];
       setBrokers(normalizedBrokers);
       const map: Record<string, number> = {};
       (rules || []).forEach((r) => {
         map[r.role] = r.default_percentage;
       });
       setCommissionRulesByRole(map);
       if (settings) {
         setTenantDefaults({
           rent: settings.default_commission_pct_rent,
           sale: settings.default_commission_pct_sale,
         });
       }
     } catch (err) {
       // Silently degrade — UI ainda funciona com defaults locais e
       // sem dropdown popular de brokers.
       console.warn('Finance: failed to load tenant defaults', err);
     }
   })();
 }, []);
 const [isExpanded, setIsExpanded] = useState(false);
 const toggleExpand = useCallback(() => setIsExpanded(prev => !prev), []);

 const [apiTransactions, setApiTransactions] = useState<Transaction[]>([]);
 const [loadingInvoices, setLoadingInvoices] = useState(true);

 useEffect(() => {
 loadInvoices();
 }, []);

 const loadInvoices = async () => {
 try {
 setLoadingInvoices(true);
 const invoices = await invoiceService.list();
 const mapped = invoices.map(mapInvoiceToTransaction);
 setApiTransactions(mapped);
 } catch (error) {
 console.error("Failed to load invoices", error);
 toast.error("Erro ao carregar faturas");
 } finally {
 setLoadingInvoices(false);
 }
 };

 const mapInvoiceToTransaction = (inv: Invoice): Transaction => {
 let status: 'Pendente' | 'Pago' | 'Em Atraso' = 'Pendente';
 if (inv.status === InvoiceStatus.PAID) status = 'Pago';
 if (inv.status === InvoiceStatus.OVERDUE) status = 'Em Atraso';

 let type: 'receita' | 'despesa' = 'receita';
 // Assuming most invoices are receivables (receitas)
 // If we had expenses, we'd map accordingly.

 return {
 id: inv.id,
 contractId: inv.reference_id,
 type: type,
 description: `Fatura ${inv.type} - ${inv.id.substring(0, 8)}`,
 value: inv.amount,
 date: inv.created_at ? inv.created_at.split('T')[0] : '',
 status: status,
 dueDate: inv.due_date ? inv.due_date.split('T')[0] : undefined,
 paymentDate: inv.paid_at ? inv.paid_at.split('T')[0] : null,
 category: inv.type
 };
 };

 // Deduplicate: contextTransactions (from /transactions) take precedence over apiTransactions (from /invoices)
 const mergedMap = new Map<string, Transaction>();
 contextTransactions.forEach(t => mergedMap.set(t.id, t));
 apiTransactions.forEach(t => { if (!mergedMap.has(t.id)) mergedMap.set(t.id, t); });
 const transactions = Array.from(mergedMap.values());

 const updateTransaction = async (id: string, updates: Partial<Transaction>) => {
 const isApi = apiTransactions.find(t => t.id === id);
 if (isApi) {
 if (updates.status === 'Pago') {
 try {
 await invoiceService.pay(id);
 toast.success("Pagamento registrado com sucesso");
 loadInvoices();
 } catch (error: any) {
 console.error("Failed to pay invoice", error);
 const errorMessage = error.response?.data?.message || "Erro ao registrar pagamento";
 toast.error(errorMessage);
 }
 } else {
 toast.info("Apenas o status de pagamento pode ser atualizado via API por enquanto.");
 }
 } else {
 contextUpdateTx(id, updates);
 }
 };

 // Filtros consolidados — search/status/dropdown/date range agrupados
 // em um reducer único (state.ts). Reduz o churn de re-renders e elimina
 // bugs de "filtro X não limpa quando filtro Y muda".
 const [filters, filtersDispatch] = useFinanceFilters();
 const activeModule = filters.module;
 const activeTab = filters.cobrancaSubTab;
 const cobrancaSearch = filters.cobranca.search;
 const cobrancaStatusFilter = filters.cobranca.status;
 const cobrancaStatusOpen = filters.cobranca.statusOpen;
 const repasseSearch = filters.repasse.search;
 const repasseStatusFilter = filters.repasse.status;
 const repasseStatusOpen = filters.repasse.statusOpen;
 const conciliacaoSearch = filters.conciliacao.search;
 const conciliacaoStatusFilter = filters.conciliacao.status;
 const conciliacaoStatusOpen = filters.conciliacao.statusOpen;
 const contasSearch = filters.contas.search;
 const lancDateFrom = filters.lancDate.from;
 const lancDateTo = filters.lancDate.to;

 // Selection / modal state
 const [selectedTransaction, setSelectedTransaction] = useState<any>(null);
 // Charge receipt modal — opens the cupom-fiscal-style receipt for a
 // generated charge. The id lookup against the live `charges` array
 // keeps the receipt in sync with any status change (e.g. PAID).
 const [receiptChargeId, setReceiptChargeId] = useState<string | null>(null);

 // Edit Modal — tx + mode são sempre setados/limpos juntos.
 const [editing, setEditing] = useState<{ tx: Transaction; mode: 'cobranca' | 'repasse' } | null>(null);

 // Modal toggles — drafts dos forms são gerenciados internamente pelos
 // próprios modais (NovaCobrancaModal/NovoRepasseModal mantêm useState
 // local). Manter o draft aqui só duplicava state sem ser lido.
 const [showNovaCobranca, setShowNovaCobranca] = useState(false);
 const [showNovoRepasse, setShowNovoRepasse] = useState(false);

 // Mark Charge Paid Modal — id + form sempre abertos juntos.
 const [markingPaid, setMarkingPaid] = useState<{ chargeId: string; defaultAmount: number } | null>(null);

 // Novos: drawer/edit/cancel/QR dirigidos por id contra a lista live de
 // charges. Manter id (não objeto) evita estado obsoleto após optimistic
 // update — o lookup contra `charges` reflete sempre o estado mais novo.
 const [selectedChargeId, setSelectedChargeId] = useState<string | null>(null);
 const [editingChargeId, setEditingChargeId] = useState<string | null>(null);
 const [cancellingChargeId, setCancellingChargeId] = useState<string | null>(null);
 const [qrChargeId, setQrChargeId] = useState<string | null>(null);

 // Export Modal
 const [exportConfig, setExportConfig] = useState<ExportConfig | null>(null);

 // Audit Trail — entityId + label sempre setados/limpos juntos.
 const [audit, setAudit] = useState<{ entityId: string; label: string } | null>(null);

 // Draft do Lançamento — formulário da aba Lançamentos & Comissões.
 // Reducer único valida shape via LancamentoSchema (Zod) no restore.
 const [draft, draftDispatch] = useLancamentoDraft(tenantDefaults.sale);
 const lancamentoTipo = draft.lancamentoTipo;
 const lancamentoOrigem = draft.lancamentoOrigem;
 const selectedContractId = draft.selectedContractId;
 const baseValue = draft.baseValue;
 const commissionPercent = draft.commissionPercent;
 const distributeCommission = draft.distributeCommission;
 const participants = draft.participants;

 // Validation & Preview
 const [formTouched, setFormTouched] = useState<Record<string, boolean>>({});
 const [showPreview, setShowPreview] = useState(false);
 const [shakeKey, setShakeKey] = useState(0);
 const isRestoringRef = useRef(false);

 // Confirm dialog state
 const [confirmDialog, setConfirmDialog] = useState<{
 open: boolean;
 title: string;
 description: string;
 confirmLabel?: string;
 variant?: 'danger' | 'warning' | 'default';
 doubleConfirm?: boolean;
 doubleConfirmLabel?: string;
 onConfirm: () => void;
 }>({
 open: false,
 title: '',
 description: '',
 onConfirm: () => { },
 });

 // Despachante central de ações sobre uma cobrança. Compartilhado entre row
 // actions, drawer e atalhos de tecla — fonte única evita divergência (e.g.
 // um lugar mostrar "Cancelar" para PAID e outro não). availableChargeActions
 // já filtra por status; este handler aqui é só roteamento.
 const handleChargeAction = useCallback(async (action: 'pay' | 'edit' | 'cancel' | 'notify' | 'receipt' | 'qr', charge: Charge) => {
 switch (action) {
   case 'pay':
     // Estado renomeado num refactor anterior (markingPaidChargeId/markPaidForm
     // → markingPaid { chargeId, defaultAmount }) sem atualizar este handler.
     // O MarkPaidModal gerencia o próprio form internamente; só precisamos
     // passar o chargeId e o defaultAmount inicial.
     setMarkingPaid({ chargeId: charge.id, defaultAmount: charge.total_amount });
     break;
   case 'edit':
     setEditingChargeId(charge.id);
     break;
   case 'cancel':
     setCancellingChargeId(charge.id);
     break;
   case 'notify':
     try {
       await notifyCharge(charge.id);
     } catch {
       // toast já tratado em CRMContext
     }
     break;
   case 'receipt':
     setReceiptChargeId(charge.id);
     break;
   case 'qr':
     setQrChargeId(charge.id);
     break;
 }
 }, [notifyCharge]);

 // localStorage persistence for lancamento form — envelope versionado
 // valida o payload com Zod no restore. Drafts incompatíveis (mudou
 // shape de campo, ex.: commission_percent → commissionPct) são
 // descartados em vez de aplicados quebrados.
 const saveDraft = useCallback(() => {
 if (isRestoringRef.current) return;
 const envelope = {
 _version: LANCAMENTO_DRAFT_VERSION,
 _savedAt: Date.now(),
 payload: draft,
 };
 try { localStorage.setItem(LANCAMENTO_STORAGE_KEY, JSON.stringify(envelope)); } catch { }
 }, [draft]);

 // Save draft on changes (debounced)
 useEffect(() => {
 const hasData = selectedContractId || baseValue > 0 || participants.length > 0;
 if (hasData) {
 const t = setTimeout(saveDraft, 500);
 return () => clearTimeout(t);
 }
 }, [saveDraft, selectedContractId, baseValue, participants]);

 // Restore draft on mount
 useEffect(() => {
 const raw = localStorage.getItem(LANCAMENTO_STORAGE_KEY);
 if (!raw) return;
 let parsed: unknown;
 try { parsed = JSON.parse(raw); } catch {
 localStorage.removeItem(LANCAMENTO_STORAGE_KEY);
 return;
 }
 const envelope = LancamentoDraftEnvelopeSchema.safeParse(parsed);
 if (!envelope.success) {
 // Faltou _version ou shape do payload mudou. Descarta sem aplicar
 // valores quebrados, mas avisa o operador.
 localStorage.removeItem(LANCAMENTO_STORAGE_KEY);
 toast.info('Rascunho antigo foi descartado');
 return;
 }
 const { _savedAt, payload } = envelope.data;
 if (Date.now() - _savedAt > DRAFT_TTL_MS) {
 localStorage.removeItem(LANCAMENTO_STORAGE_KEY);
 return;
 }
 const hasData =
 payload.selectedContractId ||
 payload.baseValue > 0 ||
 payload.participants.length > 0;
 if (!hasData) return;
 isRestoringRef.current = true;
 draftDispatch({ type: 'RESTORE', draft: payload });
 toast.info('Rascunho restaurado', {
 description: 'Um lancamento em andamento foi recuperado automaticamente.',
 action: {
 label: 'Descartar',
 onClick: () => {
 localStorage.removeItem(LANCAMENTO_STORAGE_KEY);
 draftDispatch({ type: 'CLEAR', commissionPercent: tenantDefaults.sale });
 setFormTouched({});
 },
 },
 });
 setTimeout(() => { isRestoringRef.current = false; }, 100);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, []);

 const clearDraft = () => {
 try { localStorage.removeItem(LANCAMENTO_STORAGE_KEY); } catch { }
 };

 const markTouched = (field: string) => setFormTouched(prev => ({ ...prev, [field]: true }));

 const openConfirm = (opts: Omit<typeof confirmDialog, 'open'>) => {
 setConfirmDialog({ ...opts, open: true });
 };
 const closeConfirm = () => setConfirmDialog(prev => ({ ...prev, open: false }));

 const getFormErrors = () => {
 const errors: Record<string, string> = {};
 if (!selectedContractId) errors.contractId = 'Selecione um contrato';
 if (!baseValue || baseValue <= 0) errors.baseValue = 'Informe um valor maior que zero';
 if (lancamentoTipo === 'recebimento' && distributeCommission && participants.length > 0) {
 const totalDist = participants.reduce((a: number, p: any) => a + p.percent, 0);
 if (totalDist > 100) errors.distribution = 'A distribuicao excede 100%';
 }
 return errors;
 };

 const formErrors = getFormErrors();
 const hasErrors = Object.keys(formErrors).length > 0;

 const handleOrigemChange = (origem: 'venda' | 'locacao') => {
 // Phase 6 — antes era hardcoded 6/100. Agora lê do tenant_financial_settings.
 const commissionPct = origem === 'venda' ? tenantDefaults.sale : tenantDefaults.rent;
 draftDispatch({ type: 'SET_ORIGEM', origem, commissionPercent: commissionPct });
 setFormTouched({});
 setShowPreview(false);
 };

 const handleContractChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
 const cId = e.target.value;
 setShowPreview(false);
 markTouched('contractId');
 if (!cId) {
 draftDispatch({ type: 'SET_CONTRACT', contractId: '' });
 return;
 }

 const contract = contracts.find(c => c.id === cId);
 if (!contract) {
 draftDispatch({ type: 'SET_CONTRACT', contractId: cId });
 return;
 }

 // Phase 6 — antes este bloco hardcoded "João Corretor / Maria Silva".
 // Agora: monta participantes a partir de (a) deal.broker_participations
 // quando o contrato carrega esse vínculo, ou (b) commissionRulesByRole
 // como esqueleto vazio que o operador preenche manualmente.
 const pickName = (brokerId?: string): string => {
   if (!brokerId) return '';
   const b = brokers.find((x) => x.id === brokerId);
   return b?.name || '';
 };
 const pickPct = (role: string): number => commissionRulesByRole[role] ?? 0;
 const matchingDeal = deals.find((d) => d.id === cId);
 const bps: Array<{ broker_id?: string; role?: string; percentage?: number }> =
   (matchingDeal as any)?.broker_participations || [];
 let newParticipants;
 if (bps.length > 0) {
   newParticipants = bps.map((bp, idx) => ({
     id: idx + 1,
     role: bp.role || 'Participante',
     name: pickName(bp.broker_id),
     percent: bp.percentage ?? pickPct(String(bp.role || '').toLowerCase()),
   }));
 } else if (contract.type === 'venda') {
   // SALE default: captador + fechamento + slot vazio para parceria.
   newParticipants = [
     { id: 1, role: 'captador', name: '', percent: pickPct('captador') },
     { id: 2, role: 'fechamento', name: '', percent: pickPct('fechamento') },
   ];
 } else {
   // RENT default: intermediação (100% para a imobiliária por convenção).
   newParticipants = [
     { id: 1, role: 'fechamento', name: '', percent: pickPct('fechamento') || 100 },
   ];
 }
 draftDispatch({
   type: 'SET_CONTRACT',
   contractId: cId,
   baseValue: contract.value || 0,
   commissionPercent: contract.commission_pct || 0,
   participants: newParticipants,
 });
 };

 const handleParticipantPercentChange = (id: number, newPercent: string) => {
 const val = parseFloat(newPercent) || 0;
 draftDispatch({ type: 'UPDATE_PARTICIPANT_PERCENT', id, percent: val });
 };

 const handleAddParticipant = () => {
 draftDispatch({
 type: 'ADD_PARTICIPANT',
 participant: { id: Date.now(), role: 'Novo Participante', name: 'Selecione...', percent: 0 },
 });
 };

 const handleRemoveParticipant = (id: number) => {
 draftDispatch({ type: 'REMOVE_PARTICIPANT', id });
 };

 const foundContract = contracts.find(c => c.id === selectedContractId);
 const foundDeal = deals.find(d => d.id === selectedContractId);
 const selectedContract = foundContract ? {
 id: foundContract.id,
 client: foundContract.client,
 property_title: foundContract.property_title
 } : foundDeal ? {
 id: foundDeal.id,
 client: foundDeal.client,
 property_title: foundDeal.property
 } : undefined;

 const totalCommissionValue = baseValue * (commissionPercent / 100);

 const ParticipantRow = ({ id, role, name, percent, totalVal }: { id: number, role: string, name: string, percent: number, totalVal: number }) => {
 const calculatedValue = totalVal * (percent / 100);
 return (
 <div className="flex items-center gap-3 bg-card p-3 rounded-xl border border-border group hover:border-border transition-colors">
 <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
 <Users className="w-4 h-4 text-muted-foreground" />
 </div>
 <div className="flex-1 min-w-0">
 <select className="w-full px-0 py-0 bg-transparent border-none text-sm font-medium text-foreground focus:outline-none focus:ring-0 cursor-pointer">
 <option>{name}</option>
 <option>Selecionar outro...</option>
 </select>
 <p className="text-micro font-medium text-muted-foreground uppercase tracking-wider mt-0.5">{role}</p>
 </div>
 <div className="flex items-center gap-3 shrink-0">
 <div className="relative w-20">
 <input
 type="number"
 value={percent}
 onChange={(e) => handleParticipantPercentChange(id, e.target.value)}
 className="w-full pl-2 pr-6 py-1.5 bg-muted border border-border rounded-lg text-sm text-center font-medium focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 />
 <span className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs font-medium">%</span>
 </div>
 <div className="w-28 text-right">
 <p className="text-sm font-bold text-foreground">{formatCurrency(calculatedValue)}</p>
 </div>
 <Button variant="ghost" size="icon" onClick={() => handleRemoveParticipant(id)} className="size-7 text-muted-foreground/60 hover:text-status-critical hover:bg-status-critical-soft opacity-0 group-hover:opacity-100" title="Remover parte">
 <X className="w-3.5 h-3.5" />
 </Button>
 </div>
 </div>
 );
 };

 const renderLancamentos = () => {
 const filteredContracts = contracts.filter(c => c.type === lancamentoOrigem);
 const convertedDeals = deals.filter(d =>
 d.stage === 'Concluído' &&
 (d.type.toLowerCase() === lancamentoOrigem ||
 (d.type === 'Locação' && lancamentoOrigem === 'locacao'))
 );

 const availableSources = [
 ...filteredContracts.map(c => ({ id: c.id, title: c.property_title, client: c.client, isDeal: false })),
 ...convertedDeals.map(d => ({ id: d.id, title: d.property, client: d.client, isDeal: true }))
 ];

 const hasDateFilter = lancDateFrom || lancDateTo;
 const recentLaunches = transactions
 .filter(t => t.type === 'receita' || t.type === 'comissao' || t.type === 'repasse')
 .filter(t => {
 if (!hasDateFilter) return true;
 const d = t.date;
 if (lancDateFrom && d < lancDateFrom) return false;
 if (lancDateTo && d > lancDateTo) return false;
 return true;
 })
 .slice(0, hasDateFilter ? 50 : 5)
 .map(tx => {
 const contract = contracts.find(c => c.id === tx.contractId);
 return { ...tx, contractLabel: contract?.property_title || tx.contractId, client: contract?.client || 'N/A' };
 });

 const totalReceitas = transactions.filter(t => t.type === 'receita').reduce((a, t) => a + Math.abs(t.value), 0);
 const totalComissoes = transactions.filter(t => t.type === 'comissao' || t.type === 'repasse').reduce((a, t) => a + Math.abs(t.value), 0);
 const totalPendentes = transactions.filter(t => (t.type === 'receita' || t.type === 'comissao') && t.status === 'Pendente').length;

 const summaryStats = [
 { label: "Receitas Lancadas", value: formatCurrency(totalReceitas), icon: DollarSign, iconBg: "bg-status-ok-soft", iconColor: "text-status-ok" },
 { label: "Comissoes Geradas", value: formatCurrency(totalComissoes), icon: TrendingDown, iconBg: "bg-primary-100", iconColor: "text-primary-600" },
 { label: "Pendentes", value: String(totalPendentes), icon: Clock, iconBg: "bg-status-warning-soft", iconColor: "text-status-warning" },
 { label: "Contratos Ativos", value: String(contracts.length), icon: FileText, iconBg: "bg-muted", iconColor: "text-muted-foreground" },
 ];

 const totalDistribuido = participants.reduce((a: number, p: any) => a + p.percent, 0);
 const saldoRestante = 100 - totalDistribuido;

 return (
 <div className="space-y-6 animate-in fade-in duration-300">
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0, marginBottom: 0 }}
 animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
 exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 {/* Tab Flow Description */}
 <div className="bg-primary-50/50 border border-primary-200 rounded-2xl p-5">
 <div className="flex items-start gap-4">
 <div className="p-2.5 bg-primary-100 rounded-xl shrink-0">
 <DollarSign className="w-5 h-5 text-primary-600" />
 </div>
 <div>
 <h3 className="text-base font-bold text-foreground mb-1">Fluxo de Lançamentos</h3>
 <p className="text-sm text-muted-foreground">
 1. Selecione a origem (Venda ou Locação) e o contrato. <br/>
 2. Gere recebimentos ou configure o comissionamento. <br/>
 3. Adicione corretores e participantes para distribuir a comissão.
 </p>
 </div>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 {/* Header */}
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
 <div>
 <div className="flex items-center gap-3">
 <h2 className="text-2xl font-bold text-foreground">Lancamentos e Comissoes</h2>
 <span className="px-2.5 py-0.5 bg-muted text-muted-foreground text-xs font-bold rounded-full border border-border">{transactions.length} lancamentos</span>
 </div>
 <p className="text-sm text-muted-foreground mt-1">Gere recebimentos de contratos e distribua comissionamentos</p>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 {/* Stats Cards */}
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
 {summaryStats.map((stat, i) => (
 <div key={i} className="bg-card rounded-2xl border border-border p-4 shadow-sm">
 <div className="flex items-center gap-3">
 <div className={clsx("w-10 h-10 rounded-xl flex items-center justify-center", stat.iconBg)}>
 <stat.icon className={clsx("w-5 h-5", stat.iconColor)} />
 </div>
 <div>
 <p className="text-micro font-bold text-muted-foreground uppercase tracking-wider">{stat.label}</p>
 <p className="text-xl font-bold text-foreground mt-0.5">{stat.value}</p>
 </div>
 </div>
 </div>
 ))}
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 {/* Form Card */}
 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 {/* Form Header */}
 <div className="px-6 py-4 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
 <div className="flex items-center gap-3">
 <div className="p-2 bg-primary-50 rounded-xl">
 {lancamentoTipo === 'recebimento' ? <DollarSign className="w-5 h-5 text-primary-600" /> : <TrendingDown className="w-5 h-5 text-primary-600" />}
 </div>
 <div>
 <h3 className="font-bold text-foreground">
 {lancamentoTipo === 'recebimento' ? 'Novo Recebimento' : 'Novo Comissionamento'}
 </h3>
 <p className="text-xs text-muted-foreground mt-0.5">
 {lancamentoTipo === 'recebimento' ? 'Lance um recebimento vinculado a contrato' : 'Registre comissao para corretor ou parceiro'}
 </p>
 </div>
 </div>

 {/* Tipo Toggle */}
 <div className="flex bg-muted p-1 rounded-xl border border-border">
 <button
 onClick={() => { draftDispatch({ type: 'SET_TIPO', tipo: 'recebimento' }); setShowPreview(false); }}
 className={clsx(
 "px-4 py-2 text-xs font-bold rounded-lg transition-all",
 lancamentoTipo === 'recebimento' ? "bg-card text-primary-700 shadow-sm" : "text-muted-foreground hover:text-foreground"
 )}
 >
 Recebimento
 </button>
 <button
 onClick={() => { draftDispatch({ type: 'SET_TIPO', tipo: 'comissao' }); setShowPreview(false); }}
 className={clsx(
 "px-4 py-2 text-xs font-bold rounded-lg transition-all",
 lancamentoTipo === 'comissao' ? "bg-card text-primary-700 shadow-sm" : "text-muted-foreground hover:text-foreground"
 )}
 >
 Comissao
 </button>
 </div>
 </div>

 <div className="p-6 space-y-6">
 {/* Section 1: Origem */}
 <div>
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Origem do Contrato</p>
 <div className="flex gap-3">
 <button
 onClick={() => handleOrigemChange('venda')}
 className={clsx(
 "flex-1 py-2.5 rounded-xl text-sm font-bold transition-all border",
 lancamentoOrigem === 'venda' ? "bg-primary-50 border-primary-200 text-primary-700" : "bg-card border-border text-muted-foreground hover:bg-muted"
 )}
 >
 Venda de Imovel
 </button>
 <button
 onClick={() => handleOrigemChange('locacao')}
 className={clsx(
 "flex-1 py-2.5 rounded-xl text-sm font-bold transition-all border",
 lancamentoOrigem === 'locacao' ? "bg-primary-50 border-primary-200 text-primary-700" : "bg-card border-border text-muted-foreground hover:bg-muted"
 )}
 >
 Locacao
 </button>
 </div>
 </div>

 {/* Section 2: Dados do formulario */}
 {lancamentoTipo === 'recebimento' ? (
 <>
 <div className="bg-muted rounded-xl p-5 border border-border space-y-4">
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Dados do Recebimento</p>
 <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
 <motion.div
 key={`contract-shake-${shakeKey}`}
 animate={formTouched.contractId && formErrors.contractId && shakeKey > 0 ? { x: [0, -8, 8, -8, 8, -4, 4, 0] } : {}}
 transition={{ duration: 0.4 }}
 >
 <label className="block text-sm font-medium text-foreground mb-1.5">
 Contrato / Imovel <span className="text-status-critical">*</span>
 </label>
 <select
 value={selectedContractId}
 onChange={handleContractChange}
 onBlur={() => markTouched('contractId')}
 className={clsx(
 "w-full px-3 py-2.5 bg-card border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
 formTouched.contractId && formErrors.contractId
 ? "border-status-critical/40 focus:ring-rose-600/20 focus:border-status-critical"
 : "border-border focus:ring-primary-600/20 focus:border-primary-600"
 )}
 >
 <option value="">Selecione o contrato ou negócio</option>
 {availableSources.map(s => (
 <option key={s.id} value={s.id}>
 {s.isDeal ? '[Negócio] ' : ''}{s.id} - {s.title} ({s.client})
 </option>
 ))}
 </select>
 {formTouched.contractId && formErrors.contractId && (
 <p className="text-caption text-status-critical font-medium mt-1 flex items-center gap-1">
 <AlertCircle className="w-3 h-3" /> {formErrors.contractId}
 </p>
 )}
 </motion.div>
 <div>
 <label className="block text-sm font-medium text-foreground mb-1.5">Cliente Pagador</label>
 <input type="text" className="w-full px-3 py-2.5 bg-muted border border-border rounded-xl text-sm text-muted-foreground" disabled value={selectedContract?.client || ''} placeholder="Automatico ao selecionar contrato" />
 </div>
 </div>

 <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
 <motion.div
 key={`value-shake-${shakeKey}`}
 animate={formTouched.baseValue && formErrors.baseValue && shakeKey > 0 ? { x: [0, -8, 8, -8, 8, -4, 4, 0] } : {}}
 transition={{ duration: 0.4 }}
 >
 <label className="block text-sm font-medium text-foreground mb-1.5">
 Valor Total (R$) <span className="text-status-critical">*</span>
 </label>
 <input
 type="text"
 inputMode="decimal"
 value={baseValue ? formatMoneyBR(baseValue, { withSymbol: false, fractionDigits: 2 }) : ''}
 onChange={(e) => draftDispatch({ type: 'SET_BASE_VALUE', value: parseMoneyBR(e.target.value) ?? 0 })}
 onBlur={() => markTouched('baseValue')}
 placeholder="0,00"
 className={clsx(
 "w-full px-3 py-2.5 bg-card border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
 formTouched.baseValue && formErrors.baseValue
 ? "border-status-critical/40 focus:ring-rose-600/20 focus:border-status-critical"
 : "border-border focus:ring-primary-600/20 focus:border-primary-600"
 )}
 />
 {formTouched.baseValue && formErrors.baseValue && (
 <p className="text-caption text-status-critical font-medium mt-1 flex items-center gap-1">
 <AlertCircle className="w-3 h-3" /> {formErrors.baseValue}
 </p>
 )}
 </motion.div>
 <div>
 <label className="block text-sm font-medium text-foreground mb-1.5">
 {lancamentoOrigem === 'venda' ? 'Parcelas' : 'Recorrencia'}
 </label>
 <select className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all">
 {lancamentoOrigem === 'venda' ? (
 <>
 <option>A vista (1x)</option>
 <option>Entrada + 12x</option>
 <option>Entrada + 24x</option>
 </>
 ) : (
 <>
 <option>Mensal</option>
 <option>Anual</option>
 </>
 )}
 </select>
 </div>
 <div>
 <label className="block text-sm font-medium text-foreground mb-1.5">1o Vencimento</label>
 <input type="date" className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all" />
 </div>
 </div>

 <div>
 <label className="block text-sm font-medium text-foreground mb-1.5">Categoria / Conta</label>
 <select className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all">
 <option>Receitas com Vendas</option>
 <option>Receitas com Locacao</option>
 <option>Taxas Administrativas</option>
 </select>
 </div>
 </div>

 {/* Commission Distribution Section */}
 <div className="bg-muted rounded-xl border border-border overflow-hidden">
 <button
 onClick={() => draftDispatch({ type: 'SET_DISTRIBUTE', value: !distributeCommission })}
 className="w-full flex items-center justify-between px-5 py-4 hover:bg-muted/50 transition-colors"
 >
 <div className="flex items-center gap-3">
 <div className="p-2 bg-primary-100 rounded-lg">
 <Users className="w-4 h-4 text-primary-600" />
 </div>
 <div className="text-left">
 <p className="text-sm font-bold text-foreground">Distribuir Comissionamentos</p>
 <p className="text-xs text-muted-foreground mt-0.5">Gerar contas a pagar para corretores e parceiros</p>
 </div>
 </div>
 <div className={clsx(
 "w-10 h-6 rounded-full transition-colors relative cursor-pointer shrink-0",
 distributeCommission ? "bg-primary-600" : "bg-muted-foreground/30"
 )}>
 <div className={clsx(
 "absolute top-0.5 w-5 h-5 bg-card rounded-full shadow-sm transition-transform",
 distributeCommission ? "translate-x-[18px]" : "translate-x-0.5"
 )} />
 </div>
 </button>

 <AnimatePresence>
 {distributeCommission && (
 <motion.div
 initial={{ height: 0, opacity: 0 }}
 animate={{ height: 'auto', opacity: 1 }}
 exit={{ height: 0, opacity: 0 }}
 className="overflow-hidden"
 >
 <div className="px-5 pb-5 space-y-4 border-t border-border pt-4">
 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-xs font-medium text-muted-foreground mb-1.5">Comissao Total (%)</label>
 <div className="relative">
 <input
 type="number"
 value={commissionPercent}
 onChange={(e) => draftDispatch({ type: 'SET_COMMISSION_PERCENT', value: Number(e.target.value) || 0 })}
 className="w-full pl-3 pr-8 py-2.5 bg-card border border-border rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 />
 <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-medium">%</span>
 </div>
 </div>
 <div>
 <label className="block text-xs font-medium text-muted-foreground mb-1.5">Valor a Distribuir</label>
 <div className="w-full px-3 py-2.5 bg-primary-50 border border-primary-200 rounded-xl text-sm font-bold text-primary-900 text-right">
 {formatCurrency(totalCommissionValue)}
 </div>
 </div>
 </div>

 <div className="space-y-2">
 {participants.map((p) => (
 <ParticipantRow key={p.id} id={p.id} role={p.role} name={p.name} percent={p.percent} totalVal={totalCommissionValue} />
 ))}
 {participants.length === 0 && (
 <div className="flex flex-col items-center justify-center py-6 text-center bg-card rounded-xl border border-dashed border-border">
 <Users className="w-8 h-8 text-muted-foreground/60 mb-2" />
 <p className="text-sm text-muted-foreground">Selecione um contrato para carregar participantes</p>
 <p className="text-xs text-muted-foreground mt-0.5">ou adicione manualmente</p>
 </div>
 )}
 </div>

 {participants.length > 0 && (
 <div className="bg-card rounded-xl border border-border p-3">
 <div className="flex items-center justify-between text-xs mb-2">
 <span className="font-medium text-muted-foreground">Distribuicao Total</span>
 <span className={clsx("font-bold", totalDistribuido === 100 ? "text-status-ok" : totalDistribuido > 100 ? "text-status-critical" : "text-status-warning")}>
 {totalDistribuido}% de 100%
 </span>
 </div>
 <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
 <div
 className={clsx("h-full rounded-full transition-all", totalDistribuido === 100 ? "bg-status-ok" : totalDistribuido > 100 ? "bg-status-critical" : "bg-primary-500")}
 style={{ width: `${Math.min(totalDistribuido, 100)}%` }}
 />
 </div>
 {saldoRestante > 0 && saldoRestante < 100 && (
 <p className="text-micro text-status-warning font-medium mt-1.5">{saldoRestante}% restante sem alocacao</p>
 )}
 {totalDistribuido > 100 && (
 <p className="text-micro text-status-critical font-medium mt-1.5">Excede em {totalDistribuido - 100}% o valor total</p>
 )}
 </div>
 )}

 <Button variant="outline" onClick={handleAddParticipant} className="w-full">
 <Plus className="w-4 h-4" /> Adicionar Parte
 </Button>
 </div>
 </motion.div>
 )}
 </AnimatePresence>
 </div>
 </>
 ) : (
 <div className="bg-muted rounded-xl p-5 border border-border space-y-4">
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Dados do Comissionamento</p>
 <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
 <motion.div
 key={`comissao-contract-shake-${shakeKey}`}
 animate={formTouched.contractId && formErrors.contractId && shakeKey > 0 ? { x: [0, -8, 8, -8, 8, -4, 4, 0] } : {}}
 transition={{ duration: 0.4 }}
 >
 <label className="block text-sm font-medium text-foreground mb-1.5">
 Contrato de Origem <span className="text-status-critical">*</span>
 </label>
 <select
 value={selectedContractId}
 onChange={handleContractChange}
 onBlur={() => markTouched('contractId')}
 className={clsx(
 "w-full px-3 py-2.5 bg-card border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
 formTouched.contractId && formErrors.contractId
 ? "border-status-critical/40 focus:ring-rose-600/20 focus:border-status-critical"
 : "border-border focus:ring-primary-600/20 focus:border-primary-600"
 )}
 >
 <option value="">Selecione o contrato ou negócio</option>
 {availableSources.map(s => (
 <option key={s.id} value={s.id}>
 {s.isDeal ? '[Negócio] ' : ''}{s.id} - {s.title}
 </option>
 ))}
 </select>
 {formTouched.contractId && formErrors.contractId && (
 <p className="text-caption text-status-critical font-medium mt-1 flex items-center gap-1">
 <AlertCircle className="w-3 h-3" /> {formErrors.contractId}
 </p>
 )}
 </motion.div>
 <div>
 <label className="block text-sm font-medium text-foreground mb-1.5">Corretor / Parceiro</label>
 <select className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all">
 <option>Selecione o beneficiario</option>
 {participants.length > 0 ? (
 participants.map(p => (
 <option key={p.id}>{p.name || `(escolher ${p.role})`} ({p.role})</option>
 ))
 ) : (
 brokers.length > 0 ? (
   brokers.map((b) => (
     <option key={b.id} value={b.id}>{b.name}</option>
   ))
 ) : (
   <option disabled>Selecione um contrato primeiro</option>
 )
 )}
 </select>
 </div>
 </div>

 <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
 <motion.div
 key={`comissao-value-shake-${shakeKey}`}
 animate={formTouched.baseValue && formErrors.baseValue && shakeKey > 0 ? { x: [0, -8, 8, -8, 8, -4, 4, 0] } : {}}
 transition={{ duration: 0.4 }}
 >
 <label className="block text-sm font-medium text-foreground mb-1.5">
 Base de Calculo (R$) <span className="text-status-critical">*</span>
 </label>
 <input
 type="text"
 inputMode="decimal"
 value={baseValue ? formatMoneyBR(baseValue, { withSymbol: false, fractionDigits: 2 }) : ''}
 onChange={(e) => draftDispatch({ type: 'SET_BASE_VALUE', value: parseMoneyBR(e.target.value) ?? 0 })}
 onBlur={() => markTouched('baseValue')}
 placeholder="0,00"
 className={clsx(
 "w-full px-3 py-2.5 bg-card border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
 formTouched.baseValue && formErrors.baseValue
 ? "border-status-critical/40 focus:ring-rose-600/20 focus:border-status-critical"
 : "border-border focus:ring-primary-600/20 focus:border-primary-600"
 )}
 />
 {formTouched.baseValue && formErrors.baseValue && (
 <p className="text-caption text-status-critical font-medium mt-1 flex items-center gap-1">
 <AlertCircle className="w-3 h-3" /> {formErrors.baseValue}
 </p>
 )}
 </motion.div>
 <div>
 <label className="block text-sm font-medium text-foreground mb-1.5">% Comissao</label>
 <div className="relative">
 <input
 type="number"
 value={commissionPercent}
 onChange={(e) => draftDispatch({ type: 'SET_COMMISSION_PERCENT', value: Number(e.target.value) || 0 })}
 className="w-full pl-3 pr-8 py-2.5 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 />
 <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-medium">%</span>
 </div>
 </div>
 <div>
 <label className="block text-sm font-medium text-foreground mb-1.5">Valor a Pagar (R$)</label>
 <div className="w-full px-3 py-2.5 bg-status-ok-soft border border-status-ok/30 rounded-xl text-sm font-bold text-status-ok text-right">
 {formatCurrency(totalCommissionValue)}
 </div>
 </div>
 </div>

 {lancamentoOrigem === 'locacao' && (
 <div className="bg-primary-50 p-4 rounded-xl border border-primary-100 flex items-start gap-3">
 <Info className="w-4 h-4 text-primary-600 shrink-0 mt-0.5" />
 <div className="text-xs">
 <p className="font-bold text-primary-900">Regra de Locacao</p>
 <p className="text-primary-700 mt-0.5">Normalmente a comissao de locacao equivale a 1 ou mais alugueis, ou porcentagem da taxa de administracao mensal.</p>
 </div>
 </div>
 )}

 <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
 <div>
 <label className="block text-sm font-medium text-foreground mb-1.5">Condicao de Pagamento</label>
 <select className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all">
 <option>A vista (Ato do recebimento)</option>
 <option>Parcelado (Conforme cliente pagar)</option>
 </select>
 </div>
 <div>
 <label className="block text-sm font-medium text-foreground mb-1.5">Data Prevista de Pgto</label>
 <input type="date" className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all" />
 </div>
 </div>
 </div>
 )}

 {/* Actions */}
 <div className="flex items-center justify-between pt-2">
 <Button
 variant="ghost"
 onClick={() => {
 const hadData = selectedContractId || baseValue > 0;
 // Preserva tipo/origem do operador; só limpa contrato/valor/participantes.
 draftDispatch({ type: 'SET_CONTRACT', contractId: '' });
 setFormTouched({});
 setShowPreview(false);
 clearDraft();
 if (hadData) toast.info('Formulario limpo', { description: 'Todos os campos foram resetados.' });
 }}
 >
 Limpar
 </Button>
 <Button
 onClick={() => {
 // Mark all as touched to show errors
 setFormTouched({ contractId: true, baseValue: true });
 if (hasErrors) {
 setShakeKey(prev => prev + 1);
 toast.error('Preencha os campos obrigatorios', {
 description: Object.values(formErrors).join('. '),
 });
 return;
 }
 setShowPreview(true);
 }}
 >
 <Eye className="w-4 h-4" /> Revisar Lancamento
 </Button>
 </div>

 {/* Preview Panel */}
 <AnimatePresence>
 {showPreview && !hasErrors && (
 <motion.div
 initial={{ height: 0, opacity: 0 }}
 animate={{ height: 'auto', opacity: 1 }}
 exit={{ height: 0, opacity: 0 }}
 transition={{ duration: 0.25 }}
 className="overflow-hidden"
 >
 <div className="bg-primary-50/50 border border-primary-200 rounded-xl p-5 space-y-4">
 <div className="flex items-center justify-between">
 <div className="flex items-center gap-2">
 <div className="p-1.5 bg-primary-100 rounded-lg">
 <FileText className="w-4 h-4 text-primary-600" />
 </div>
 <h4 className="font-bold text-foreground">Resumo do Lancamento</h4>
 </div>
 <Button
 variant="ghost"
 size="icon"
 onClick={() => setShowPreview(false)}
 className="size-8"
 >
 <X className="w-4 h-4" />
 </Button>
 </div>

 <div className="bg-card rounded-xl border border-border divide-y divide-border">
 <div className="flex items-center justify-between px-4 py-3">
 <span className="text-xs font-medium text-muted-foreground">Tipo</span>
 <span className="text-sm font-bold text-foreground">
 {lancamentoTipo === 'recebimento' ? 'Recebimento' : 'Comissionamento'}
 </span>
 </div>
 <div className="flex items-center justify-between px-4 py-3">
 <span className="text-xs font-medium text-muted-foreground">Origem</span>
 <span className="text-sm font-bold text-foreground">
 {lancamentoOrigem === 'venda' ? 'Venda de Imovel' : 'Locacao'}
 </span>
 </div>
 <div className="flex items-center justify-between px-4 py-3">
 <span className="text-xs font-medium text-muted-foreground">Contrato</span>
 <span className="text-sm font-bold text-foreground">
 {selectedContract ? `${selectedContractId} - ${selectedContract.property_title}` : selectedContractId}
 </span>
 </div>
 {selectedContract && (
 <div className="flex items-center justify-between px-4 py-3">
 <span className="text-xs font-medium text-muted-foreground">Cliente</span>
 <span className="text-sm font-medium text-foreground">{selectedContract.client}</span>
 </div>
 )}
 <div className="flex items-center justify-between px-4 py-3">
 <span className="text-xs font-medium text-muted-foreground">Valor Principal</span>
 <span className="text-sm font-bold text-foreground">{formatCurrency(baseValue)}</span>
 </div>
 <div className="flex items-center justify-between px-4 py-3">
 <span className="text-xs font-medium text-muted-foreground">Status Inicial</span>
 <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-status-warning-soft text-status-warning border border-status-warning/30">
 <Clock className="w-3 h-3 mr-1" /> Pendente
 </span>
 </div>
 </div>

 {/* Commission split preview */}
 {lancamentoTipo === 'recebimento' && distributeCommission && participants.length > 0 && (
 <div className="bg-card rounded-xl border border-border overflow-hidden">
 <div className="px-4 py-3 bg-muted border-b border-border">
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Comissionamentos a Gerar</p>
 </div>
 <div className="divide-y divide-border">
 {participants.filter(p => p.percent > 0).map(p => {
 const pValue = totalCommissionValue * (p.percent / 100);
 return (
 <div key={p.id} className="flex items-center justify-between px-4 py-2.5">
 <div>
 <p className="text-sm font-medium text-foreground">{p.name}</p>
 <p className="text-micro text-muted-foreground uppercase">{p.role} - {p.percent}%</p>
 </div>
 <span className="text-sm font-bold text-status-critical">-{formatCurrency(pValue)}</span>
 </div>
 );
 })}
 </div>
 <div className="px-4 py-3 bg-muted border-t border-border flex items-center justify-between">
 <span className="text-xs font-bold text-muted-foreground">Total Repasses</span>
 <span className="text-sm font-bold text-status-critical">
 -{formatCurrency(participants.filter(p => p.percent > 0).reduce((a, p) => a + totalCommissionValue * (p.percent / 100), 0))}
 </span>
 </div>
 </div>
 )}

 <div className="flex items-center justify-between gap-3 pt-1">
 <p className="text-caption text-muted-foreground">
 {lancamentoTipo === 'recebimento' && distributeCommission && participants.filter(p => p.percent > 0).length > 0
 ? `Serao gerados ${1 + participants.filter(p => p.percent > 0).length} lancamentos no total`
 : 'Sera gerado 1 lancamento'
 }
 </p>
 <Button
 onClick={async () => {
 if (!selectedContractId) {
 toast.error('Selecione um contrato ou negócio antes de prosseguir.');
 return;
 }
 if (baseValue <= 0) {
 toast.error('O valor deve ser maior que zero.');
 return;
 }

 const createdIds: string[] = [];

 // Phase 6 — gera ID localmente como fallback de optimistic-UI, mas o
 // addTransaction async no CRMContext chama o backend e o servidor
 // devolve o id canônico (UUID v4 em financial.transactions). Usamos
 // crypto.randomUUID para evitar colisão até o backend confirmar.
 const mainId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `tx-${Date.now()}`;
 createdIds.push(mainId);
 addTransaction({
 id: mainId,
 contractId: selectedContractId,
 type: lancamentoTipo === 'recebimento' ? 'receita' : 'comissao',
 description: `${lancamentoTipo === 'recebimento' ? 'Recebimento' : 'Comissionamento'} - ${lancamentoOrigem === 'venda' ? 'Venda' : 'Locacao'}`,
 value: baseValue,
 date: new Date().toISOString().split('T')[0],
 status: 'Pendente'
 });

 // Phase 6 — para cada participante com broker_id real e papel mapeado,
 // criamos uma Commission persistida no backend (PENDING) em paralelo
 // ao Transaction. Mantém o Transaction como ledger e dá lifecycle
 // (approve/pay) à Commission via /financeiro/payouts.
 const commissionRoleSet = new Set(['captador', 'co_captador', 'visitador', 'fechamento']);

 let repasseCount = 0;
 if (lancamentoTipo === 'recebimento' && distributeCommission) {
 for (const p of participants) {
 const pValue = totalCommissionValue * (p.percent / 100);
 if (pValue <= 0) continue;
 repasseCount++;
 const repasseId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `tx-${Date.now()}-${repasseCount}`;
 createdIds.push(repasseId);
 addTransaction({
 id: repasseId,
 contractId: selectedContractId,
 type: 'repasse',
 description: `Repasse - ${p.role} (${p.name || 'sem broker'})`,
 value: -pValue,
 date: new Date().toISOString().split('T')[0],
 status: 'Pendente'
 });
 // Persiste Commission lado-a-lado quando o role é conhecido e
 // tem broker_id selecionado. Best-effort: falha aqui não desfaz
 // o Transaction acima (operador pode corrigir manualmente).
 const role = String(p.role || '').toLowerCase();
 if (commissionRoleSet.has(role) && p.brokerId) {
 try {
 await commissionService.create({
 deal_id: selectedContractId,
 broker_id: p.brokerId,
 amount: pValue,
 });
 } catch (err) {
 console.warn('commission persist failed', err);
 }
 }
 }
 }

 clearDraft();

 toast.success(
 lancamentoTipo === 'recebimento' ? 'Recebimento gerado com sucesso' : 'Comissionamento lancado com sucesso',
 {
 description: repasseCount > 0
 ? `${formatCurrency(baseValue)} registrado + ${repasseCount} repasse${repasseCount > 1 ? 's' : ''} de comissao gerado${repasseCount > 1 ? 's' : ''}`
 : `${formatCurrency(baseValue)} registrado como ${lancamentoTipo === 'recebimento' ? 'receita' : 'comissao'} pendente`,
 action: {
 label: 'Desfazer',
 onClick: () => {
 createdIds.forEach(id => deleteTransaction(id));
 toast.info(`${createdIds.length} lancamento${createdIds.length > 1 ? 's' : ''} removido${createdIds.length > 1 ? 's' : ''}`);
 },
 },
 duration: 8000,
 }
 );

 // Reset apenas os campos do conteúdo do lançamento; preserva tipo/origem
 // para o operador continuar lançando do mesmo contexto.
 draftDispatch({ type: 'SET_CONTRACT', contractId: '' });
 setFormTouched({});
 setShowPreview(false);
 }}
 >
 <Check className="w-4 h-4" /> Confirmar e Gerar
 </Button>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>
 </div>
 </div>

 {/* Recent Launches Table */}
 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="px-6 py-4 border-b border-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
 <div className="flex items-center gap-3">
 <h3 className="font-bold text-foreground">Lancamentos Recentes</h3>
 <span className="px-2 py-0.5 bg-muted text-muted-foreground text-micro font-bold rounded-full border border-border">{recentLaunches.length}</span>
 {!hasDateFilter && <span className="text-micro text-muted-foreground">Ultimos 5</span>}
 </div>
 <div className="flex items-center gap-3 flex-wrap">
 <div className="flex items-center gap-2">
 <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
 <input
 type="date"
 value={lancDateFrom}
 onChange={e => filtersDispatch({ type: 'SET_LANC_DATE_FROM', value: e.target.value })}
 className="px-2.5 py-1.5 bg-muted border border-border rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 placeholder="De"
 />
 <span className="text-xs text-muted-foreground">ate</span>
 <input
 type="date"
 value={lancDateTo}
 onChange={e => filtersDispatch({ type: 'SET_LANC_DATE_TO', value: e.target.value })}
 className="px-2.5 py-1.5 bg-muted border border-border rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 placeholder="Ate"
 />
 </div>
 {hasDateFilter && (
 <Button
 variant="ghost"
 size="sm"
 onClick={() => filtersDispatch({ type: 'CLEAR_LANC_DATE' })}
 className="text-status-critical hover:text-status-critical hover:bg-status-critical-soft"
 >
 Limpar
 </Button>
 )}
 <Button
 variant="link"
 size="sm"
 onClick={() => filtersDispatch({ type: 'SET_MODULE', module: 'cobrancas' })}
 >
 Ver todos
 </Button>
 </div>
 </div>
 <div className="overflow-x-auto">
 <table className="w-full text-left border-collapse min-w-[600px]">
 <thead>
 <tr className="bg-muted border-b border-border text-micro font-bold text-muted-foreground uppercase tracking-wider">
 <th className="px-6 py-3">ID</th>
 <th className="px-6 py-3">Descricao</th>
 <th className="px-6 py-3">Contrato</th>
 <th className="px-6 py-3">Data</th>
 <th className="px-6 py-3 text-right">Valor</th>
 <th className="px-6 py-3">Status</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-border">
 {recentLaunches.map(tx => (
 <tr key={tx.id} className="hover:bg-muted/50 transition-colors">
 <td className="px-6 py-3">
 <span className="text-micro font-mono font-medium text-muted-foreground bg-muted px-1.5 py-0.5 rounded border border-border">{tx.id}</span>
 </td>
 <td className="px-6 py-3 text-sm text-foreground">{tx.description}</td>
 <td className="px-6 py-3 text-sm text-muted-foreground">{tx.contractLabel}</td>
 <td className="px-6 py-3 text-sm text-muted-foreground">
 <span className="flex items-center gap-1"><Calendar className="w-3 h-3 text-muted-foreground" /> {tx.date}</span>
 </td>
 <td className="px-6 py-3 text-sm font-bold text-right">
 <span className={tx.value < 0 ? "text-status-critical" : "text-foreground"}>
 {tx.value < 0 ? '-' : ''}{formatCurrency(tx.value)}
 </span>
 </td>
 <td className="px-6 py-3">
 <StatusBadge status={tx.status} />
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 {recentLaunches.length === 0 && (
 <EmptyState
 icon={Search}
 message={hasDateFilter ? 'Nenhum lançamento encontrado no período selecionado.' : 'Nenhum lançamento registrado ainda.'}
 className="border-none bg-transparent my-6"
 />
 )}
 </div>
 </div>
 </div>
 );
 };

 const formatCurrency = (val: number) => {
 if (isNaN(val) || val == null) return "R$ 0,00";
 return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Math.abs(val));
 };

 const handleTabChange = (tab: string) => {
 filtersDispatch({ type: 'SET_COBRANCA_SUB_TAB', tab: tab as 'todas' | 'cobrancas' });
 };

 /*
 const toggleDropdown = (id: string) => {
 setOpenDropdownId(prev => prev === id ? null : id);
 };
 */

 // mapChargeStatus extraído para utils/charge.ts (compartilhado com drawer,
 // row actions e ComissoesTab — fonte única para o rótulo do status).

 const renderCobrancas = () => {
 // Map charges from backend
 const chargesList = charges.map((ch: Charge) => {
 const contract = contracts.find(c => c.id === ch.contract_id);
 const mappedStatus = mapChargeStatus(ch.status);
 return {
 id: ch.id,
 tipo: 'Cobrança',
 pessoa: contract?.client || ch.tenant_party_id || 'Inquilino',
 imovel: contract?.property_title || ch.property_id || 'N/A',
 valor: ch.total_amount,
 data: ch.due_date ? ch.due_date.split('T')[0] : ch.created_at.split('T')[0],
 status: mappedStatus,
 categoria: ch.type || 'Aluguel/Venda',
 desc: ch.description || `Cobrança ${ch.reference_month}`,
 contractId: ch.contract_id,
 _source: 'charge' as const,
 _chargeId: ch.id,
 _paymentUrl: ch.payment_url,
 };
 });

 // Map legacy transactions (maintenance charges and manual launches)
 const txList = transactions.map(tx => {
 const contract = contracts.find(c => c.id === tx.contractId);
 const isMaintenance = tx.description.includes('OS ') || tx.description.includes('Manutenção') || tx.description.includes('Serviço de');

 return {
 id: tx.id,
 tipo: tx.type === 'receita' ? 'Receita' : tx.type === 'despesa' ? 'Despesa' : tx.type,
 pessoa: contract?.client || 'Sistema',
 imovel: contract?.property_title || tx.contractId || 'N/A',
 valor: tx.value,
 data: tx.date,
 status: tx.status,
 categoria: isMaintenance ? 'Manutenção/Vistoria' : (tx.type === 'receita' ? 'Aluguel/Venda' : 'Taxa/Repasse'),
 desc: tx.description,
 contractId: tx.contractId,
 _source: 'transaction' as const,
 _chargeId: null as string | null,
 };
 });

 // Combine: charges first, then transactions
 const transactionsList = [...chargesList, ...txList];

 // Apply filters
 const filteredList = transactionsList.filter(t => {
 const matchesSearch = !cobrancaSearch ||
 t.pessoa.toLowerCase().includes(cobrancaSearch.toLowerCase()) ||
 t.imovel.toLowerCase().includes(cobrancaSearch.toLowerCase()) ||
 t.desc.toLowerCase().includes(cobrancaSearch.toLowerCase()) ||
 t.id.toLowerCase().includes(cobrancaSearch.toLowerCase());
 const matchesStatus = cobrancaStatusFilter === 'Todos' || t.status === cobrancaStatusFilter;
 const matchesTab = activeTab === 'cobrancas' ? t.categoria === 'Manutenção/Vistoria' : true;
 return matchesSearch && matchesStatus && matchesTab;
 });

 // Summary: prefer charge data for financial totals. Backend devolve status
 // em UPPER (PENDING/PAID/OVERDUE/PARTIALLY_PAID/CANCELLED) — comparações
 // em lower-case acima da correção zeravam os totais.
 const chargesPending = charges.filter((c: Charge) => c.status === 'PENDING' || c.status === 'OVERDUE' || c.status === 'PARTIALLY_PAID').reduce((acc, c: Charge) => acc + c.total_amount, 0);
 const chargesPaid = charges.filter((c: Charge) => c.status === 'PAID').reduce((acc, c: Charge) => acc + (c.paid_amount || c.total_amount), 0);
 const chargesLate = charges.filter((c: Charge) => c.status === 'OVERDUE').reduce((acc, c: Charge) => acc + c.total_amount, 0);
 const txPending = transactions.filter(t => t.status === 'Pendente').reduce((acc, t) => acc + Math.abs(t.value), 0);
 const txPaid = transactions.filter(t => t.status === 'Pago').reduce((acc, t) => acc + Math.abs(t.value), 0);
 const txLate = transactions.filter(t => t.status === 'Em Atraso').reduce((acc, t) => acc + Math.abs(t.value), 0);

 const pendingTotal = chargesPending + txPending;
 const paidTotal = chargesPaid + txPaid;
 const lateTotal = chargesLate + txLate;
 const allTotal = pendingTotal + paidTotal;

 const dynamicStats = [
 { label: "Total Transações", value: formatCurrency(allTotal), icon: TrendingDown, iconBg: "bg-muted", iconColor: "text-muted-foreground" },
 { label: "Pagas", value: formatCurrency(paidTotal), icon: CheckCircle2, iconBg: "bg-status-ok-soft", iconColor: "text-status-ok" },
 { label: "Pendentes", value: formatCurrency(pendingTotal), icon: Clock, iconBg: "bg-status-warning-soft", iconColor: "text-status-warning" },
 { label: "Em Atraso", value: formatCurrency(lateTotal), icon: AlertCircle, iconBg: "bg-status-critical-soft", iconColor: "text-status-critical" },
 ];

 return (
 <div className="space-y-8 animate-in fade-in duration-300">
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0, marginBottom: 0 }}
 animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
 exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 {/* Tab Flow Description */}
 <div className="bg-primary-50/50 border border-primary-200 rounded-2xl p-5">
 <div className="flex items-start gap-4">
 <div className="p-2.5 bg-primary-100 rounded-xl shrink-0">
 <CreditCard className="w-5 h-5 text-primary-600" />
 </div>
 <div>
 <h3 className="text-base font-bold text-foreground mb-1">Gestão de Cobranças</h3>
 <p className="text-sm text-muted-foreground">
 Acompanhe e gerencie todos os recebimentos. Crie novas cobranças manuais para inquilinos,<br/>
 monitore os pagamentos e registre a confirmação do valor recebido.
 </p>
 </div>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
 <div>
 <h2 className="text-2xl font-bold text-foreground">Cobranças e Transações</h2>
 <p className="text-sm text-muted-foreground mt-1">Visão geral do faturamento, incluindo cobranças de manutenções</p>
 </div>
 <div className="flex flex-wrap items-center gap-3">
            <Can permission="finance:export">
              <Button
 variant="outline"
 onClick={() => setExportConfig({
 title: "Relatorio de Cobrancas e Transacoes",
 subtitle: "Modulo Financeiro - suitee",
 filterDescription: [cobrancaSearch && `Busca: "${cobrancaSearch}"`, cobrancaStatusFilter !== 'Todos' && `Status: ${cobrancaStatusFilter}`, activeTab !== 'todas' && 'Apenas Manutencoes'].filter(Boolean).join(' | ') || undefined,
 columns: [
 { key: 'id', label: 'ID' },
 { key: 'pessoa', label: 'Pessoa / Contrato' },
 { key: 'imovel', label: 'Imovel' },
 { key: 'categoria', label: 'Categoria' },
 { key: 'desc', label: 'Descricao' },
 { key: 'valor', label: 'Valor (R$)', align: 'right', format: (v: number) => formatCurrency(v) },
 { key: 'data', label: 'Data' },
 { key: 'status', label: 'Status' },
 ],
 data: filteredList,
 dateKey: 'data',
 summaryRows: [
 { label: 'Total', value: formatCurrency(allTotal) },
 { label: 'Pagas', value: formatCurrency(paidTotal), color: '#059669' },
 { label: 'Pendentes', value: formatCurrency(pendingTotal), color: '#d97706' },
 { label: 'Em Atraso', value: formatCurrency(lateTotal), color: '#e11d48' },
 ],
 recalcSummary: (d) => {
 const paid = d.filter(t => t.status === 'Pago' || t.status === 'Concluído').reduce((a: number, c: any) => a + c.valor, 0);
 const pending = d.filter(t => t.status === 'Pendente').reduce((a: number, c: any) => a + c.valor, 0);
 const late = d.filter(t => t.status === 'Em Atraso').reduce((a: number, c: any) => a + c.valor, 0);
 return [
 { label: 'Total', value: formatCurrency(paid + pending + late) },
 { label: 'Pagas', value: formatCurrency(paid), color: '#059669' },
 { label: 'Pendentes', value: formatCurrency(pending), color: '#d97706' },
 { label: 'Em Atraso', value: formatCurrency(late), color: '#e11d48' },
 ];
 },
 })}
              >
                <Download className="w-4 h-4" /> Exportar
              </Button>
            </Can>
            <Can permission="system:view_audit_trail">
              <Button
                variant="outline"
                onClick={() => setAudit({ entityId: '__all__', label: 'Todas as Transacoes' })}
              >
                <History className="w-4 h-4" /> Historico
              </Button>
            </Can>
            <Button variant="outline" onClick={() => navigate('/financeiro/regua')}>
              <Settings className="w-4 h-4" /> Régua
            </Button>
            <Can permission="finance:write">
              <Button
                onClick={() => setShowNovaCobranca(true)}
              >
                <Plus className="w-4 h-4" /> Nova Cobrança
              </Button>
            </Can>
          </div>
        </div>
 </motion.div>
 )}
 </AnimatePresence>

 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0, marginBottom: 0 }}
 animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
 exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
 {dynamicStats.map((stat, idx) => (
 <div key={idx} className="bg-card p-6 rounded-2xl border border-border shadow-sm flex items-center gap-5 hover:border-primary-200 transition-colors">
 <div className={`w-12 h-12 rounded-xl flex items-center justify-center border border-border ${stat.iconBg}`}>
 <stat.icon className={`w-6 h-6 ${stat.iconColor}`} />
 </div>
 <div>
 <p className="text-sm font-medium text-muted-foreground mb-1">{stat.label}</p>
 <h3 className="text-3xl font-bold text-foreground">{stat.value}</h3>
 </div>
 </div>
 ))}
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <div className="bg-card rounded-2xl border border-border shadow-sm flex flex-col overflow-hidden">
 <div className="p-5 border-b border-border flex flex-col lg:flex-row justify-between lg:items-center gap-4">
 <div>
 <h2 className="text-lg font-bold text-foreground mb-3">Lista de Movimentações</h2>
 <div className="flex items-center gap-4 text-sm text-muted-foreground">
 <div className="flex items-center gap-2 relative">
 <span>Status:</span>
 <Button
 variant="outline"
 size="sm"
 onClick={() => filtersDispatch({ type: 'TOGGLE_TAB_STATUS_OPEN', tab: 'cobranca' })}
 className="font-medium"
 >
 {cobrancaStatusFilter} <ChevronDown className="w-4 h-4 text-muted-foreground" />
 </Button>
 {cobrancaStatusOpen && (
 <div className="absolute top-full left-0 mt-1 bg-card border border-border rounded-xl shadow-lg z-20 min-w-[140px] py-1">
 {['Todos', 'Pendente', 'Pago', 'Em Atraso'].map(s => (
 <Button
 key={s}
 variant="ghost"
 size="sm"
 onClick={() => filtersDispatch({ type: 'SET_TAB_STATUS', tab: 'cobranca', status: s })}
 className={clsx("w-full justify-start font-normal", cobrancaStatusFilter === s ? "font-bold text-primary-600 bg-primary-50" : "text-foreground")}
 >
 {s}
 </Button>
 ))}
 </div>
 )}
 </div>
 </div>
 </div>

 <div className="flex flex-col items-end gap-2 w-full lg:w-auto">
 <div className="relative w-full max-w-xs">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={cobrancaSearch}
 onChange={e => filtersDispatch({ type: 'SET_TAB_SEARCH', tab: 'cobranca', search: e.target.value })}
 placeholder="Buscar pessoa, imovel, descricao..."
 className="w-full pl-9 pr-4 py-2 border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 />
 </div>
 <span className="text-xs text-muted-foreground">{filteredList.length} de {transactionsList.length} movimentacao(oes)</span>
 </div>
 </div>

 <div className="p-5">
 <div className="bg-primary-50 border border-primary-100 rounded-xl p-3 flex items-center gap-3 mb-5">
 <Info className="w-5 h-5 text-primary-600" />
 <p className="text-sm font-medium text-primary-700">
 As cobranças geradas nas <strong>Manutenções e Vistorias</strong> já estão refletidas aqui de forma unificada.
 </p>
 </div>

 <div className="flex bg-muted/50 p-1 rounded-xl mb-5 border border-border">
 <button onClick={() => handleTabChange('todas')} className={clsx("flex-1 text-sm font-bold py-2.5 rounded-lg transition-colors", activeTab === 'todas' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
 Todas Transações
 </button>
 <button onClick={() => handleTabChange('cobrancas')} className={clsx("flex-1 flex items-center justify-center gap-2 text-sm font-bold py-2.5 rounded-lg transition-colors", activeTab === 'cobrancas' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
 <FileText className="w-4 h-4" /> Apenas Manutenções
 </button>
 </div>

 <div className="overflow-x-auto">
 <table className="w-full text-left border-collapse">
 <thead>
 <tr className="text-muted-foreground text-xs font-bold uppercase border-b border-border">
 <th className="py-3 px-4">Pessoa / Contrato</th>
 <th className="py-3 px-4">Imóvel</th>
 <th className="py-3 px-4">Categoria / Descrição</th>
 <th className="py-3 px-4">Valor</th>
 <th className="py-3 px-4">Data</th>
 <th className="py-3 px-4">Status</th>
 <th className="py-3 px-4 text-right">Ações</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-border text-sm">
 {loadingInvoices && filteredList.length === 0 ? (
 Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={`sk-${i}`} cols={7} />)
 ) : filteredList.map((tx) => (
 <tr key={tx.id} className="hover:bg-muted/50 transition-colors group">
 <td className="py-4 px-4 font-bold text-foreground">{tx.pessoa}</td>
 <td className="py-4 px-4 text-muted-foreground">{tx.imovel}</td>
 <td className="py-4 px-4">
 <div className="flex flex-col gap-1">
 <span className={clsx("inline-flex items-center w-fit gap-1.5 px-2 py-0.5 rounded text-micro font-bold border", tx.categoria === 'Manutenção/Vistoria' ? 'bg-primary-50 text-primary-700 border-primary-200' : 'bg-muted text-muted-foreground border-border')}>
 <Zap className="w-3 h-3" /> {tx.categoria}
 </span>
 <span className="text-xs text-muted-foreground truncate max-w-[200px]" title={tx.desc}>{tx.desc}</span>
 </div>
 </td>
 <td className="py-4 px-4 font-bold text-foreground">{formatCurrency(tx.valor)}</td>
 <td className="py-4 px-4 text-muted-foreground flex items-center gap-1.5 mt-2">
 <Calendar className="w-3.5 h-3.5 text-muted-foreground" /> {tx.data}
 </td>
 <td className="py-4 px-4">
 <StatusBadge status={tx.status} />
 </td>
 <td className="py-4 px-4 text-right">
 <div className="flex items-center justify-end gap-2 relative">
 {tx._source === 'charge' && tx._paymentUrl && (
 <a
 href={tx._paymentUrl}
 target="_blank"
 rel="noreferrer"
 className="p-1.5 text-muted-foreground hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors"
 title="Pagar / Ver Link"
 >
 <Wallet className="w-4 h-4" />
 </a>
 )}
 {tx.status === 'Pendente' && (
 <Button
 variant="outline"
 size="sm"
 className="text-status-ok hover:text-status-ok hover:bg-status-ok-soft border-status-ok/20"
 onClick={() => {
 if (tx._source === 'charge' && tx._chargeId) {
 setMarkingPaid({ chargeId: tx._chargeId, defaultAmount: tx.valor });
 } else {
 openConfirm({
 title: 'Confirmar Baixa de Pagamento',
 description: `Deseja registrar o pagamento de ${formatCurrency(tx.valor)} referente a "${tx.desc || tx.id}"?`,
 confirmLabel: 'Confirmar Baixa',
 variant: 'warning',
 doubleConfirm: true,
 doubleConfirmLabel: 'Esta acao altera o status financeiro deste lancamento.',
 onConfirm: () => {
 closeConfirm();
 updateTransaction(tx.id, { status: 'Pago' });
 toast.success('Pagamento registrado', {
 description: `${tx.desc || tx.id} - ${formatCurrency(tx.valor)} baixado como pago.`,
 action: {
 label: 'Desfazer',
 onClick: () => {
 updateTransaction(tx.id, { status: 'Pendente' });
 toast.info('Pagamento revertido para Pendente');
 },
 },
 });
 },
 });
 }
 }}
 >
 <CheckCircle2 className="w-3.5 h-3.5" /> Baixar
 </Button>
 )}
 {tx._source === 'transaction' && (
 <Button
 variant="ghost"
 size="sm"
 onClick={() => {
 const originalTx = transactions.find(t => t.id === tx.id);
 if (originalTx) setEditing({ tx: originalTx, mode: 'cobranca' });
 }}
 className="text-muted-foreground hover:text-primary-600 hover:bg-primary-50"
 >
 <Pencil className="w-3.5 h-3.5" /> Editar
 </Button>
 )}
 <Button
   variant="ghost"
   size="sm"
   onClick={() => {
     // Para charges, abre o drawer especializado (audit/line items/ações
     // condicionais por status). Caso contrário, mantém o painel legado
     // de Transaction, que ainda atende outras origens.
     if (tx._source === 'charge' && tx._chargeId) {
       setSelectedChargeId(tx._chargeId as string);
     } else {
       setSelectedTransaction(tx);
     }
   }}
   className="text-muted-foreground hover:text-primary-600 hover:bg-primary-50"
 >
   <Eye className="w-4 h-4" /> Detalhes
 </Button>
 {tx._source === 'charge' && tx._chargeId && (() => {
   const liveCharge = charges.find((c: Charge) => c.id === tx._chargeId);
   if (!liveCharge) return null;
   const acts = availableChargeActions(liveCharge.status);
   if (acts.length === 0) return null;
   return (
     <DropdownMenu>
       <DropdownMenuTrigger
         type="button"
         className="inline-flex items-center justify-center h-8 w-8 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
         aria-label="Mais ações"
         title="Mais ações"
       >
         <MoreHorizontal className="w-4 h-4" />
       </DropdownMenuTrigger>
       <DropdownMenuContent align="end" className="w-52">
         {acts.includes('pay') && (
           <DropdownMenuItem onSelect={() => handleChargeAction('pay', liveCharge)}>
             <DollarSign className="w-4 h-4 mr-2" /> Marcar Pago
           </DropdownMenuItem>
         )}
         {acts.includes('edit') && (
           <DropdownMenuItem onSelect={() => handleChargeAction('edit', liveCharge)}>
             <Pencil className="w-4 h-4 mr-2" /> Editar
           </DropdownMenuItem>
         )}
         {acts.includes('notify') && (
           <DropdownMenuItem onSelect={() => handleChargeAction('notify', liveCharge)}>
             <Send className="w-4 h-4 mr-2" /> Notificar
           </DropdownMenuItem>
         )}
         {acts.includes('receipt') && (
           <DropdownMenuItem onSelect={() => handleChargeAction('receipt', liveCharge)}>
             <Receipt className="w-4 h-4 mr-2" /> Recibo
           </DropdownMenuItem>
         )}
         {acts.includes('qr') && (
           <DropdownMenuItem onSelect={() => handleChargeAction('qr', liveCharge)}>
             <QrCode className="w-4 h-4 mr-2" /> QR Code
           </DropdownMenuItem>
         )}
         {acts.includes('cancel') && (
           <>
             <DropdownMenuSeparator />
             <DropdownMenuItem
               onSelect={() => handleChargeAction('cancel', liveCharge)}
               className="text-status-critical focus:bg-status-critical-soft focus:text-status-critical"
             >
               <XCircle className="w-4 h-4 mr-2" /> Cancelar Cobrança
             </DropdownMenuItem>
           </>
         )}
       </DropdownMenuContent>
     </DropdownMenu>
   );
 })()}
 <Button
 variant="ghost"
 size="icon"
 onClick={() => setAudit({ entityId: tx.id, label: tx.desc })}
 className="size-8 text-muted-foreground"
 title="Historico de alteracoes"
 >
 <History className="w-3.5 h-3.5" />
 </Button>
 </div>
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 {!loadingInvoices && filteredList.length === 0 && (
 <EmptyState
 icon={Search}
 message={cobrancaSearch || cobrancaStatusFilter !== 'Todos' ? 'Nenhuma cobrança encontrada para os filtros selecionados.' : 'Nenhuma cobrança encontrada.'}
 className="border-none bg-transparent my-6"
 />
 )}
 </div>
 </div>
 </div>
 </div>
 );
 };

 const mapTransferStatus = (status: string): 'Pendente' | 'Concluído' | 'Aprovado' => {
 if (status === 'processed' || status === 'completed') return 'Concluído';
 if (status === 'approved') return 'Aprovado';
 return 'Pendente';
 };

 const renderRepasses = () => {
 // Map real transfers from backend
 const transfersList = transfers.map((tr: OwnerTransfer) => {
 const contract = contracts.find(c => c.id === tr.contract_id);
 const mappedStatus = mapTransferStatus(tr.status);
 return {
 id: tr.id,
 prop: contract?.client || tr.owner_id || 'Proprietário',
 imovel: contract?.property_title || tr.property_id || 'Imóvel',
 periodo: tr.reference_month,
 aluguel: tr.gross_rent,
 taxa: tr.admin_fee_amount + tr.maintenance_deductions + tr.other_deductions,
 liquido: tr.net_amount,
 data: tr.processed_at ? tr.processed_at.split('T')[0] : (mappedStatus === 'Concluído' ? tr.updated_at.split('T')[0] : '-'),
 sortDate: tr.created_at.split('T')[0],
 status: mappedStatus,
 _transferId: tr.id,
 _rawStatus: tr.status,
 };
 });

 // Also include legacy transaction-based repasses not in transfers
 const legacyRepasses = transactions
 .filter(t => t.type === 'repasse' || (t.type === 'despesa' && t.description.toLowerCase().includes('repasse')))
 .map(tx => {
 const contract = contracts.find(c => c.id === tx.contractId);
 const valorLiquido = Math.abs(tx.value);
 const valorBruto = (tx as any).grossValue || (valorLiquido / 0.9);
 const taxa = (tx as any).adminFee || (valorBruto - valorLiquido);

 return {
 id: tx.id,
 prop: contract?.client || 'Proprietario nao identificado',
 imovel: contract?.property_title || 'Imovel avulso',
 periodo: (tx as any).month || tx.date.substring(0, 7),
 aluguel: valorBruto,
 taxa: taxa,
 liquido: valorLiquido,
 data: tx.status === 'Pago' ? ((tx as any).paymentDate || tx.date) : '-',
 sortDate: tx.date,
 status: tx.status === 'Pago' ? 'Concluído' : 'Pendente' as 'Pendente' | 'Concluído' | 'Aprovado',
 _transferId: null as string | null,
 _rawStatus: tx.status,
 };
 });

 const repassesList = [...transfersList, ...legacyRepasses];

 // Apply filters
 const filteredRepasses = repassesList.filter(r => {
 const matchesSearch = !repasseSearch ||
 r.prop.toLowerCase().includes(repasseSearch.toLowerCase()) ||
 r.imovel.toLowerCase().includes(repasseSearch.toLowerCase()) ||
 r.id.toLowerCase().includes(repasseSearch.toLowerCase());
 const matchesStatus = repasseStatusFilter === 'Todos' || r.status === repasseStatusFilter;
 return matchesSearch && matchesStatus;
 });

 return (
 <div className="space-y-6 animate-in fade-in duration-300">
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0, marginBottom: 0 }}
 animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
 exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 {/* Tab Flow Description */}
 <div className="bg-status-critical-soft/50 border border-status-critical/30 rounded-2xl p-5">
 <div className="flex items-start gap-4">
 <div className="p-2.5 bg-status-critical-soft rounded-xl shrink-0">
 <Hand className="w-5 h-5 text-status-critical" />
 </div>
 <div>
 <h3 className="text-base font-bold text-foreground mb-1">Controle de Repasses</h3>
 <p className="text-sm text-muted-foreground">
 Gerencie repasses aos proprietários de imóveis e parceiros.<br/>
 Agende novos repasses com descontos de taxa administrativa e IRRF aplicados automaticamente.
 </p>
 </div>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
 <div>
 <div className="flex items-center gap-3">
 <h2 className="text-2xl font-bold text-foreground">Repasses</h2>
 <span className="px-2.5 py-0.5 bg-muted text-muted-foreground text-xs font-bold rounded-full border border-border">{repassesList.length} repasses</span>
 </div>
 <p className="text-sm text-muted-foreground mt-1">Gerencie os repasses aos proprietários de imóveis e parceiros</p>
 </div>
 <div className="flex items-center gap-3">
 <Button
 variant="outline"
 onClick={() => setExportConfig({
 title: "Relatorio de Repasses",
 subtitle: "Repasses aos proprietarios - suitee",
 filterDescription: [repasseSearch && `Busca: "${repasseSearch}"`, repasseStatusFilter !== 'Todos' && `Status: ${repasseStatusFilter}`].filter(Boolean).join(' | ') || undefined,
 columns: [
 { key: 'id', label: 'Codigo' },
 { key: 'prop', label: 'Beneficiario' },
 { key: 'imovel', label: 'Origem' },
 { key: 'periodo', label: 'Referencia' },
 { key: 'aluguel', label: 'Valor Base', align: 'right', format: (v: number) => formatCurrency(v) },
 { key: 'taxa', label: 'Deducoes', align: 'right', format: (v: number) => `-${formatCurrency(v)}` },
 { key: 'liquido', label: 'Valor Liquido', align: 'right', format: (v: number) => formatCurrency(v) },
 { key: 'data', label: 'Data Repasse' },
 { key: 'status', label: 'Status' },
 ],
 data: filteredRepasses,
 dateKey: 'sortDate',
 summaryRows: [
 { label: 'Total Repasses', value: String(filteredRepasses.length) },
 { label: 'Valor Bruto Total', value: formatCurrency(filteredRepasses.reduce((a, r) => a + r.aluguel, 0)) },
 { label: 'Total Deducoes', value: `-${formatCurrency(filteredRepasses.reduce((a, r) => a + r.taxa, 0))}`, color: '#e11d48' },
 { label: 'Liquido Total', value: formatCurrency(filteredRepasses.reduce((a, r) => a + r.liquido, 0)), color: '#059669' },
 ],
 recalcSummary: (d) => [
 { label: 'Total Repasses', value: String(d.length) },
 { label: 'Valor Bruto Total', value: formatCurrency(d.reduce((a: number, r: any) => a + r.aluguel, 0)) },
 { label: 'Total Deducoes', value: `-${formatCurrency(d.reduce((a: number, r: any) => a + r.taxa, 0))}`, color: '#e11d48' },
 { label: 'Liquido Total', value: formatCurrency(d.reduce((a: number, r: any) => a + r.liquido, 0)), color: '#059669' },
 ],
 })}
 >
 <Download className="w-4 h-4" /> Exportar
 </Button>
 <Button
 variant="outline"
 onClick={() => {
 const pendingTransfers = transfers.filter((t: OwnerTransfer) => t.status === 'pending');
 if (pendingTransfers.length === 0) {
 toast.info('Nenhum repasse pendente para processar automaticamente.');
 return;
 }
 openConfirm({
 title: 'Processar Repasses Automáticos',
 description: `Deseja aprovar e processar ${pendingTransfers.length} repasse(s) pendente(s)?`,
 confirmLabel: 'Processar Todos',
 variant: 'warning',
 doubleConfirm: true,
 doubleConfirmLabel: 'Todos os repasses pendentes serao aprovados e processados.',
 onConfirm: async () => {
 closeConfirm();
 let ok = 0;
 for (const tr of pendingTransfers) {
 try { await processTransfer(tr.id); ok++; } catch { }
 }
 toast.success(`${ok} repasse(s) processado(s) com sucesso.`);
 },
 });
 }}
 >
 Processar Repasses Automáticos
 </Button>
 <Button
 onClick={() => setShowNovoRepasse(true)}
 >
 <Plus className="w-4 h-4" /> Novo Repasse
 </Button>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="p-4 border-b border-border bg-muted/50 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
 <div className="relative flex-1 max-w-md">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={repasseSearch}
 onChange={e => filtersDispatch({ type: 'SET_TAB_SEARCH', tab: 'repasse', search: e.target.value })}
 placeholder="Buscar por codigo, proprietario ou imovel..."
 className="w-full pl-9 pr-4 py-2 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 />
 </div>
 <div className="relative">
 <Button
 variant="outline"
 size="sm"
 onClick={() => filtersDispatch({ type: 'TOGGLE_TAB_STATUS_OPEN', tab: 'repasse' })}
 className="font-medium"
 >
 <Filter className="w-3.5 h-3.5 text-muted-foreground" /> {repasseStatusFilter} <ChevronDown className="w-4 h-4 text-muted-foreground" />
 </Button>
 {repasseStatusOpen && (
 <div className="absolute top-full right-0 mt-1 bg-card border border-border rounded-xl shadow-lg z-20 min-w-[140px] py-1">
 {['Todos', 'Pendente', 'Aprovado', 'Concluído'].map(s => (
 <Button
 key={s}
 variant="ghost"
 size="sm"
 onClick={() => filtersDispatch({ type: 'SET_TAB_STATUS', tab: 'repasse', status: s })}
 className={clsx("w-full justify-start font-normal", repasseStatusFilter === s ? "font-bold text-primary-600 bg-primary-50" : "text-foreground")}
 >
 {s}
 </Button>
 ))}
 </div>
 )}
 </div>
 <span className="text-xs text-muted-foreground">{filteredRepasses.length} de {repassesList.length}</span>
 </div>
 <div className="overflow-x-auto">
 <table className="w-full text-left border-collapse">
 <thead>
 <tr className="border-b border-border text-muted-foreground text-xs font-medium tracking-wide bg-card">
 <th className="px-6 py-4">Código</th>
 <th className="px-6 py-4">Beneficiário</th>
 <th className="px-6 py-4">Origem</th>
 <th className="px-6 py-4">Referência</th>
 <th className="px-6 py-4">Valor Base</th>
 <th className="px-6 py-4">Deduções</th>
 <th className="px-6 py-4">Valor Líquido</th>
 <th className="px-6 py-4">Data Repasse</th>
 <th className="px-6 py-4">Status</th>
 <th className="px-6 py-4 text-right">Ações</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-border">
 {loadingInvoices && filteredRepasses.length === 0 ? (
 Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={`sk-rep-${i}`} cols={10} />)
 ) : filteredRepasses.map((item) => (
 <tr key={item.id} className="hover:bg-muted/50 transition-colors">
 <td className="px-6 py-4 text-xs font-bold text-foreground">{item.id}</td>
 <td className="px-6 py-4 text-sm font-medium text-foreground">{item.prop}</td>
 <td className="px-6 py-4 text-sm text-muted-foreground">{item.imovel}</td>
 <td className="px-6 py-4 text-sm text-muted-foreground">{item.periodo}</td>
 <td className="px-6 py-4 text-sm font-medium text-foreground">{formatCurrency(item.aluguel)}</td>
 <td className="px-6 py-4 text-sm font-medium text-status-critical">-{formatCurrency(item.taxa)}</td>
 <td className="px-6 py-4 text-sm font-bold text-foreground">{formatCurrency(item.liquido)}</td>
 <td className="px-6 py-4 text-sm text-muted-foreground">{item.data}</td>
 <td className="px-6 py-4">
 <span className={clsx(
 "px-2.5 py-1 text-caption font-bold rounded-full",
 item.status === 'Concluído' ? "bg-primary-900 text-white" :
 item.status === 'Aprovado' ? "bg-status-ok-soft text-status-ok" :
 "bg-status-warning-soft text-status-warning"
 )}>
 {item.status}
 </span>
 </td>
 <td className="px-6 py-4 text-right">
 <div className="flex items-center justify-end gap-2">
 {item.status === 'Pendente' && item._transferId && (
 <Button
 variant="ghost"
 size="sm"
 className="text-primary-600 hover:text-primary-700 hover:bg-primary-50"
 onClick={() => {
 openConfirm({
 title: 'Aprovar Repasse',
 description: `Deseja aprovar o repasse de ${formatCurrency(item.liquido)} para "${item.prop}"?`,
 confirmLabel: 'Aprovar',
 variant: 'default',
 onConfirm: async () => {
 closeConfirm();
 try {
 await approveTransfer(item._transferId!);
 toast.success('Repasse aprovado', { description: `${item.prop} - ${formatCurrency(item.liquido)}` });
 } catch {
 toast.error('Erro ao aprovar repasse');
 }
 },
 });
 }}
 >
 Aprovar
 </Button>
 )}
 {item.status === 'Aprovado' && item._transferId && (
 <Button
 variant="ghost"
 size="sm"
 className="text-status-ok hover:text-status-ok hover:bg-status-ok-soft"
 onClick={() => {
 openConfirm({
 title: 'Processar Repasse',
 description: `Deseja processar o repasse de ${formatCurrency(item.liquido)} para "${item.prop}"? Isso indica que o deposito foi realizado.`,
 confirmLabel: 'Processar',
 variant: 'warning',
 doubleConfirm: true,
 doubleConfirmLabel: 'O repasse sera marcado como concluido. Verifique se o deposito foi realizado.',
 onConfirm: async () => {
 closeConfirm();
 try {
 await processTransfer(item._transferId!);
 toast.success('Repasse processado', { description: `${item.prop} - ${formatCurrency(item.liquido)} concluido.` });
 } catch {
 toast.error('Erro ao processar repasse');
 }
 },
 });
 }}
 >
 Processar
 </Button>
 )}
 {item.status === 'Pendente' && !item._transferId && (
 <Button
 variant="ghost"
 size="sm"
 className="text-status-ok hover:text-status-ok hover:bg-status-ok-soft"
 onClick={() => {
 openConfirm({
 title: 'Confirmar Baixa do Repasse',
 description: `Deseja dar baixa no repasse de ${formatCurrency(item.liquido)} para "${item.prop}"?`,
 confirmLabel: 'Dar Baixa',
 variant: 'warning',
 doubleConfirm: true,
 doubleConfirmLabel: 'O repasse sera marcado como pago. Verifique se o deposito foi realizado.',
 onConfirm: () => {
 closeConfirm();
 updateTransaction(item.id, { status: 'Pago' });
 toast.success('Repasse baixado', {
 description: `Repasse ${item.id} para ${item.prop} - ${formatCurrency(item.liquido)} marcado como pago.`,
 action: {
 label: 'Desfazer',
 onClick: () => {
 updateTransaction(item.id, { status: 'Pendente' });
 toast.info('Repasse revertido para Pendente');
 },
 },
 });
 },
 });
 }}
 >
 Dar Baixa
 </Button>
 )}
 {!item._transferId && (
 <Button
 variant="ghost"
 size="sm"
 onClick={() => {
 const originalTx = transactions.find(t => t.id === item.id);
 if (originalTx) setEditing({ tx: originalTx, mode: 'repasse' });
 }}
 className="text-muted-foreground hover:text-primary-600 hover:bg-primary-50"
 >
 <Pencil className="w-3 h-3" /> Editar
 </Button>
 )}
 <Button
 variant="ghost"
 size="sm"
 onClick={() => setSelectedTransaction(item)}
 className="text-muted-foreground hover:text-primary-600 hover:bg-primary-50"
 >
 Detalhes
 </Button>
 <Button
 variant="ghost"
 size="icon"
 onClick={() => setAudit({ entityId: item.id, label: item.prop + ' - ' + item.periodo })}
 className="size-7 text-muted-foreground"
 title="Historico de alteracoes"
 >
 <History className="w-3.5 h-3.5" />
 </Button>
 </div>
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 {!loadingInvoices && filteredRepasses.length === 0 && (
 <EmptyState
 icon={Search}
 message={repasseSearch || repasseStatusFilter !== 'Todos' ? 'Nenhum repasse encontrado para os filtros selecionados.' : 'Nenhum repasse encontrado no sistema. Gere repasses via Lançamentos.'}
 className="border-none bg-transparent my-6"
 />
 )}
 </div>
 </div>
 </div>
 );
 };

 const renderContas = () => {
 // Generate utilities from active rental contracts
 const activeRentals = contracts.filter(c => c.type === 'locacao' && c.status === ContractStatus.ACTIVE);

 // Create a deterministic array of utilities based on active rentals
 const dynamicContas = activeRentals.flatMap((c, idx) => {
 const baseValue = c.value || 0;
 const utilities = [];

 // Água
 utilities.push({ id: `${c.id}-agua`, imovel: c.property_title, inquilino: c.client, tipo: 'Água', valor: Math.max(80, Math.round(baseValue * 0.05)), status: 'Automático' });
 // Luz
 utilities.push({ id: `${c.id}-luz`, imovel: c.property_title, inquilino: c.client, tipo: 'Luz', valor: Math.max(150, Math.round(baseValue * 0.08)), status: 'Automático' });
 // Condomínio
 utilities.push({ id: `${c.id}-condominio`, imovel: c.property_title, inquilino: c.client, tipo: 'Condomínio', valor: Math.max(300, Math.round(baseValue * 0.25)), status: 'Manual' });

 // IPTU (some)
 if (idx % 2 === 0) {
 utilities.push({ id: `${c.id}-iptu`, imovel: c.property_title, inquilino: c.client, tipo: 'IPTU', valor: Math.max(100, Math.round(baseValue * 0.1)), status: 'Manual' });
 }

 return utilities;
 });

 const totalEstimado = dynamicContas.reduce((acc, curr) => acc + curr.valor, 0);
 const countAutomaticas = dynamicContas.filter(c => c.status === 'Automático').length;
 const countManuais = dynamicContas.filter(c => c.status === 'Manual').length;
 const valorAutomatico = dynamicContas.filter(c => c.status === 'Automático').reduce((acc, curr) => acc + curr.valor, 0);

 const dynamicStatsContas = [
 { label: "Total Estimado", value: formatCurrency(totalEstimado), icon: DollarSign, colorClass: "text-primary-600", bgClass: "bg-primary-50" },
 { label: "Automáticas", value: countAutomaticas.toString(), icon: Zap, colorClass: "text-primary-600", bgClass: "bg-primary-50" },
 { label: "Manuais", value: countManuais.toString(), icon: Hand, colorClass: "text-muted-foreground", bgClass: "bg-muted" },
 { label: "Valor Automático", value: formatCurrency(valorAutomatico), icon: CheckCircle2, colorClass: "text-status-ok", bgClass: "bg-status-ok-soft" },
 ];

 return (
 <div className="space-y-6 animate-in fade-in duration-300">
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0, marginBottom: 0 }}
 animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
 exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 {/* Tab Flow Description */}
 <div className="bg-sky-50/50 border border-sky-200 rounded-2xl p-5">
 <div className="flex items-start gap-4">
 <div className="p-2.5 bg-sky-100 rounded-xl shrink-0">
 <Zap className="w-5 h-5 text-status-info" />
 </div>
 <div>
 <h3 className="text-base font-bold text-foreground mb-1">Contas de Consumo</h3>
 <p className="text-sm text-muted-foreground">
 Visualize as despesas vinculadas a imóveis locados (água, luz, IPTU, condomínio).<br/>
 Aqui você acompanha quais contas são pagas automaticamente e quais requerem pagamento manual.
 </p>
 </div>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
 <div>
 <div className="flex items-center gap-3">
 <h2 className="text-2xl font-bold text-foreground">Gestão de Contas</h2>
 <span className="px-2.5 py-0.5 bg-muted text-muted-foreground text-xs font-bold rounded-full border border-border">{dynamicContas.length} contas configuradas</span>
 </div>
 <p className="text-sm text-muted-foreground mt-1">Gerencie pagamentos realizados e contas configuradas dos contratos de locação</p>
 </div>
 <Button
 variant="outline"
 onClick={() => {
 const filteredContas = dynamicContas.filter(item => {
 if (!contasSearch) return true;
 const q = contasSearch.toLowerCase();
 return item.imovel?.toLowerCase().includes(q) || item.inquilino?.toLowerCase().includes(q) || item.tipo?.toLowerCase().includes(q);
 });
 setExportConfig({
 title: "Relatorio de Contas de Consumo",
 subtitle: "Contas configuradas por imovel - suitee",
 filterDescription: contasSearch ? `Busca: "${contasSearch}"` : undefined,
 columns: [
 { key: 'imovel', label: 'Imovel' },
 { key: 'inquilino', label: 'Inquilino' },
 { key: 'tipo', label: 'Tipo de Conta' },
 { key: 'valor', label: 'Valor Estimado', align: 'right', format: (v: number) => formatCurrency(v) },
 { key: 'status', label: 'Status' },
 ],
 data: filteredContas,
 summaryRows: [
 { label: 'Total Estimado', value: formatCurrency(filteredContas.reduce((a, c) => a + c.valor, 0)) },
 { label: 'Automaticas', value: String(filteredContas.filter(c => c.status === 'Automático').length) },
 { label: 'Manuais', value: String(filteredContas.filter(c => c.status === 'Manual').length) },
 ],
 });
 }}
 >
 <Download className="w-4 h-4" /> Exportar
 </Button>
 </div>
 </motion.div>
 )}
 </AnimatePresence>


 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-6">
 {dynamicStatsContas.map((stat, idx) => (
 <div key={idx} className="bg-card p-6 rounded-2xl border border-border shadow-sm flex items-center gap-4 hover:border-primary-200 transition-colors">
 <div className={clsx("w-12 h-12 rounded-xl flex items-center justify-center border border-border", stat.bgClass)}>
 <stat.icon className={clsx("w-6 h-6", stat.colorClass)} />
 </div>
 <div>
 <p className="text-xs font-medium text-muted-foreground mb-1">{stat.label}</p>
 <h3 className="text-2xl font-bold text-foreground">{stat.value}</h3>
 </div>
 </div>
 ))}
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="p-5 border-b border-border flex flex-col sm:flex-row justify-between sm:items-center gap-4">
 <h3 className="text-lg font-bold text-foreground">Contas Configuradas por Imóvel</h3>
 <div className="relative max-w-xs w-full">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={contasSearch}
 onChange={e => filtersDispatch({ type: 'SET_TAB_SEARCH', tab: 'contas', search: e.target.value })}
 placeholder="Buscar por imovel, inquilino ou tipo..."
 className="w-full pl-9 pr-4 py-2 border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 bg-muted/50"
 />
 </div>
 </div>

 <div className="flex bg-muted border-b border-border">
 <button className="flex-1 py-3 text-sm font-medium text-muted-foreground hover:text-foreground border-b-2 border-transparent">Todas ({dynamicContas.length})</button>
 <button className="flex-1 py-3 text-sm font-bold text-primary-600 border-b-2 border-primary-600">Automaticas ({countAutomaticas})</button>
 <button className="flex-1 py-3 text-sm font-medium text-muted-foreground hover:text-foreground border-b-2 border-transparent">Manuais ({countManuais})</button>
 </div>

 <div className="overflow-x-auto">
 <table className="w-full text-left border-collapse">
 <thead>
 <tr className="border-b border-border text-muted-foreground text-xs font-medium tracking-wide">
 <th className="px-6 py-4">Imóvel</th>
 <th className="px-6 py-4">Inquilino</th>
 <th className="px-6 py-4">Tipo de Conta</th>
 <th className="px-6 py-4">Valor Estimado</th>
 <th className="px-6 py-4">Status</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-border">
 {dynamicContas.filter(item => {
 if (!contasSearch) return true;
 const q = contasSearch.toLowerCase();
 return item.imovel?.toLowerCase().includes(q) || item.inquilino?.toLowerCase().includes(q) || item.tipo?.toLowerCase().includes(q);
 }).map((item) => (
 <tr key={item.id} className="hover:bg-muted/50 transition-colors">
 <td className="px-6 py-4 text-sm font-medium text-foreground">{item.imovel}</td>
 <td className="px-6 py-4 text-sm text-muted-foreground">{item.inquilino}</td>
 <td className="px-6 py-4">
 <span className={clsx(
 "px-2.5 py-1 text-xs font-medium rounded-full border",
 item.tipo === 'Água' ? "bg-primary-50 text-primary-600 border-primary-100" :
 item.tipo === 'Luz' ? "bg-status-warning-soft text-status-warning border-status-warning/20" :
 item.tipo === 'Internet' ? "bg-primary-50 text-primary-600 border-primary-100" :
 item.tipo === 'Condomínio' ? "bg-status-ok-soft text-status-ok border-status-ok/20" :
 "bg-status-critical-soft text-status-critical border-status-critical/20"
 )}>
 {item.tipo}
 </span>
 </td>
 <td className="px-6 py-4 text-sm font-bold text-foreground">{formatCurrency(item.valor)}</td>
 <td className="px-6 py-4">
 {item.status === 'Automático' ? (
 <div className="flex items-center gap-2">
 <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold text-primary-900 bg-primary-50 border border-primary-200 rounded-lg">
 <Zap className="w-3.5 h-3.5" /> Pagamento Automático
 </span>
 <span className="inline-flex items-center px-2 py-1 text-micro font-bold text-white bg-primary-500 rounded-md">
 Automático
 </span>
 </div>
 ) : (
 <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-muted-foreground bg-muted border border-border rounded-lg">
 <Hand className="w-3.5 h-3.5" /> Manual
 </span>
 )}
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 {dynamicContas.length === 0 && (
 <EmptyState
 icon={Search}
 message="Nenhuma conta configurada. Você não possui contratos de locação ativos."
 className="border-none bg-transparent my-6"
 />
 )}
 </div>
 </div>
 </div>
 );
 };

 const renderConciliacao = () => {
 // Map all transactions to conciliation items
 const conciliacaoItems = transactions.map(tx => {
 const contract = contracts.find(c => c.id === tx.contractId);
 const isCredit = tx.type === 'receita';
 const isDebit = tx.type === 'despesa' || tx.type === 'repasse' || tx.type === 'comissao';
 const valor = isDebit ? -Math.abs(tx.value) : Math.abs(tx.value);

 // Determine conciliation status based on transaction status
 let concStatus: 'Conciliado' | 'Pendente' | 'Divergência' = 'Pendente';
 let subdesc: string | undefined;
 let isAlert = false;

 if (tx.status === 'Pago') {
 concStatus = 'Conciliado';
 subdesc = tx.paymentDate ? `Conciliado em: ${tx.paymentDate}` : `Conciliado em: ${tx.date}`;
 } else if (tx.status === 'Em Atraso') {
 concStatus = 'Divergência';
 subdesc = `Vencimento original: ${tx.dueDate || tx.date}`;
 isAlert = true;
 }

 return {
 id: tx.id,
 data: tx.date,
 tipo: isCredit ? 'Crédito' as const : 'Débito' as const,
 desc: `${tx.description} - ${tx.contractId}${contract ? ` - ${contract.client}` : ''}`,
 subdesc,
 isAlert,
 contrato: tx.contractId,
 valor,
 status: concStatus,
 };
 }).sort((a, b) => b.data.localeCompare(a.data));

 const totalItems = conciliacaoItems.length;
 const conciliados = conciliacaoItems.filter(i => i.status === 'Conciliado');
 const pendentes = conciliacaoItems.filter(i => i.status === 'Pendente');
 const divergencias = conciliacaoItems.filter(i => i.status === 'Divergência');
 const pctConciliado = totalItems > 0 ? Math.round((conciliados.length / totalItems) * 100) : 0;

 const totalCreditos = conciliacaoItems.filter(i => i.valor >= 0).reduce((acc, i) => acc + i.valor, 0);
 const totalDebitos = conciliacaoItems.filter(i => i.valor < 0).reduce((acc, i) => acc + Math.abs(i.valor), 0);

 const dynamicStatsConciliacao = [
 { label: "Total de Movimentações", value: totalItems.toString(), highlight: "", color: "" },
 { label: "Conciliadas", value: conciliados.length.toString(), highlight: `(${pctConciliado}%)`, color: "text-status-ok" },
 { label: "Pendentes", value: pendentes.length.toString(), highlight: "", color: "text-status-warning" },
 { label: "Divergências", value: divergencias.length.toString(), highlight: "", color: "text-status-critical" },
 ];

 return (
 <div className="space-y-6 animate-in fade-in duration-300">
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0, marginBottom: 0 }}
 animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
 exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 {/* Tab Flow Description */}
 <div className="bg-status-ok-soft/50 border border-status-ok/30 rounded-2xl p-5">
 <div className="flex items-start gap-4">
 <div className="p-2.5 bg-status-ok-soft rounded-xl shrink-0">
 <CheckCircle2 className="w-5 h-5 text-status-ok" />
 </div>
 <div>
 <h3 className="text-base font-bold text-foreground mb-1">Conciliação Bancária</h3>
 <p className="text-sm text-muted-foreground">
 Cruze as informações de cobranças pagas e repasses efetivados com o extrato da conta.<br/>
 Identifique divergências (como pagamentos em atraso ou diferenças de valor) e marque como conciliado.
 </p>
 </div>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
 <div>
 <h2 className="text-2xl font-bold text-foreground">Conciliação Bancária</h2>
 <p className="text-sm text-muted-foreground mt-1">Cruze informações financeiras com o extrato para resolver pendências</p>
 </div>
 <Button
 variant="outline"
 onClick={() => {
 const filteredConciliacao = conciliacaoItems.filter(item => {
 const matchesSearch = !conciliacaoSearch ||
 item.desc.toLowerCase().includes(conciliacaoSearch.toLowerCase()) ||
 item.contrato.toLowerCase().includes(conciliacaoSearch.toLowerCase());
 const matchesStatus = conciliacaoStatusFilter === 'Todos' || item.status === conciliacaoStatusFilter;
 return matchesSearch && matchesStatus;
 });
 setExportConfig({
 title: "Relatorio de Conciliacao Bancaria",
 subtitle: "Movimentacoes conciliadas e pendentes - suitee",
 filterDescription: [conciliacaoSearch && `Busca: "${conciliacaoSearch}"`, conciliacaoStatusFilter !== 'Todos' && `Status: ${conciliacaoStatusFilter}`].filter(Boolean).join(' | ') || undefined,
 columns: [
 { key: 'data', label: 'Data' },
 { key: 'tipo', label: 'Tipo' },
 { key: 'desc', label: 'Descricao' },
 { key: 'contrato', label: 'Contrato' },
 { key: 'valor', label: 'Valor (R$)', align: 'right', format: (v: number) => v >= 0 ? formatCurrency(v) : `-${formatCurrency(v)}` },
 { key: 'status', label: 'Status' },
 ],
 data: filteredConciliacao,
 dateKey: 'data',
 summaryRows: [
 { label: 'Movimentacoes', value: String(filteredConciliacao.length) },
 { label: 'Conciliadas', value: String(filteredConciliacao.filter(i => i.status === 'Conciliado').length), color: '#059669' },
 { label: 'Pendentes', value: String(filteredConciliacao.filter(i => i.status === 'Pendente').length), color: '#d97706' },
 { label: 'Divergencias', value: String(filteredConciliacao.filter(i => i.status === 'Divergência').length), color: '#e11d48' },
 ],
 recalcSummary: (d) => [
 { label: 'Movimentacoes', value: String(d.length) },
 { label: 'Conciliadas', value: String(d.filter((i: any) => i.status === 'Conciliado').length), color: '#059669' },
 { label: 'Pendentes', value: String(d.filter((i: any) => i.status === 'Pendente').length), color: '#d97706' },
 { label: 'Divergencias', value: String(d.filter((i: any) => i.status === 'Divergência').length), color: '#e11d48' },
 ],
 });
 }}
 >
 <Download className="w-4 h-4" /> Exportar
 </Button>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0, marginBottom: 0 }}
 animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
 exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="grid grid-cols-1 sm:grid-cols-4 gap-6">
 {dynamicStatsConciliacao.map((stat, idx) => (
 <div key={idx} className="bg-card p-6 rounded-2xl border border-border shadow-sm">
 <p className="text-sm font-medium text-muted-foreground mb-2">{stat.label}</p>
 <div className="flex items-baseline gap-2">
 <h3 className={clsx("text-3xl font-bold", stat.color || "text-foreground")}>{stat.value}</h3>
 {stat.highlight && <span className={clsx("text-sm font-medium", stat.color)}>{stat.highlight}</span>}
 </div>
 </div>
 ))}
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="p-5 border-b border-border space-y-4">
 <h3 className="text-lg font-bold text-foreground">Movimentações</h3>

 <div className="flex flex-wrap gap-4">
 <div className="relative flex-1 min-w-[200px]">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={conciliacaoSearch}
 onChange={e => filtersDispatch({ type: 'SET_TAB_SEARCH', tab: 'conciliacao', search: e.target.value })}
 placeholder="Buscar descricao, contrato..."
 className="w-full pl-9 pr-4 py-2 border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 bg-muted/50"
 />
 </div>
 <div className="flex items-center gap-3 relative">
 <Button
 variant="outline"
 size="sm"
 onClick={() => filtersDispatch({ type: 'TOGGLE_TAB_STATUS_OPEN', tab: 'conciliacao' })}
 className="font-medium"
 >
 <Filter className="w-4 h-4 text-muted-foreground" /> {conciliacaoStatusFilter} <ChevronDown className="w-4 h-4" />
 </Button>
 {conciliacaoStatusOpen && (
 <div className="absolute top-full right-0 mt-1 bg-card border border-border rounded-xl shadow-lg z-20 min-w-40 py-1">
 {['Todos', 'Conciliado', 'Pendente', 'Divergência'].map(s => (
 <Button
 key={s}
 variant="ghost"
 size="sm"
 onClick={() => filtersDispatch({ type: 'SET_TAB_STATUS', tab: 'conciliacao', status: s })}
 className={clsx("w-full justify-start font-normal", conciliacaoStatusFilter === s ? "font-bold text-primary-600 bg-primary-50" : "text-foreground")}
 >
 {s}
 </Button>
 ))}
 </div>
 )}
 </div>
 </div>
 </div>

 <div className="overflow-x-auto">
 <table className="w-full text-left border-collapse">
 <thead>
 <tr className="border-b border-border text-muted-foreground text-xs font-medium tracking-wide bg-muted/50">
 <th className="px-6 py-4">Data</th>
 <th className="px-6 py-4">Tipo</th>
 <th className="px-6 py-4">Descricao</th>
 <th className="px-6 py-4">Contrato</th>
 <th className="px-6 py-4">Valor</th>
 <th className="px-6 py-4">Status</th>
 <th className="px-6 py-4 text-right">Acoes</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-border">
 {conciliacaoItems.filter(item => {
 const matchesSearch = !conciliacaoSearch ||
 item.desc.toLowerCase().includes(conciliacaoSearch.toLowerCase()) ||
 item.contrato.toLowerCase().includes(conciliacaoSearch.toLowerCase());
 const matchesStatus = conciliacaoStatusFilter === 'Todos' || item.status === conciliacaoStatusFilter;
 return matchesSearch && matchesStatus;
 }).map((item) => (
 <tr key={item.id} className="hover:bg-muted/50 transition-colors">
 <td className="px-6 py-4 text-sm font-medium text-foreground">{item.data}</td>
 <td className="px-6 py-4">
 <span className={clsx(
 "px-2.5 py-1 text-micro font-bold uppercase tracking-wider rounded-md border",
 item.tipo === 'Crédito' ? "bg-status-ok-soft text-status-ok border-status-ok/20" : "bg-status-critical-soft text-status-critical border-status-critical/20"
 )}>
 {item.tipo}
 </span>
 </td>
 <td className="px-6 py-4">
 <p className="text-sm font-medium text-foreground">{item.desc}</p>
 {item.subdesc && (
 <p className={clsx("text-xs mt-0.5", item.isAlert ? "text-status-critical font-medium" : "text-muted-foreground")}>
 {item.subdesc}
 </p>
 )}
 </td>
 <td className="px-6 py-4">
 <span className="px-2.5 py-1 bg-muted border border-border text-muted-foreground text-micro font-bold rounded-md">
 {item.contrato}
 </span>
 </td>
 <td className="px-6 py-4">
 <span className={clsx("text-sm font-bold", item.valor >= 0 ? "text-status-ok" : "text-status-critical")}>
 {item.valor >= 0 ? formatCurrency(item.valor) : `-${formatCurrency(item.valor)}`}
 </span>
 </td>
 <td className="px-6 py-4">
 {item.status === 'Conciliado' && (
 <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-status-ok bg-status-ok-soft border border-status-ok/30 rounded-full">
 <CheckCircle2 className="w-3.5 h-3.5" /> Conciliado
 </span>
 )}
 {item.status === 'Pendente' && (
 <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-status-warning bg-status-warning-soft border border-status-warning/30 rounded-full">
 <Clock className="w-3.5 h-3.5" /> Pendente
 </span>
 )}
 {item.status === 'Divergência' && (
 <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-status-critical bg-status-critical-soft border border-status-critical/30 rounded-full">
 <AlertCircle className="w-3.5 h-3.5" /> Divergência
 </span>
 )}
 </td>
 <td className="px-6 py-4 text-right">
 {item.status === 'Conciliado' && <Check className="w-5 h-5 text-status-ok ml-auto" />}
 {item.status === 'Pendente' && (
 <Button
 variant="ghost"
 size="sm"
 className="text-muted-foreground hover:text-primary-600 ml-auto"
 onClick={() => {
 openConfirm({
 title: 'Confirmar Conciliacao',
 description: `Deseja conciliar a movimentacao "${item.desc}" (${item.valor >= 0 ? formatCurrency(item.valor) : `-${formatCurrency(item.valor)}`})?`,
 confirmLabel: 'Conciliar',
 variant: 'default',
 doubleConfirm: false,
 onConfirm: () => {
 closeConfirm();
 updateTransaction(item.id, { status: 'Pago' });
 toast.success('Conta conciliada', {
 description: `${item.id} marcado como pago.`,
 action: {
 label: 'Desfazer',
 onClick: () => {
 updateTransaction(item.id, { status: 'Pendente' });
 toast.info('Conciliacao revertida para Pendente');
 },
 },
 });
 },
 });
 }}
 >
 <CheckCircle2 className="w-4 h-4" /> Conciliar
 </Button>
 )}
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 {conciliacaoItems.length === 0 && (
 <EmptyState
 icon={Search}
 message="Nenhuma movimentação para conciliar."
 className="border-none bg-transparent my-6"
 />
 )}
 </div>

 <div className="p-6 border-t border-border bg-muted/80 flex items-center justify-between">
 <div>
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">Total de Créditos</p>
 <p className="text-xl font-bold text-status-ok">{formatCurrency(totalCreditos)}</p>
 </div>
 <div className="text-right">
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">Total de Débitos</p>
 <p className="text-xl font-bold text-status-critical">{formatCurrency(totalDebitos)}</p>
 </div>
 </div>
 </div>
 </div>
 );
 };

 return (
 <div className="flex flex-col h-full bg-muted/50 overflow-auto font-sans relative">
 <div className="flex-none px-6 lg:px-8 py-6 border-b border-border bg-card sticky top-0 z-10">
 <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-6">
 <div>
 <h1 className="text-3xl font-bold text-foreground tracking-tight">Financeiro</h1>
 <p className="text-sm text-muted-foreground mt-1">Gestão centralizada de recebimentos e pagamentos</p>
 </div>
 <div className="flex bg-muted p-1.5 rounded-xl border border-border overflow-x-auto max-w-full">
 {[
 { id: 'lancamentos', label: 'Lançamentos' },
 { id: 'cobrancas', label: 'Cobranças' },
 { id: 'comissoes', label: 'Comissões' },
 { id: 'repasses', label: 'Repasses' },
 { id: 'split_payouts', label: 'Split de Comissões' },
 { id: 'contas', label: 'Contas de Consumo' },
 { id: 'conciliacao', label: 'Conciliação' }
 ].map(tab => (
 <button
 key={tab.id}
 onClick={() => filtersDispatch({ type: 'SET_MODULE', module: tab.id as FinanceModule })}
 className={clsx(
 "px-5 py-2 text-sm font-bold rounded-lg transition-all whitespace-nowrap",
 activeModule === tab.id
 ? "bg-card text-primary-700 shadow-sm"
 : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
 )}
 >
 {tab.label}
 </button>
 ))}
 </div>
 </div>
 </div>

 <div className="flex-1 p-6 lg:p-8 space-y-4">
 <GatewayStatusBanner />
 <AnimatePresence mode="wait">
 <motion.div
 key={activeModule}
 initial={{ opacity: 0, y: 10 }}
 animate={{ opacity: 1, y: 0 }}
 exit={{ opacity: 0, y: -10 }}
 transition={{ duration: 0.2 }}
 >
 {activeModule === 'lancamentos' && renderLancamentos()}
 {activeModule === 'cobrancas' && renderCobrancas()}
 {activeModule === 'comissoes' && (
   <div className="space-y-4">
     <div>
       <h2 className="text-xl font-bold text-foreground">Comissões</h2>
       <p className="text-sm text-muted-foreground">
         Gestão de comissões dos corretores — aprovação, pagamento com comprovante, deduções e cancelamento.
       </p>
     </div>
     <ComissoesTab />
   </div>
 )}
 {activeModule === 'repasses' && renderRepasses()}
 {activeModule === 'split_payouts' && (
   <div className="space-y-2">
     <div>
       <h2 className="text-xl font-bold text-foreground">Split de Comissões</h2>
       <p className="text-sm text-muted-foreground">
         Ordens de pagamento geradas automaticamente quando uma cobrança é paga. Revise, agrupe e marque como pago após efetuar o PIX/TED.
       </p>
     </div>
     <PayoutOrderTable />
   </div>
 )}
 {activeModule === 'contas' && renderContas()}
 {activeModule === 'conciliacao' && renderConciliacao()}
 </motion.div>
 </AnimatePresence>
 </div>

 {/* Slide-over Detail Modal for Cobranças */}
 <AnimatePresence>
 {selectedTransaction && (
 <>
 <motion.div
 initial={{ opacity: 0 }}
 animate={{ opacity: 1 }}
 exit={{ opacity: 0 }}
 onClick={() => setSelectedTransaction(null)}
 className="fixed inset-0 bg-foreground/50 backdrop-blur-sm z-40"
 />
 <motion.div
 initial={{ x: '100%' }}
 animate={{ x: 0 }}
 exit={{ x: '100%' }}
 transition={{ type: "spring", damping: 25, stiffness: 200 }}
 className={clsx(
 "fixed inset-y-0 right-0 bg-card shadow-2xl z-50 flex flex-col border-l border-border transition-[max-width] duration-300 ease-in-out",
 isExpanded ? "w-full max-w-full" : "w-full max-w-lg"
 )}
 >
 <div className="px-6 py-4 border-b border-border flex items-start justify-between">
 <div>
 <h2 className="text-xl font-bold text-foreground flex items-center gap-2">
 <FileText className="w-5 h-5 text-primary-600" />
 Detalhes da Cobrança
 </h2>
 <p className="text-xs text-muted-foreground mt-1">Código: 8df9c0e0-6a32-424e-8f8b-3e6b41ff0589</p>
 </div>
 <div className="flex items-center gap-2">
 <Button
 variant="outline"
 size="sm"
 onClick={toggleExpand}
 className={clsx(
 isExpanded && "text-primary-600 bg-primary-50 border-primary-200 hover:bg-primary-100 hover:text-primary-600"
 )}
 title={isExpanded ? "Recolher painel" : "Expandir painel"}
 >
 {isExpanded ? (
 <Minimize2 className="w-4 h-4" />
 ) : (
 <Maximize2 className="w-4 h-4" />
 )}
 <span className="hidden sm:inline">
 {isExpanded ? "Recolher" : "Expandir"}
 </span>
 </Button>
 <Button
 variant="ghost"
 size="icon"
 onClick={() => setSelectedTransaction(null)}
 >
 <X className="w-5 h-5" />
 </Button>
 </div>
 </div>

 <div className="flex-1 overflow-y-auto p-6 space-y-8">
 <div className="flex justify-end">
 <StatusBadge status={selectedTransaction.status} />
 </div>

 <div className="grid grid-cols-2 gap-6">
 <div>
 <p className="text-xs font-bold text-muted-foreground mb-1">Tipo de Cobrança / Transação</p>
 <div className="flex items-center gap-2 font-bold text-foreground text-sm">
 <FileText className="w-4 h-4 text-primary-600" /> {selectedTransaction.categoria || (selectedTransaction.type === 'despesa' ? 'Despesa' : 'Receita')}
 </div>
 </div>
 <div>
 <p className="text-xs font-bold text-muted-foreground mb-1">Contrato</p>
 <div className="flex items-center gap-2 font-bold text-foreground text-sm">
 <FileText className="w-4 h-4 text-primary-600" /> {selectedTransaction.contractId || 'Avulso'}
 </div>
 </div>
 <div>
 <p className="text-xs font-bold text-muted-foreground mb-1">Data</p>
 <div className="flex items-center gap-2 font-bold text-foreground text-sm">
 <Calendar className="w-4 h-4" /> {selectedTransaction.data || selectedTransaction.date}
 </div>
 </div>
 </div>

 <div className="bg-muted rounded-xl p-5 border border-border space-y-4">
 <div className="flex justify-between items-center text-sm">
 <span className="text-muted-foreground">Valor Original</span>
 <span className="font-bold text-foreground">{formatCurrency(selectedTransaction.valor || selectedTransaction.value)}</span>
 </div>
 <div className="h-px bg-muted w-full" />
 <div className="flex justify-between items-center">
 <span className="font-bold text-foreground text-base">Valor Total</span>
 <span className="font-bold text-primary-600 text-xl">{formatCurrency(selectedTransaction.valor || selectedTransaction.value)}</span>
 </div>
 </div>

 <div>
 <h3 className="text-sm font-bold text-foreground mb-2">Descrição</h3>
 <p className="text-sm text-muted-foreground leading-relaxed">
 {selectedTransaction.desc || selectedTransaction.description}
 </p>
 </div>
 </div>

 <div className="px-6 py-4 border-t border-border bg-muted flex justify-end gap-3">
 <Button
 variant="outline"
 onClick={() => setSelectedTransaction(null)}
 >
 Fechar
 </Button>
 {selectedTransaction.status !== 'Pago' && selectedTransaction.status !== 'Concluído' && (
 <Button
 onClick={() => {
 const txId = selectedTransaction.id;
 const txDesc = selectedTransaction.desc || selectedTransaction.description || txId;
 const txVal = selectedTransaction.valor || selectedTransaction.value;
 
 if (selectedTransaction._source === 'charge') {
 setMarkingPaid({ chargeId: selectedTransaction._chargeId, defaultAmount: txVal });
 setSelectedTransaction(null);
 return;
 }

 openConfirm({
 title: 'Registrar Pagamento',
 description: `Deseja registrar o pagamento de ${formatCurrency(txVal)} referente a "${txDesc}"?`,
 confirmLabel: 'Registrar Pagamento',
 variant: 'warning',
 doubleConfirm: true,
 doubleConfirmLabel: 'Confirme que o pagamento foi efetivamente recebido ou realizado.',
 onConfirm: () => {
 closeConfirm();
 updateTransaction(txId, { status: 'Pago' });
 setSelectedTransaction(null);
 toast.success('Pagamento registrado e baixado', {
 description: `${txDesc} - ${formatCurrency(txVal)}`,
 action: {
 label: 'Desfazer',
 onClick: () => {
 updateTransaction(txId, { status: 'Pendente' });
 toast.info('Pagamento revertido para Pendente');
 },
 },
 });
 },
 });
 }}
 >
 <DollarSign className="w-4 h-4" /> Registrar Pagamento
 </Button>
 )}
 </div>
 </motion.div>
 </>
 )}
 </AnimatePresence>

 {/* Edit Transaction Modal */}
 {editing && (
 <TransactionEditModal
 transaction={editing.tx}
 mode={editing.mode}
 onClose={() => setEditing(null)}
 />
 )}

 {/* Charge receipt — fiscal-coupon-styled demonstrativo. Opens from
     the "Recibo" action button on each charge row. */}
 {receiptChargeId && (() => {
 const charge = charges.find((c: Charge) => c.id === receiptChargeId);
 if (!charge) return null;
 const contract = contracts.find(c => c.id === charge.contract_id);
 return (
 <ChargeReceiptModal
 charge={charge}
 contractDisplayID={contract?.display_id || contract?.id?.slice(0, 8).toUpperCase()}
 payerName={contract?.client}
 onClose={() => setReceiptChargeId(null)}
 />
 );
 })()}

 {/* Nova Cobranca Modal */}
 {showNovaCobranca && (
 <NovaCobrancaModal
 contracts={contracts}
 onClose={() => setShowNovaCobranca(false)}
 onSave={async (data) => {
 await addCharge(data as any);
 toast.success('Cobrança criada com sucesso');
 }}
 />
 )}

 {/* Novo Repasse Modal */}
 {showNovoRepasse && (
 <NovoRepasseModal
 contracts={contracts}
 onClose={() => setShowNovoRepasse(false)}
 onSave={async (data) => {
 await addTransfer(data as any);
 toast.success('Repasse agendado com sucesso');
 }}
 />
 )}

 {/* Mark Paid Modal */}
 {markingPaid && (
 <MarkPaidModal
 chargeId={markingPaid.chargeId}
 defaultAmount={markingPaid.defaultAmount || 0}
 onClose={() => setMarkingPaid(null)}
 onSave={async (chargeId, data) => {
 await markChargePaid(chargeId, data);
 // Sem toast aqui — CRMContext.markChargePaid já dispara o toast.
 }}
 />
 )}

 {/* === Charge management surface (Phase 7) === */}
 {/* Charge Detail Drawer — abre ao clicar em "Detalhes" de uma linha
     cuja origem é 'charge'. Resolve a charge live da lista para refletir
     status pós-ação sem precisar reabrir. */}
 {(() => {
   const live = selectedChargeId ? charges.find((c: Charge) => c.id === selectedChargeId) : null;
   const contract = live ? contracts.find((c) => c.id === live.contract_id) : undefined;
   const property = live ? properties.find((p) => p.id === live.property_id) : undefined;
   return (
     <ChargeDetailDrawer
       charge={live ?? null}
       contract={contract ? { id: contract.id, property_title: contract.property_title, client: contract.client } : undefined}
       propertyLabel={
         // property.address é um objeto PropertyAddress — usar o formatter
         // dedicado em vez de passar o objeto cru ao drawer.
         property?.title ||
         (property?.address ? formatPropertyAddress(property.address) : undefined)
       }
       tenantLabel={contract?.client}
       // OwnerRef em PropertyDTO carrega apenas { id, type, percentage?, since? }
       // — sem `.name`. Mesma estratégia de PropertyDetails.tsx
       // (linhas ~1090): owner_id casa com lead.id no CRM. Fallback
       // para o id cru quando o lead ainda não foi carregado.
       ownerLabel={(() => {
         const ownerId = property?.owners?.[0]?.id;
         if (!ownerId) return undefined;
         const ownerLead = leads.find((l) => l.id === ownerId);
         return ownerLead?.name ?? ownerId;
       })()}
       onClose={() => setSelectedChargeId(null)}
       onAction={(action, charge) => {
         // Fecha o drawer ao despachar ação que abre outro modal — evita
         // sobreposição visual (modal por trás do drawer).
         if (action !== 'notify' && action !== 'receipt' && action !== 'qr') {
           setSelectedChargeId(null);
         }
         handleChargeAction(action, charge);
       }}
     />
   );
 })()}

 {/* Editar Cobrança Modal — modo dual do NovaCobrancaModal */}
 {editingChargeId && (() => {
   const live = charges.find((c: Charge) => c.id === editingChargeId);
   if (!live) return null;
   return (
     <NovaCobrancaModal
       mode="edit"
       initial={{
         id: live.id,
         status: live.status,
         contract_id: live.contract_id,
         type: live.type,
         description: live.description,
         reference_month: live.reference_month,
         amount: live.amount,
         due_date: live.due_date,
         discount: live.discount,
       }}
       contracts={contracts}
       onClose={() => setEditingChargeId(null)}
       onSave={async (data, id) => {
         // mode='edit' → discriminated union garante data é UpdateChargeDTO
         // e id é string (não opcional). Sem cast.
         await updateCharge(id, data);
       }}
     />
   );
 })()}

 {/* Cancelar Cobrança Dialog */}
 {cancellingChargeId && (() => {
   const live = charges.find((c: Charge) => c.id === cancellingChargeId);
   if (!live) return null;
   return (
     <CancelarCobrancaDialog
       open={!!cancellingChargeId}
       contextLine={live.description}
       onCancel={() => setCancellingChargeId(null)}
       onConfirm={async (reason) => {
         try {
           await cancelCharge(live.id, reason);
           setCancellingChargeId(null);
         } catch {
           // toast já tratado em CRMContext.cancelCharge; mantém o dialog
           // aberto para o operador ajustar e reenviar.
         }
       }}
     />
   );
 })()}

 {/* QR Code Modal — imagem servida por GET /charges/:id/qr (PNG) */}
 {qrChargeId && (
   <QrDialog open onOpenChange={(next) => { if (!next) setQrChargeId(null); }}>
     <QrDialogContent className="sm:max-w-sm gap-4">
       <QrDialogTitle className="text-lg font-bold">QR Code PIX</QrDialogTitle>
       <QrDialogDescription className="text-xs text-muted-foreground">
         Escaneie com o app do seu banco. O código está vinculado ao link de pagamento atual da cobrança.
       </QrDialogDescription>
       <div className="flex justify-center bg-muted/40 rounded-xl p-4">
         {/* Token via cookie/Authorization no axios; img usa endpoint relativo. */}
         <img
           alt="QR Code de pagamento"
           src={`/api/charges/${qrChargeId}/qr`}
           className="max-w-full max-h-72 rounded-lg bg-white p-2"
           onError={(e) => {
             const target = e.currentTarget;
             target.style.display = 'none';
             const next = target.nextElementSibling as HTMLElement | null;
             if (next) next.style.display = 'block';
           }}
         />
         <p style={{ display: 'none' }} className="text-sm text-status-critical text-center">
           Não foi possível carregar o QR. A cobrança pode não ter link PIX ativo.
         </p>
       </div>
     </QrDialogContent>
   </QrDialog>
 )}

 {/* Export Report Modal */}
 {exportConfig && (
 <ExportReportModal
 config={exportConfig}
 onClose={() => setExportConfig(null)}
 />
 )}

 {/* Audit Trail Panel */}
 {audit && (
 <AuditTrailPanel
 entityId={audit.entityId === '__all__' ? undefined : audit.entityId}
 entityLabel={audit.label}
 onClose={() => setAudit(null)}
 />
 )}

 {/* Confirm Dialog */}
 <ConfirmDialog
 open={confirmDialog.open}
 title={confirmDialog.title}
 description={confirmDialog.description}
 confirmLabel={confirmDialog.confirmLabel}
 variant={confirmDialog.variant}
 doubleConfirm={confirmDialog.doubleConfirm}
 doubleConfirmLabel={confirmDialog.doubleConfirmLabel}
 onConfirm={confirmDialog.onConfirm}
 onCancel={closeConfirm}
 />
 </div>
 );
}
