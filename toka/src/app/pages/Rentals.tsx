import React, { useState, useMemo, useRef, useEffect, useDeferredValue } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import {
 Search,
 Plus,
 ArrowUpRight,
 Filter,
 MoreHorizontal,
 ChevronDown,
 User,
 Crown,
 Building2,
 Home,
 FileText,
 DollarSign,
 Clock,
 Settings,
 TrendingUp,
 Eye,
 X,
 Droplet,
 Calendar,
 AlertCircle,
 Bell,
 Trash2,
 Zap,
 MapPin,
 Mail,
 Phone,
 CreditCard,
 CheckCircle2,
 ArrowLeft,
 Send,
 Download,
 Receipt,
 Wallet,
 ArrowDownRight,
 Banknote,
 ShieldCheck,
 Flame,
 BarChart3,
 Percent,
 History,
 ExternalLink
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";
import { EmptyState } from "../components/ui/EmptyState";
import { useCRM } from "../context/CRMContext";
import { Contract, ContractStatus } from "../types";
import { NovaCobrancaModal, NovoRepasseModal } from "../components/RentalCreateModals";
import { DocumentsTab } from "../components/DocumentsTab";
import { AuditTrailPanel } from "../components/AuditTrailPanel";
import { ExpandableSidePanel } from "../components/ExpandableSidePanel";
import { useFocusMode } from "../context/FocusModeContext";
import { useIsMobile } from "../components/ui/use-mobile";
import {
  useContractsListQuery,
  useContractChargesQuery,
  useContractTransfersQuery,
  useMarkChargePaidMutation,
  useAdjustContractMutation,
} from "../hooks/useContracts";
import { formatCurrencyBRL, formatISODateBR, parseMoneyBR } from "../utils/format";

// --- RC: ResizeObserver-based chart wrapper (replaces ResponsiveContainer) ---
function RC({ height, children }: { height: number; children: React.ReactElement }) {
 const ref = useRef<HTMLDivElement>(null);
 const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
 useEffect(() => {
 const el = ref.current;
 if (!el) return;
 const measure = () => {
 const { width: w, height: h } = el.getBoundingClientRect();
 if (w > 0 && h > 0) {
 setDims((prev) =>
 prev && prev.w === Math.round(w) && prev.h === Math.round(h)
 ? prev
 : { w: Math.round(w), h: Math.round(h) }
 );
 }
 };
 const raf = requestAnimationFrame(measure);
 const ro = new ResizeObserver(measure);
 ro.observe(el);
 return () => { cancelAnimationFrame(raf); ro.disconnect(); };
 }, []);
 const chart =
 dims && dims.w > 0 && dims.h > 0
 ? (() => { const { type: Chart, props } = children; return <Chart {...props} width={dims.w} height={dims.h} />; })()
 : null;
 return (
 <div ref={ref} style={{ width: "100%", height, minHeight: 1, minWidth: 1, position: "relative" }}>
 {chart}
 </div>
 );
}

// --- Types ---
type ViewState = 'list' | 'detail';
type ModalState = 'none' | 'cobrancas' | 'reajuste' | 'novaCobranca' | 'novoRepasse';
type DetailTab = 'geral' | 'financeiro' | 'contas' | 'cobrancas' | 'repasses' | 'documentos';

// --- Rental Detail Mock Data ---
const MOCK_UTILITY_ACCOUNTS: any[] = [];

// Charges and repasses are now derived from CRMContext transactions

const UTILITY_ICONS: Record<string, React.ReactNode> = {
 building: <Building2 className="w-5 h-5" />,
 receipt: <Receipt className="w-5 h-5" />,
 droplet: <Droplet className="w-5 h-5" />,
 zap: <Zap className="w-5 h-5" />,
 flame: <Flame className="w-5 h-5" />,
 shield: <ShieldCheck className="w-5 h-5" />,
};

const DETAIL_TABS: { id: DetailTab; label: string; icon: React.ReactNode }[] = [
 { id: 'geral', label: 'Visao Geral', icon: <Eye className="w-4 h-4" /> },
 { id: 'financeiro', label: 'Financeiro', icon: <BarChart3 className="w-4 h-4" /> },
 { id: 'contas', label: 'Contas', icon: <Droplet className="w-4 h-4" /> },
 { id: 'cobrancas', label: 'Cobrancas', icon: <Receipt className="w-4 h-4" /> },
 { id: 'repasses', label: 'Repasses', icon: <Banknote className="w-4 h-4" /> },
 { id: 'documentos', label: 'Documentos', icon: <FileText className="w-4 h-4" /> },
];

export function Rentals() {
 const { leads, properties, transactions, updateTransaction } = useCRM();
 const { focusMode } = useFocusMode();
 const isMobile = useIsMobile();
 const navigate = useNavigate();

 // Contracts now come from React Query so cache invalidation and refetch are
 // first-class. CRMContext is kept around only for cross-entity enrichment
 // (leads/properties) and legacy transactions, not as the source of truth.
 const { data: contractsRaw = [], isLoading: contractsLoading } = useContractsListQuery();

 // Enrich each contract with client/property fallbacks derived from the
 // already-loaded CRM data, so rows render properly even for legacy records
 // that never had the denormalized fields populated server-side.
 const contracts = useMemo<Contract[]>(() => {
   return contractsRaw.map((c) => {
     const lead = c.customer_id ? leads.find((l) => l.id === c.customer_id) : undefined;
     const property = c.property_id ? properties.find((p) => p.id === c.property_id) : undefined;
     const client = c.client && c.client.trim().length > 0 ? c.client : lead?.name ?? "";
     const property_title =
       c.property_title && c.property_title.trim().length > 0
         ? c.property_title
         : property?.title ?? "";
     return { ...c, client, property_title } as Contract;
   });
 }, [contractsRaw, leads, properties]);

 // State for filtering / sorting
 const [contractTypeFilter, setContractTypeFilter] = useState<'Todos' | 'locacao'>('Todos');
 const [statusFilter, setStatusFilter] = useState<'Todos' | 'Ativos'>('Todos');
 const [sortBy, setSortBy] = useState<'Inquilino' | 'Valor'>('Inquilino');
 const [searchInput, setSearchInput] = useState('');
 const deferredSearch = useDeferredValue(searchInput);

 const filteredContracts = useMemo(() => {
   const term = deferredSearch.trim().toLowerCase();
   const filtered = contracts.filter((c) => {
     if (c.status === ContractStatus.DRAFT) return false;
     if (c.type !== 'locacao' && c.type !== 'RENTAL') return false;
     if (statusFilter === 'Ativos') {
       const isActive = c.status === ContractStatus.SIGNED || c.status === ContractStatus.ACTIVE;
       if (!isActive) return false;
     }
     if (term) {
       const haystack = `${c.client ?? ''} ${c.property_title ?? ''} ${c.display_id ?? c.id}`.toLowerCase();
       if (!haystack.includes(term)) return false;
     }
     return true;
   });
   const sorted = [...filtered];
   if (sortBy === 'Inquilino') {
     sorted.sort((a, b) => (a.client ?? '').localeCompare(b.client ?? '', 'pt-BR'));
   } else {
     sorted.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
   }
   return sorted;
 }, [contracts, deferredSearch, statusFilter, sortBy]);

 const activeContracts = useMemo(
   () => contracts.filter(
     (c) =>
       (c.type === 'locacao' || c.type === 'RENTAL') &&
       (c.status === ContractStatus.SIGNED || c.status === ContractStatus.ACTIVE)
   ),
   [contracts]
 );

 const monthlyRevenue = useMemo(
   () => activeContracts.reduce((acc, c) => acc + (c.value || 0), 0),
   [activeContracts]
 );

 const upcomingAdjustments = useMemo(() => {
   const threshold = Date.now() + 90 * 24 * 60 * 60 * 1000;
   return activeContracts.filter((c) => {
     const next = c.next_adjustment ?? c.nextAdjustment;
     if (!next) return false;
     const ts = new Date(next).getTime();
     return Number.isFinite(ts) && ts < threshold;
   }).length;
 }, [activeContracts]);

 const [view, setView] = useState<ViewState>('list');
 const [activeModal, setActiveModal] = useState<ModalState>('none');
 const [selectedContract, setSelectedContract] = useState<any>(null);
 const [detailTab, setDetailTab] = useState<DetailTab>('geral');
 const [auditContractId, setAuditContractId] = useState<string | null>(null);
 const [auditLabel, setAuditLabel] = useState('');
 const [chargeFilter, setChargeFilter] = useState<string>('Todos');

 // Settings Panel Tabs
 const [settingsTab, setSettingsTab] = useState<'taxas' | 'pagamento' | 'regua'>('taxas');

 const formatCurrency = (val: number) => formatCurrencyBRL(val);

 // Charges for the selected contract: pulled live from /charges via React
 // Query. The CRMContext path stayed too out-of-sync after pagamentos and
 // novas cobranças (it needed a manual refetch), so we go to the API.
 const { data: realCharges = [] } = useContractChargesQuery(selectedContract?.id);

 const mapChargeStatus = (status: string): 'Pago' | 'Em Atraso' | 'A Vencer' => {
   const normalized = status?.toUpperCase?.() ?? '';
   if (normalized === 'PAID' || status === 'paid') return 'Pago';
   if (normalized === 'OVERDUE' || status === 'overdue') return 'Em Atraso';
   return 'A Vencer';
 };

 // --- Derive charges from React Query + legacy CRMContext transactions ---
 const charges = useMemo(() => {
   if (!selectedContract) return [];

   const apiCharges = realCharges.map((c) => ({
     id: c.id,
     description: c.description || `Cobrança ${c.reference_month}`,
     type: c.type || 'Aluguel',
     value: c.total_amount,
     dueDate: c.due_date ? c.due_date.split('T')[0] : '',
     paymentDate: c.paid_at ? c.paid_at.split('T')[0] : null,
     status: mapChargeStatus(c.status),
     method: c.payment_method || null,
     _source: 'charge' as const,
   }));

   const txCharges = transactions
     .filter((t) => t.contractId === selectedContract.id && t.type === 'receita' && t.dueDate)
     .map((t) => ({
       id: t.id,
       description: t.description,
       type: t.category || 'Outros',
       value: t.value,
       dueDate: t.dueDate!,
       paymentDate: t.paymentDate || null,
       status: t.status === 'Pendente' ? 'A Vencer' : t.status,
       method: t.paymentMethod || null,
       _source: 'transaction' as const,
     }));

   return [...apiCharges, ...txCharges].sort((a, b) => b.dueDate.localeCompare(a.dueDate));
 }, [selectedContract, transactions, realCharges]);

 // --- Repasses for the selected contract: /transfers via React Query ---
 const { data: realTransfers = [] } = useContractTransfersQuery(selectedContract?.id);

 const repasses = useMemo(() => {
   if (!selectedContract) return [];
   const apiRepasses = realTransfers.map((t) => ({
     id: t.id,
     month: t.reference_month || '',
     grossRent: t.gross_rent || 0,
     adminFee: t.admin_fee_amount || 0,
     maintenanceDeductions: t.maintenance_deductions || 0,
     utilityDeductions: 0,
     netRepasse: t.net_amount || 0,
     status: t.status === 'PROCESSED' || t.status === 'processed' ? 'Processado' : 'Pendente',
     paymentDate: t.processed_at ? t.processed_at.split('T')[0] : null,
   }));
   const txRepasses = transactions
     .filter((t) => t.contractId === selectedContract.id && t.type === 'repasse')
     .map((t) => ({
       id: t.id,
       month: t.month || '',
       grossRent: t.grossValue || 0,
       adminFee: t.adminFee || 0,
       maintenanceDeductions: t.maintenanceDeductions || 0,
       utilityDeductions: t.utilityDeductions || 0,
       netRepasse: t.value,
       status: t.status === 'Pago' ? 'Processado' : 'Pendente',
       paymentDate: t.paymentDate || null,
     }));
   return [...apiRepasses, ...txRepasses];
 }, [selectedContract, transactions, realTransfers]);

 // --- Derive financial history from real charges + transfers (last 6 months) ---
 const financialHistory = useMemo(() => {
 if (!selectedContract) return [];
 const monthLabelsPt = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

 // Build the trailing 6-month window anchored on today, in chronological order.
 const now = new Date();
 const window: { key: string; label: string }[] = [];
 for (let i = 5; i >= 0; i--) {
 const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
 const monthNum = String(d.getMonth() + 1).padStart(2, '0');
 window.push({ key: `${d.getFullYear()}-${monthNum}`, label: monthLabelsPt[d.getMonth()] });
 }

 const monthMap: Record<string, { receita: number; despesa: number; repasse: number }> = {};
 window.forEach((w) => { monthMap[w.key] = { receita: 0, despesa: 0, repasse: 0 }; });

 // Receita = cobranças pagas no mês de referência
 realCharges.forEach((c) => {
 if (!c.reference_month) return;
 // reference_month comes from the backend either as YYYY-MM or MM/YYYY
 const ref = c.reference_month.includes('/')
 ? c.reference_month.split('/').reverse().join('-')
 : c.reference_month;
 if (!monthMap[ref]) return;
 if (c.status === 'PAID' || (c.status as any) === 'paid') {
 monthMap[ref].receita += c.total_amount || 0;
 }
 });

 // Repasse = transfers processados/agendados no mês
 realTransfers.forEach((t) => {
 const ref = t.reference_month;
 if (!ref || !monthMap[ref]) return;
 monthMap[ref].repasse += t.net_amount || 0;
 monthMap[ref].despesa += (t.admin_fee_amount || 0) + (t.maintenance_deductions || 0) + (t.other_deductions || 0);
 });

 // Legacy CRMContext transactions are layered on top for tenants that
 // haven't fully migrated yet.
 transactions
 .filter((tx) => tx.contractId === selectedContract.id)
 .forEach((tx) => {
 const monthNum = tx.date.split('-')[1];
 const year = tx.date.split('-')[0];
 const key = year && monthNum ? `${year}-${monthNum}` : null;
 if (!key || !monthMap[key]) return;
 if (tx.type === 'receita' && tx.status === 'Pago') monthMap[key].receita += tx.value;
 else if (tx.type === 'despesa') monthMap[key].despesa += tx.value;
 else if (tx.type === 'repasse' && tx.status === 'Pago') monthMap[key].repasse += tx.value;
 });

 return window.map((w) => ({ month: w.label, ...monthMap[w.key] }));
 }, [selectedContract, transactions, realCharges, realTransfers]);

 const openModal = (type: ModalState, contract: any) => {
 setSelectedContract(contract);
 setActiveModal(type);
 };

 const viewDetail = (contract: any) => {
 setSelectedContract(contract);
 setDetailTab('geral');
 setView('detail');
 };

 const markChargePaidMutation = useMarkChargePaidMutation(selectedContract?.id);
 const adjustContractMutation = useAdjustContractMutation();

 // --- Dar Baixa: prefer the real API (charge), fall back to local
 // transactions for legacy data that lives only in CRMContext. ---
 const handleMarkAsPaid = async (chargeId: string) => {
 const charge = charges.find(c => c.id === chargeId);
 if (!charge) return;

 if (charge._source === 'charge') {
 markChargePaidMutation.mutate({
 chargeId,
 data: {
 paid_amount: charge.value,
 payment_method: 'Manual',
 paid_at: new Date().toISOString().split('T')[0],
 },
 });
 } else {
 updateTransaction(chargeId, {
 status: 'Pago',
 paymentDate: new Date().toISOString().split('T')[0],
 paymentMethod: 'Manual',
 });
 }
 };

 // Header action helpers: the three buttons on the top right of the list view.
 // They all need a contract to operate on, so when no contract is already
 // selected we promote the first active locação to act on. A future
 // improvement would be a "pick contract" inline picker.
 const pickContractForHeaderAction = (): Contract | null => {
   if (activeContracts.length === 0) {
     toast.error("Nenhum contrato ativo de locação disponível.");
     return null;
   }
   return activeContracts[0];
 };

 const handleHeaderRegistrarConta = () => {
   const target = selectedContract ?? pickContractForHeaderAction();
   if (!target) return;
   setSelectedContract(target);
   setActiveModal('novaCobranca');
 };

 const handleHeaderGerarRepasse = () => {
   const target = selectedContract ?? pickContractForHeaderAction();
   if (!target) return;
   setSelectedContract(target);
   setActiveModal('novoRepasse');
 };

 const handleHeaderNovoContrato = () => {
   navigate('/negocios');
 };

 // Reajuste form state. Initialised when the reajuste panel opens for a
 // contract; persisted across re-renders so users don't lose typing if they
 // pan the side panel.
 const [reajusteForm, setReajusteForm] = useState({ index: 'IGPM', percent: '', baseDate: '' });

 useEffect(() => {
   if (activeModal === 'reajuste' && selectedContract) {
     setReajusteForm({
       index: selectedContract.adjust_index ?? selectedContract.index ?? 'IGPM',
       percent: '',
       baseDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
     });
   }
 }, [activeModal, selectedContract]);

 const reajustePreviewValue = useMemo(() => {
   const pct = parseMoneyBR(reajusteForm.percent) ?? 0;
   const base = Number(selectedContract?.value ?? 0);
   return Number.isFinite(base) ? base + (base * pct) / 100 : 0;
 }, [reajusteForm.percent, selectedContract?.value]);

 const handleApplyReajuste = () => {
   if (!selectedContract) return;
   const pct = parseMoneyBR(reajusteForm.percent);
   if (!pct || pct <= 0) {
     toast.error("Informe o percentual do reajuste");
     return;
   }
   if (!reajusteForm.baseDate) {
     toast.error("Selecione a próxima data de reajuste");
     return;
   }
   adjustContractMutation.mutate(
     {
       id: selectedContract.id,
       data: {
         value: reajustePreviewValue,
         adjust_index: reajusteForm.index,
         next_adjustment: reajusteForm.baseDate,
       },
     },
     {
       onSuccess: () => {
         setActiveModal('none');
       },
     }
   );
 };

 // --- Processar Repasse: update transaction in CRMContext ---
 const handleProcessRepasse = (repasseId: string) => {
 updateTransaction(repasseId, {
 status: 'Pago',
 paymentDate: '12/03/2026',
 });
 };

 const filteredCharges = chargeFilter === 'Todos'
 ? charges
 : charges.filter(c => c.status === chargeFilter);

 const chargeStats = {
 total: charges.reduce((s, c) => s + c.value, 0),
 paid: charges.filter(c => c.status === 'Pago').reduce((s, c) => s + c.value, 0),
 overdue: charges.filter(c => c.status === 'Em Atraso').reduce((s, c) => s + c.value, 0),
 pending: charges.filter(c => c.status === 'A Vencer').reduce((s, c) => s + c.value, 0),
 };

 // ====== SIDE PANEL (Cobrancas config / Reajuste) ======
 const renderSidePanel = () => {
 if (!selectedContract || (activeModal !== 'cobrancas' && activeModal !== 'reajuste')) return null;
 return (
 <ExpandableSidePanel
 open={true}
 onClose={() => setActiveModal('none')}
 defaultSize="3xl"
 expandedSize="full"
 bgClass="bg-muted"
 renderHeader={({ expandButton, closeButton }) => (
 <div className="bg-card px-6 py-4 border-b border-border flex items-center justify-between z-10 shrink-0">
 <div className="flex items-center gap-3">
 <div className="p-2 bg-primary-50 text-primary-700 rounded-lg">
 {activeModal === 'cobrancas' ? <Settings className="w-5 h-5" /> : <TrendingUp className="w-5 h-5" />}
 </div>
 <div>
 <h2 className="text-lg font-bold text-foreground">
 {activeModal === 'cobrancas' ? `Configuracao de Cobrancas - ${selectedContract.id}` : 'Aplicar Reajuste Contratual'}
 </h2>
 <p className="text-sm text-muted-foreground">
 {activeModal === 'cobrancas' ? 'Configure taxas, parametros e regua de comunicacao' : `${selectedContract.client} - ${selectedContract.property_title}`}
 </p>
 </div>
 </div>
 <div className="flex items-center gap-2">
 {expandButton}
 {closeButton}
 </div>
 </div>
 )}
 >
 <div className="flex-1 overflow-y-auto">
 {activeModal === 'cobrancas' ? (
 <div className="p-6">
 <div className="flex p-1 bg-muted rounded-xl mb-6">
 <button onClick={() => setSettingsTab('taxas')} className={clsx("flex-1 py-2 text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-2", settingsTab === 'taxas' ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
 <DollarSign className="w-4 h-4" /> Taxas e Parametros
 </button>
 <button onClick={() => setSettingsTab('pagamento')} className={clsx("flex-1 py-2 text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-2", settingsTab === 'pagamento' ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
 <Settings className="w-4 h-4" /> Pagamento Automatico
 </button>
 <button onClick={() => setSettingsTab('regua')} className={clsx("flex-1 py-2 text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-2", settingsTab === 'regua' ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
 <Bell className="w-4 h-4" /> Regua de Comunicacao
 </button>
 </div>
 {settingsTab === 'taxas' && (
 <div className="space-y-8">
 <div className="grid grid-cols-2 gap-6 bg-card p-5 rounded-xl border border-border">
 <div><p className="text-xs text-muted-foreground mb-1">Inquilino:</p><p className="text-sm font-semibold text-foreground">{selectedContract.client}</p></div>
 <div><p className="text-xs text-muted-foreground mb-1">Imovel:</p><p className="text-sm font-semibold text-foreground">{selectedContract.property_title}</p></div>
 </div>
 <section>
 <h3 className="text-sm font-bold text-foreground mb-4">Valores e Vencimento</h3>
 <div className="grid grid-cols-2 gap-4">
 <div><label className="block text-xs font-medium text-foreground mb-1">Valor do Aluguel (R$)</label><input type="text" defaultValue={selectedContract.value} className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all" /></div>
 <div><label className="block text-xs font-medium text-foreground mb-1">Dia de Vencimento</label><input type="number" defaultValue="5" className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all" /></div>
 <div className="col-span-2"><label className="block text-xs font-medium text-foreground mb-1">Emitir cobranca com antecedencia (dias)</label><input type="number" defaultValue="5" className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all" /><p className="text-[10px] text-muted-foreground mt-1">Quantos dias antes do vencimento a cobranca sera emitida</p></div>
 </div>
 </section>
 <section>
 <h3 className="text-sm font-bold text-foreground mb-4">Taxas e Encargos</h3>
 <div className="grid grid-cols-2 gap-4">
 <div><label className="block text-xs font-medium text-foreground mb-1">Taxa de Administracao (%)</label><input type="number" defaultValue="8" className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all" /><p className="text-[10px] text-muted-foreground mt-1">Percentual cobrado pela gestao do contrato</p></div>
 <div><label className="block text-xs font-medium text-foreground mb-1">Multa por Atraso (%)</label><input type="number" defaultValue="2" className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all" /><p className="text-[10px] text-muted-foreground mt-1">Percentual aplicado sobre o valor em atraso</p></div>
 <div className="col-span-2"><label className="block text-xs font-medium text-foreground mb-1">Juros por Atraso (% ao mes)</label><input type="number" defaultValue="1" className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all" /><p className="text-[10px] text-muted-foreground mt-1">Juros mensais aplicados sobre o valor em atraso</p></div>
 </div>
 </section>
 <div className="flex justify-end pt-4"><button className="px-6 py-2 bg-primary-600 text-white text-sm font-medium rounded-lg hover:bg-primary-700 transition-colors shadow-sm">Salvar Configuracoes</button></div>
 </div>
 )}
 {settingsTab === 'pagamento' && (
 <div className="space-y-4">
 <div className="mb-6"><h3 className="text-base font-bold text-foreground">Pagamento Automatico via Sistema</h3><p className="text-sm text-muted-foreground">Vincule contas da plataforma para pagamento automatico das contas inclusas no contrato</p></div>
 {[1, 2].map((i) => (
 <div key={i} className="bg-card border border-border p-4 rounded-xl flex items-center justify-between shadow-sm">
 <div className="flex items-center gap-4"><div className="w-10 h-10 rounded-full bg-status-warning-soft text-status-warning flex items-center justify-center"><Zap className="w-5 h-5" /></div><div><h4 className="text-sm font-bold text-foreground">Energia Eletrica</h4><p className="text-xs text-muted-foreground mt-0.5">Valor estimado: R$ 800,00 - Pago por: Inquilino</p></div></div>
 <button className="px-4 py-2 border border-border text-foreground text-sm font-medium rounded-lg hover:bg-muted flex items-center gap-2 transition-colors"><Settings className="w-4 h-4" /> Configurar Pagamento</button>
 </div>
 ))}
 <div className="bg-primary-50 border border-primary-100 p-4 rounded-xl mt-6"><h4 className="text-sm font-bold text-primary-600 flex items-center gap-2 mb-1"><Zap className="w-4 h-4" /> Como funciona o pagamento automatico?</h4><p className="text-xs text-primary-700 leading-relaxed">As contas serao pagas automaticamente pela conta vinculada na data de vencimento. Voce recebera notificacoes sobre cada pagamento realizado.</p></div>
 </div>
 )}
 {settingsTab === 'regua' && (
 <div className="space-y-4">
 <div className="flex items-center justify-between mb-6">
 <p className="text-sm text-muted-foreground">Configure quando e como os inquilinos serao notificados sobre suas cobrancas.</p>
 <button className="px-4 py-2 bg-primary-600 text-white text-sm font-medium rounded-lg hover:bg-primary-700 transition-colors flex items-center gap-2"><Plus className="w-4 h-4" /> Nova Regra</button>
 </div>
 {[
 { title: '1 dia de atraso', badge: 'Apos o vencimento', days: '1 dia', desc: 'Ola {tenant_name}, sua cobranca de {amount} venceu ontem ({due_date}). Multa e juros foram aplicados. Valor atualizado: {total_amount}.' },
 { title: '7 dias de atraso', badge: 'Apos o vencimento', days: '7 dias', desc: 'Ola {tenant_name}, sua cobranca esta 7 dias em atraso. Valor atualizado com multa e juros: {total_amount}. Por favor, regularize.' },
 { title: '15 dias de atraso', badge: 'Apos o vencimento', days: '15 dias', desc: 'URGENTE: {tenant_name}, sua cobranca esta 15 dias em atraso. Valor atualizado: {total_amount}. Entre em contato conosco.' },
 { title: 'Lembrete 3 dias antes', badge: 'Antes do vencimento', days: '3 dias', desc: 'Ola {tenant_name}, sua cobranca de {amount} vence em 3 dias ({due_date}). Por favor, realize o pagamento para evitar multa e juros.' },
 { title: 'Vencimento hoje', badge: 'No dia do vencimento', days: '', desc: 'Ola {tenant_name}, sua cobranca de {amount} vence hoje ({due_date}). Por favor, realize o pagamento o quanto antes.' }
 ].map((rule, i) => (
 <div key={i} className="bg-card border border-border p-5 rounded-xl shadow-sm flex gap-4">
 <div className="mt-1 text-muted-foreground"><Mail className="w-5 h-5" /></div>
 <div className="flex-1">
 <div className="flex items-center gap-3 mb-2">
 <h4 className="text-sm font-bold text-foreground">{rule.title}</h4>
 {rule.badge && <span className="text-[10px] font-semibold text-muted-foreground bg-muted px-2 py-0.5 rounded-full border border-border">{rule.badge}</span>}
 {rule.days && <span className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1"><Clock className="w-3 h-3" /> {rule.days}</span>}
 </div>
 <p className="text-xs text-muted-foreground leading-relaxed pr-8">{rule.desc}</p>
 </div>
 <div className="flex flex-col items-end justify-between border-l border-border pl-4">
 <div className="w-10 h-6 bg-primary-600 rounded-full relative cursor-pointer shadow-inner"><div className="absolute right-1 top-1 w-4 h-4 bg-card rounded-full shadow"></div></div>
 <div className="flex items-center gap-2 mt-4">
 <button className="p-1.5 text-muted-foreground hover:text-muted-foreground"><Bell className="w-4 h-4" /></button>
 <button className="p-1.5 text-status-critical hover:text-status-critical"><Trash2 className="w-4 h-4" /></button>
 </div>
 </div>
 </div>
 ))}
 </div>
 )}
 </div>
 ) : (
 <div className="p-6 space-y-6">
 <div className="grid grid-cols-2 gap-6 bg-card p-5 rounded-xl border border-border shadow-sm">
 <div><p className="text-xs text-muted-foreground mb-1">Valor Atual:</p><p className="text-lg font-bold text-foreground">{formatCurrency(selectedContract.value || 0)}</p></div>
 <div className="text-right"><p className="text-xs text-muted-foreground mb-1">Indice:</p><p className="text-lg font-bold text-foreground">{selectedContract.adjust_index || selectedContract.index || 'IGPM'}</p></div>
 <div className="col-span-2 pt-4 border-t border-border flex justify-between items-center"><span className="font-bold text-primary-600">Novo Valor:</span><span className="text-2xl font-bold text-primary-600">{formatCurrency(reajustePreviewValue)}</span></div>
 </div>
 <div className="space-y-4">
 <div>
 <label className="block text-sm font-medium text-foreground mb-1">Indice de Reajuste *</label>
 <div className="relative">
 <select
 value={reajusteForm.index}
 onChange={(e) => setReajusteForm((f) => ({ ...f, index: e.target.value }))}
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none transition-all"
 >
 <option value="IGPM">IGPM</option>
 <option value="IPCA">IPCA</option>
 <option value="INPC">INPC</option>
 <option value="MANUAL">Manual</option>
 </select>
 <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>
 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-sm font-medium text-foreground mb-1">Percentual do Indice *</label>
 <input
 type="text"
 value={reajusteForm.percent}
 onChange={(e) => setReajusteForm((f) => ({ ...f, percent: e.target.value }))}
 placeholder="0,00"
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 </div>
 <div>
 <label className="block text-sm font-medium text-foreground mb-1">Próximo Reajuste *</label>
 <div className="relative">
 <input
 type="date"
 value={reajusteForm.baseDate}
 onChange={(e) => setReajusteForm((f) => ({ ...f, baseDate: e.target.value }))}
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <Calendar className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>
 </div>
 </div>
 <div className="flex gap-4 pt-4">
 <button onClick={() => setActiveModal('none')} className="flex-1 py-3 bg-card border border-border text-foreground font-bold rounded-xl hover:bg-muted transition-colors">Cancelar</button>
 <button
 onClick={handleApplyReajuste}
 disabled={adjustContractMutation.isPending}
 className="flex-1 py-3 bg-primary-600 text-white font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-md disabled:opacity-60 disabled:cursor-not-allowed"
 >
 {adjustContractMutation.isPending ? 'Aplicando…' : 'Aplicar Reajuste'}
 </button>
 </div>
 </div>
 )}
 </div>
 </ExpandableSidePanel>
 );
 };

 // ====== TAB: VISAO GERAL ======
 const renderTabGeral = () => (
 <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
 <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
 <h3 className="text-base font-bold text-foreground mb-6 flex items-center gap-2 pb-4 border-b border-border"><Building2 className="w-5 h-5 text-primary-600" /> Informacoes do Imovel</h3>
 <div className="space-y-4">
 <div className="flex items-start gap-3"><MapPin className="w-4 h-4 text-muted-foreground mt-0.5" /><div><p className="text-xs text-muted-foreground mb-1">Endereco</p><p className="text-sm font-bold text-foreground">{selectedContract.property_title}</p></div></div>
 <div className="flex items-start gap-3"><DollarSign className="w-4 h-4 text-muted-foreground mt-0.5" /><div><p className="text-xs text-muted-foreground mb-1">Valor Mensal</p><p className="text-sm font-bold text-foreground">{formatCurrency(selectedContract.value)}</p></div></div>
 </div>
 </div>
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
 <h3 className="text-base font-bold text-foreground mb-6 flex items-center gap-2 pb-4 border-b border-border"><Calendar className="w-5 h-5 text-primary-600" /> Periodo do Contrato</h3>
 <div className="grid grid-cols-2 gap-6 mb-6">
 <div><p className="text-xs text-muted-foreground mb-1">Inicio</p><p className="text-sm font-bold text-foreground">{selectedContract.start_date ? new Date(selectedContract.start_date).toLocaleDateString('pt-BR') : 'N/A'}</p></div>
 <div><p className="text-xs text-muted-foreground mb-1">Termino</p><p className="text-sm font-bold text-foreground">{selectedContract.end_date ? new Date(selectedContract.end_date).toLocaleDateString('pt-BR') : 'N/A'}</p></div>
 </div>
 <div className="grid grid-cols-2 gap-6">
 <div><p className="text-xs text-muted-foreground mb-1">Dia de vencimento</p><p className="text-sm font-bold text-foreground">Dia 10 de cada mes</p></div>
 <div><p className="text-xs text-muted-foreground mb-1">Indice de Reajuste</p><p className="text-sm font-bold text-foreground">{selectedContract.index || 'IGPM'}</p></div>
 </div>
 </div>
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
 <h3 className="text-base font-bold text-foreground mb-6 flex items-center gap-2 pb-4 border-b border-border"><User className="w-5 h-5 text-primary-600" /> Inquilino</h3>
 <div className="space-y-4">
 <div><p className="text-xs text-muted-foreground mb-1">Nome</p><p className="text-sm font-bold text-foreground">{selectedContract.client}</p></div>
 <div className="flex items-center gap-2 text-sm text-muted-foreground"><Mail className="w-4 h-4 text-muted-foreground" /> {selectedContract.client_email || 'Não informado'}</div>
 <div className="flex items-center gap-2 text-sm text-muted-foreground"><Phone className="w-4 h-4 text-muted-foreground" /> {selectedContract.client_phone || 'Não informado'}</div>
 <div className="flex items-center gap-2 text-sm text-muted-foreground"><FileText className="w-4 h-4 text-muted-foreground" /> CPF/CNPJ: {selectedContract.client_doc || 'Não informado'}</div>
 </div>
 </div>
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
 <h3 className="text-base font-bold text-foreground mb-6 flex items-center gap-2 pb-4 border-b border-border"><Crown className="w-5 h-5 text-primary-600" /> Proprietario</h3>
 <div className="space-y-4">
 <div><p className="text-xs text-muted-foreground mb-1">Nome</p><p className="text-sm font-bold text-foreground">{selectedContract.owner_name || 'Não informado'}</p></div>
 <div className="flex items-center gap-2 text-sm text-muted-foreground"><Mail className="w-4 h-4 text-muted-foreground" /> {selectedContract.owner_email || 'Não informado'}</div>
 <div className="flex items-center gap-2 text-sm text-muted-foreground"><Phone className="w-4 h-4 text-muted-foreground" /> {selectedContract.owner_phone || 'Não informado'}</div>
 <div className="flex items-center gap-2 text-sm text-muted-foreground"><CreditCard className="w-4 h-4 text-muted-foreground" /> Dados Bancários não cadastrados</div>
 </div>
 </div>
 {/* Garantia */}
 <div className="md:col-span-2 bg-card p-6 rounded-2xl border border-border shadow-sm">
 <h3 className="text-base font-bold text-foreground mb-6 flex items-center gap-2 pb-4 border-b border-border"><ShieldCheck className="w-5 h-5 text-primary-600" /> Garantia Locaticia</h3>
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
 <div><p className="text-xs text-muted-foreground mb-1">Tipo de Garantia</p><p className="text-sm font-bold text-foreground">{selectedContract.guarantee_type || 'Não informada'}</p></div>
 <div><p className="text-xs text-muted-foreground mb-1">Valor Depositado</p><p className="text-sm font-bold text-foreground">{selectedContract.guarantee_value ? formatCurrency(selectedContract.guarantee_value) : 'N/A'}</p></div>
 <div><p className="text-xs text-muted-foreground mb-1">Status</p>
 {selectedContract.guarantee_type ? (
 <span className="px-2.5 py-1 bg-status-ok-soft text-status-ok text-[11px] font-bold uppercase tracking-wider rounded-md border border-status-ok/20 inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Ativa</span>
 ) : (
 <span className="px-2.5 py-1 bg-muted text-muted-foreground text-[11px] font-bold uppercase tracking-wider rounded-md border border-border inline-flex items-center gap-1"><AlertCircle className="w-3 h-3" /> Pendente</span>
 )}
 </div>
 </div>
 </div>
 </div>
 </motion.div>
 );

 // ====== TAB: FINANCEIRO ======
 const renderTabFinanceiro = () => (
 <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="space-y-6">
 {/* KPI Cards */}
 <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
 <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
 <div className="flex items-center gap-3 mb-2">
 <div className="p-2 rounded-lg bg-primary-50 text-primary-600"><DollarSign className="w-5 h-5" /></div>
 <h3 className="text-sm font-medium text-muted-foreground">Aluguel Vigente</h3>
 </div>
 <p className="text-2xl font-bold text-foreground">{formatCurrency(selectedContract.value)}</p>
 </div>
 <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
 <div className="flex items-center gap-3 mb-2">
 <div className="p-2 rounded-lg bg-status-ok-soft text-status-ok"><CheckCircle2 className="w-5 h-5" /></div>
 <h3 className="text-sm font-medium text-muted-foreground">Recebido (6m)</h3>
 </div>
 <p className="text-2xl font-bold text-foreground">{formatCurrency(chargeStats.paid)}</p>
 </div>
 <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
 <div className="flex items-center gap-3 mb-2">
 <div className="p-2 rounded-lg bg-status-critical-soft text-status-critical"><AlertCircle className="w-5 h-5" /></div>
 <h3 className="text-sm font-medium text-muted-foreground">Em Atraso</h3>
 </div>
 <p className="text-2xl font-bold text-foreground">{formatCurrency(chargeStats.overdue)}</p>
 </div>
 <div className="bg-card rounded-2xl border border-border p-5 shadow-sm">
 <div className="flex items-center gap-3 mb-2">
 <div className="p-2 rounded-lg bg-stage-contract/10 text-stage-contract"><Percent className="w-5 h-5" /></div>
 <h3 className="text-sm font-medium text-muted-foreground">Taxa Admin. (8%)</h3>
 </div>
 <p className="text-2xl font-bold text-foreground">{formatCurrency(selectedContract.value * 0.08)}</p>
 </div>
 </div>

 {/* Chart */}
 <div className="bg-card rounded-2xl border border-border p-6 shadow-sm">
 <div className="flex items-center justify-between mb-6">
 <h3 className="text-base font-bold text-foreground flex items-center gap-2"><BarChart3 className="w-5 h-5 text-primary-600" /> Fluxo Financeiro - Ultimos 6 meses</h3>
 <button className="px-3 py-1.5 text-xs font-bold text-muted-foreground bg-muted border border-border rounded-lg hover:bg-muted transition-colors flex items-center gap-1.5"><Download className="w-3.5 h-3.5" /> Exportar</button>
 </div>
 <RC height={280}>
 <BarChart data={financialHistory} barGap={4}>
 <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
 <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#94a3b8' }} />
 <YAxis tick={{ fontSize: 12, fill: '#94a3b8' }} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
 <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 13 }} />
 <Legend wrapperStyle={{ fontSize: 12 }} />
 <Bar dataKey="receita" name="Receita" fill="#6366f1" radius={[4, 4, 0, 0]} />
 <Bar dataKey="despesa" name="Despesa" fill="#f43f5e" radius={[4, 4, 0, 0]} />
 <Bar dataKey="repasse" name="Repasse" fill="#10b981" radius={[4, 4, 0, 0]} />
 </BarChart>
 </RC>
 </div>

 {/* Recent Transactions */}
 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="p-6 border-b border-border bg-muted/50">
 <h3 className="text-base font-bold text-foreground flex items-center gap-2"><Wallet className="w-5 h-5 text-primary-600" /> Resumo de Pagamentos Recentes</h3>
 </div>
 <div className="divide-y divide-slate-100">
 {charges.filter(c => c.status === 'Pago').slice(0, 5).map(charge => (
 <div key={charge.id} className="flex items-center justify-between px-6 py-4 hover:bg-muted/50 transition-colors">
 <div className="flex items-center gap-4">
 <div className="w-9 h-9 rounded-lg bg-status-ok-soft text-status-ok flex items-center justify-center"><CheckCircle2 className="w-4 h-4" /></div>
 <div>
 <p className="text-sm font-medium text-foreground">{charge.description}</p>
 <p className="text-xs text-muted-foreground">Pago em {charge.paymentDate} via {charge.method}</p>
 </div>
 </div>
 <span className="text-sm font-bold text-foreground">{formatCurrency(charge.value)}</span>
 </div>
 ))}
 </div>
 </div>
 </motion.div>
 );

 // ====== TAB: CONTAS DE CONSUMO ======
 const renderTabContas = () => (
 <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="space-y-6">
 {/* Header */}
 <div className="flex items-center justify-between">
 <div>
 <h3 className="text-base font-bold text-foreground">Contas de Consumo Vinculadas</h3>
 <p className="text-sm text-muted-foreground mt-1">Gerencie todas as contas de consumo associadas a este contrato</p>
 </div>
 <button className="px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-lg hover:bg-primary-700 transition-colors shadow-sm flex items-center gap-2"><Plus className="w-4 h-4" /> Vincular Conta</button>
 </div>

 {/* Summary Cards */}
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
 <div className="bg-card rounded-xl border border-border p-4 shadow-sm">
 <p className="text-xs text-muted-foreground mb-1">Total Contas Inquilino</p>
 <p className="text-xl font-bold text-foreground">{formatCurrency(MOCK_UTILITY_ACCOUNTS.filter(u => u.responsibleParty === 'Inquilino').reduce((s, u) => s + u.value, 0))}</p>
 <p className="text-[10px] text-muted-foreground mt-1">{MOCK_UTILITY_ACCOUNTS.filter(u => u.responsibleParty === 'Inquilino').length} contas vinculadas</p>
 </div>
 <div className="bg-card rounded-xl border border-border p-4 shadow-sm">
 <p className="text-xs text-muted-foreground mb-1">Total Contas Proprietario</p>
 <p className="text-xl font-bold text-foreground">{formatCurrency(MOCK_UTILITY_ACCOUNTS.filter(u => u.responsibleParty === 'Proprietario').reduce((s, u) => s + u.value, 0))}</p>
 <p className="text-[10px] text-muted-foreground mt-1">{MOCK_UTILITY_ACCOUNTS.filter(u => u.responsibleParty === 'Proprietario').length} contas vinculadas</p>
 </div>
 <div className="bg-card rounded-xl border border-border p-4 shadow-sm">
 <p className="text-xs text-muted-foreground mb-1">Pendencias</p>
 <p className="text-xl font-bold text-status-critical">{MOCK_UTILITY_ACCOUNTS.filter(u => u.status === 'Pendente').length}</p>
 <p className="text-[10px] text-muted-foreground mt-1">contas com pagamento pendente</p>
 </div>
 </div>

 {/* Account Cards */}
 <div className="space-y-3">
 {MOCK_UTILITY_ACCOUNTS.map(account => (
 <div key={account.id} className="bg-card rounded-xl border border-border p-5 shadow-sm hover:border-primary-200 transition-colors">
 <div className="flex items-start justify-between gap-4">
 <div className="flex items-start gap-4">
 <div className={clsx(
 "w-11 h-11 rounded-xl flex items-center justify-center shrink-0",
 account.status === 'Pendente' ? "bg-status-critical-soft text-status-critical" : "bg-primary-50 text-primary-600"
 )}>
 {UTILITY_ICONS[account.icon]}
 </div>
 <div>
 <div className="flex items-center gap-2 mb-1">
 <h4 className="text-sm font-bold text-foreground">{account.type}</h4>
 <span className={clsx(
 "text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border",
 account.status === 'Em Dia' ? "bg-status-ok-soft text-status-ok border-status-ok/20" : "bg-status-critical-soft text-status-critical border-status-critical/20"
 )}>{account.status}</span>
 </div>
 <p className="text-xs text-muted-foreground">{account.provider} - Conta: {account.account}</p>
 <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-muted-foreground">
 <span>Responsavel: <span className="font-medium text-foreground">{account.responsibleParty}</span></span>
 <span>Pagamento: <span className="font-medium text-foreground">{account.paymentMethod}</span></span>
 <span>Ultimo Pgto: <span className="font-medium text-foreground">{account.lastPayment}</span></span>
 </div>
 </div>
 </div>
 <div className="text-right shrink-0">
 <p className="text-lg font-bold text-foreground">{formatCurrency(account.value)}</p>
 <p className="text-[10px] text-muted-foreground mt-1">Prox. Venc: {account.nextDue}</p>
 <div className="flex items-center gap-1.5 mt-2 justify-end">
 <button className="p-1.5 text-muted-foreground hover:text-primary-600 hover:bg-primary-50 rounded-md transition-colors"><Eye className="w-3.5 h-3.5" /></button>
 <button className="p-1.5 text-muted-foreground hover:text-primary-600 hover:bg-primary-50 rounded-md transition-colors"><Settings className="w-3.5 h-3.5" /></button>
 <button className="p-1.5 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft rounded-md transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
 </div>
 </div>
 </div>
 </div>
 ))}
 </div>
 </motion.div>
 );

 // ====== TAB: COBRANCAS ======
 const renderTabCobrancas = () => (
 <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="space-y-6">
 {/* Header Actions */}
 <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
 <div>
 <h3 className="text-base font-bold text-foreground">Historico de Cobrancas</h3>
 <p className="text-sm text-muted-foreground mt-1">Gerencie todas as cobrancas emitidas para este contrato</p>
 </div>
 <div className="flex items-center gap-3">
 <button className="px-4 py-2 bg-card border border-border text-foreground text-sm font-bold rounded-lg hover:bg-muted transition-colors flex items-center gap-2"><Send className="w-4 h-4" /> Enviar Lembrete</button>
 <button onClick={() => setActiveModal('novaCobranca')} className="px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-lg hover:bg-primary-700 transition-colors shadow-sm flex items-center gap-2"><Plus className="w-4 h-4" /> Nova Cobranca</button>
 </div>
 </div>

 {/* Stats Bar */}
 <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
 <div className="rounded-xl p-3 border bg-muted border-border">
 <p className="text-[10px] font-medium text-muted-foreground">Total Cobrado</p>
 <p className="text-lg font-bold text-foreground">{formatCurrency(chargeStats.total)}</p>
 </div>
 <div className="rounded-xl p-3 border bg-status-ok-soft border-status-ok/20">
 <p className="text-[10px] font-medium text-status-ok">Recebido</p>
 <p className="text-lg font-bold text-status-ok">{formatCurrency(chargeStats.paid)}</p>
 </div>
 <div className="rounded-xl p-3 border bg-status-critical-soft border-status-critical/20">
 <p className="text-[10px] font-medium text-status-critical">Em Atraso</p>
 <p className="text-lg font-bold text-status-critical">{formatCurrency(chargeStats.overdue)}</p>
 </div>
 <div className="rounded-xl p-3 border bg-status-info-soft border-status-info/20">
 <p className="text-[10px] font-medium text-status-info">A Vencer</p>
 <p className="text-lg font-bold text-status-info">{formatCurrency(chargeStats.pending)}</p>
 </div>
 </div>

 {/* Filter Pills */}
 <div className="flex items-center gap-2">
 {['Todos', 'Pago', 'A Vencer', 'Em Atraso'].map(filter => (
 <button key={filter} onClick={() => setChargeFilter(filter)} className={clsx(
 "px-3 py-1.5 text-xs font-bold rounded-lg transition-all border",
 chargeFilter === filter ? "bg-primary-600 text-white border-primary-600" : "bg-card text-muted-foreground border-border hover:bg-muted"
 )}>
 {filter} {filter !== 'Todos' && `(${charges.filter(c => c.status === filter).length})`}
 </button>
 ))}
 </div>

 {/* Charges Table */}
 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="overflow-x-auto">
 <table className="w-full text-left text-sm whitespace-nowrap">
 <thead className="bg-muted text-muted-foreground border-b border-border">
 <tr>
 <th className="px-6 py-3.5 font-medium">ID</th>
 <th className="px-6 py-3.5 font-medium">Descricao</th>
 <th className="px-6 py-3.5 font-medium">Tipo</th>
 <th className="px-6 py-3.5 font-medium">Vencimento</th>
 <th className="px-6 py-3.5 font-medium">Valor</th>
 <th className="px-6 py-3.5 font-medium">Status</th>
 <th className="px-6 py-3.5 font-medium text-right">Acoes</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-slate-100">
 {filteredCharges.map(charge => (
 <tr key={charge.id} className="hover:bg-muted/50 transition-colors">
 <td className="px-6 py-4 font-mono text-xs text-muted-foreground">{charge.id}</td>
 <td className="px-6 py-4 font-medium text-foreground">{charge.description}</td>
 <td className="px-6 py-4"><span className="text-xs font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded">{charge.type}</span></td>
 <td className="px-6 py-4 text-muted-foreground">{charge.dueDate}</td>
 <td className="px-6 py-4 font-bold text-foreground">{formatCurrency(charge.value)}</td>
 <td className="px-6 py-4">
 <span className={clsx(
 "inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full text-[11px] font-bold border uppercase tracking-wider",
 charge.status === 'Pago' ? "bg-status-ok-soft text-status-ok border-status-ok/30" :
 charge.status === 'A Vencer' ? "bg-status-info-soft text-status-info border-status-info/30" :
 "bg-status-critical-soft text-status-critical border-status-critical/30"
 )}>
 {charge.status === 'Pago' && <CheckCircle2 className="w-3 h-3" />}
 {charge.status === 'A Vencer' && <Clock className="w-3 h-3" />}
 {charge.status === 'Em Atraso' && <AlertCircle className="w-3 h-3" />}
 {charge.status}
 </span>
 </td>
 <td className="px-6 py-4 text-right">
 <div className="flex items-center justify-end gap-1.5">
 {charge.status === 'Pago' ? (
 <button className="text-xs font-bold text-primary-600 hover:text-primary-800 px-2 py-1 rounded hover:bg-primary-50 transition-colors">Ver Recibo</button>
 ) : charge.status === 'Em Atraso' ? (
 <>
 <button onClick={() => handleMarkAsPaid(charge.id)} className="text-xs font-bold text-status-ok hover:text-status-ok px-2 py-1 rounded hover:bg-status-ok-soft transition-colors flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Dar Baixa</button>
 <button className="text-xs font-bold text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted transition-colors flex items-center gap-1"><Send className="w-3 h-3" /> Notificar</button>
 </>
 ) : (
 <>
 <button className="text-xs font-bold text-primary-600 hover:text-primary-800 px-2 py-1 rounded hover:bg-primary-50 transition-colors">Gerar Boleto</button>
 <button onClick={() => handleMarkAsPaid(charge.id)} className="text-xs font-bold text-status-ok hover:text-status-ok px-2 py-1 rounded hover:bg-status-ok-soft transition-colors flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Dar Baixa</button>
 </>
 )}
 </div>
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 {filteredCharges.length === 0 && (
 <EmptyState
 icon={Receipt}
 message="Nenhuma cobrança encontrada com o filtro selecionado."
 className="border-none bg-transparent my-6"
 />
 )}
 </div>
 </motion.div>
 );

 // ====== TAB: REPASSES ======
 const renderTabRepasses = () => {
 const nextRepasse = repasses.find(r => r.status === 'Pendente');
 return (
 <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="space-y-6">
 {/* Header */}
 <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
 <div>
 <h3 className="text-base font-bold text-foreground">Repasses ao Proprietario</h3>
 <p className="text-sm text-muted-foreground mt-1">Controle de repasses mensais com deducoes e taxas aplicadas</p>
 </div>
 <div className="flex items-center gap-3">
 <button className="px-4 py-2 bg-card border border-border text-foreground text-sm font-bold rounded-lg hover:bg-muted transition-colors shadow-sm flex items-center gap-2"><Download className="w-4 h-4" /> Exportar Extrato</button>
 <button onClick={() => setActiveModal('novoRepasse')} className="px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-lg hover:bg-primary-700 transition-colors shadow-sm flex items-center gap-2"><Plus className="w-4 h-4" /> Novo Repasse</button>
 </div>
 </div>

 {/* Next Repasse Card */}
 {nextRepasse && (
 <div className="bg-linear-to-r from-primary-600 to-primary-700 rounded-2xl p-6 text-white shadow-lg">
 <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
 <div>
 <p className="text-primary-200 text-xs font-medium mb-1">Proximo Repasse - {nextRepasse.month}</p>
 <p className="text-3xl font-bold">{formatCurrency(nextRepasse.netRepasse)}</p>
 <div className="flex flex-wrap gap-4 mt-3 text-xs text-primary-200">
 <span>Aluguel Bruto: {formatCurrency(nextRepasse.grossRent)}</span>
 <span>Taxa Admin: -{formatCurrency(nextRepasse.adminFee)}</span>
 <span>Deducoes: -{formatCurrency(nextRepasse.utilityDeductions + nextRepasse.maintenanceDeductions)}</span>
 </div>
 </div>
 <button onClick={() => handleProcessRepasse(nextRepasse.id)} className="px-6 py-3 bg-card text-primary-700 font-bold rounded-xl hover:bg-primary-50 transition-colors shadow-md flex items-center gap-2">
 <Banknote className="w-5 h-5" /> Processar Repasse
 </button>
 </div>
 </div>
 )}

 {/* Repasse Breakdown (Demonstrativo) */}
 <div className="bg-card rounded-2xl border border-border p-6 shadow-sm">
 <h4 className="text-sm font-bold text-foreground mb-4 flex items-center gap-2"><Receipt className="w-4 h-4 text-primary-600" /> Demonstrativo de Repasse - {nextRepasse?.month || 'Mensal'}</h4>
 <div className="space-y-3">
 <div className="flex justify-between items-center py-2"><span className="text-sm text-muted-foreground">Aluguel Bruto</span><span className="text-sm font-bold text-foreground">{formatCurrency(nextRepasse?.grossRent || selectedContract?.value || 0)}</span></div>
 <div className="flex justify-between items-center py-2 text-status-critical"><span className="text-sm">(-) Taxa de Administracao (8%)</span><span className="text-sm font-bold">-{formatCurrency(nextRepasse?.adminFee || 0)}</span></div>
 <div className="flex justify-between items-center py-2 text-status-critical"><span className="text-sm">(-) Deducoes de contas</span><span className="text-sm font-bold">-{formatCurrency(nextRepasse?.utilityDeductions || 0)}</span></div>
 <div className="flex justify-between items-center py-2 text-status-critical"><span className="text-sm">(-) Manutencoes pendentes</span><span className="text-sm font-bold">-{formatCurrency(nextRepasse?.maintenanceDeductions || 0)}</span></div>
 <div className="border-t-2 border-border pt-3 flex justify-between items-center">
 <span className="text-base font-bold text-foreground">Valor Liquido do Repasse</span>
 <span className="text-xl font-bold text-status-ok">{formatCurrency(nextRepasse?.netRepasse || 0)}</span>
 </div>
 </div>
 </div>

 {/* History Table */}
 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="p-5 border-b border-border bg-muted/50">
 <h4 className="text-sm font-bold text-foreground flex items-center gap-2"><Wallet className="w-4 h-4 text-primary-600" /> Historico de Repasses</h4>
 </div>
 <div className="overflow-x-auto">
 <table className="w-full text-left text-sm whitespace-nowrap">
 <thead className="bg-card text-muted-foreground border-b border-border">
 <tr>
 <th className="px-6 py-3.5 font-medium">Competencia</th>
 <th className="px-6 py-3.5 font-medium">Aluguel Bruto</th>
 <th className="px-6 py-3.5 font-medium">Taxa Admin.</th>
 <th className="px-6 py-3.5 font-medium">Deducoes</th>
 <th className="px-6 py-3.5 font-medium">Liquido</th>
 <th className="px-6 py-3.5 font-medium">Status</th>
 <th className="px-6 py-3.5 font-medium text-right">Acoes</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-slate-100">
 {repasses.map(rep => (
 <tr key={rep.id} className="hover:bg-muted/50 transition-colors">
 <td className="px-6 py-4 font-medium text-foreground">{rep.month}</td>
 <td className="px-6 py-4 text-muted-foreground">{formatCurrency(rep.grossRent)}</td>
 <td className="px-6 py-4 text-status-critical">-{formatCurrency(rep.adminFee)}</td>
 <td className="px-6 py-4 text-status-critical">-{formatCurrency(rep.utilityDeductions + rep.maintenanceDeductions)}</td>
 <td className="px-6 py-4 font-bold text-status-ok">{formatCurrency(rep.netRepasse)}</td>
 <td className="px-6 py-4">
 <span className={clsx(
 "inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full text-[11px] font-bold border uppercase tracking-wider",
 rep.status === 'Processado' ? "bg-status-ok-soft text-status-ok border-status-ok/30" : "bg-status-warning-soft text-status-warning border-status-warning/30"
 )}>
 {rep.status === 'Processado' ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
 {rep.status}
 </span>
 </td>
 <td className="px-6 py-4 text-right">
 {rep.status === 'Processado' ? (
 <div className="flex items-center justify-end gap-1.5">
 <button className="text-xs font-bold text-primary-600 hover:text-primary-800 px-2 py-1 rounded hover:bg-primary-50 transition-colors">Comprovante</button>
 <button className="text-xs font-bold text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted transition-colors flex items-center gap-1"><Download className="w-3 h-3" /> PDF</button>
 </div>
 ) : (
 <button onClick={() => handleProcessRepasse(rep.id)} className="text-xs font-bold text-status-ok hover:text-status-ok px-2 py-1 rounded hover:bg-status-ok-soft transition-colors flex items-center gap-1"><Banknote className="w-3 h-3" /> Processar</button>
 )}
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 </div>
 </motion.div>
 );
 };

 // ====== DETAIL VIEW (with tabs) ======
 const renderDetailView = () => (
 <div className="flex-1 overflow-y-auto bg-muted p-6 lg:p-8">
 <div className="max-w-6xl mx-auto space-y-6">
 {/* Breadcrumb */}
 <div className="flex items-center gap-2 text-sm text-muted-foreground mb-4">
 <button onClick={() => setView('list')} className="hover:text-foreground flex items-center gap-1"><Home className="w-3.5 h-3.5" /> Inicio</button>
 <span>/</span>
 <button onClick={() => setView('list')} className="hover:text-foreground">Contratos Ativos</button>
 <span>/</span>
 <span className="text-foreground font-medium">{selectedContract.id}</span>
 </div>

 {/* Header */}
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-card p-6 rounded-2xl border border-border shadow-sm">
 <div>
 <button onClick={() => setView('list')} className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground mb-2"><ArrowLeft className="w-4 h-4" /> Voltar</button>
 <div className="flex items-center gap-3">
 <h1 className="text-2xl font-bold text-foreground">{selectedContract.id}</h1>
 <span className="px-2.5 py-1 bg-status-ok-soft text-status-ok text-[11px] font-bold uppercase tracking-wider rounded-md border border-status-ok/20 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> {selectedContract.status === ContractStatus.ACTIVE ? 'Ativo' : 'Encerrado'}</span>
 </div>
 <p className="text-sm text-muted-foreground mt-1">{selectedContract.client} - {selectedContract.property_title}</p>
 </div>
 <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
 <button
 onClick={() => { setAuditContractId(selectedContract.id); setAuditLabel(`${selectedContract.id} - ${selectedContract.client}`); }}
 className="flex-1 sm:flex-none justify-center px-3 sm:px-4 py-2 border border-border text-foreground bg-card text-sm font-bold rounded-lg hover:bg-muted transition-colors flex items-center gap-2"
 ><History className="w-4 h-4" /> <span className="hidden sm:inline">Historico</span></button>
 <button className="flex-1 sm:flex-none justify-center px-3 sm:px-4 py-2 border border-status-critical/30 text-status-critical bg-status-critical-soft text-sm font-bold rounded-lg hover:bg-status-critical-soft transition-colors flex items-center gap-2"><X className="w-4 h-4" /> <span className="hidden sm:inline">Encerrar</span></button>
 <button className="flex-1 sm:flex-none justify-center px-3 sm:px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-lg hover:bg-primary-700 transition-colors shadow-sm flex items-center gap-2"><Settings className="w-4 h-4" /> <span className="hidden sm:inline">Editar</span></button>
 </div>
 </div>

 {/* Tabs */}
 <div className="flex bg-card border border-border rounded-xl p-1 shadow-sm overflow-x-auto">
 {DETAIL_TABS.map(tab => (
 <button
 key={tab.id}
 onClick={() => setDetailTab(tab.id)}
 className={clsx(
 "flex-1 py-2.5 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-2 min-w-[120px]",
 detailTab === tab.id
 ? "bg-foreground text-white shadow-sm"
 : "text-muted-foreground hover:text-foreground hover:bg-muted"
 )}
 >
 {tab.icon}
 <span className="hidden sm:inline">{tab.label}</span>
 </button>
 ))}
 </div>

 {/* Tab Content */}
 {detailTab === 'geral' && renderTabGeral()}
 {detailTab === 'financeiro' && renderTabFinanceiro()}
 {detailTab === 'contas' && renderTabContas()}
 {detailTab === 'cobrancas' && renderTabCobrancas()}
 {detailTab === 'repasses' && renderTabRepasses()}
 {detailTab === 'documentos' && <DocumentsTab contract={selectedContract} />}
 </div>
 </div>
 );

 // ====== MAIN RETURN ======
 return (
 <div className="flex flex-col h-full bg-muted/50 font-sans relative overflow-hidden">
 {renderSidePanel()}

 {/* Creation Modals */}
 {activeModal === 'novaCobranca' && selectedContract && (
 <NovaCobrancaModal
 contract={selectedContract}
 onClose={() => setActiveModal('none')}
 />
 )}
 {activeModal === 'novoRepasse' && selectedContract && (
 <NovoRepasseModal
 contract={selectedContract}
 onClose={() => setActiveModal('none')}
 />
 )}

 {view === 'detail' && selectedContract ? (
 renderDetailView()
 ) : (
 <>
 {/* Sticky Header */}
 <div className="flex-none px-6 lg:px-8 py-6 border-b border-border bg-card sticky top-0 z-10">
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
 <div>
 <h1 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight">Contratos</h1>
 <p className="text-sm text-muted-foreground mt-1">Gerencie todos os contratos de locacao e configuracoes</p>
 </div>
 <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
 <button onClick={handleHeaderRegistrarConta} className="flex-1 sm:flex-none justify-center flex items-center gap-2 px-3 sm:px-4 py-2 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors shadow-sm"><Droplet className="w-4 h-4" /> <span className="hidden sm:inline">Registrar Conta</span></button>
 <button onClick={handleHeaderGerarRepasse} className="flex-1 sm:flex-none justify-center flex items-center gap-2 px-3 sm:px-4 py-2 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors shadow-sm"><FileText className="w-4 h-4" /> <span className="hidden sm:inline">Gerar Repasse</span></button>
 <button onClick={handleHeaderNovoContrato} className="flex-1 sm:flex-none justify-center flex items-center gap-2 px-3 sm:px-5 py-2 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-md"><Plus className="w-4 h-4" /> <span className="hidden sm:inline">Novo Contrato</span></button>
 </div>
 </div>
 </div>

 <div className="flex-1 overflow-y-auto p-6 lg:p-8 space-y-8">
 {/* KPIs */}
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0 }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex items-center gap-5 hover:border-primary-200 transition-colors">
 <div className="w-12 h-12 rounded-xl bg-muted flex items-center justify-center border border-border"><Calendar className="w-6 h-6 text-muted-foreground" /></div>
 <div><p className="text-sm font-medium text-muted-foreground mb-1">Contratos Ativos</p><h2 className="text-3xl font-bold text-foreground">{activeContracts.length}</h2></div>
 </div>
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex items-center gap-5 hover:border-primary-200 transition-colors">
 <div className="w-12 h-12 rounded-xl bg-muted flex items-center justify-center border border-border"><DollarSign className="w-6 h-6 text-muted-foreground" /></div>
 <div><p className="text-sm font-medium text-muted-foreground mb-1">Receita Mensal</p><div className="flex items-baseline gap-2"><h2 className="text-3xl font-bold text-foreground">{formatCurrency(monthlyRevenue)}</h2></div></div>
 </div>
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex items-center gap-5 hover:border-primary-200 transition-colors">
 <div className="w-12 h-12 rounded-xl bg-muted flex items-center justify-center border border-border"><Clock className="w-6 h-6 text-muted-foreground" /></div>
 <div><p className="text-sm font-medium text-muted-foreground mb-1">Renovacoes Proximas</p><h2 className="text-3xl font-bold text-foreground">{upcomingAdjustments}</h2></div>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 {/* List */}
 <div className="space-y-4">
 <h2 className="text-xl font-bold text-foreground">Lista de Contratos</h2>
 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col">
 {/* Filters */}
 <div className="p-4 border-b border-border flex flex-wrap gap-4 items-center justify-between bg-muted/50">
 <div className="relative flex-1 min-w-[280px] max-w-md">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
   type="text"
   value={searchInput}
   onChange={(e) => setSearchInput(e.target.value)}
   placeholder="Buscar por inquilino ou imovel..."
   className="w-full pl-9 pr-4 py-2 bg-muted border-transparent rounded-xl text-sm focus:bg-card focus:border-primary-600 focus:ring-2 focus:ring-primary-600/20 outline-none transition-all"
 />
 </div>
 <div className="flex items-center gap-3">
 <div className="flex items-center gap-2">
 <span className="text-xs font-medium text-muted-foreground">Tipo:</span>
 <select
 value={contractTypeFilter}
 onChange={(e) => setContractTypeFilter(e.target.value as any)}
 className="bg-card border border-border text-foreground text-sm font-medium rounded-lg px-3 py-2 outline-none"
 >
 <option value="Todos">Todos</option>
 <option value="locacao">Locação</option>
 </select>
 </div>
 <div className="flex items-center gap-2">
 <span className="text-xs font-medium text-muted-foreground">Status:</span>
 <select
   value={statusFilter}
   onChange={(e) => setStatusFilter(e.target.value as any)}
   className="bg-card border border-border text-foreground text-sm font-medium rounded-lg px-3 py-2 outline-none"
 >
   <option value="Todos">Todos</option>
   <option value="Ativos">Ativos</option>
 </select>
 </div>
 <div className="flex items-center gap-2">
 <span className="text-xs font-medium text-muted-foreground">Ordenar por:</span>
 <select
   value={sortBy}
   onChange={(e) => setSortBy(e.target.value as any)}
   className="bg-card border border-border text-foreground text-sm font-medium rounded-lg px-3 py-2 outline-none"
 >
   <option value="Inquilino">Inquilino</option>
   <option value="Valor">Valor</option>
 </select>
 </div>
 </div>
 <div className="text-xs text-muted-foreground font-medium ml-auto hidden xl:block">{filteredContracts.length} contratos</div>
 </div>

 {/* Table */}
 <div className="overflow-x-auto">
 {contractsLoading ? (
   <div className="divide-y divide-border">
     {[1, 2, 3, 4].map((i) => (
       <div key={i} className="p-4 animate-pulse">
         <div className="flex items-center gap-3">
           <div className="w-9 h-9 rounded-xl bg-muted" />
           <div className="flex-1 space-y-2">
             <div className="h-3 w-1/3 bg-muted rounded" />
             <div className="h-3 w-1/2 bg-muted rounded" />
           </div>
           <div className="h-6 w-20 bg-muted rounded-md" />
         </div>
       </div>
     ))}
   </div>
 ) : filteredContracts.length === 0 ? (
   <div className="p-10">
     <EmptyState
       icon={FileText}
       title="Nenhum contrato encontrado"
       message={searchInput ? "Tente ajustar a busca ou remover filtros." : "Crie o primeiro contrato a partir de um negócio."}
     />
   </div>
 ) : isMobile ? (
 <div className="divide-y divide-border">
 {filteredContracts.map(contract => (
 <div key={contract.id} className="p-4">
 <div className="flex items-start gap-3">
 <div className={clsx(
 "w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border border-border",
 contract.type === 'venda' ? "bg-status-ok-soft text-status-ok" : "bg-primary-50 text-primary-700"
 )}>
 {contract.type === 'venda' ? <DollarSign className="w-4 h-4" /> : <Home className="w-4 h-4" />}
 </div>
 <div className="min-w-0 flex-1">
 <div className="flex items-center gap-2 min-w-0">
 <span className="text-xs font-bold text-foreground">
 {contract.display_id || contract.id.substring(0, 8)}
 </span>
 {(contract as any).isDeal && (
 <span className="px-1.5 py-0.5 rounded bg-status-warning-soft text-status-warning text-[9px] uppercase tracking-wider whitespace-nowrap">
 Negócio
 </span>
 )}
 <span className="ml-auto px-2.5 py-1 bg-status-ok-soft text-status-ok text-[10px] font-bold uppercase tracking-wider rounded-md border border-status-ok/20 whitespace-nowrap">
 {contract.status}
 </span>
 </div>
 <div className="mt-1 text-sm font-medium text-foreground truncate" title={contract.client}>{contract.client}</div>
 <div className="mt-0.5 text-xs text-muted-foreground truncate" title={contract.property_title}>{contract.property_title}</div>
 <div className="mt-2 flex items-center justify-between gap-3">
 <span className="text-sm font-bold text-foreground">{formatCurrency(contract.value || 0)}</span>
 <span className="text-xs text-muted-foreground whitespace-nowrap">Reajuste: {formatISODateBR(contract.next_adjustment ?? contract.nextAdjustment) || '-'}</span>
 </div>
 </div>
 </div>
 <div className="mt-3 flex flex-wrap gap-2">
 <button onClick={() => openModal('cobrancas', contract)} className="flex-1 min-w-[140px] flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-muted-foreground hover:text-primary-700 hover:bg-primary-50 rounded-lg transition-colors">
 <Settings className="w-3.5 h-3.5" /> Cobrancas
 </button>
 {contract.type === 'locacao' && (
 <button onClick={() => openModal('reajuste', contract)} className="flex-1 min-w-[140px] flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-muted-foreground hover:text-primary-700 hover:bg-primary-50 rounded-lg transition-colors">
 <TrendingUp className="w-3.5 h-3.5" /> Reajustar
 </button>
 )}
 <button onClick={() => viewDetail(contract)} className="flex-1 min-w-[140px] flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-muted-foreground hover:text-primary-700 hover:bg-primary-50 rounded-lg transition-colors">
 <Eye className="w-3.5 h-3.5" /> Ver
 </button>
 </div>
 </div>
 ))}
 </div>
 ) : (
 <table className="w-full text-left border-collapse min-w-[1000px]">
 <thead>
 <tr className="border-b border-border text-muted-foreground text-xs font-medium tracking-wide">
 <th className="px-6 py-4">Tipo</th>
 <th className="px-6 py-4 min-w-[140px]">Numero</th>
 <th className="px-6 py-4">Cliente</th>
 <th className="px-6 py-4">Imovel</th>
 <th className="px-6 py-4">Valor</th>
 <th className="px-6 py-4">Indice/Cond.</th>
 <th className="px-6 py-4">Prox. Reajuste</th>
 <th className="px-6 py-4">Status</th>
 <th className="px-6 py-4 text-right">Acoes</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-slate-100">
 {filteredContracts.map(contract => (
 <tr key={contract.id} className="hover:bg-muted/80 transition-colors group">
 <td className="px-6 py-4">
 <div className={clsx(
 "w-8 h-8 rounded-lg flex items-center justify-center",
 contract.type === 'venda' ? "bg-status-ok-soft text-status-ok" : "bg-primary-50 text-primary-700"
 )}>
 {contract.type === 'venda' ? <DollarSign className="w-4 h-4" /> : <Home className="w-4 h-4" />}
 </div>
 </td>
 <td className="px-6 py-4">
 <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
 {contract.display_id || contract.id.substring(0, 8)}
 {(contract as any).isDeal && <span className="px-1.5 py-0.5 rounded bg-status-warning-soft text-status-warning text-[9px] uppercase tracking-wider">Negócio</span>}
 </span>
 </td>
 <td className="px-6 py-4">
 <div className="flex items-center gap-2">
 <div className="w-6 h-6 rounded-full bg-muted flex items-center justify-center text-muted-foreground"><User className="w-3 h-3" /></div>
 <span className="text-sm font-medium text-foreground">{contract.client}</span>
 </div>
 </td>
 <td className="px-6 py-4">
 <div className="flex items-center gap-2 text-sm text-muted-foreground"><MapPin className="w-3.5 h-3.5 text-muted-foreground" /><span className="truncate max-w-[200px]" title={contract.property_title}>{contract.property_title}</span></div>
 </td>
 <td className="px-6 py-4"><span className="text-sm font-bold text-foreground">{formatCurrency(contract.value || 0)}</span></td>
 <td className="px-6 py-4">
 <div className="flex items-center gap-1.5">
 <span className="text-xs font-bold text-foreground">{contract.adjust_index || contract.index || (contract.type === 'venda' ? 'À Vista' : 'IGPM')}</span>
 {(contract.auto_adjust || contract.autoIndex) && <span className="text-[10px] font-bold text-primary-700 bg-primary-50 px-1.5 py-0.5 rounded border border-primary-100">Auto</span>}
 </div>
 </td>
 <td className="px-6 py-4"><span className="text-sm text-muted-foreground">{formatISODateBR(contract.next_adjustment ?? contract.nextAdjustment) || '-'}</span></td>
 <td className="px-6 py-4"><span className="px-2.5 py-1 bg-status-ok-soft text-status-ok text-[11px] font-bold uppercase tracking-wider rounded-md border border-status-ok/20">{contract.status}</span></td>
 <td className="px-6 py-4">
 <div className="flex items-center justify-end gap-2">
 <button onClick={() => openModal('cobrancas', contract)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-muted-foreground hover:text-primary-700 hover:bg-primary-50 rounded-lg transition-colors"><Settings className="w-3.5 h-3.5" /> Cobrancas</button>
 {contract.type === 'locacao' && (
 <button onClick={() => openModal('reajuste', contract)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-muted-foreground hover:text-primary-700 hover:bg-primary-50 rounded-lg transition-colors"><TrendingUp className="w-3.5 h-3.5" /> Reajustar</button>
 )}
 <button onClick={() => viewDetail(contract)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-muted-foreground hover:text-primary-700 hover:bg-primary-50 rounded-lg transition-colors"><Eye className="w-3.5 h-3.5" /> Ver</button>
 {/* Phase 4.6 — direct link to consolidated RentalDetails page when the
     contract is a locação. Falls back gracefully (RentalDetails shows
     a friendly empty state) for legacy contracts that didn't go
     through the new contract.signed → Rental aggregate path. */}
 {contract.type === 'locacao' && (
   <Link to={`/locacao/${contract.id}`} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-muted-foreground hover:text-primary-700 hover:bg-primary-50 rounded-lg transition-colors" title="Visão consolidada da locação"><ExternalLink className="w-3.5 h-3.5" /> Locação</Link>
 )}
 </div>
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 )}
 </div>
 </div>
 </div>
 </div>
 </>
 )}

 {/* Audit Trail Panel */}
 {auditContractId && (
 <AuditTrailPanel
 entityId={auditContractId}
 entityLabel={auditLabel}
 onClose={() => { setAuditContractId(null); setAuditLabel(''); }}
 />
 )}
 </div>
 );
}
