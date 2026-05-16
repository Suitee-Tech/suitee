import React, { useState, useMemo, useRef, useEffect, useDeferredValue } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { contractService } from "../services/contract.service";
import { transferService } from "../services/transfer.service";
import { contractsKeys } from "../queries/contracts";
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
  useNotifyChargeMutation,
  useAdjustContractMutation,
  useApproveTransferMutation,
  useProcessTransferMutation,
  useTerminateContractMutation,
  useRentalChargeConfigQuery,
  useCreateRentalChargeConfigMutation,
  useUpdateRentalChargeConfigMutation,
  useGenerateRentalChargesMutation,
  useUtilityAccountsQuery,
  useUpdateUtilityAccountMutation,
  useDeleteUtilityAccountMutation,
  useReminderRulesQuery,
  useUpdateReminderRuleMutation,
  useDeleteReminderRuleMutation,
  useRunReminderRulesNowMutation,
} from "../hooks/useContracts";
import { UtilityAccountModal } from "../components/UtilityAccountModal";
import { ReminderRuleModal } from "../components/ReminderRuleModal";
import type { UtilityAccount, UtilityAccountType } from "../services/utilityAccount.service";
import type { ReminderRule } from "../services/reminderRule.service";
import { formatCurrencyBRL, formatISODateBR, parseMoneyBR } from "../utils/format";
import { formatPropertyAddress } from "../data";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";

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
type ModalState = 'none' | 'cobrancas' | 'reajuste' | 'novaCobranca' | 'novoRepasse' | 'vincularConta';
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
 const { leads, properties, transactions, updateTransaction, agents } = useCRM();
 const { focusMode } = useFocusMode();
 const isMobile = useIsMobile();
 const navigate = useNavigate();
 const queryClient = useQueryClient();
 const { can } = usePermissionsContext();

 // Permission gates — derived once per render and consumed by the buttons
 // throughout the page. The backend enforces the same checks (routes.go in
 // toca-financial and contract_handler.go in toca-deal), so hiding here is
 // a UX concern (operators shouldn't see buttons that 403 on click) rather
 // than a security boundary.
 const perms = useMemo(() => ({
   chargesWrite: can('charges:write'),
   chargesRead: can('charges:read'),
   financeRead: can('finance:read'),
   financeWrite: can('finance:write'),
   financeApproveTransfer: can('finance:approve_transfer'),
   contractsWrite: can('contracts:write'),
 }), [can]);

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
 // Cobranças tab — extra slice/sort controls layered on top of the status
 // pills. All client-side so the filter pipeline can respond instantly while
 // the underlying query stays cached.
 const [chargeSearch, setChargeSearch] = useState<string>('');
 const deferredChargeSearch = useDeferredValue(chargeSearch);
 const [chargeSortBy, setChargeSortBy] = useState<'date_desc' | 'date_asc' | 'value_desc' | 'value_asc'>('date_desc');
 const [chargePeriod, setChargePeriod] = useState<'all' | 'this_month' | 'last_3' | 'last_6'>('all');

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

   const apiCharges = realCharges.map((c) => {
     const reminders = c.reminders_sent ?? [];
     const lastReminder = reminders.length > 0 ? reminders[reminders.length - 1] : null;
     return {
       id: c.id,
       description: c.description || `Cobrança ${c.reference_month}`,
       type: c.type || 'Aluguel',
       value: c.total_amount,
       dueDate: c.due_date ? c.due_date.split('T')[0] : '',
       paymentDate: c.paid_at ? c.paid_at.split('T')[0] : null,
       status: mapChargeStatus(c.status),
       method: c.payment_method || null,
       remindersCount: reminders.length,
       lastReminderAt: lastReminder?.sent_at ?? null,
       remindersSent: reminders,
       referenceMonth: c.reference_month,
       paymentUrl: c.payment_url ?? null,
       _source: 'charge' as const,
     };
   });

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
       remindersCount: 0,
       lastReminderAt: null,
       remindersSent: [] as { sent_at: string; channels: string[]; recipient?: string; sent_by?: string; sent_by_label?: string }[],
       referenceMonth: t.month ?? '',
       paymentUrl: null,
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
     approvedAt: t.approved_at ?? null,
     approvedBy: t.approved_by ?? null,
     approvedLabel: t.history?.find((h) => h.action === 'approved')?.actor_label ?? null,
     processedAt: t.processed_at ?? null,
     processedBy: t.processed_by ?? null,
     processedLabel: t.history?.find((h) => h.action === 'processed')?.actor_label ?? null,
     history: t.history ?? [],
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
       approvedAt: null,
       approvedBy: null,
       approvedLabel: null,
       processedAt: t.paymentDate ?? null,
       processedBy: null,
       processedLabel: null,
       history: [] as { at: string; action: string; actor?: string; actor_label?: string; note?: string }[],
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
 const notifyChargeMutation = useNotifyChargeMutation();
 const adjustContractMutation = useAdjustContractMutation();
 const approveTransferMutation = useApproveTransferMutation(selectedContract?.id);
 const processTransferMutation = useProcessTransferMutation(selectedContract?.id);
 const terminateContractMutation = useTerminateContractMutation();

 const { data: utilityAccounts = [] } = useUtilityAccountsQuery(selectedContract?.id);
 const updateUtilityAccountMutation = useUpdateUtilityAccountMutation(selectedContract?.id);
 const deleteUtilityAccountMutation = useDeleteUtilityAccountMutation(selectedContract?.id);
 // Régua de Comunicação — rules are tenant-wide so the query has no
 // dependency on the selected contract.
 const { data: reminderRules = [] } = useReminderRulesQuery();
 const updateReminderRuleMutation = useUpdateReminderRuleMutation();
 const deleteReminderRuleMutation = useDeleteReminderRuleMutation();
 const runRemindersNowMutation = useRunReminderRulesNowMutation();
 const [editingRule, setEditingRule] = useState<ReminderRule | null>(null);
 const [reminderRuleModalOpen, setReminderRuleModalOpen] = useState(false);
 // Charge audit panel — opens when the operator clicks the reminders badge
 // on a charge row. We store the charge id (not the object) so the panel
 // always reflects the latest React Query data after refetches.
 const [auditChargeId, setAuditChargeId] = useState<string | null>(null);
 // Repasse audit panel — same idea but keyed by transfer id. Reads the
 // history[] field that the OwnerTransfer domain already maintains
 // (created → approved → processed).
 const [auditTransferId, setAuditTransferId] = useState<string | null>(null);

 // Index agents by id for O(1) lookups. Brokers/agents are synced from auth
 // members so `Agent.id` is the same value that lands in JWT `account_id`,
 // which is what gets stamped onto audit entries as `user:<id>`.
 const agentsById = useMemo(() => {
   const map = new Map<string, { name: string; role?: string }>();
   for (const a of agents) {
     map.set(a.id, { name: a.name, role: a.role });
   }
   return map;
 }, [agents]);

 // Resolve a sent_by/actor token ("rule:abc-123", "user:account-99",
 // "system", "") to a human-friendly label. Pure derivation off the
 // reminderRules + agents data already loaded — no extra network calls.
 // Unknown formats degrade to the raw token so the operator can copy/paste
 // it into logs.
 const resolveSentByLabel = (sentBy?: string | null): { label: string; sublabel?: string } => {
   if (!sentBy) return { label: 'Manual' };
   if (sentBy === 'system') return { label: 'Sistema' };
   if (sentBy.startsWith('rule:')) {
     const ruleId = sentBy.slice(5);
     const rule = reminderRules.find((r) => r.id === ruleId);
     return {
       label: rule ? `Régua: ${rule.name}` : 'Régua (regra removida)',
       sublabel: rule?.description,
     };
   }
   if (sentBy.startsWith('user:')) {
     const id = sentBy.slice(5);
     const agent = agentsById.get(id);
     if (agent) {
       return { label: agent.name, sublabel: agent.role };
     }
     // Account never matched any broker — show the id as a fallback so it
     // stays traceable instead of silently dropping the attribution.
     return { label: `Operador ${id.slice(0, 8)}…`, sublabel: id };
   }
   return { label: sentBy };
 };

 // Resolve a raw account_id (no "user:" prefix). Used by the inline labels
 // in the repasses table where the backend writes the actor as the bare
 // account id rather than as a typed token.
 const resolveActorName = (rawActor?: string | null): string => {
   if (!rawActor) return '';
   if (rawActor === 'system') return 'Sistema';
   return agentsById.get(rawActor)?.name ?? rawActor;
 };

 const auditCharge = useMemo(
   () => (auditChargeId ? charges.find((c) => c.id === auditChargeId) ?? null : null),
   [auditChargeId, charges]
 );

 const auditTransfer = useMemo(
   () => (auditTransferId ? repasses.find((r) => r.id === auditTransferId) ?? null : null),
   [auditTransferId, repasses]
 );

 // --- Repasses filters (mirrors charges) ---
 const [repasseStatusFilter, setRepasseStatusFilter] = useState<'Todos' | 'Pendente' | 'Processado'>('Todos');
 const [repasseSearch, setRepasseSearch] = useState<string>('');
 const deferredRepasseSearch = useDeferredValue(repasseSearch);
 const [repasseSortBy, setRepasseSortBy] = useState<'month_desc' | 'month_asc' | 'value_desc' | 'value_asc'>('month_desc');
 const [repassePeriod, setRepassePeriod] = useState<'all' | 'last_3' | 'last_6' | 'last_12'>('all');

 const repassePeriodCutoff = useMemo(() => {
   if (repassePeriod === 'all') return null;
   const now = new Date();
   const months = repassePeriod === 'last_3' ? 3 : repassePeriod === 'last_6' ? 6 : 12;
   const d = new Date(now.getFullYear(), now.getMonth() - months, 1);
   // reference_month is "YYYY-MM" in API repasses; legacy ones use "MM/YYYY".
   // Build the cutoff in YYYY-MM for direct localeCompare against API entries
   // and short-circuit the legacy ones by always keeping them.
   return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
 }, [repassePeriod]);

 const filteredRepasses = useMemo(() => {
   const term = deferredRepasseSearch.trim().toLowerCase();
   let out = repasses;
   if (repasseStatusFilter !== 'Todos') {
     out = out.filter((r) => r.status === repasseStatusFilter);
   }
   if (repassePeriodCutoff) {
     out = out.filter((r) => {
       // Only API entries follow the YYYY-MM convention. Keep legacy
       // shape-shifted entries (they don't sort cleanly anyway).
       if (!/^\d{4}-\d{2}$/.test(r.month)) return true;
       return r.month >= repassePeriodCutoff;
     });
   }
   if (term) {
     out = out.filter((r) => {
       const hay = `${r.month ?? ''} ${r.approvedBy ?? ''} ${r.processedBy ?? ''}`.toLowerCase();
       return hay.includes(term);
     });
   }
   const sorted = [...out];
   sorted.sort((a, b) => {
     switch (repasseSortBy) {
       case 'month_asc':
         return (a.month ?? '').localeCompare(b.month ?? '');
       case 'value_desc':
         return (b.netRepasse ?? 0) - (a.netRepasse ?? 0);
       case 'value_asc':
         return (a.netRepasse ?? 0) - (b.netRepasse ?? 0);
       case 'month_desc':
       default:
         return (b.month ?? '').localeCompare(a.month ?? '');
     }
   });
   return sorted;
 }, [repasses, repasseStatusFilter, deferredRepasseSearch, repassePeriodCutoff, repasseSortBy]);

 const hasActiveRepasseFilter =
   repasseStatusFilter !== 'Todos' || repassePeriod !== 'all' || deferredRepasseSearch.trim() !== '';

 const clearRepasseFilters = () => {
   setRepasseStatusFilter('Todos');
   setRepassePeriod('all');
   setRepasseSearch('');
 };

 // --- Repasses bulk selection (mirrors charges flow) ---
 const [selectedTransferIds, setSelectedTransferIds] = useState<Set<string>>(new Set());
 // Selectable = only API-backed repasses currently visible AND in a state
 // where bulk action makes sense (Pendente). Processed entries are terminal;
 // hidden ones can't be acted on without the operator seeing them first.
 const selectableTransferIds = useMemo(
   () => filteredRepasses.filter((r) => r.status === 'Pendente' && realTransfers.some((t) => t.id === r.id)).map((r) => r.id),
   [filteredRepasses, realTransfers]
 );

 // Auto-prune when the visible repasse list changes (filter applied, query
 // refetch, etc.). Selecting a row that the operator can no longer see
 // would be confusing, so we drop those quietly.
 useEffect(() => {
   setSelectedTransferIds((prev) => {
     if (prev.size === 0) return prev;
     const visible = new Set(filteredRepasses.map((r) => r.id));
     const next = new Set<string>();
     prev.forEach((id) => { if (visible.has(id)) next.add(id); });
     return next.size === prev.size ? prev : next;
   });
 }, [filteredRepasses]);

 const allVisibleTransfersSelected =
   selectableTransferIds.length > 0 && selectableTransferIds.every((id) => selectedTransferIds.has(id));

 const toggleTransferSelected = (id: string) => {
   setSelectedTransferIds((prev) => {
     const next = new Set(prev);
     if (next.has(id)) next.delete(id);
     else next.add(id);
     return next;
   });
 };

 const toggleSelectAllTransfers = () => {
   setSelectedTransferIds((prev) => {
     if (allVisibleTransfersSelected) {
       const next = new Set(prev);
       selectableTransferIds.forEach((id) => next.delete(id));
       return next;
     }
     const next = new Set(prev);
     selectableTransferIds.forEach((id) => next.add(id));
     return next;
   });
 };

 const clearTransferSelection = () => setSelectedTransferIds(new Set());

 const handleBulkProcessRepasses = () => {
   const ids = Array.from(selectedTransferIds);
   if (ids.length === 0) return;
   const ok = typeof window !== 'undefined'
     ? window.confirm(`Aprovar + processar ${ids.length} repasse(s)?`)
     : true;
   if (!ok) return;
   ids.forEach((id) => handleProcessRepasse(id));
   clearTransferSelection();
 };
 // Local draft for the "configure payment method" inline editor in the
 // Pagamento Automático tab. Keyed by account id so each card has its own
 // open/closed state without lifting the whole tab into form state.
 const [editingPaymentForAccount, setEditingPaymentForAccount] = useState<string | null>(null);
 const [paymentMethodDraft, setPaymentMethodDraft] = useState("");

 const utilityStats = useMemo(() => {
   const tenantAccounts = utilityAccounts.filter((u) => u.responsible_party === 'TENANT');
   const ownerAccounts = utilityAccounts.filter((u) => u.responsible_party === 'OWNER');
   const inactive = utilityAccounts.filter((u) => u.status === 'INACTIVE');
   return {
     tenantTotalCents: tenantAccounts.reduce((s, u) => s + (u.estimated_amount_cents || 0), 0),
     tenantCount: tenantAccounts.length,
     ownerTotalCents: ownerAccounts.reduce((s, u) => s + (u.estimated_amount_cents || 0), 0),
     ownerCount: ownerAccounts.length,
     inactiveCount: inactive.length,
   };
 }, [utilityAccounts]);

 const utilityTypeLabel = (type: UtilityAccountType): string => ({
   AGUA: 'Água',
   ENERGIA: 'Energia',
   GAS: 'Gás',
   CONDOMINIO: 'Condomínio',
   IPTU: 'IPTU',
   INTERNET: 'Internet',
   SEGURO: 'Seguro',
   OUTROS: 'Outros',
 })[type] ?? type;

 const utilityTypeIcon = (type: UtilityAccountType): React.ReactNode => {
   switch (type) {
     case 'AGUA': return <Droplet className="w-5 h-5" />;
     case 'ENERGIA': return <Zap className="w-5 h-5" />;
     case 'GAS': return <Flame className="w-5 h-5" />;
     case 'CONDOMINIO': return <Building2 className="w-5 h-5" />;
     case 'IPTU': return <Receipt className="w-5 h-5" />;
     case 'SEGURO': return <ShieldCheck className="w-5 h-5" />;
     default: return <FileText className="w-5 h-5" />;
   }
 };

 const handleRemoveUtilityAccount = (account: UtilityAccount) => {
   const ok = typeof window !== 'undefined'
     ? window.confirm(`Remover ${utilityTypeLabel(account.type)} (${account.provider})?`)
     : true;
   if (!ok) return;
   deleteUtilityAccountMutation.mutate(account.id);
 };

 const { data: rentalChargeConfig } = useRentalChargeConfigQuery(selectedContract?.id);
 const createRentalChargeConfigMutation = useCreateRentalChargeConfigMutation();
 const updateRentalChargeConfigMutation = useUpdateRentalChargeConfigMutation(selectedContract?.id);
 const generateRentalChargesMutation = useGenerateRentalChargesMutation(selectedContract?.id);

 // Form for the "Configuração de Cobranças" panel. Hydrated from the existing
 // RentalChargeConfig when the panel opens, otherwise primed with sensible
 // defaults derived from the contract (rent value, due day 10, first charge
 // next month). Financial rates (admin fee, late fee, interest) come from the
 // contract itself since they're persisted on the Contract domain, not the
 // charge config.
 const [chargeConfigForm, setChargeConfigForm] = useState({
   monthlyAmount: "",
   defaultDueDay: "10",
   firstChargeDate: "",
   firstChargeType: "same_month_pro_rata" as "same_month_pro_rata" | "next_month_accumulated",
   adminFeePct: "",
   lateFeePct: "",
   monthlyInterestPct: "",
 });

 useEffect(() => {
   if (activeModal !== 'cobrancas' || !selectedContract) return;
   const adminFee = selectedContract.commission_pct ?? "";
   const lateFee = selectedContract.late_fee_pct ?? "";
   const interest = selectedContract.monthly_interest_pct ?? "";
   if (rentalChargeConfig) {
     setChargeConfigForm({
       monthlyAmount: String(rentalChargeConfig.monthly_amount / 100),
       defaultDueDay: String(rentalChargeConfig.default_due_day),
       firstChargeDate: rentalChargeConfig.first_charge_date?.split('T')[0] ?? "",
       firstChargeType: rentalChargeConfig.first_charge_type ?? "same_month_pro_rata",
       adminFeePct: adminFee === "" ? "" : String(adminFee),
       lateFeePct: lateFee === "" ? "" : String(lateFee),
       monthlyInterestPct: interest === "" ? "" : String(interest),
     });
   } else {
     const today = new Date();
     const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 10);
     setChargeConfigForm({
       monthlyAmount: String(selectedContract.value ?? 0),
       defaultDueDay: "10",
       firstChargeDate: nextMonth.toISOString().split('T')[0],
       firstChargeType: "same_month_pro_rata",
       adminFeePct: adminFee === "" ? "" : String(adminFee),
       lateFeePct: lateFee === "" ? "" : String(lateFee),
       monthlyInterestPct: interest === "" ? "" : String(interest),
     });
   }
 }, [activeModal, selectedContract, rentalChargeConfig]);

 // The financial rates form is independent of the rental charge config — it
 // edits the underlying Contract. We persist via PUT /contracts/:id reusing
 // the existing contract update mutation infrastructure.
 const updateContractRatesMutation = useMutation({
   mutationFn: ({ id, data }: { id: string; data: { commission_pct?: number; late_fee_pct?: number; monthly_interest_pct?: number } }) =>
     contractService.update(id, data as any),
   onSuccess: () => {
     queryClient.invalidateQueries({ queryKey: contractsKeys.list() });
     toast.success("Taxas atualizadas");
   },
   onError: (error: any) => {
     toast.error(error?.response?.data?.message ?? "Não foi possível atualizar as taxas");
   },
 });

 const handleSaveContractRates = () => {
   if (!selectedContract) return;
   const admin = parseMoneyBR(chargeConfigForm.adminFeePct);
   const late = parseMoneyBR(chargeConfigForm.lateFeePct);
   const interest = parseMoneyBR(chargeConfigForm.monthlyInterestPct);
   const payload: { commission_pct?: number; late_fee_pct?: number; monthly_interest_pct?: number } = {};
   if (admin !== null && admin > 0) payload.commission_pct = admin;
   if (late !== null && late > 0) payload.late_fee_pct = late;
   if (interest !== null && interest > 0) payload.monthly_interest_pct = interest;
   if (Object.keys(payload).length === 0) {
     toast.error("Informe ao menos uma taxa válida");
     return;
   }
   updateContractRatesMutation.mutate({ id: selectedContract.id, data: payload });
 };

 const handleSaveChargeConfig = () => {
   if (!selectedContract) return;
   const dueDay = parseInt(chargeConfigForm.defaultDueDay, 10);
   if (!dueDay || dueDay < 1 || dueDay > 31) {
     toast.error("Dia de vencimento inválido (1-31)");
     return;
   }
   if (!chargeConfigForm.firstChargeDate) {
     toast.error("Informe a data da primeira cobrança");
     return;
   }

   if (rentalChargeConfig) {
     updateRentalChargeConfigMutation.mutate({
       id: rentalChargeConfig.id,
       data: {
         first_charge_date: chargeConfigForm.firstChargeDate,
         default_due_day: dueDay,
       },
     });
     return;
   }

   // Create flow: resolve owner_id and tenant_party_id the same way the
   // modals do, so the backend has everything it needs to issue charges.
   const property = selectedContract.property_id
     ? properties.find((p) => p.id === selectedContract.property_id)
     : undefined;
   const ownerId = property?.ownerId ?? property?.owners?.[0]?.id ?? "";
   if (!selectedContract.property_id || !ownerId || !selectedContract.customer_id) {
     toast.error("Contrato incompleto: requer imóvel, proprietário e inquilino.");
     return;
   }

   const monthly = parseMoneyBR(chargeConfigForm.monthlyAmount) ?? 0;
   if (monthly <= 0) {
     toast.error("Valor mensal deve ser maior que zero");
     return;
   }

   const start = selectedContract.start_date?.split('T')[0] ?? new Date().toISOString().split('T')[0];
   const end = selectedContract.end_date?.split('T')[0]
     ?? new Date(new Date(start).getTime() + 30 * 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

   createRentalChargeConfigMutation.mutate({
     contract_id: selectedContract.id,
     tenant_party_id: selectedContract.customer_id,
     owner_id: ownerId,
     property_id: selectedContract.property_id,
     start_date: start,
     end_date: end,
     first_charge_date: chargeConfigForm.firstChargeDate,
     first_charge_type: chargeConfigForm.firstChargeType,
     default_due_day: dueDay,
     monthly_amount: monthly,
   });
 };

 const handleGenerateCharges = () => {
   if (!rentalChargeConfig) {
     toast.error("Salve a configuração antes de gerar cobranças.");
     return;
   }
   generateRentalChargesMutation.mutate(rentalChargeConfig.id);
 };

 const chargeConfigLocked = Boolean(rentalChargeConfig?.first_charge_paid);

 // Resolve full lead/owner objects for the selected contract — used by the
 // Visão Geral tab to render real contact details instead of placeholders.
 const tenantLead = useMemo(() => {
   if (!selectedContract?.customer_id) return undefined;
   return leads.find((l) => l.id === selectedContract.customer_id);
 }, [selectedContract?.customer_id, leads]);

 const propertyForContract = useMemo(() => {
   if (!selectedContract?.property_id) return undefined;
   return properties.find((p) => p.id === selectedContract.property_id);
 }, [selectedContract?.property_id, properties]);

 const ownerLead = useMemo(() => {
   const ownerId = propertyForContract?.ownerId ?? propertyForContract?.owners?.[0]?.id;
   if (!ownerId) return undefined;
   return leads.find((l) => l.id === ownerId);
 }, [propertyForContract, leads]);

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

 // --- Processar Repasse ---
 // Repasses created via /transfers go through two states: PENDING → APPROVED
 // (after manager approval) → PROCESSED (after the bank transfer completes).
 // Both endpoints sit behind finance:approve_transfer. Legacy CRMContext
 // transactions still update via the old path.
 const handleProcessRepasse = (repasseId: string) => {
   const repasse = repasses.find((r) => r.id === repasseId);
   if (!repasse) return;
   const isApiTransfer = realTransfers.some((t) => t.id === repasseId);
   if (isApiTransfer) {
     const transferStatus = realTransfers.find((t) => t.id === repasseId)?.status;
     const upper = (transferStatus ?? "").toUpperCase();
     if (upper === "PENDING" || upper === "") {
       approveTransferMutation.mutate(repasseId, {
         onSuccess: () => {
           processTransferMutation.mutate(repasseId);
         },
       });
     } else {
       processTransferMutation.mutate(repasseId);
     }
   } else {
     updateTransaction(repasseId, {
       status: 'Pago',
       paymentDate: new Date().toISOString().split('T')[0],
     });
     toast.success("Repasse marcado como processado");
   }
 };

 // --- Encerrar contrato ---
 const handleTerminateContract = () => {
   if (!selectedContract) return;
   const ok = typeof window !== 'undefined'
     ? window.confirm(`Encerrar o contrato ${selectedContract.display_id ?? selectedContract.id}? Esta ação não pode ser desfeita.`)
     : true;
   if (!ok) return;
   terminateContractMutation.mutate(
     { id: selectedContract.id },
     {
       onSuccess: () => {
         setView('list');
         setSelectedContract(null);
       },
     }
   );
 };

 // --- Download repasse receipt PDF ---
 // Pulls the PDF as a Blob (so auth headers attach via axios) and triggers a
 // browser-side download. Skips API-less legacy CRMContext entries since the
 // receipt endpoint only knows about real /transfers records.
 const handleDownloadRepasseReceipt = async (repasseId: string) => {
   const isApiTransfer = realTransfers.some((t) => t.id === repasseId);
   if (!isApiTransfer) {
     toast.error("Comprovante disponível apenas para repasses registrados no novo motor financeiro.");
     return;
   }
   try {
     const blob = await transferService.downloadReceipt(repasseId);
     const url = URL.createObjectURL(blob);
     const link = document.createElement('a');
     link.href = url;
     link.download = `repasse-${repasseId.slice(0, 8)}.pdf`;
     document.body.appendChild(link);
     link.click();
     link.remove();
     setTimeout(() => URL.revokeObjectURL(url), 1000);
   } catch (error: any) {
     toast.error(error?.response?.data?.message ?? "Falha ao baixar o comprovante");
   }
 };

 // --- Send reminder ---
 // Real API call: POST /charges/:id/notify resolves the payer via CRM and
 // dispatches email + in-app via the comm service. Legacy CRMContext-only
 // charges are skipped with a clear error so the operator knows why.
 const REMINDER_DEBOUNCE_HOURS = 24;
 const handleSendChargeReminder = (chargeId: string, options: { skipConfirm?: boolean } = {}) => {
   const charge = charges.find((c) => c.id === chargeId);
   if (!charge) return;
   if (charge._source !== 'charge') {
     toast.error("Lembrete disponível apenas para cobranças registradas no motor financeiro.");
     return;
   }
   // Soft idempotency: warn the operator before re-sending within 24h of
   // the last reminder. Auto-régua flows (future) will skip this check by
   // passing skipConfirm.
   if (!options.skipConfirm && charge.lastReminderAt) {
     const lastTs = new Date(charge.lastReminderAt).getTime();
     const hoursSince = (Date.now() - lastTs) / (1000 * 60 * 60);
     if (hoursSince < REMINDER_DEBOUNCE_HOURS) {
       const ok = typeof window !== 'undefined'
         ? window.confirm(
             `Último lembrete enviado há ${Math.floor(hoursSince)}h. Reenviar agora?`,
           )
         : true;
       if (!ok) return;
     }
   }
   notifyChargeMutation.mutate(chargeId);
 };

 // --- Cobranças filter pipeline: status → period → search → sort ---
 // Keeping each transform explicit (rather than chaining .filter().sort())
 // so the active criteria are easy to reason about + debug. We also build a
 // helper to know when any non-default filter is engaged, to drive the
 // "limpar filtros" affordance in the empty state.
 const periodCutoffISO = useMemo(() => {
   if (chargePeriod === 'all') return null;
   const now = new Date();
   if (chargePeriod === 'this_month') {
     return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
   }
   const monthsBack = chargePeriod === 'last_3' ? 3 : 6;
   return new Date(now.getFullYear(), now.getMonth() - monthsBack, 1).toISOString().split('T')[0];
 }, [chargePeriod]);

 const filteredCharges = useMemo(() => {
   const term = deferredChargeSearch.trim().toLowerCase();
   let out = charges;
   if (chargeFilter !== 'Todos') {
     out = out.filter((c) => c.status === chargeFilter);
   }
   if (periodCutoffISO) {
     out = out.filter((c) => !c.dueDate || c.dueDate >= periodCutoffISO);
   }
   if (term) {
     out = out.filter((c) => {
       const hay = `${c.description ?? ''} ${c.type ?? ''} ${c.id ?? ''}`.toLowerCase();
       return hay.includes(term);
     });
   }
   const sorted = [...out];
   sorted.sort((a, b) => {
     switch (chargeSortBy) {
       case 'date_asc':
         return (a.dueDate ?? '').localeCompare(b.dueDate ?? '');
       case 'value_desc':
         return (b.value ?? 0) - (a.value ?? 0);
       case 'value_asc':
         return (a.value ?? 0) - (b.value ?? 0);
       case 'date_desc':
       default:
         return (b.dueDate ?? '').localeCompare(a.dueDate ?? '');
     }
   });
   return sorted;
 }, [charges, chargeFilter, deferredChargeSearch, periodCutoffISO, chargeSortBy]);

 const hasActiveChargeFilter =
   chargeFilter !== 'Todos' || chargePeriod !== 'all' || deferredChargeSearch.trim() !== '';

 const clearChargeFilters = () => {
   setChargeFilter('Todos');
   setChargePeriod('all');
   setChargeSearch('');
 };

 // --- Cobranças bulk selection ---
 // We keep selection scoped to the currently filtered set: when the user
 // changes filters, anything no longer visible is dropped from the
 // selection automatically so they can't "accidentally" act on rows they
 // can't see. The chargeFilter/period/search dependencies in the effect
 // below do the prune.
 const [selectedChargeIds, setSelectedChargeIds] = useState<Set<string>>(new Set());

 useEffect(() => {
   setSelectedChargeIds((prev) => {
     if (prev.size === 0) return prev;
     const visible = new Set(filteredCharges.map((c) => c.id));
     const next = new Set<string>();
     prev.forEach((id) => { if (visible.has(id)) next.add(id); });
     return next.size === prev.size ? prev : next;
   });
 }, [filteredCharges]);

 const visibleSelectableIds = useMemo(
   () => filteredCharges.filter((c) => c._source === 'charge').map((c) => c.id),
   [filteredCharges]
 );

 const allVisibleSelected =
   visibleSelectableIds.length > 0 && visibleSelectableIds.every((id) => selectedChargeIds.has(id));

 const toggleChargeSelected = (id: string) => {
   setSelectedChargeIds((prev) => {
     const next = new Set(prev);
     if (next.has(id)) next.delete(id);
     else next.add(id);
     return next;
   });
 };

 const toggleSelectAllVisible = () => {
   setSelectedChargeIds((prev) => {
     if (allVisibleSelected) {
       const next = new Set(prev);
       visibleSelectableIds.forEach((id) => next.delete(id));
       return next;
     }
     const next = new Set(prev);
     visibleSelectableIds.forEach((id) => next.add(id));
     return next;
   });
 };

 const clearChargeSelection = () => setSelectedChargeIds(new Set());

 // Bulk handlers: fire-and-forget sequential dispatch so the operator sees
 // each request hit the API and the toast feedback piles up naturally. For
 // very large batches a Promise.all would be faster, but sequential keeps
 // the UI calmer and avoids hammering the comm service.
 const handleBulkMarkPaid = async () => {
   const ids = Array.from(selectedChargeIds);
   if (ids.length === 0) return;
   const ok = typeof window !== 'undefined'
     ? window.confirm(`Marcar ${ids.length} cobrança(s) como paga(s)?`)
     : true;
   if (!ok) return;
   for (const id of ids) {
     await handleMarkAsPaid(id);
   }
   clearChargeSelection();
 };

 const handleBulkNotify = async () => {
   const ids = Array.from(selectedChargeIds).filter((id) => {
     const c = charges.find((c) => c.id === id);
     return c && c._source === 'charge' && c.status !== 'Pago';
   });
   if (ids.length === 0) {
     toast.error("Nenhuma cobrança elegível selecionada.");
     return;
   }
   const ok = typeof window !== 'undefined'
     ? window.confirm(`Enviar lembrete para ${ids.length} cobrança(s)?`)
     : true;
   if (!ok) return;
   // skipConfirm=true to avoid one 24h prompt per item — operator already
   // confirmed the batch.
   ids.forEach((id) => handleSendChargeReminder(id, { skipConfirm: true }));
   clearChargeSelection();
 };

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
 {chargeConfigLocked && (
 <div className="bg-status-warning-soft border border-status-warning/30 text-status-warning text-xs font-medium px-4 py-3 rounded-lg flex items-start gap-2">
 <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
 <span>A primeira cobrança deste contrato já foi paga. Valores e datas estão travados — apenas operações específicas (gerar próximas, ajustar) seguem disponíveis.</span>
 </div>
 )}
 <section>
 <h3 className="text-sm font-bold text-foreground mb-4">Valores e Vencimento</h3>
 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Valor do Aluguel (R$)</label>
 <input
 type="text"
 value={chargeConfigForm.monthlyAmount}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, monthlyAmount: e.target.value }))}
 disabled={Boolean(rentalChargeConfig) || chargeConfigLocked}
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
 />
 <p className="text-[10px] text-muted-foreground mt-1">{rentalChargeConfig ? 'Para alterar o valor, aplique um Reajuste.' : 'Definido na criação da configuração.'}</p>
 </div>
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Dia de Vencimento</label>
 <input
 type="number"
 min={1}
 max={31}
 value={chargeConfigForm.defaultDueDay}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, defaultDueDay: e.target.value }))}
 disabled={chargeConfigLocked}
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
 />
 </div>
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Primeira Cobrança - Data</label>
 <input
 type="date"
 value={chargeConfigForm.firstChargeDate}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, firstChargeDate: e.target.value }))}
 disabled={chargeConfigLocked}
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
 />
 </div>
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Primeira Cobrança - Modo</label>
 <select
 value={chargeConfigForm.firstChargeType}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, firstChargeType: e.target.value as any }))}
 disabled={Boolean(rentalChargeConfig) || chargeConfigLocked}
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
 >
 <option value="same_month_pro_rata">Pro-rata no mês de início</option>
 <option value="next_month_accumulated">Acumulada no próximo mês</option>
 </select>
 </div>
 </div>
 </section>
 <section>
 <h3 className="text-sm font-bold text-foreground mb-4">Taxas e Encargos</h3>
 <p className="text-xs text-muted-foreground mb-3">Valores persistidos no contrato. Vazio = usa o padrão global (8% admin / 2% multa / 1% juros).</p>
 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Taxa de Administração (%)</label>
 <input
 type="text"
 inputMode="decimal"
 value={chargeConfigForm.adminFeePct}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, adminFeePct: e.target.value }))}
 placeholder="8"
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <p className="text-[10px] text-muted-foreground mt-1">Aplicada na hora de gerar repasses</p>
 </div>
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Multa por Atraso (%)</label>
 <input
 type="text"
 inputMode="decimal"
 value={chargeConfigForm.lateFeePct}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, lateFeePct: e.target.value }))}
 placeholder="2"
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <p className="text-[10px] text-muted-foreground mt-1">Percentual flat aplicado quando a cobrança vence</p>
 </div>
 <div className="col-span-2">
 <label className="block text-xs font-medium text-foreground mb-1">Juros por Atraso (% ao mês)</label>
 <input
 type="text"
 inputMode="decimal"
 value={chargeConfigForm.monthlyInterestPct}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, monthlyInterestPct: e.target.value }))}
 placeholder="1"
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <p className="text-[10px] text-muted-foreground mt-1">Convertido em juros pro-rata diários sobre o valor em aberto</p>
 </div>
 </div>
 <div className="flex justify-end pt-3">
 <button
 onClick={handleSaveContractRates}
 disabled={updateContractRatesMutation.isPending}
 className="px-4 py-2 bg-card border border-border text-foreground text-sm font-medium rounded-lg hover:bg-muted transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-2"
 >
 <Percent className="w-4 h-4" /> {updateContractRatesMutation.isPending ? 'Salvando taxas…' : 'Salvar Taxas no Contrato'}
 </button>
 </div>
 </section>
 <div className="flex justify-between items-center pt-4 gap-3">
 <button
 onClick={handleGenerateCharges}
 disabled={!rentalChargeConfig || generateRentalChargesMutation.isPending}
 className="px-4 py-2 bg-card border border-border text-foreground text-sm font-medium rounded-lg hover:bg-muted transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-2"
 >
 <Receipt className="w-4 h-4" /> {generateRentalChargesMutation.isPending ? 'Gerando…' : 'Gerar Cobranças'}
 </button>
 <button
 onClick={handleSaveChargeConfig}
 disabled={chargeConfigLocked || createRentalChargeConfigMutation.isPending || updateRentalChargeConfigMutation.isPending}
 className="px-6 py-2 bg-primary-600 text-white text-sm font-medium rounded-lg hover:bg-primary-700 transition-colors shadow-sm disabled:opacity-60 disabled:cursor-not-allowed"
 >
 {createRentalChargeConfigMutation.isPending || updateRentalChargeConfigMutation.isPending
 ? 'Salvando…'
 : rentalChargeConfig ? 'Atualizar Configuração' : 'Criar Configuração'}
 </button>
 </div>
 </div>
 )}
 {settingsTab === 'pagamento' && (
 <div className="space-y-4">
 <div className="flex items-start justify-between mb-2 gap-3">
 <div>
 <h3 className="text-base font-bold text-foreground">Pagamento Automático</h3>
 <p className="text-sm text-muted-foreground">Ative o débito automático para cada conta vinculada e registre a forma de pagamento (débito em conta, cartão recorrente, etc.).</p>
 </div>
 <button
 onClick={() => setActiveModal('vincularConta')}
 className="px-3 py-2 bg-card border border-border text-foreground text-sm font-medium rounded-lg hover:bg-muted transition-colors flex items-center gap-2 shrink-0"
 ><Plus className="w-4 h-4" /> Nova Conta</button>
 </div>

 {utilityAccounts.length === 0 ? (
 <EmptyState
 icon={Zap}
 title="Nenhuma conta vinculada ainda"
 message="Vincule uma conta de consumo (na aba Contas) para então configurar o pagamento automático."
 />
 ) : (
 <>
 {utilityAccounts.map((account) => {
 const isEditing = editingPaymentForAccount === account.id;
 return (
 <div key={account.id} className="bg-card border border-border p-4 rounded-xl shadow-sm">
 <div className="flex items-center justify-between gap-4">
 <div className="flex items-center gap-4 min-w-0">
 <div className={clsx(
 "w-10 h-10 rounded-full flex items-center justify-center shrink-0",
 account.auto_pay_enabled ? "bg-status-ok-soft text-status-ok" : "bg-muted text-muted-foreground"
 )}>
 {utilityTypeIcon(account.type)}
 </div>
 <div className="min-w-0">
 <div className="flex items-center gap-2">
 <h4 className="text-sm font-bold text-foreground">{utilityTypeLabel(account.type)}</h4>
 <span className={clsx(
 "text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border",
 account.auto_pay_enabled
 ? "bg-status-ok-soft text-status-ok border-status-ok/20"
 : "bg-muted text-muted-foreground border-border"
 )}>{account.auto_pay_enabled ? 'Auto ativado' : 'Manual'}</span>
 </div>
 <p className="text-xs text-muted-foreground mt-0.5">
 {account.provider} — {formatCurrency((account.estimated_amount_cents || 0) / 100)} · Pago por: {account.responsible_party === 'TENANT' ? 'Inquilino' : 'Proprietário'}
 </p>
 {account.payment_method && !isEditing && (
 <p className="text-[11px] text-muted-foreground mt-1">Forma de pagamento: <span className="font-medium text-foreground">{account.payment_method}</span></p>
 )}
 </div>
 </div>

 <div className="flex items-center gap-2 shrink-0">
 <button
 onClick={() => {
 updateUtilityAccountMutation.mutate({
 id: account.id,
 data: { auto_pay_enabled: !account.auto_pay_enabled },
 });
 }}
 disabled={updateUtilityAccountMutation.isPending}
 className={clsx(
 "relative inline-flex h-6 w-11 items-center rounded-full transition-colors shadow-inner shrink-0",
 account.auto_pay_enabled ? "bg-primary-600" : "bg-muted",
 updateUtilityAccountMutation.isPending && "opacity-60 cursor-not-allowed"
 )}
 aria-pressed={account.auto_pay_enabled}
 aria-label="Alternar pagamento automático"
 >
 <span className={clsx(
 "inline-block h-4 w-4 transform rounded-full bg-card shadow transition-transform",
 account.auto_pay_enabled ? "translate-x-6" : "translate-x-1"
 )} />
 </button>
 <button
 onClick={() => {
 setEditingPaymentForAccount(account.id);
 setPaymentMethodDraft(account.payment_method ?? "");
 }}
 className="px-3 py-2 border border-border text-foreground text-xs font-medium rounded-lg hover:bg-muted flex items-center gap-2 transition-colors"
 ><Settings className="w-3.5 h-3.5" /> Configurar</button>
 </div>
 </div>

 {isEditing && (
 <div className="mt-4 pt-4 border-t border-border space-y-3">
 <label className="block text-xs font-medium text-foreground">Forma de Pagamento</label>
 <input
 type="text"
 value={paymentMethodDraft}
 onChange={(e) => setPaymentMethodDraft(e.target.value)}
 placeholder="Débito automático, cartão recorrente, boleto..."
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <div className="flex justify-end gap-2">
 <button
 onClick={() => {
 setEditingPaymentForAccount(null);
 setPaymentMethodDraft("");
 }}
 className="px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition-colors"
 >Cancelar</button>
 <button
 onClick={() => {
 updateUtilityAccountMutation.mutate(
 {
 id: account.id,
 data: { payment_method: paymentMethodDraft.trim() },
 },
 {
 onSuccess: () => {
 setEditingPaymentForAccount(null);
 setPaymentMethodDraft("");
 },
 }
 );
 }}
 disabled={updateUtilityAccountMutation.isPending}
 className="px-3 py-1.5 bg-primary-600 text-white text-xs font-medium rounded-lg hover:bg-primary-700 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
 >{updateUtilityAccountMutation.isPending ? 'Salvando…' : 'Salvar'}</button>
 </div>
 </div>
 )}
 </div>
 );
 })}
 </>
 )}

 <div className="bg-primary-50 border border-primary-100 p-4 rounded-xl mt-6">
 <h4 className="text-sm font-bold text-primary-600 flex items-center gap-2 mb-1"><Zap className="w-4 h-4" /> Como funciona o pagamento automático?</h4>
 <p className="text-xs text-primary-700 leading-relaxed">
 Contas com a flag ativada são marcadas como pagas automaticamente quando a respectiva cobrança é processada. A forma de pagamento aqui registrada é informativa: a execução real depende da integração da concessionária ou do meio de pagamento (débito em conta, cartão recorrente).
 </p>
 </div>
 </div>
 )}
 {settingsTab === 'regua' && (
 <div className="space-y-4">
 <div className="flex items-start justify-between gap-3 mb-2">
 <div>
 <h3 className="text-base font-bold text-foreground">Régua de Comunicação</h3>
 <p className="text-sm text-muted-foreground">Regras que disparam lembretes automaticamente todo dia conforme o vencimento das cobranças. Compartilhadas entre todos os contratos da organização.</p>
 </div>
 <div className="flex items-center gap-2 shrink-0">
 <button
 onClick={() => {
   const ok = typeof window !== 'undefined'
     ? window.confirm("Executar a régua agora? Vai avaliar todas as regras ativas e disparar lembretes para as cobranças que dão match hoje.")
     : true;
   if (ok) runRemindersNowMutation.mutate();
 }}
 disabled={runRemindersNowMutation.isPending}
 className="px-3 py-2 bg-card border border-border text-foreground text-sm font-medium rounded-lg hover:bg-muted transition-colors flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
 ><TrendingUp className="w-4 h-4" /> {runRemindersNowMutation.isPending ? 'Executando…' : 'Rodar Agora'}</button>
 <button
 onClick={() => {
   setEditingRule(null);
   setReminderRuleModalOpen(true);
 }}
 className="px-4 py-2 bg-primary-600 text-white text-sm font-medium rounded-lg hover:bg-primary-700 transition-colors flex items-center gap-2"
 ><Plus className="w-4 h-4" /> Nova Regra</button>
 </div>
 </div>

 {reminderRules.length === 0 ? (
 <EmptyState
 icon={Bell}
 title="Nenhuma regra configurada"
 message="Crie regras para lembrar inquilinos antes, no dia ou depois do vencimento. As regras rodam diariamente em todos os contratos ativos."
 />
 ) : (
 reminderRules.map((rule) => {
 const triggerLabel =
   rule.trigger_type === 'BEFORE_DUE' ? 'Antes do vencimento'
   : rule.trigger_type === 'ON_DUE' ? 'No dia do vencimento'
   : 'Após o vencimento';
 const offsetLabel =
   rule.trigger_type === 'ON_DUE'
     ? ''
     : `${rule.offset_days} ${rule.offset_days === 1 ? 'dia' : 'dias'}`;
 return (
 <div key={rule.id} className="bg-card border border-border p-5 rounded-xl shadow-sm flex gap-4">
 <div className={clsx("mt-1", rule.enabled ? "text-primary-600" : "text-muted-foreground")}>
 <Mail className="w-5 h-5" />
 </div>
 <div className="flex-1 min-w-0">
 <div className="flex items-center gap-3 mb-2 flex-wrap">
 <h4 className="text-sm font-bold text-foreground">{rule.name}</h4>
 <span className="text-[10px] font-semibold text-muted-foreground bg-muted px-2 py-0.5 rounded-full border border-border">{triggerLabel}</span>
 {offsetLabel && <span className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1"><Clock className="w-3 h-3" /> {offsetLabel}</span>}
 {rule.channels.map((c) => (
 <span key={c} className="text-[10px] font-semibold text-primary-700 bg-primary-50 px-2 py-0.5 rounded-full border border-primary-200">{c}</span>
 ))}
 {!rule.enabled && <span className="text-[10px] font-semibold text-status-critical bg-status-critical-soft px-2 py-0.5 rounded-full border border-status-critical/20">Pausada</span>}
 </div>
 {rule.description && (
 <p className="text-[11px] text-muted-foreground italic mb-1">{rule.description}</p>
 )}
 <p className="text-xs text-muted-foreground leading-relaxed pr-4 whitespace-pre-wrap">{rule.template}</p>
 </div>
 <div className="flex flex-col items-end justify-between border-l border-border pl-4 shrink-0">
 <button
 onClick={() => updateReminderRuleMutation.mutate({ id: rule.id, data: { enabled: !rule.enabled } })}
 disabled={updateReminderRuleMutation.isPending}
 aria-pressed={rule.enabled}
 className={clsx(
 "relative inline-flex h-6 w-11 items-center rounded-full transition-colors shadow-inner",
 rule.enabled ? "bg-primary-600" : "bg-muted",
 updateReminderRuleMutation.isPending && "opacity-60 cursor-not-allowed"
 )}
 >
 <span className={clsx(
 "inline-block h-4 w-4 transform rounded-full bg-card shadow transition-transform",
 rule.enabled ? "translate-x-6" : "translate-x-1"
 )} />
 </button>
 <div className="flex items-center gap-2 mt-4">
 <button
 onClick={() => {
   setEditingRule(rule);
   setReminderRuleModalOpen(true);
 }}
 className="p-1.5 text-muted-foreground hover:text-primary-700"
 title="Editar"
 ><Settings className="w-4 h-4" /></button>
 <button
 onClick={() => {
   const ok = typeof window !== 'undefined'
     ? window.confirm(`Remover a regra "${rule.name}"?`)
     : true;
   if (ok) deleteReminderRuleMutation.mutate(rule.id);
 }}
 disabled={deleteReminderRuleMutation.isPending}
 className="p-1.5 text-status-critical hover:text-status-critical disabled:opacity-60"
 title="Remover"
 ><Trash2 className="w-4 h-4" /></button>
 </div>
 </div>
 </div>
 );
 })
 )}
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
 <div className="flex items-start gap-3">
   <MapPin className="w-4 h-4 text-muted-foreground mt-0.5" />
   <div>
     <p className="text-xs text-muted-foreground mb-1">Endereco</p>
     <p className="text-sm font-bold text-foreground">
       {propertyForContract
         ? (propertyForContract.title || formatPropertyAddress(propertyForContract.address))
         : (selectedContract.property_title || 'Não informado')}
     </p>
     {propertyForContract?.id && (
       <Link to={`/imoveis/${propertyForContract.id}`} className="text-xs text-primary-700 hover:underline mt-1 inline-block">Ver imóvel</Link>
     )}
   </div>
 </div>
 <div className="flex items-start gap-3"><DollarSign className="w-4 h-4 text-muted-foreground mt-0.5" /><div><p className="text-xs text-muted-foreground mb-1">Valor Mensal</p><p className="text-sm font-bold text-foreground">{formatCurrency(selectedContract.value || 0)}</p></div></div>
 </div>
 </div>
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
 <h3 className="text-base font-bold text-foreground mb-6 flex items-center gap-2 pb-4 border-b border-border"><Calendar className="w-5 h-5 text-primary-600" /> Periodo do Contrato</h3>
 <div className="grid grid-cols-2 gap-6 mb-6">
 <div><p className="text-xs text-muted-foreground mb-1">Inicio</p><p className="text-sm font-bold text-foreground">{formatISODateBR(selectedContract.start_date) || 'N/A'}</p></div>
 <div><p className="text-xs text-muted-foreground mb-1">Termino</p><p className="text-sm font-bold text-foreground">{formatISODateBR(selectedContract.end_date) || 'N/A'}</p></div>
 </div>
 <div className="grid grid-cols-2 gap-6">
 <div><p className="text-xs text-muted-foreground mb-1">Próximo Reajuste</p><p className="text-sm font-bold text-foreground">{formatISODateBR(selectedContract.next_adjustment ?? selectedContract.nextAdjustment) || 'N/A'}</p></div>
 <div><p className="text-xs text-muted-foreground mb-1">Indice de Reajuste</p><p className="text-sm font-bold text-foreground">{selectedContract.adjust_index || selectedContract.index || 'IGPM'}</p></div>
 </div>
 </div>
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
 <h3 className="text-base font-bold text-foreground mb-6 flex items-center gap-2 pb-4 border-b border-border"><User className="w-5 h-5 text-primary-600" /> Inquilino</h3>
 <div className="space-y-4">
 <div><p className="text-xs text-muted-foreground mb-1">Nome</p><p className="text-sm font-bold text-foreground">{tenantLead?.name || selectedContract.client || 'Não informado'}</p></div>
 <div className="flex items-center gap-2 text-sm text-muted-foreground"><Mail className="w-4 h-4 text-muted-foreground" /> {tenantLead?.email || 'Não informado'}</div>
 <div className="flex items-center gap-2 text-sm text-muted-foreground"><Phone className="w-4 h-4 text-muted-foreground" /> {tenantLead?.phone || 'Não informado'}</div>
 <div className="flex items-center gap-2 text-sm text-muted-foreground">
   <FileText className="w-4 h-4 text-muted-foreground" />
   {tenantLead ? (
     <Link to={`/leads/${tenantLead.id}`} className="hover:text-primary-700 hover:underline">Ver lead do inquilino</Link>
   ) : (
     <span>Lead não vinculado</span>
   )}
 </div>
 </div>
 </div>
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm">
 <h3 className="text-base font-bold text-foreground mb-6 flex items-center gap-2 pb-4 border-b border-border"><Crown className="w-5 h-5 text-primary-600" /> Proprietario</h3>
 <div className="space-y-4">
 <div><p className="text-xs text-muted-foreground mb-1">Nome</p><p className="text-sm font-bold text-foreground">{ownerLead?.name || 'Não informado'}</p></div>
 <div className="flex items-center gap-2 text-sm text-muted-foreground"><Mail className="w-4 h-4 text-muted-foreground" /> {ownerLead?.email || 'Não informado'}</div>
 <div className="flex items-center gap-2 text-sm text-muted-foreground"><Phone className="w-4 h-4 text-muted-foreground" /> {ownerLead?.phone || 'Não informado'}</div>
 <div className="flex items-center gap-2 text-sm text-muted-foreground">
   <CreditCard className="w-4 h-4 text-muted-foreground" />
   {ownerLead ? (
     <Link to={`/leads/${ownerLead.id}`} className="hover:text-primary-700 hover:underline">Ver lead do proprietário</Link>
   ) : (
     <span>Lead não vinculado</span>
   )}
 </div>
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
 <h3 className="text-sm font-medium text-muted-foreground">Taxa Admin. ({(selectedContract.commission_pct ?? 8).toFixed(0)}%)</h3>
 </div>
 <p className="text-2xl font-bold text-foreground">{formatCurrency((selectedContract.value || 0) * ((selectedContract.commission_pct ?? 8) / 100))}</p>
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
 <button
   onClick={() => setActiveModal('vincularConta')}
   className="px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-lg hover:bg-primary-700 transition-colors shadow-sm flex items-center gap-2"
 ><Plus className="w-4 h-4" /> Vincular Conta</button>
 </div>

 {/* Summary Cards */}
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
 <div className="bg-card rounded-xl border border-border p-4 shadow-sm">
 <p className="text-xs text-muted-foreground mb-1">Total Contas Inquilino</p>
 <p className="text-xl font-bold text-foreground">{formatCurrency(utilityStats.tenantTotalCents / 100)}</p>
 <p className="text-[10px] text-muted-foreground mt-1">{utilityStats.tenantCount} contas vinculadas</p>
 </div>
 <div className="bg-card rounded-xl border border-border p-4 shadow-sm">
 <p className="text-xs text-muted-foreground mb-1">Total Contas Proprietário</p>
 <p className="text-xl font-bold text-foreground">{formatCurrency(utilityStats.ownerTotalCents / 100)}</p>
 <p className="text-[10px] text-muted-foreground mt-1">{utilityStats.ownerCount} contas vinculadas</p>
 </div>
 <div className="bg-card rounded-xl border border-border p-4 shadow-sm">
 <p className="text-xs text-muted-foreground mb-1">Inativas</p>
 <p className="text-xl font-bold text-status-critical">{utilityStats.inactiveCount}</p>
 <p className="text-[10px] text-muted-foreground mt-1">contas marcadas como inativas</p>
 </div>
 </div>

 {/* Account Cards */}
 {utilityAccounts.length === 0 ? (
 <EmptyState
 icon={Droplet}
 title="Nenhuma conta vinculada"
 message="Vincule contas de água, energia, gás, condomínio, IPTU ou outras para acompanhar consumo e responsabilidade de pagamento."
 />
 ) : (
 <div className="space-y-3">
 {utilityAccounts.map((account) => (
 <div key={account.id} className="bg-card rounded-xl border border-border p-5 shadow-sm hover:border-primary-200 transition-colors">
 <div className="flex items-start justify-between gap-4">
 <div className="flex items-start gap-4">
 <div className={clsx(
 "w-11 h-11 rounded-xl flex items-center justify-center shrink-0",
 account.status === 'INACTIVE' ? "bg-muted text-muted-foreground" : "bg-primary-50 text-primary-600"
 )}>
 {utilityTypeIcon(account.type)}
 </div>
 <div>
 <div className="flex items-center gap-2 mb-1">
 <h4 className="text-sm font-bold text-foreground">{utilityTypeLabel(account.type)}</h4>
 <span className={clsx(
 "text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border",
 account.status === 'ACTIVE' ? "bg-status-ok-soft text-status-ok border-status-ok/20" : "bg-muted text-muted-foreground border-border"
 )}>{account.status === 'ACTIVE' ? 'Ativa' : 'Inativa'}</span>
 {account.auto_pay_enabled && (
 <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-status-info-soft text-status-info border-status-info/20">Auto</span>
 )}
 </div>
 <p className="text-xs text-muted-foreground">{account.provider}{account.account_number ? ` — Conta: ${account.account_number}` : ''}</p>
 <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-muted-foreground">
 <span>Responsável: <span className="font-medium text-foreground">{account.responsible_party === 'TENANT' ? 'Inquilino' : 'Proprietário'}</span></span>
 {account.payment_method && (
 <span>Pagamento: <span className="font-medium text-foreground">{account.payment_method}</span></span>
 )}
 {account.last_payment_date && (
 <span>Último Pgto: <span className="font-medium text-foreground">{formatISODateBR(account.last_payment_date)}</span></span>
 )}
 </div>
 </div>
 </div>
 <div className="text-right shrink-0">
 <p className="text-lg font-bold text-foreground">{formatCurrency((account.estimated_amount_cents || 0) / 100)}</p>
 {account.next_due_date && (
 <p className="text-[10px] text-muted-foreground mt-1">Próx. Venc: {formatISODateBR(account.next_due_date)}</p>
 )}
 {account.due_day ? (
 <p className="text-[10px] text-muted-foreground mt-1">Dia {account.due_day} de cada mês</p>
 ) : null}
 <div className="flex items-center gap-1.5 mt-2 justify-end">
 <button
 onClick={() => handleRemoveUtilityAccount(account)}
 disabled={deleteUtilityAccountMutation.isPending}
 className="p-1.5 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft rounded-md transition-colors disabled:opacity-60"
 title="Remover conta"
 ><Trash2 className="w-3.5 h-3.5" /></button>
 </div>
 </div>
 </div>
 </div>
 ))}
 </div>
 )}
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
 {perms.chargesWrite && (
 <>
 <button
 onClick={() => {
   const overdue = charges.filter((c) => c.status === 'Em Atraso' && c._source === 'charge');
   if (overdue.length === 0) {
     toast.message("Nenhuma cobrança em atraso elegível para lembrete.");
     return;
   }
   const ok = typeof window !== 'undefined'
     ? window.confirm(`Disparar lembrete para ${overdue.length} cobrança(s) em atraso?`)
     : true;
   if (!ok) return;
   // Bulk dispatch: pass skipConfirm so we don't show the 24h prompt for
   // each one. Operators expect a single confirm before the batch starts.
   overdue.forEach((c) => handleSendChargeReminder(c.id, { skipConfirm: true }));
 }}
 className="px-4 py-2 bg-card border border-border text-foreground text-sm font-bold rounded-lg hover:bg-muted transition-colors flex items-center gap-2"
 ><Send className="w-4 h-4" /> Enviar Lembrete</button>
 <button onClick={() => setActiveModal('novaCobranca')} className="px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-lg hover:bg-primary-700 transition-colors shadow-sm flex items-center gap-2"><Plus className="w-4 h-4" /> Nova Cobranca</button>
 </>
 )}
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

 {/* Filter Pills + Search + Period + Sort */}
 <div className="flex flex-wrap items-center gap-2">
 {['Todos', 'Pago', 'A Vencer', 'Em Atraso'].map(filter => (
 <button key={filter} onClick={() => setChargeFilter(filter)} className={clsx(
 "px-3 py-1.5 text-xs font-bold rounded-lg transition-all border",
 chargeFilter === filter ? "bg-primary-600 text-white border-primary-600" : "bg-card text-muted-foreground border-border hover:bg-muted"
 )}>
 {filter} {filter !== 'Todos' && `(${charges.filter(c => c.status === filter).length})`}
 </button>
 ))}
 <div className="flex-1" />
 <div className="relative">
 <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
 <input
 type="text"
 value={chargeSearch}
 onChange={(e) => setChargeSearch(e.target.value)}
 placeholder="Buscar descrição..."
 className="w-48 pl-8 pr-3 py-1.5 bg-card border border-border rounded-lg text-xs focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 </div>
 <select
 value={chargePeriod}
 onChange={(e) => setChargePeriod(e.target.value as any)}
 className="bg-card border border-border text-foreground text-xs font-medium rounded-lg px-2.5 py-1.5 outline-none"
 title="Período"
 >
 <option value="all">Todos os períodos</option>
 <option value="this_month">Este mês</option>
 <option value="last_3">Últimos 3 meses</option>
 <option value="last_6">Últimos 6 meses</option>
 </select>
 <select
 value={chargeSortBy}
 onChange={(e) => setChargeSortBy(e.target.value as any)}
 className="bg-card border border-border text-foreground text-xs font-medium rounded-lg px-2.5 py-1.5 outline-none"
 title="Ordenar por"
 >
 <option value="date_desc">Vencimento (mais novo)</option>
 <option value="date_asc">Vencimento (mais antigo)</option>
 <option value="value_desc">Valor (maior)</option>
 <option value="value_asc">Valor (menor)</option>
 </select>
 <div className="text-[11px] text-muted-foreground font-medium">
 {filteredCharges.length} de {charges.length}
 </div>
 </div>

 {/* Bulk Action Bar — appears only when selection is non-empty.
     Sits above the table so the operator sees the action affordances
     near the checkboxes that drive them. */}
 {selectedChargeIds.size > 0 && (
 <div className="flex items-center justify-between gap-3 px-4 py-3 bg-primary-50 border border-primary-200 rounded-xl">
 <div className="flex items-center gap-2 text-xs font-bold text-primary-700">
 <CheckCircle2 className="w-4 h-4" />
 {selectedChargeIds.size} cobrança(s) selecionada(s)
 </div>
 <div className="flex items-center gap-2">
 {perms.chargesWrite && (
 <>
 <button
 onClick={handleBulkMarkPaid}
 className="px-3 py-1.5 text-xs font-bold text-status-ok bg-status-ok-soft border border-status-ok/30 rounded-lg hover:bg-status-ok/20 transition-colors flex items-center gap-1.5"
 ><CheckCircle2 className="w-3.5 h-3.5" /> Dar Baixa</button>
 <button
 onClick={handleBulkNotify}
 className="px-3 py-1.5 text-xs font-bold text-foreground bg-card border border-border rounded-lg hover:bg-muted transition-colors flex items-center gap-1.5"
 ><Send className="w-3.5 h-3.5" /> Enviar Lembrete</button>
 </>
 )}
 <button
 onClick={clearChargeSelection}
 className="px-3 py-1.5 text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
 >Limpar</button>
 </div>
 </div>
 )}

 {/* Charges Table */}
 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="overflow-x-auto">
 <table className="w-full text-left text-sm whitespace-nowrap">
 <thead className="bg-muted text-muted-foreground border-b border-border">
 <tr>
 <th className="px-3 py-3.5 font-medium w-10">
 <input
 type="checkbox"
 checked={allVisibleSelected}
 onChange={toggleSelectAllVisible}
 disabled={visibleSelectableIds.length === 0}
 aria-label="Selecionar todas visíveis"
 className="rounded border-border focus:ring-2 focus:ring-primary-600/20 disabled:opacity-40"
 />
 </th>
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
 <tr key={charge.id} className={clsx("hover:bg-muted/50 transition-colors", selectedChargeIds.has(charge.id) && "bg-primary-50/40")}>
 <td className="px-3 py-4">
 <input
 type="checkbox"
 checked={selectedChargeIds.has(charge.id)}
 onChange={() => toggleChargeSelected(charge.id)}
 disabled={charge._source !== 'charge'}
 aria-label={`Selecionar cobrança ${charge.id}`}
 className="rounded border-border focus:ring-2 focus:ring-primary-600/20 disabled:opacity-40"
 />
 </td>
 <td className="px-6 py-4 font-mono text-xs text-muted-foreground">{charge.id}</td>
 <td className="px-6 py-4 font-medium text-foreground">
 <div className="flex items-center gap-2">
 <span>{charge.description}</span>
 {charge.remindersCount > 0 && (
 <button
 onClick={() => setAuditChargeId(charge.id)}
 title="Ver histórico de lembretes"
 className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-status-info-soft text-status-info border-status-info/20 inline-flex items-center gap-1 hover:bg-status-info/20 transition-colors"
 >
 <Bell className="w-3 h-3" />
 {charge.remindersCount}
 </button>
 )}
 </div>
 </td>
 <td className="px-6 py-4"><span className="text-xs font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded">{charge.type}</span></td>
 <td className="px-6 py-4 text-muted-foreground">{formatISODateBR(charge.dueDate) || charge.dueDate}</td>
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
 perms.chargesWrite ? (
 <>
 <button onClick={() => handleMarkAsPaid(charge.id)} className="text-xs font-bold text-status-ok hover:text-status-ok px-2 py-1 rounded hover:bg-status-ok-soft transition-colors flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Dar Baixa</button>
 <button onClick={() => handleSendChargeReminder(charge.id)} className="text-xs font-bold text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted transition-colors flex items-center gap-1"><Send className="w-3 h-3" /> Notificar</button>
 </>
 ) : null
 ) : (
 perms.chargesWrite ? (
 <>
 <button className="text-xs font-bold text-primary-600 hover:text-primary-800 px-2 py-1 rounded hover:bg-primary-50 transition-colors">Gerar Boleto</button>
 <button onClick={() => handleMarkAsPaid(charge.id)} className="text-xs font-bold text-status-ok hover:text-status-ok px-2 py-1 rounded hover:bg-status-ok-soft transition-colors flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Dar Baixa</button>
 </>
 ) : null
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
 title={hasActiveChargeFilter ? "Nenhum resultado" : "Nenhuma cobrança ainda"}
 message={
 hasActiveChargeFilter
 ? "Nenhuma cobrança bate com os filtros aplicados."
 : "As cobranças aparecerão aqui quando forem geradas pela régua ou criadas manualmente."
 }
 action={
 hasActiveChargeFilter ? (
 <button
 onClick={clearChargeFilters}
 className="px-3 py-1.5 text-xs font-bold text-primary-700 bg-primary-50 border border-primary-200 rounded-lg hover:bg-primary-100 transition-colors"
 >
 Limpar filtros
 </button>
 ) : undefined
 }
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
 <div className="flex items-center gap-2">
 <button
 onClick={() => handleDownloadRepasseReceipt(nextRepasse.id)}
 className="px-4 py-3 bg-primary-700/40 text-white font-bold rounded-xl hover:bg-primary-700/60 transition-colors shadow-md flex items-center gap-2"
 ><Download className="w-4 h-4" /> Baixar PDF</button>
 <button onClick={() => handleProcessRepasse(nextRepasse.id)} className="px-6 py-3 bg-card text-primary-700 font-bold rounded-xl hover:bg-primary-50 transition-colors shadow-md flex items-center gap-2">
 <Banknote className="w-5 h-5" /> Processar Repasse
 </button>
 </div>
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
 <div className="p-4 border-b border-border bg-muted/50 space-y-3">
 <div className="flex items-center justify-between gap-3 flex-wrap">
 <h4 className="text-sm font-bold text-foreground flex items-center gap-2"><Wallet className="w-4 h-4 text-primary-600" /> Historico de Repasses</h4>
 <div className="text-[11px] text-muted-foreground font-medium">{filteredRepasses.length} de {repasses.length}</div>
 </div>
 <div className="flex flex-wrap items-center gap-2">
 {(['Todos', 'Pendente', 'Processado'] as const).map((opt) => (
 <button
 key={opt}
 onClick={() => setRepasseStatusFilter(opt)}
 className={clsx(
 "px-3 py-1.5 text-xs font-bold rounded-lg transition-all border",
 repasseStatusFilter === opt ? "bg-primary-600 text-white border-primary-600" : "bg-card text-muted-foreground border-border hover:bg-muted"
 )}
 >
 {opt} {opt !== 'Todos' && `(${repasses.filter(r => r.status === opt).length})`}
 </button>
 ))}
 <div className="flex-1" />
 <div className="relative">
 <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
 <input
 type="text"
 value={repasseSearch}
 onChange={(e) => setRepasseSearch(e.target.value)}
 placeholder="Buscar competência..."
 className="w-48 pl-8 pr-3 py-1.5 bg-card border border-border rounded-lg text-xs focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 </div>
 <select
 value={repassePeriod}
 onChange={(e) => setRepassePeriod(e.target.value as any)}
 className="bg-card border border-border text-foreground text-xs font-medium rounded-lg px-2.5 py-1.5 outline-none"
 title="Período"
 >
 <option value="all">Todas as competências</option>
 <option value="last_3">Últimos 3 meses</option>
 <option value="last_6">Últimos 6 meses</option>
 <option value="last_12">Últimos 12 meses</option>
 </select>
 <select
 value={repasseSortBy}
 onChange={(e) => setRepasseSortBy(e.target.value as any)}
 className="bg-card border border-border text-foreground text-xs font-medium rounded-lg px-2.5 py-1.5 outline-none"
 title="Ordenar por"
 >
 <option value="month_desc">Competência (mais recente)</option>
 <option value="month_asc">Competência (mais antiga)</option>
 <option value="value_desc">Valor líquido (maior)</option>
 <option value="value_asc">Valor líquido (menor)</option>
 </select>
 </div>
 </div>

 {/* Bulk action bar for repasses */}
 {selectedTransferIds.size > 0 && (
 <div className="flex items-center justify-between gap-3 px-4 py-3 bg-primary-50 border-y border-primary-200">
 <div className="flex items-center gap-2 text-xs font-bold text-primary-700">
 <Banknote className="w-4 h-4" />
 {selectedTransferIds.size} repasse(s) selecionado(s)
 </div>
 <div className="flex items-center gap-2">
 <button
 onClick={handleBulkProcessRepasses}
 disabled={approveTransferMutation.isPending || processTransferMutation.isPending}
 className="px-3 py-1.5 text-xs font-bold text-status-ok bg-status-ok-soft border border-status-ok/30 rounded-lg hover:bg-status-ok/20 transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-1.5"
 ><Banknote className="w-3.5 h-3.5" /> Processar em Lote</button>
 <button
 onClick={clearTransferSelection}
 className="px-3 py-1.5 text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
 >Limpar</button>
 </div>
 </div>
 )}

 <div className="overflow-x-auto">
 <table className="w-full text-left text-sm whitespace-nowrap">
 <thead className="bg-card text-muted-foreground border-b border-border">
 <tr>
 <th className="px-3 py-3.5 font-medium w-10">
 <input
 type="checkbox"
 checked={allVisibleTransfersSelected}
 onChange={toggleSelectAllTransfers}
 disabled={selectableTransferIds.length === 0}
 aria-label="Selecionar todos os repasses pendentes"
 className="rounded border-border focus:ring-2 focus:ring-primary-600/20 disabled:opacity-40"
 />
 </th>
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
 {filteredRepasses.map(rep => {
 const isSelectable = selectableTransferIds.includes(rep.id);
 const isApiTransfer = realTransfers.some((t) => t.id === rep.id);
 return (
 <tr key={rep.id} className={clsx("hover:bg-muted/50 transition-colors", selectedTransferIds.has(rep.id) && "bg-primary-50/40")}>
 <td className="px-3 py-4">
 <input
 type="checkbox"
 checked={selectedTransferIds.has(rep.id)}
 onChange={() => toggleTransferSelected(rep.id)}
 disabled={!isSelectable}
 aria-label={`Selecionar repasse ${rep.month}`}
 className="rounded border-border focus:ring-2 focus:ring-primary-600/20 disabled:opacity-40"
 />
 </td>
 <td className="px-6 py-4 font-medium text-foreground">
 <div className="flex items-center gap-2">
 <span>{rep.month}</span>
 {isApiTransfer && rep.history && rep.history.length > 1 && (
 <button
 onClick={() => setAuditTransferId(rep.id)}
 title="Ver histórico do repasse"
 className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-status-info-soft text-status-info border-status-info/20 inline-flex items-center gap-1 hover:bg-status-info/20 transition-colors"
 ><History className="w-3 h-3" />{rep.history.length}</button>
 )}
 </div>
 {(rep.approvedBy || rep.processedBy) && (
 <div className="text-[10px] text-muted-foreground mt-0.5 space-y-0.5">
 {rep.approvedBy && (
 <div>Aprovado por <span className="font-medium text-foreground">{rep.approvedLabel || resolveActorName(rep.approvedBy)}</span>{rep.approvedAt ? ` em ${formatISODateBR(rep.approvedAt)}` : ''}</div>
 )}
 {rep.processedBy && (
 <div>Processado por <span className="font-medium text-foreground">{rep.processedLabel || resolveActorName(rep.processedBy)}</span>{rep.processedAt ? ` em ${formatISODateBR(rep.processedAt)}` : ''}</div>
 )}
 </div>
 )}
 </td>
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
 <button
 onClick={() => handleDownloadRepasseReceipt(rep.id)}
 className="text-xs font-bold text-primary-600 hover:text-primary-800 px-2 py-1 rounded hover:bg-primary-50 transition-colors flex items-center gap-1"
 ><FileText className="w-3 h-3" /> Comprovante</button>
 <button
 onClick={() => handleDownloadRepasseReceipt(rep.id)}
 className="text-xs font-bold text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted transition-colors flex items-center gap-1"
 ><Download className="w-3 h-3" /> PDF</button>
 </div>
 ) : (
 <div className="flex items-center justify-end gap-1.5">
 <button
 onClick={() => handleDownloadRepasseReceipt(rep.id)}
 className="text-xs font-bold text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted transition-colors flex items-center gap-1"
 title="Demonstrativo prévio"
 ><Download className="w-3 h-3" /> Demonstrativo</button>
                                                                                                                                                                                                                                                                            <button onClick={() => handleProcessRepasse(rep.id)} className="text-xs font-bold text-status-ok hover:text-status-ok px-2 py-1 rounded hover:bg-status-ok-soft transition-colors flex items-center gap-1"><Banknote className="w-3 h-3" /> Processar</button>
 </div>
 )}
 </td>
 </tr>
 );
 })}
 </tbody>
 </table>
 {filteredRepasses.length === 0 && (
 <EmptyState
 icon={Wallet}
 title={hasActiveRepasseFilter ? "Nenhum repasse encontrado" : "Sem repasses ainda"}
 message={
 hasActiveRepasseFilter
 ? "Nenhum repasse bate com os filtros aplicados."
 : "Os repasses aparecerão aqui após serem gerados a partir das cobranças do contrato."
 }
 action={
 hasActiveRepasseFilter ? (
 <button
 onClick={clearRepasseFilters}
 className="px-3 py-1.5 text-xs font-bold text-primary-700 bg-primary-50 border border-primary-200 rounded-lg hover:bg-primary-100 transition-colors"
 >
 Limpar filtros
 </button>
 ) : undefined
 }
 className="border-none bg-transparent my-6"
 />
 )}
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
 {perms.contractsWrite && (
 <button
 onClick={handleTerminateContract}
 disabled={terminateContractMutation.isPending || selectedContract.status === ContractStatus.TERMINATED}
 className="flex-1 sm:flex-none justify-center px-3 sm:px-4 py-2 border border-status-critical/30 text-status-critical bg-status-critical-soft text-sm font-bold rounded-lg hover:bg-status-critical-soft transition-colors flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
 ><X className="w-4 h-4" /> <span className="hidden sm:inline">{terminateContractMutation.isPending ? 'Encerrando…' : 'Encerrar'}</span></button>
 )}
 {perms.chargesWrite && (
 <button onClick={() => openModal('cobrancas', selectedContract)} className="flex-1 sm:flex-none justify-center px-3 sm:px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-lg hover:bg-primary-700 transition-colors shadow-sm flex items-center gap-2"><Settings className="w-4 h-4" /> <span className="hidden sm:inline">Editar</span></button>
 )}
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
 {activeModal === 'vincularConta' && selectedContract && (
 <UtilityAccountModal
 contract={selectedContract}
 onClose={() => setActiveModal('none')}
 />
 )}
 {reminderRuleModalOpen && (
 <ReminderRuleModal
 rule={editingRule}
 onClose={() => {
 setReminderRuleModalOpen(false);
 setEditingRule(null);
 }}
 />
 )}
 {auditTransfer && (
 <ExpandableSidePanel
 open={true}
 onClose={() => setAuditTransferId(null)}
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
 <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Bruto</p>
 <p className="text-sm font-bold text-foreground">{formatCurrency(auditTransfer.grossRent)}</p>
 </div>
 <div>
 <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Taxa Admin.</p>
 <p className="text-sm font-bold text-status-critical">-{formatCurrency(auditTransfer.adminFee)}</p>
 </div>
 <div>
 <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Deduções</p>
 <p className="text-sm font-bold text-status-critical">-{formatCurrency(auditTransfer.utilityDeductions + auditTransfer.maintenanceDeductions)}</p>
 </div>
 <div>
 <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Líquido</p>
 <p className="text-lg font-bold text-status-ok">{formatCurrency(auditTransfer.netRepasse)}</p>
 </div>
 <div className="col-span-2">
 <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Status</p>
 <span className={clsx(
 "inline-flex items-center gap-1.5 py-0.5 px-2 rounded-full text-[10px] font-bold border uppercase tracking-wider",
 auditTransfer.status === 'Processado' ? "bg-status-ok-soft text-status-ok border-status-ok/30" : "bg-status-warning-soft text-status-warning border-status-warning/30"
 )}>{auditTransfer.status}</span>
 </div>
 </div>

 {/* Ações rápidas */}
 <div className="flex flex-wrap gap-2">
 <button
 onClick={() => handleDownloadRepasseReceipt(auditTransfer.id)}
 className="px-3 py-1.5 text-xs font-bold text-primary-700 bg-primary-50 border border-primary-200 rounded-lg hover:bg-primary-100 transition-colors flex items-center gap-1.5"
 ><Download className="w-3.5 h-3.5" /> Baixar PDF</button>
 {auditTransfer.status === 'Pendente' && (
 <button
 onClick={() => handleProcessRepasse(auditTransfer.id)}
 disabled={approveTransferMutation.isPending || processTransferMutation.isPending}
 className="px-3 py-1.5 text-xs font-bold text-status-ok bg-status-ok-soft border border-status-ok/30 rounded-lg hover:bg-status-ok/20 transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-1.5"
 ><Banknote className="w-3.5 h-3.5" /> Aprovar e Processar</button>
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
 <span className="text-[11px] text-muted-foreground">
 {at ? at.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}
 </span>
 </div>
 <p className="text-[11px] text-muted-foreground">Por: <span className="font-medium text-foreground">{actor.label}</span></p>
 {entry.note && <p className="text-[11px] text-muted-foreground italic mt-1">{entry.note}</p>}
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
 )}

 {auditCharge && (
 <ExpandableSidePanel
 open={true}
 onClose={() => setAuditChargeId(null)}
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
 <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Valor</p>
 <p className="text-lg font-bold text-foreground">{formatCurrency(auditCharge.value || 0)}</p>
 </div>
 <div>
 <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Vencimento</p>
 <p className="text-sm font-bold text-foreground">{formatISODateBR(auditCharge.dueDate) || auditCharge.dueDate}</p>
 </div>
 <div>
 <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Status</p>
 <span className={clsx(
 "inline-flex items-center gap-1.5 py-0.5 px-2 rounded-full text-[10px] font-bold border uppercase tracking-wider",
 auditCharge.status === 'Pago' ? "bg-status-ok-soft text-status-ok border-status-ok/30" :
 auditCharge.status === 'A Vencer' ? "bg-status-info-soft text-status-info border-status-info/30" :
 "bg-status-critical-soft text-status-critical border-status-critical/30"
 )}>{auditCharge.status}</span>
 </div>
 <div>
 <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Referência</p>
 <p className="text-sm font-bold text-foreground">{auditCharge.referenceMonth || '—'}</p>
 </div>
 </div>

 {/* Ações disponíveis no painel */}
 <div className="flex flex-wrap gap-2">
 {auditCharge.status !== 'Pago' && auditCharge._source === 'charge' && (
 <>
 <button
 onClick={() => handleSendChargeReminder(auditCharge.id)}
 disabled={notifyChargeMutation.isPending}
 className="px-3 py-1.5 text-xs font-bold text-primary-700 bg-primary-50 border border-primary-200 rounded-lg hover:bg-primary-100 transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-1.5"
 ><Send className="w-3.5 h-3.5" /> {notifyChargeMutation.isPending ? 'Enviando…' : 'Enviar Lembrete Agora'}</button>
 <button
 onClick={() => handleMarkAsPaid(auditCharge.id)}
 className="px-3 py-1.5 text-xs font-bold text-status-ok bg-status-ok-soft border border-status-ok/30 rounded-lg hover:bg-status-ok/20 transition-colors flex items-center gap-1.5"
 ><CheckCircle2 className="w-3.5 h-3.5" /> Dar Baixa</button>
 </>
 )}
 {auditCharge.paymentUrl && (
 <a
 href={auditCharge.paymentUrl}
 target="_blank"
 rel="noopener noreferrer"
 className="px-3 py-1.5 text-xs font-bold text-foreground bg-card border border-border rounded-lg hover:bg-muted transition-colors flex items-center gap-1.5"
 ><ExternalLink className="w-3.5 h-3.5" /> Link de Pagamento</a>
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
 <span key={ch} className="text-[10px] font-semibold text-primary-700 bg-primary-50 px-2 py-0.5 rounded-full border border-primary-200 uppercase tracking-wider">{ch}</span>
 ))}
 </div>
 {entry.recipient && (
 <p className="text-[11px] text-muted-foreground truncate">Para: <span className="font-medium text-foreground">{entry.recipient}</span></p>
 )}
 <p className="text-[11px] text-muted-foreground mt-1">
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
 {perms.chargesWrite && (
 <button onClick={handleHeaderRegistrarConta} className="flex-1 sm:flex-none justify-center flex items-center gap-2 px-3 sm:px-4 py-2 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors shadow-sm"><Droplet className="w-4 h-4" /> <span className="hidden sm:inline">Registrar Conta</span></button>
 )}
 {perms.financeWrite && (
 <button onClick={handleHeaderGerarRepasse} className="flex-1 sm:flex-none justify-center flex items-center gap-2 px-3 sm:px-4 py-2 bg-card border border-border text-foreground text-sm font-bold rounded-xl hover:bg-muted transition-colors shadow-sm"><FileText className="w-4 h-4" /> <span className="hidden sm:inline">Gerar Repasse</span></button>
 )}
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
 {perms.chargesWrite && (
 <button onClick={() => openModal('cobrancas', contract)} className="flex-1 min-w-[140px] flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-muted-foreground hover:text-primary-700 hover:bg-primary-50 rounded-lg transition-colors">
 <Settings className="w-3.5 h-3.5" /> Cobrancas
 </button>
 )}
 {contract.type === 'locacao' && perms.contractsWrite && (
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
 {perms.chargesWrite && (
 <button onClick={() => openModal('cobrancas', contract)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-muted-foreground hover:text-primary-700 hover:bg-primary-50 rounded-lg transition-colors"><Settings className="w-3.5 h-3.5" /> Cobrancas</button>
 )}
 {contract.type === 'locacao' && perms.contractsWrite && (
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
