import { useConfirmAction } from "../hooks/useConfirmAction";
import React, { useState, useMemo, useEffect, useDeferredValue, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { contractService } from "../services/contract.service";
import { rentalChargeConfigService } from "../services/rentalChargeConfig.service";
import { transferService } from "../services/transfer.service";
import { propertyService, type PropertyDTO } from "../services/property.service";
import { unwrapApiData } from "../services/api";
import { mapPropertyDtoToProperty } from "../lib/properties/mappers";
import { contractsKeys } from "../contracts/queries";
import {
 Building2, Droplet, FileText, Flame, Receipt, ShieldCheck, Zap,
} from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../ui/button";
import { Contract, ContractStatus } from "../contracts/types";
import { isRentalContractType } from "../contracts/contractSelection";
import { NovaCobrancaModal } from "../components/RentalCreateModals";
import { MarkPaidModal } from "../components/MarkPaidModal";
import { findEarlierOpenRentCharge } from "../lib/finance/chargeOrder";
import { ProcessRepasseModal } from "../components/ProcessRepasseModal";
import { ChargeReceiptModal } from "../components/ChargeReceiptModal";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { AuditTrailPanel as SharedAuditTrailPanel } from "../components/AuditTrailPanel";
import { ExpandableSidePanel } from "../components/ExpandableSidePanel";
import { useOptionalAuth } from "../context/AuthContext";
import { useFocusMode } from "../context/FocusModeContext";
import { useIsMobile } from "../hooks/useMediaQuery";
import { useLeadsContext } from "../context/LeadsContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import { useFinanceContext } from "../context/FinanceContext";
import { useAgentsContext } from "../context/AgentsContext";
import {
  useContractsListQuery,
  useContractChargesQuery,
  useContractTransfersQuery,
  useMarkChargePaidMutation,
  useNotifyChargeMutation,
  useApproveTransferMutation,
  useProcessTransferMutation,
  useTerminateContractMutation,
  rentalChargeConfigKey,
  useRentalChargeConfigQuery,
  useCreateRentalChargeConfigMutation,
  useUpdateRentalChargeConfigMutation,
  useGenerateRentalChargesMutation,
  useSyncBundledBillsMutation,
  useUtilityAccountsQuery,
  useUpdateUtilityAccountMutation,
  useDeleteUtilityAccountMutation,
  useReminderRulesQuery,
  useUpdateReminderRuleMutation,
  useDeleteReminderRuleMutation,
  useRunReminderRulesNowMutation,
} from "../hooks/useContracts";
import { UtilityAccountModal } from "../components/UtilityAccountModal";
import { UtilityChargeModal } from "../components/UtilityChargeModal";
import { BillingPlanWizard } from "../components/BillingPlanWizard";
import { ReminderRuleModal } from "../components/ReminderRuleModal";
import { ReadjustContractPanel } from "../components/ReadjustContractPanel";
import { TerminateContractModal } from "../components/ContractLifecycleModals";
import type { UtilityAccount, UtilityAccountType } from "../services/utilityAccount.service";
import type { ReminderRule } from "../services/reminderRule.service";
import { formatCount, formatCurrencyBRL, formatDateISOBRT, formatISODateBR, monthStartISOBRT, parseMoneyBR } from "../utils/format";
import { buildContractIssues, showContractIssueToasts } from "../utils/contractIssues";
import { usePermissionsContext } from "../context/PermissionsContext";
import { useAuditLogContext } from "../context/AuditLogContext";
import type { DetailTab, ModalState, ViewState } from "./Rentals/presentation";
import { RentalSettingsPanel } from "./Rentals/RentalSettingsPanel";
import { RentalDetailView } from "./Rentals/RentalDetailView";
import { RentalListView } from "./Rentals/RentalListView";
import {
  RentalContractActionLauncher,
  type RentalHeaderAction,
} from "./Rentals/RentalContractActionLauncher";
import { RepasseAuditPanel } from "./Rentals/RepasseAuditPanel";
import { ChargeAuditPanel } from "./Rentals/ChargeAuditPanel";
import { tenantFinancialSettingsService } from "../services/tenantFinancialSettings.service";
import { availableChargeActions, mapChargeStatus } from "../utils/charge";
import {
  chargeReceivableAmounts,
  reconcileReceivableTransactions,
  reconcileTransferTransactions,
  transactionReceivableAmounts,
} from "../lib/finance/economicRecords";
import { normalizeStatus } from "../lib/lancamentos/status";
import { getOwnerTransferPresentation } from "../lib/finance/ownerTransferFlow";
import { notifyApiError } from "../services/errorToast";

export function Rentals() {
 const { confirmAction, confirmationDialog } = useConfirmAction();
 const { leads } = useLeadsContext();
 const { properties, fetchProperties } = usePropertiesContext();
 const { transactions } = useFinanceContext();
 const { agents } = useAgentsContext();
 const { focusMode } = useFocusMode();
 const isMobile = useIsMobile();
 const navigate = useNavigate();
 const [searchParams] = useSearchParams();
 const queryClient = useQueryClient();
 const { can } = usePermissionsContext();
 const tenantId = useOptionalAuth()?.user?.current_company_id;
 const { getAuditLog } = useAuditLogContext();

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
 const { data: tenantFinancialSettings } = useQuery({
   queryKey: ["financial-settings", tenantId ?? "no-tenant"],
   queryFn: () => tenantFinancialSettingsService.get(),
   staleTime: 5 * 60_000,
   retry: false,
 });
 const defaultAdminFeePct = tenantFinancialSettings?.admin_fee_pct ?? 10;
 const defaultLateFeePct = tenantFinancialSettings?.default_late_fee_pct ?? 2;
 const defaultMonthlyInterestPct = tenantFinancialSettings?.default_monthly_interest_pct ?? 1;
 const defaultDueDay = tenantFinancialSettings?.default_due_day ?? 10;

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
 const [statusFilter, setStatusFilter] = useState<'Todos' | 'Ativos'>('Todos');
 const [sortBy, setSortBy] = useState<'Inquilino' | 'Valor'>('Inquilino');
 const [searchInput, setSearchInput] = useState('');
 const deferredSearch = useDeferredValue(searchInput);

 const filteredContracts = useMemo(() => {
   const term = deferredSearch.trim().toLowerCase();
   const filtered = contracts.filter((c) => {
     if (c.status === ContractStatus.DRAFT) return false;
     if (!isRentalContractType(c.type)) return false;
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
       isRentalContractType(c.type) &&
       (c.status === ContractStatus.SIGNED || c.status === ContractStatus.ACTIVE)
   ),
   [contracts]
 );

 // O cabeçalho "Plano financeiro" também permite abrir contratos de locação
 // já criados e aguardando assinatura (em alinhamento com o botão da linha).
 const configurableRentalContracts = useMemo(
   () => contracts.filter(
     (c) =>
       isRentalContractType(c.type) &&
       c.status !== ContractStatus.DRAFT &&
       c.status !== ContractStatus.TERMINATED &&
       c.status !== ContractStatus.EXPIRED &&
       c.status !== ContractStatus.SUPERSEDED
   ),
   [contracts]
 );

 const managedRentTotal = useMemo(
   () => activeContracts.reduce((acc, c) => acc + (c.value || 0), 0),
   [activeContracts]
 );

 const activeRentalConfigQueries = useQueries({
   queries: activeContracts.map((contract) => ({
     queryKey: rentalChargeConfigKey(contract.id, tenantId),
     queryFn: () => rentalChargeConfigService.getByContractId(contract.id),
     enabled: Boolean(contract.id),
     staleTime: 60_000,
     retry: false,
   })),
 });

 const agencyAdminRevenue = useMemo(
   () => activeContracts.reduce((acc, contract, idx) => {
     const cfg = activeRentalConfigQueries[idx]?.data;
     const configuredPct =
       cfg && typeof cfg.admin_fee_percent === "number" && Number.isFinite(cfg.admin_fee_percent)
         ? (cfg.admin_fee_configured !== false || cfg.admin_fee_percent > 0 ? cfg.admin_fee_percent : null)
         : null;
     const feePct = configuredPct ?? contract.commission_pct ?? defaultAdminFeePct;
     return acc + (contract.value || 0) * (feePct / 100);
   }, 0),
   [activeContracts, activeRentalConfigQueries, defaultAdminFeePct],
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
 const [selectedContractId, setSelectedContractId] = useState<string | null>(null);
 const selectedContract = useMemo(
   () => contracts.find((contract) => contract.id === selectedContractId) ?? null,
   [contracts, selectedContractId],
 );
 const setSelectedContract = (contract: Contract | null) => setSelectedContractId(contract?.id ?? null);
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
 const [settingsTab, setSettingsTab] = useState<'plano' | 'contas' | 'regua'>('plano');
 const [headerAction, setHeaderAction] = useState<RentalHeaderAction | null>(null);
 const [showRentalComposition, setShowRentalComposition] = useState(false);
 const [showTerminateModal, setShowTerminateModal] = useState(false);
 const [utilityChargeAccountId, setUtilityChargeAccountId] = useState<string | null>(null);
 const [editingUtilityAccount, setEditingUtilityAccount] = useState<UtilityAccount | null>(null);
 const [markingPaidChargeId, setMarkingPaidChargeId] = useState<string | null>(null);
 const [receiptChargeId, setReceiptChargeId] = useState<string | null>(null);
 const [processingTransferId, setProcessingTransferId] = useState<string | null>(null);
 const [bulkApprovalOpen, setBulkApprovalOpen] = useState(false);
 const handledDeepLinkRef = useRef<string | null>(null);

 useEffect(() => {
   const contractId = searchParams.get('contract');
   if (!contractId || contracts.length === 0) return;
   const deepLinkKey = `${contractId}:${searchParams.get('tab') ?? ''}:${searchParams.get('setup') ?? ''}`;
   if (handledDeepLinkRef.current === deepLinkKey) return;
   const contract = contracts.find((item) => item.id === contractId);
   if (!contract) return;
   handledDeepLinkRef.current = deepLinkKey;
   setSelectedContract(contract);
   setView('detail');
   const requestedTab = searchParams.get('tab');
   if (requestedTab && ['geral', 'financeiro', 'contas', 'cobrancas', 'repasses', 'documentos', 'vistorias'].includes(requestedTab)) {
     setDetailTab(requestedTab as DetailTab);
   } else {
     setDetailTab('financeiro');
   }
   if (searchParams.get('setup') === '1') {
     setSettingsTab('plano');
     setActiveModal('cobrancas');
   }
 }, [contracts, searchParams]);

 const formatCurrency = (val: number) => formatCurrencyBRL(val);

 // Charges for the selected contract: pulled live from /charges via React
 // Query. The CRMContext path stayed too out-of-sync after pagamentos and
 // novas cobranças (it needed a manual refetch), so we go to the API.
 const { data: realCharges = [] } = useContractChargesQuery(selectedContract?.id, selectedContract?.deal_id);
 const contractTransactions = useMemo(
   () => transactions.filter((transaction) => transaction.contractId === selectedContract?.id),
   [selectedContract?.id, transactions],
 );
 const receivableReconciliation = useMemo(
   () => reconcileReceivableTransactions(realCharges, contractTransactions),
   [contractTransactions, realCharges],
 );

 // --- Derive charges from React Query + legacy CRMContext transactions ---
 const charges = useMemo(() => {
   if (!selectedContract) return [];

   const apiCharges = realCharges.map((c) => {
     const reminders = c.reminders_sent ?? [];
     const lastReminder = reminders.length > 0 ? reminders[reminders.length - 1] : null;
     const mappedStatus = mapChargeStatus(c.status);
     const displayStatus = mappedStatus === 'Pendente' ? 'A Vencer' : mappedStatus;
     const amounts = chargeReceivableAmounts(c);
     return {
       id: c.id,
       description: c.description || `Cobrança ${c.reference_month}`,
       type: c.type || 'Aluguel',
       value: c.total_amount,
       dueDate: c.due_date ? c.due_date.split('T')[0] : '',
       paymentDate: c.paid_at ? c.paid_at.split('T')[0] : null,
       status: displayStatus,
       filterStatus: mappedStatus === 'Cancelada' || mappedStatus === 'Reversada' ? 'Encerrada' : displayStatus,
       method: c.payment_method || null,
       remindersCount: reminders.length,
       lastReminderAt: lastReminder?.sent_at ?? null,
       remindersSent: reminders,
       referenceMonth: c.reference_month,
       _source: 'charge' as const,
       _charge: c,
       _canMarkPaid: availableChargeActions(c.status).includes('pay') && amounts.pending + amounts.overdue > 0,
       _canNotify: availableChargeActions(c.status).includes('notify'),
       _remainingAmount: amounts.pending + amounts.overdue,
       _includedInTotals: true,
       _paidAmount: amounts.paid,
       _pendingAmount: amounts.pending,
       _lateAmount: amounts.overdue,
     };
   });

   const unresolvedProjectionIDs = new Set(receivableReconciliation.unresolvedProjectionIDs);
   const txCharges = receivableReconciliation.transactions
     .filter((t) => t.dueDate)
     .map((t) => {
       const unresolved = unresolvedProjectionIDs.has(t.id);
       const canonicalStatus = normalizeStatus('transaction', t.status);
       const status = unresolved
         ? 'A apurar'
         : canonicalStatus === 'pago'
           ? 'Pago'
           : canonicalStatus === 'vencido'
             ? 'Em Atraso'
             : canonicalStatus === 'parcial'
               ? 'Parcial'
               : canonicalStatus === 'cancelado' || canonicalStatus === 'revertido'
                 ? 'Encerrada'
                 : 'A Vencer';
       const amounts = unresolved
         ? { paid: 0, pending: 0, overdue: 0 }
         : transactionReceivableAmounts(t);
       return {
       id: t.id,
       description: t.description,
       type: t.category || 'Outros',
       value: t.value,
       dueDate: t.dueDate!,
       paymentDate: t.paymentDate || null,
       status,
       filterStatus: status,
       method: t.paymentMethod || null,
       remindersCount: 0,
       lastReminderAt: null,
       remindersSent: [] as { sent_at: string; channels: string[]; recipient?: string; sent_by?: string; sent_by_label?: string }[],
       referenceMonth: t.month ?? '',
       _source: 'transaction' as const,
       _charge: undefined,
       _canMarkPaid: false,
       _canNotify: false,
       _remainingAmount: 0,
       _includedInTotals: !unresolved,
       _paidAmount: amounts.paid,
       _pendingAmount: amounts.pending,
       _lateAmount: amounts.overdue,
     };
   });

   return [...apiCharges, ...txCharges].sort((a, b) => b.dueDate.localeCompare(a.dueDate));
 }, [realCharges, receivableReconciliation, selectedContract]);

 // --- Repasses for the selected contract chain: /transfers via React Query ---
 const selectedContractTransferIds = useMemo(() => {
   if (!selectedContract) return null;
   const ids = new Set<string>([selectedContract.id]);
   if (selectedContract.amends_contract_id) ids.add(selectedContract.amends_contract_id);
   for (const amendment of selectedContract.amendments ?? []) {
     if (amendment.new_contract_id) ids.add(amendment.new_contract_id);
   }
   if (selectedContract.deal_id) {
     for (const item of contracts) {
       if (item.deal_id === selectedContract.deal_id && item.id) {
         ids.add(item.id);
       }
     }
   }
   const list = Array.from(ids);
   return list.length > 1 ? list : selectedContract.id;
 }, [contracts, selectedContract]);
 const { data: realTransfers = [] } = useContractTransfersQuery(selectedContractTransferIds);
 const transferReconciliation = useMemo(
   () => reconcileTransferTransactions(realTransfers, contractTransactions),
   [contractTransactions, realTransfers],
 );

 const repasses = useMemo(() => {
   if (!selectedContract) return [];
   const apiRepasses = realTransfers.map((t) => {
     const presentation = getOwnerTransferPresentation(t);
     return {
     id: t.id,
     month: t.reference_month || '',
     grossRent: t.gross_rent || 0,
     adminFee: t.admin_fee_amount || 0,
     maintenanceDeductions: t.maintenance_deductions || 0,
     utilityDeductions: 0,
     netRepasse: t.net_amount || 0,
     status: presentation.status,
     action: presentation.action,
     settlementReady: presentation.settlementReady,
     paymentDate: t.processed_at ? t.processed_at.split('T')[0] : null,
     approvedAt: t.approved_at ?? null,
     approvedBy: t.approved_by ?? null,
     approvedLabel: t.history?.find((h) => h.action === 'approved')?.actor_label ?? null,
     processedAt: t.processed_at ?? null,
     processedBy: t.processed_by ?? null,
     processedLabel: t.history?.find((h) => h.action === 'processed')?.actor_label ?? null,
     history: t.history ?? [],
     _source: 'transfer' as const,
     _transfer: t,
   };
   });
   const txRepasses = transferReconciliation.transactions
     .map((t) => ({
       id: t.id,
       month: t.month || '',
       grossRent: t.grossValue || 0,
       adminFee: t.adminFee || 0,
       maintenanceDeductions: t.maintenanceDeductions || 0,
       utilityDeductions: t.utilityDeductions || 0,
       netRepasse: t.value,
       status: 'A apurar' as const,
       action: null,
       settlementReady: false,
       paymentDate: t.paymentDate || null,
       approvedAt: null,
       approvedBy: null,
       approvedLabel: null,
       processedAt: t.paymentDate ?? null,
       processedBy: null,
       processedLabel: null,
       history: [] as { at: string; action: string; actor?: string; actor_label?: string; note?: string }[],
       _source: 'transaction' as const,
       _transfer: undefined,
     }));
   return [...apiRepasses, ...txRepasses];
 }, [realTransfers, selectedContract, transferReconciliation]);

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

 // Recebimentos brutos: inclui a parcela efetivamente paga de uma cobrança
 // parcial e exclui estados cancelados/reversados.
 realCharges.forEach((c) => {
 if (!c.reference_month) return;
 // reference_month comes from the backend either as YYYY-MM or MM/YYYY
 const ref = c.reference_month.includes('/')
 ? c.reference_month.split('/').reverse().join('-')
 : c.reference_month;
 if (!monthMap[ref]) return;
 monthMap[ref].receita += chargeReceivableAmounts(c).paid;
 });

 // Repasse e deduções só entram no histórico realizado após processamento.
 realTransfers.forEach((t) => {
 if (normalizeStatus('transfer', t.status) !== 'processado') return;
 const ref = t.reference_month;
 if (!ref || !monthMap[ref]) return;
 monthMap[ref].repasse += t.net_amount || 0;
 monthMap[ref].despesa += (t.admin_fee_amount || 0) + (t.maintenance_deductions || 0) + (t.other_deductions || 0);
 });

 // Projeções ligadas a charges/transfers já foram contabilizadas acima. Um
 // repasse legado sem vínculo continua visível como "A apurar", mas não entra
 // no gráfico realizado até haver identidade econômica confiável.
 const consolidatedTransactionIDs = new Set([
   ...receivableReconciliation.consolidatedTransactionIDs,
   ...transferReconciliation.consolidatedTransactionIDs,
 ]);
 const unresolvedProjectionIDs = new Set(receivableReconciliation.unresolvedProjectionIDs);
 contractTransactions.forEach((tx) => {
 if (consolidatedTransactionIDs.has(tx.id) || unresolvedProjectionIDs.has(tx.id) || tx.type === 'repasse') return;
 const monthNum = tx.date.split('-')[1];
 const year = tx.date.split('-')[0];
 const key = year && monthNum ? `${year}-${monthNum}` : null;
 if (!key || !monthMap[key]) return;
 if (tx.type === 'receita') monthMap[key].receita += transactionReceivableAmounts(tx).paid;
 else if (tx.type === 'despesa' && normalizeStatus('transaction', tx.status) === 'pago') monthMap[key].despesa += tx.value;
 });

 return window.map((w) => ({ month: w.label, ...monthMap[w.key] }));
 }, [contractTransactions, realCharges, realTransfers, receivableReconciliation, selectedContract, transferReconciliation]);

 const openModal = (type: ModalState, contract: any) => {
 setSelectedContract(contract);
 if (type === 'cobrancas') setSettingsTab('plano');
 setEditingUtilityAccount(null);
 setActiveModal(type);
 };

 const viewDetail = (contract: any) => {
 setSelectedContract(contract);
 setDetailTab('geral');
 setView('detail');
 };

 const markChargePaidMutation = useMarkChargePaidMutation(selectedContract?.id);
 const notifyChargeMutation = useNotifyChargeMutation();
 const approveTransferMutation = useApproveTransferMutation(selectedContract?.id);
 const processTransferMutation = useProcessTransferMutation(selectedContract?.id);
 const terminateContractMutation = useTerminateContractMutation();

 const {
   data: utilityAccounts = [],
   isLoading: utilityAccountsLoading,
 } = useUtilityAccountsQuery(selectedContract?.id);
 const updateUtilityAccountMutation = useUpdateUtilityAccountMutation(selectedContract?.id);
 const deleteUtilityAccountMutation = useDeleteUtilityAccountMutation(selectedContract?.id);
 const selectedUtilityChargeAccount = useMemo(
   () => utilityAccounts.find((account) => account.id === utilityChargeAccountId) ?? null,
   [utilityAccounts, utilityChargeAccountId],
 );
 // Régua de Comunicação — rules are tenant-wide so the query has no
 // dependency on the selected contract.
 const {
   data: reminderRules = [],
   isLoading: reminderRulesLoading,
 } = useReminderRulesQuery();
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
 const [repasseStatusFilter, setRepasseStatusFilter] = useState<
   'Todos' | 'Pendente' | 'Aprovado' | 'Processado' | 'Cancelado' | 'A apurar' | 'Sem saldo' | 'Liquidado sem saldo'
 >('Todos');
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
 // Selectable = only API-backed repasses currently visible AND ready for
 // approval. Processing stays individual because it requires evidence.
 // hidden ones can't be acted on without the operator seeing them first.
 const selectableTransferIds = useMemo(
   () => filteredRepasses.filter((r) => r.action === 'approve').map((r) => r.id),
   [filteredRepasses]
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

 const handleBulkApproveRepasses = () => {
   if (selectedTransferIds.size === 0) return;
   setBulkApprovalOpen(true);
 };
 // Local draft for the recurring payment-method inline editor in the
 // Contas tab. Keyed by account id so each card has its own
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
   confirmAction(`Remover ${utilityTypeLabel(account.type)} (${account.provider})?`, () => deleteUtilityAccountMutation.mutateAsync(account.id), { title: "Remover conta", confirmLabel: "Remover", variant: "danger" });
 };

 const {
   data: rentalChargeConfig,
   isLoading: rentalChargeConfigLoading,
 } = useRentalChargeConfigQuery(selectedContract?.id);
 const selectedAdminFeePct =
   rentalChargeConfig &&
   (rentalChargeConfig.admin_fee_configured || (rentalChargeConfig.admin_fee_percent ?? 0) > 0)
     ? rentalChargeConfig.admin_fee_percent!
     : defaultAdminFeePct;
 const createRentalChargeConfigMutation = useCreateRentalChargeConfigMutation();
 const updateRentalChargeConfigMutation = useUpdateRentalChargeConfigMutation(selectedContract?.id);
 const generateRentalChargesMutation = useGenerateRentalChargesMutation(selectedContract?.id);
 const syncBundledBillsMutation = useSyncBundledBillsMutation(selectedContract?.id);

 // Form for the "Configuração de Cobranças" panel. Hydrated from the existing
 // RentalChargeConfig when the panel opens, otherwise primed with sensible
 // defaults derived from the contract (rent value, due day 10, first charge
 // next month). Financial rates (admin fee, late fee, interest) come from the
 // contract itself since they're persisted on the Contract domain, not the
 // charge config.
 const [chargeConfigForm, setChargeConfigForm] = useState({
   monthlyAmount: "",
   defaultDueDay: String(defaultDueDay),
   firstChargeDate: "",
   firstChargeType: "same_month_pro_rata" as "same_month_pro_rata" | "next_month_accumulated",
   adminFeePct: "",
   lateFeePct: "",
   monthlyInterestPct: "",
 });

 useEffect(() => {
   if (activeModal !== 'cobrancas' || !selectedContract) return;
   const hasFrozenAdminFee = Boolean(
     rentalChargeConfig &&
       (rentalChargeConfig.admin_fee_configured || (rentalChargeConfig.admin_fee_percent ?? 0) > 0),
   );
   const adminFee = hasFrozenAdminFee
     ? String(rentalChargeConfig!.admin_fee_percent)
     : String(defaultAdminFeePct);
   const lateFee = selectedContract.late_fee_pct ?? "";
   const interest = selectedContract.monthly_interest_pct ?? "";
   if (rentalChargeConfig) {
     setChargeConfigForm({
       monthlyAmount: String(rentalChargeConfig.monthly_amount / 100),
       defaultDueDay: String(rentalChargeConfig.default_due_day),
       firstChargeDate: rentalChargeConfig.first_charge_date?.split('T')[0] ?? "",
       firstChargeType: rentalChargeConfig.first_charge_type ?? "same_month_pro_rata",
       adminFeePct: adminFee,
       lateFeePct: lateFee === "" ? "" : String(lateFee),
       monthlyInterestPct: interest === "" ? "" : String(interest),
     });
   } else {
     const [y, m] = formatDateISOBRT().split("-").map(Number);
     const nextMonth = new Date(Date.UTC(y, m, Math.min(defaultDueDay, 28)));
     setChargeConfigForm({
       monthlyAmount: String(selectedContract.value ?? 0),
       defaultDueDay: String(defaultDueDay),
       firstChargeDate: nextMonth.toISOString().slice(0, 10),
       firstChargeType: "same_month_pro_rata",
       adminFeePct: adminFee,
       lateFeePct: lateFee === "" ? "" : String(lateFee),
       monthlyInterestPct: interest === "" ? "" : String(interest),
     });
   }
 }, [activeModal, selectedContract, rentalChargeConfig, defaultDueDay, defaultAdminFeePct]);

 // Multa e juros vivem no Contrato (`PUT /contracts/:id`). A taxa de
 // administração mensal vive congelada no `rental_charge_config` (nunca deve
 // sobrescrever `commission_pct`, que representa a comissão de intermediação
 // do 1º aluguel).
 const updateContractRatesMutation = useMutation({
   mutationFn: ({ id, data }: { id: string; data: { late_fee_pct?: number; monthly_interest_pct?: number } }) =>
     contractService.update(id, data as any),
   onSuccess: (updated) => {
     queryClient.setQueryData<Contract[]>(contractsKeys.list(tenantId), (current = []) =>
       current.map((contract) => (contract.id === updated.id ? updated : contract)),
     );
     queryClient.invalidateQueries({ queryKey: contractsKeys.list(tenantId) });
     toast.success("Taxas atualizadas");
   },
   onError: (error: any) => {
     notifyApiError(error, { context: "Atualizar taxas" });
   },
 });

 const handleSaveContractRates = () => {
   if (!selectedContract) return;
   const adminRaw = chargeConfigForm.adminFeePct.trim();
   const admin = adminRaw === "" ? null : parseMoneyBR(adminRaw);
   const late = chargeConfigForm.lateFeePct.trim() === "" ? null : parseMoneyBR(chargeConfigForm.lateFeePct);
   const interest = chargeConfigForm.monthlyInterestPct.trim() === "" ? null : parseMoneyBR(chargeConfigForm.monthlyInterestPct);
   if (admin !== null && (!Number.isFinite(admin) || admin < 0 || admin > 100)) {
     toast.error("Taxa de administração inválida (0% a 100%)");
     return;
   }
   const payload: { late_fee_pct?: number; monthly_interest_pct?: number } = {};
   if (late !== null && Number.isFinite(late) && late >= 0 && late <= 100) payload.late_fee_pct = late;
   if (interest !== null && Number.isFinite(interest) && interest >= 0 && interest <= 100) payload.monthly_interest_pct = interest;

   const canUpdateAdminInConfig =
     admin !== null && Boolean(rentalChargeConfig) && !rentalChargeConfig!.first_charge_paid;
   if (Object.keys(payload).length === 0 && !canUpdateAdminInConfig) {
     if (admin !== null && !rentalChargeConfig) {
       toast.message("Salve o plano-base abaixo para congelar a taxa de administração.");
       return;
     }
     if (admin !== null && rentalChargeConfig?.first_charge_paid) {
       toast.error("A taxa de administração não pode ser alterada após o pagamento da primeira cobrança.");
       return;
     }
     toast.error("Informe ao menos uma taxa válida");
     return;
   }
   if (Object.keys(payload).length > 0) {
     updateContractRatesMutation.mutate({ id: selectedContract.id, data: payload });
   }
   if (canUpdateAdminInConfig && rentalChargeConfig) {
     const dueDay = parseInt(chargeConfigForm.defaultDueDay, 10) || rentalChargeConfig.default_due_day;
     const firstDate = chargeConfigForm.firstChargeDate || rentalChargeConfig.first_charge_date?.split("T")[0];
     if (firstDate) {
       updateRentalChargeConfigMutation.mutate({
         id: rentalChargeConfig.id,
         data: {
           first_charge_date: new Date(`${firstDate}T00:00:00Z`).toISOString(),
           default_due_day: dueDay,
           admin_fee_percent: admin!,
         },
       });
     }
   }
 };

 const handleSaveChargeConfig = async () => {
   if (!selectedContract) return;
   if (rentalChargeConfigLoading) {
     toast.message("Aguarde o carregamento da configuração atual.");
     return;
   }
   const dueDay = parseInt(chargeConfigForm.defaultDueDay, 10);
   if (!dueDay || dueDay < 1 || dueDay > 31) {
     toast.error("Dia de vencimento inválido (1-31)");
     return;
   }
   if (!chargeConfigForm.firstChargeDate) {
     toast.error("Informe a data da primeira cobrança");
     return;
   }
   const adminRaw = chargeConfigForm.adminFeePct.trim();
   const adminFee = adminRaw === "" ? null : parseMoneyBR(adminRaw);
   if (adminFee !== null && (!Number.isFinite(adminFee) || adminFee < 0 || adminFee > 100)) {
     toast.error("Taxa de administração inválida (0% a 100%)");
     return;
   }

   if (rentalChargeConfig) {
     updateRentalChargeConfigMutation.mutate({
       id: rentalChargeConfig.id,
       data: {
         // The Go handler binds first_charge_date into a time.Time, which only
         // accepts RFC3339 — a bare YYYY-MM-DD fails with "cannot parse as T".
         // The date input gives us a date-only value, so widen it to midnight
         // UTC ISO, matching ContractTab's create flow.
         first_charge_date: new Date(`${chargeConfigForm.firstChargeDate}T00:00:00Z`).toISOString(),
         default_due_day: dueDay,
         ...(adminFee !== null ? { admin_fee_percent: adminFee } : {}),
       },
     });
     return;
   }

   // Create flow: resolve owner_id and tenant_party_id the same way the
   // modals do, so the backend has everything it needs to issue charges.
   // PropertiesContext loads once per session; if an owner was attached
   // mid-session (captação on existing property, PropertyDetails edit), the
   // cached entry may be stale. Mirror PropertyDetails' fallback: when the
   // cached copy has no owner, refetch by id and update the global cache.
   let property = selectedContract.property_id
     ? properties.find((p) => p.id === selectedContract.property_id)
     : undefined;
   const cachedOwnerId = property?.ownerId || property?.owners?.[0]?.id || "";
   if (selectedContract.property_id && !cachedOwnerId) {
     try {
       const res = await propertyService.getById(selectedContract.property_id);
       const dto = unwrapApiData<PropertyDTO>(res);
       property = mapPropertyDtoToProperty(dto);
       fetchProperties().catch(() => { /* non-blocking cache sync */ });
     } catch (err) {
       console.warn("charge config: property refetch failed", err);
     }
   }
   const ownerId = property?.ownerId || property?.owners?.[0]?.id || "";
   const chargeConfigIssues = buildContractIssues(selectedContract, property, navigate);
   if (chargeConfigIssues.length > 0) {
     showContractIssueToasts(chargeConfigIssues);
     return;
   }

   const monthly = parseMoneyBR(chargeConfigForm.monthlyAmount) ?? 0;
   if (monthly <= 0) {
     toast.error("Valor mensal deve ser maior que zero");
     return;
   }

   const start = selectedContract.start_date?.split('T')[0] ?? formatDateISOBRT();
   const end = selectedContract.end_date?.split('T')[0]
     ?? new Date(new Date(`${start}T00:00:00Z`).getTime() + 30 * 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

   createRentalChargeConfigMutation.mutate({
     contract_id: selectedContract.id,
     // buildContractIssues above guarantees customer_id, property_id, and
     // ownerId are all present — the ! satisfies TS without runtime cost.
     tenant_party_id: selectedContract.customer_id!,
     owner_id: ownerId,
     property_id: selectedContract.property_id!,
     // The Go handler binds these into time.Time fields (RFC3339-only). The
     // values above are date-only (YYYY-MM-DD), so widen them to midnight UTC
     // ISO before sending — otherwise binding fails on start_date with
     // "parsing time ... cannot parse \"\" as \"T\"".
     start_date: new Date(`${start}T00:00:00Z`).toISOString(),
     end_date: new Date(`${end}T00:00:00Z`).toISOString(),
     first_charge_date: new Date(`${chargeConfigForm.firstChargeDate}T00:00:00Z`).toISOString(),
     first_charge_type: chargeConfigForm.firstChargeType,
     default_due_day: dueDay,
     monthly_amount: monthly,
     ...(adminFee !== null ? { admin_fee_percent: adminFee } : {}),
   });
 };

 const handleGenerateCharges = () => {
   if (!rentalChargeConfig) {
     toast.error("Salve o plano-base antes de emitir cobranças.");
     return;
   }
   confirmAction("Emitir agora as cobranças previstas pelo plano? O sistema não duplicará competências já emitidas.", () => generateRentalChargesMutation.mutateAsync(rentalChargeConfig.id), { title: "Emitir cobranças", confirmLabel: "Emitir" });
 };

 const handleOpenRentalComposition = () => {
   setEditingUtilityAccount(null);
   if (!rentalChargeConfig) {
     setSettingsTab('plano');
     setActiveModal('cobrancas');
     toast.message("Crie primeiro o plano-base da locação.");
     return;
   }
   setActiveModal('none');
   setShowRentalComposition(true);
 };

 const handleLaunchUtilityCharge = (account: UtilityAccount) => {
   if (account.billing_mode !== 'VARIABLE_SEPARATE') {
     toast.error("Esta conta não está configurada como valor variável por mês.");
     return;
   }
   setUtilityChargeAccountId(account.id);
 };

 const handleEditUtilityAccount = (account: UtilityAccount) => {
   setEditingUtilityAccount(account);
   setActiveModal('vincularConta');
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
   const ownerId = propertyForContract?.ownerId || propertyForContract?.owners?.[0]?.id;
   if (!ownerId) return undefined;
   return leads.find((l) => l.id === ownerId);
 }, [propertyForContract, leads]);

 // A baixa financeira é individual: o modal preserva pagamento parcial,
 // método, data RFC3339, observação e comprovante. Registros legados não são
 // alterados por ID nesta visão, pois não provam vínculo com a cobrança.
 const handleMarkAsPaid = (chargeId: string) => {
   const charge = charges.find((item) => item.id === chargeId);
   if (!charge) return;
   if (charge._source !== 'charge' || !charge._canMarkPaid) {
     toast.warning('Este registro precisa ser revisado em Lançamentos antes da baixa.');
     navigate('/financeiro/lancamentos');
     return;
   }
   setMarkingPaidChargeId(chargeId);
 };

 const handleHeaderRegistrarConta = () => {
   setHeaderAction('account');
 };

 const handleHeaderGerarRepasse = () => {
   setHeaderAction('transfer');
 };

 const handleHeaderConfigurarPlano = () => {
   setHeaderAction('plan');
 };

 const handleHeaderContractSelected = (contract: Contract, action: RentalHeaderAction) => {
   setSelectedContract(contract);
   setHeaderAction(null);
   if (action === 'plan') {
     setSettingsTab('plano');
     setActiveModal('cobrancas');
   } else if (action === 'account') {
     setEditingUtilityAccount(null);
     setActiveModal('vincularConta');
   } else {
     setView('detail');
     setDetailTab('cobrancas');
     toast.info('O repasse é gerado pela quitação integral da cobrança e sua composição financeira.');
   }
 };

 const handleHeaderNovoContrato = () => {
   navigate('/esteira');
 };

 const handleApproveRepasse = async (repasseId: string) => {
   const repasse = repasses.find((item) => item.id === repasseId);
   if (!repasse || repasse.action !== 'approve') {
     toast.warning('Este repasse não está pronto para aprovação. Revise a composição financeira.');
     return false;
   }
   try {
     await approveTransferMutation.mutateAsync(repasseId);
     setSelectedTransferIds((current) => {
       const next = new Set(current);
       next.delete(repasseId);
       return next;
     });
     return true;
   } catch {
     return false;
   }
 };

 const handleProcessRepasse = (repasseId: string) => {
   const repasse = repasses.find((item) => item.id === repasseId);
   if (!repasse || repasse.action !== 'process' || !repasse._transfer) {
     toast.warning('Apenas repasses aprovados e com cobertura canônica podem ser processados.');
     return;
   }
   setProcessingTransferId(repasseId);
 };

 // Repasse sem saldo a repassar: encerra sem comprovante e sem lançamento de
 // caixa. Não passa pelo painel de comprovante do processamento normal.
 const handleSettleRepasseWithoutBalance = (repasseId: string) => {
   const repasse = repasses.find((item) => item.id === repasseId);
   if (!repasse || repasse.action !== 'settle' || !repasse._transfer) {
     toast.warning('Este repasse não está mais sem saldo a repassar. Revise a composição financeira.');
     return;
   }
   confirmAction(
     `Não há valor a transferir na competência ${repasse.month}. O repasse será encerrado sem comprovante e nenhuma movimentação de caixa será registrada. Esta ação não pode ser desfeita.`,
     async () => {
       await processTransferMutation.mutateAsync({ transferId: repasseId, evidence: {} });
     },
     { title: 'Concluir repasse sem saldo', confirmLabel: 'Concluir sem saldo', variant: 'warning' },
   );
 };

 // --- Encerrar contrato ---
 const handleTerminateContract = () => {
   if (!selectedContract) return;
   setShowTerminateModal(true);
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
     notifyApiError(error, { context: "Baixar comprovante" });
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
       confirmAction(`Último lembrete enviado há ${Math.floor(hoursSince)}h. Reenviar agora?`, () => notifyChargeMutation.mutateAsync(chargeId), { title: "Reenviar lembrete", confirmLabel: "Reenviar" });
       return;
     }
   }
   if (options.skipConfirm) return notifyChargeMutation.mutateAsync(chargeId);
   notifyChargeMutation.mutate(chargeId);
 };

 // --- Cobranças filter pipeline: status → period → search → sort ---
 // Keeping each transform explicit (rather than chaining .filter().sort())
 // so the active criteria are easy to reason about + debug. We also build a
 // helper to know when any non-default filter is engaged, to drive the
 // "limpar filtros" affordance in the empty state.
 const periodCutoffISO = useMemo(() => {
   if (chargePeriod === 'all') return null;
   if (chargePeriod === 'this_month') {
     return monthStartISOBRT(0);
   }
   const monthsBack = chargePeriod === 'last_3' ? 3 : 6;
   return monthStartISOBRT(monthsBack);
 }, [chargePeriod]);

 const filteredCharges = useMemo(() => {
   const term = deferredChargeSearch.trim().toLowerCase();
   let out = charges;
   if (chargeFilter !== 'Todos') {
     out = out.filter((c) => c.filterStatus === chargeFilter);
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
   () => filteredCharges.filter((c) => c._source === 'charge' && c._canMarkPaid).map((c) => c.id),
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

 // Pagamento exige conferência individual de valor, método e evidência. A
 // seleção múltipla continua útil para lembretes, mas nunca dispara baixas em
 // massa com dados presumidos.
 const handleBulkMarkPaid = () => {
   const ids = Array.from(selectedChargeIds);
   if (ids.length === 0) return;
   if (ids.length !== 1) {
     toast.info('A baixa exige conferência individual. Selecione uma cobrança por vez.');
     return;
   }
   handleMarkAsPaid(ids[0]);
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
   const remaining = new Set(ids);
   confirmAction(`Enviar lembrete para ${formatCount(ids.length, "cobrança", "cobranças")}?`, async () => {
     const results = await Promise.allSettled([...remaining].map(async id => {
       await notifyChargeMutation.mutateAsync(id);
       remaining.delete(id);
     }));
     if (results.some(result => result.status === "rejected")) throw new Error("Alguns lembretes falharam. Tente novamente para reenviar apenas os pendentes.");
     clearChargeSelection();
   }, { title: "Enviar lembretes", confirmLabel: "Enviar" });
 };

 const chargeStats = charges.reduce(
   (stats, charge) => {
     if (charge._includedInTotals === false) return stats;
     stats.paid += charge._paidAmount;
     stats.overdue += charge._lateAmount;
     stats.pending += charge._pendingAmount;
     stats.total += charge._paidAmount + charge._lateAmount + charge._pendingAmount;
     return stats;
   },
   { total: 0, paid: 0, overdue: 0, pending: 0 },
 );
 const markingPaidCharge = markingPaidChargeId
   ? realCharges.find((charge) => charge.id === markingPaidChargeId) ?? null
   : null;
 const receiptCharge = receiptChargeId
   ? realCharges.find((charge) => charge.id === receiptChargeId) ?? null
   : null;
 const processingTransfer = processingTransferId
   ? realTransfers.find((transfer) => transfer.id === processingTransferId) ?? null
   : null;

 // ====== SIDE PANEL (Cobrancas config / Reajuste) ======
 // ====== TAB: VISAO GERAL ======

 // ====== MAIN RETURN ======
 return (
 <div className="flex flex-col h-full min-w-0 bg-muted/50 font-sans relative overflow-hidden">
 {confirmationDialog}
 <RentalContractActionLauncher
 action={headerAction}
 contracts={headerAction === 'plan' ? configurableRentalContracts : activeContracts}
 onClose={() => setHeaderAction(null)}
 onSelect={handleHeaderContractSelected}
 />
 <RentalSettingsPanel
 selectedContract={selectedContract}
 activeModal={activeModal}
 setActiveModal={setActiveModal}
 settingsTab={settingsTab}
 setSettingsTab={setSettingsTab}
 formatCurrency={formatCurrency}
 utilityAccounts={utilityAccounts}
 utilityAccountsLoading={utilityAccountsLoading}
 updateUtilityAccountMutation={updateUtilityAccountMutation}
 reminderRules={reminderRules}
 reminderRulesLoading={reminderRulesLoading}
 updateReminderRuleMutation={updateReminderRuleMutation}
 deleteReminderRuleMutation={deleteReminderRuleMutation}
 runRemindersNowMutation={runRemindersNowMutation}
 setEditingRule={setEditingRule}
 setReminderRuleModalOpen={setReminderRuleModalOpen}
 editingPaymentForAccount={editingPaymentForAccount}
 setEditingPaymentForAccount={setEditingPaymentForAccount}
 paymentMethodDraft={paymentMethodDraft}
 setPaymentMethodDraft={setPaymentMethodDraft}
 utilityTypeLabel={utilityTypeLabel}
 utilityTypeIcon={utilityTypeIcon}
 rentalChargeConfig={rentalChargeConfig}
 rentalChargeConfigLoading={rentalChargeConfigLoading}
 chargesCount={realCharges.length}
 defaultAdminFeePct={defaultAdminFeePct}
 defaultLateFeePct={defaultLateFeePct}
 defaultMonthlyInterestPct={defaultMonthlyInterestPct}
 onOpenComposition={handleOpenRentalComposition}
 onLaunchUtilityCharge={handleLaunchUtilityCharge}
 onEditUtilityAccount={handleEditUtilityAccount}
 canSyncBundledBills={utilityAccounts.some((u) => u.billing_mode === 'BUNDLED' && u.status === 'ACTIVE')}
 onSyncBundledBills={rentalChargeConfig ? () => syncBundledBillsMutation.mutate(rentalChargeConfig.id) : undefined}
 syncBundledBillsPending={syncBundledBillsMutation.isPending}
 createRentalChargeConfigMutation={createRentalChargeConfigMutation}
 updateRentalChargeConfigMutation={updateRentalChargeConfigMutation}
 generateRentalChargesMutation={generateRentalChargesMutation}
 chargeConfigForm={chargeConfigForm}
 setChargeConfigForm={setChargeConfigForm}
 updateContractRatesMutation={updateContractRatesMutation}
 handleSaveContractRates={handleSaveContractRates}
 handleSaveChargeConfig={handleSaveChargeConfig}
 handleGenerateCharges={handleGenerateCharges}
 chargeConfigLocked={chargeConfigLocked}
 />
 {selectedContract && (
   <ReadjustContractPanel
     open={activeModal === 'reajuste'}
     onClose={() => setActiveModal('none')}
     contract={selectedContract}
     onCompleted={(updated) => {
       queryClient.setQueryData<Contract[]>(contractsKeys.list(tenantId), (current = []) =>
         current.map((contract) => (contract.id === updated.id ? updated : contract)),
       );
       void queryClient.invalidateQueries({ queryKey: contractsKeys.detail(updated.id, tenantId) });
       void queryClient.invalidateQueries({ queryKey: contractsKeys.list(tenantId) });
       void queryClient.invalidateQueries({ queryKey: contractsKeys.charges(updated.id, tenantId) });
       void queryClient.invalidateQueries({ queryKey: ["contracts", tenantId ?? "no-tenant", updated.id] });
       void queryClient.invalidateQueries({ queryKey: rentalChargeConfigKey(updated.id, tenantId) });
       void queryClient.invalidateQueries({ queryKey: ["rentals", tenantId ?? "no-tenant"] });
       setActiveModal('none');
     }}
   />
 )}

 {/* Creation Modals */}
 {activeModal === 'novaCobranca' && selectedContract && (
 <NovaCobrancaModal
 contract={selectedContract}
 onClose={() => setActiveModal('none')}
 />
 )}
 {markingPaidCharge && (
 <MarkPaidModal
 chargeId={markingPaidCharge.id}
 defaultAmount={chargeReceivableAmounts(markingPaidCharge).pending + chargeReceivableAmounts(markingPaidCharge).overdue}
 charge={markingPaidCharge}
 earlierOpenCharge={findEarlierOpenRentCharge(markingPaidCharge, realCharges)}
 onClose={() => setMarkingPaidChargeId(null)}
 onSave={async (chargeId, data) => {
   await markChargePaidMutation.mutateAsync({ chargeId, data });
   setSelectedChargeIds((current) => {
     const next = new Set(current);
     next.delete(chargeId);
     return next;
   });
 }}
 />
 )}
 {receiptCharge && selectedContract && (
 <ChargeReceiptModal
 charge={receiptCharge}
 payerName={selectedContract.client}
 contractDisplayID={selectedContract.display_id ?? selectedContract.id}
 onClose={() => setReceiptChargeId(null)}
 />
 )}
 {processingTransfer && (
 <ProcessRepasseModal
 transferId={processingTransfer.id}
 transfer={processingTransfer}
 onClose={() => setProcessingTransferId(null)}
 onProcess={async (transferId, evidence) => {
   await processTransferMutation.mutateAsync({ transferId, evidence });
 }}
 />
 )}
 <ConfirmDialog
 open={bulkApprovalOpen}
 title="Aprovar repasses selecionados"
 description={`Aprovar ${selectedTransferIds.size} repasse(s) com composição financeira conferida? O processamento bancário continuará individual e exigirá comprovante.`}
 confirmLabel="Aprovar selecionados"
 variant="warning"
 onCancel={() => setBulkApprovalOpen(false)}
 onConfirm={async () => {
   const ids = Array.from(selectedTransferIds).filter((id) =>
     repasses.some((repasse) => repasse.id === id && repasse.action === 'approve'),
   );
   for (const id of ids) {
     await approveTransferMutation.mutateAsync(id);
   }
   clearTransferSelection();
   setBulkApprovalOpen(false);
 }}
 />
 {activeModal === 'vincularConta' && selectedContract && (
 <UtilityAccountModal
 contract={selectedContract}
 account={editingUtilityAccount}
 rentalConfig={rentalChargeConfig}
 onConfigurePlan={handleOpenRentalComposition}
 onClose={() => {
   setEditingUtilityAccount(null);
   setActiveModal('none');
 }}
 />
 )}
 {showRentalComposition && selectedContract && (
 <BillingPlanWizard
 contractId={selectedContract.id}
 contractType="RENT"
 defaultMonthlyAmount={rentalChargeConfig ? rentalChargeConfig.monthly_amount / 100 : (selectedContract.value ?? 0)}
 defaultCondominiumCents={
   selectedContract.guarantee?.condominium_cents && selectedContract.guarantee.condominium_cents > 0
     ? selectedContract.guarantee.condominium_cents
     : Math.round((propertyForContract?.condominiumFee ?? 0) * 100)
 }
 defaultIptuMonthlyCents={
   selectedContract.guarantee?.iptu_monthly_cents && selectedContract.guarantee.iptu_monthly_cents > 0
     ? selectedContract.guarantee.iptu_monthly_cents
     : Math.round(((propertyForContract?.propertyTax ?? 0) / 12) * 100)
 }
 onClose={() => setShowRentalComposition(false)}
 onSaved={() => {
 queryClient.invalidateQueries({ queryKey: ["contracts", tenantId ?? "no-tenant", selectedContract.id, "rental-charge-config"] });
 queryClient.invalidateQueries({ queryKey: contractsKeys.charges(selectedContract.id, tenantId) });
 }}
 />
 )}
 {selectedContract && showTerminateModal && (
 <TerminateContractModal
   open={showTerminateModal}
   onClose={() => setShowTerminateModal(false)}
   contract={selectedContract}
   onCompleted={() => {
     queryClient.invalidateQueries({ queryKey: contractsKeys.all(tenantId) });
     queryClient.invalidateQueries({ queryKey: contractsKeys.charges(selectedContract.id, tenantId) });
     setView('list');
     setSelectedContract(null);
   }}
 />
 )}
 {selectedContract && selectedUtilityChargeAccount && (
 <UtilityChargeModal
 contract={selectedContract}
 account={selectedUtilityChargeAccount}
 accountLabel={utilityTypeLabel(selectedUtilityChargeAccount.type)}
 onClose={() => setUtilityChargeAccountId(null)}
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
 <RepasseAuditPanel
   auditTransfer={auditTransfer}
   onClose={() => setAuditTransferId(null)}
   perms={perms}
   approveTransferMutation={approveTransferMutation}
   processTransferMutation={processTransferMutation}
   resolveSentByLabel={resolveSentByLabel}
   handleApproveRepasse={handleApproveRepasse}
   handleProcessRepasse={handleProcessRepasse}
   handleDownloadRepasseReceipt={handleDownloadRepasseReceipt}
 />
 )}

 {auditCharge && (
 <ChargeAuditPanel
   auditCharge={auditCharge}
   onClose={() => setAuditChargeId(null)}
   perms={perms}
   notifyChargeMutation={notifyChargeMutation}
   resolveSentByLabel={resolveSentByLabel}
   handleSendChargeReminder={handleSendChargeReminder}
   handleMarkAsPaid={handleMarkAsPaid}
   formatCurrency={formatCurrency}
 />
 )}

 {view === 'detail' && selectedContract ? (
 <RentalDetailView
 selectedContract={selectedContract}
 perms={perms}
 detailTab={detailTab}
 setDetailTab={setDetailTab}
 setView={setView}
 setActiveModal={setActiveModal}
 setAuditContractId={setAuditContractId}
 setAuditLabel={setAuditLabel}
 openModal={openModal}
 handleTerminateContract={handleTerminateContract}
 terminateContractMutation={terminateContractMutation}
 formatCurrency={formatCurrency}
 tenantLead={tenantLead}
 propertyForContract={propertyForContract}
 ownerLead={ownerLead}
 chargeStats={chargeStats}
 charges={charges}
 financialHistory={financialHistory}
 utilityAccounts={utilityAccounts}
 utilityStats={utilityStats}
 utilityTypeLabel={utilityTypeLabel}
 utilityTypeIcon={utilityTypeIcon}
 handleRemoveUtilityAccount={handleRemoveUtilityAccount}
 onLaunchUtilityCharge={handleLaunchUtilityCharge}
 onEditUtilityAccount={handleEditUtilityAccount}
 deleteUtilityAccountMutation={deleteUtilityAccountMutation}
 adminFeePct={selectedAdminFeePct}
 filteredCharges={filteredCharges}
 hasActiveChargeFilter={hasActiveChargeFilter}
 clearChargeFilters={clearChargeFilters}
 selectedChargeIds={selectedChargeIds}
 visibleSelectableIds={visibleSelectableIds}
 allVisibleSelected={allVisibleSelected}
 toggleChargeSelected={toggleChargeSelected}
 toggleSelectAllVisible={toggleSelectAllVisible}
 clearChargeSelection={clearChargeSelection}
 handleBulkMarkPaid={handleBulkMarkPaid}
 handleBulkNotify={handleBulkNotify}
 chargeFilter={chargeFilter}
 setChargeFilter={setChargeFilter}
 chargeSearch={chargeSearch}
 setChargeSearch={setChargeSearch}
 chargeSortBy={chargeSortBy}
 setChargeSortBy={setChargeSortBy}
 chargePeriod={chargePeriod}
 setChargePeriod={setChargePeriod}
 setAuditChargeId={setAuditChargeId}
 handleMarkAsPaid={handleMarkAsPaid}
 handleViewChargeReceipt={setReceiptChargeId}
 handleSendChargeReminder={handleSendChargeReminder}
 realTransfers={realTransfers}
 repasses={repasses}
 filteredRepasses={filteredRepasses}
 handleDownloadRepasseReceipt={handleDownloadRepasseReceipt}
 approveTransferMutation={approveTransferMutation}
 processTransferMutation={processTransferMutation}
 setAuditTransferId={setAuditTransferId}
 resolveActorName={resolveActorName}
 repasseStatusFilter={repasseStatusFilter}
 setRepasseStatusFilter={setRepasseStatusFilter}
 repasseSearch={repasseSearch}
 setRepasseSearch={setRepasseSearch}
 repasseSortBy={repasseSortBy}
 setRepasseSortBy={setRepasseSortBy}
 repassePeriod={repassePeriod}
 setRepassePeriod={setRepassePeriod}
 hasActiveRepasseFilter={hasActiveRepasseFilter}
 clearRepasseFilters={clearRepasseFilters}
 selectedTransferIds={selectedTransferIds}
 selectableTransferIds={selectableTransferIds}
 allVisibleTransfersSelected={allVisibleTransfersSelected}
 toggleTransferSelected={toggleTransferSelected}
 toggleSelectAllTransfers={toggleSelectAllTransfers}
 clearTransferSelection={clearTransferSelection}
 handleBulkApproveRepasses={handleBulkApproveRepasses}
 handleApproveRepasse={handleApproveRepasse}
 handleProcessRepasse={handleProcessRepasse}
 handleSettleRepasseWithoutBalance={handleSettleRepasseWithoutBalance}
 />
 ) : (
 <RentalListView
 perms={perms}
 handleHeaderConfigurarPlano={handleHeaderConfigurarPlano}
 handleHeaderRegistrarConta={handleHeaderRegistrarConta}
 handleHeaderGerarRepasse={handleHeaderGerarRepasse}
 handleHeaderNovoContrato={handleHeaderNovoContrato}
 focusMode={focusMode}
 activeContracts={activeContracts}
 managedRentTotal={managedRentTotal}
 agencyAdminRevenue={agencyAdminRevenue}
 upcomingAdjustments={upcomingAdjustments}
 formatCurrency={formatCurrency}
 searchInput={searchInput}
 setSearchInput={setSearchInput}
 statusFilter={statusFilter}
 setStatusFilter={setStatusFilter}
 sortBy={sortBy}
 setSortBy={setSortBy}
 filteredContracts={filteredContracts}
 contractsLoading={contractsLoading}
 isMobile={isMobile}
 openModal={openModal}
 viewDetail={viewDetail}
 />
 )}

 {/* Audit Trail Panel */}
 {auditContractId && (
 <SharedAuditTrailPanel
 entityId={auditContractId}
 entityLabel={auditLabel}
 onClose={() => { setAuditContractId(null); setAuditLabel(''); }}
 getAuditLog={getAuditLog}
 />
 )}
 </div>
 );
}
