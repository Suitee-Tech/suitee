import { useState, useEffect, useRef, useCallback, type SetStateAction } from "react";
import { useLancamentoHandlers } from "./Finance/hooks/useLancamentoHandlers";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";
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
  Search,
  X,
  Inbox,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { ChargeReceiptModal } from "../components/ChargeReceiptModal";
import type { Transaction } from "../types/transaction";
import { useFinanceContext } from "../context/FinanceContext";
import { useContractsContext } from "../context/ContractsContext";
import { useEsteiraDeals } from "../hooks/useEsteiraDeals";
import { usePropertiesContext } from "../context/PropertiesContext";
import { useLeadsContext } from "../context/LeadsContext";
import { formatPropertyAddress } from "../data";
import { clsx } from "clsx";
import { toast } from "sonner";
import { TransactionEditModal } from "../components/TransactionEditModal";
import { NovaCobrancaModal } from "../components/NovaCobrancaModal";
import { MarkPaidModal } from "../components/MarkPaidModal";
import { ChargeDetailDrawer } from "../components/ChargeDetailDrawer";
import { CancelarCobrancaDialog } from "../components/CancelarCobrancaDialog";
import { ComissoesTab } from "./Finance/ComissoesTab";
import { ExportReportModal, ExportConfig } from "../components/ExportReportModal";
import { AuditTrailPanel as SharedAuditTrailPanel } from "../components/AuditTrailPanel";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ProcessRepasseModal } from "../components/ProcessRepasseModal";
import { useFinancialModals } from "../hooks/useFinancialModals";
import { TransactionDetailSlideover } from "./Finance/TransactionDetailSlideover";
import { invoiceService } from "../services/invoice.service";
import { brokerService } from "../services/broker.service";
import { tenantFinancialSettingsService } from "../services/tenantFinancialSettings.service";
import { commissionRulesService } from "../services/commissionRules.service";
import { financialPreviewService, type FinancialPreview } from "../services/financialPreview.service";
import { FINANCE_AREA_BY_PATH, FINANCE_AREA_TABS, isFinanceModule } from "./Finance/navigation";
import { discountSummaryFromSalePlan, paymentPlanLabelFromPreview } from "./Finance/formatters";
import { saleBillingPlanService } from "../services/saleBillingPlan.service";
import { rentalChargeConfigService } from "../services/rentalChargeConfig.service";
import { Charge } from "../services/charge.service";
import { Button } from "../ui/button";
import { PageHeader } from "../ui/page-header";
import { useFocusMode } from "../context/FocusModeContext";
import { useAuditLogContext } from "../context/AuditLogContext";
import { useAuth } from "../context/AuthContext";
import { mapInvoiceToTransaction } from "./Finance/presentation";
import {
  allocateManualCommissionCents,
  calculateManualCommissionDistribution,
  payableBrokerCommissionEntries,
  type ManualPostingAttempt,
} from "./Finance/manualPosting";
import { CobrancasSection } from "./Finance/CobrancasSection";
import { RepassesSection } from "./Finance/RepassesSection";
import { ContasSection } from "./Finance/ContasSection";
import { ConciliacaoSection } from "./Finance/ConciliacaoSection";
import { SettleLancamentoModal, type SettleLancamentoTarget } from "../components/lancamentos/SettleLancamentoModal";
import { resolveReceivableAction } from "../lib/finance/receivableAction";
import FinanceDashboard from "./FinanceDashboard";
import { chargeReceivableAmounts } from "../lib/finance/economicRecords";
import { findEarlierOpenRentCharge } from "../lib/finance/chargeOrder";
import { LancamentosTab } from "./Finance/components/LancamentosTab";

export function Finance() {
  const { user } = useAuth();
  const activeTenantID = user?.current_company_id ?? "";
  const { contracts } = useContractsContext();
  const { deals } = useEsteiraDeals();
  const { properties } = usePropertiesContext();
  const { leads } = useLeadsContext();
  const {
    addTransactionBatch,
    transactions: contextTransactions,
    refetchTransactions,
    charges,
    addCharge,
    markChargePaid,
    updateCharge,
    cancelCharge,
    reverseCharge,
    notifyCharge,
    transfers,
    approveTransfer,
    processTransfer,
  } = useFinanceContext();
  const { focusMode } = useFocusMode();
  // Estado centralizado dos modais do Financeiro (hook compartilhado).
  const {
    state: modalState,
    confirm: confirmDialog,
    openConfirm,
    closeConfirm,
    openExport: openExportModal,
    openAudit: openAuditModal,
    openProcessRepasse,
    openReceipt: openReceiptModal,
    close: closeAnyModal,
  } = useFinancialModals();
  const navigate = useNavigate();
  const [financeSearchParams] = useSearchParams();
  const { getAuditLog, appendAuditLogEntry } = useAuditLogContext();
  // Phase 6 — real-data sources que substituem o hardcoded em participantes:
  //  - brokers: dropdown de nomes que existem mesmo no CRM
  //  - commissionRulesByRole: % padrão por role (captador/visitador/fechamento)
  //  - tenantDefaults: % padrão de comissão SALE/RENT (substitui 6/100 chumbado)
  const [brokers, setBrokers] = useState<Array<{ id: string; name: string }>>([]);
  const [commissionRulesByRole, setCommissionRulesByRole] = useState<Record<string, number>>({});
  const [tenantDefaults, setTenantDefaults] = useState<{ rent: number; sale: number; adminFeePct: number }>({ rent: 100, sale: 6, adminFeePct: 0 });

  useEffect(() => {
    (async () => {
      try {
        const [brokerList, rules, settings] = await Promise.all([
          brokerService.getAll().then((res: any) => (res.data?.data ?? [])).catch(() => []),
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
            adminFeePct: settings.admin_fee_pct ?? 0,
          });
        }
      } catch (err) {
        // Silently degrade — UI ainda funciona com defaults locais e
        // sem dropdown popular de brokers.
        console.warn('Finance: failed to load empresa defaults', err);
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

  // Deduplicate: contextTransactions (from /transactions) take precedence over apiTransactions (from /invoices)
  const mergedMap = new Map<string, Transaction>();
  contextTransactions.forEach(t => mergedMap.set(t.id, t));
  apiTransactions.forEach(t => { if (!mergedMap.has(t.id)) mergedMap.set(t.id, t); });
  const transactions = Array.from(mergedMap.values());


  // Filtros consolidados — search/status/dropdown/date range agrupados
  // em um reducer único (state.ts). Reduz o churn de re-renders e elimina
  // bugs de "filtro X não limpa quando filtro Y muda".
  const [filters, filtersDispatch] = useFinanceFilters();
  const financeParams = useParams();
  const requestedFinanceModule = financeSearchParams.get("module");
  // Módulo ativo: rota tem prioridade; senão `?module=`; senão overview.
  const routeModule = FINANCE_AREA_BY_PATH[financeParams?.module ?? ""];
  const activeModule: FinanceModule =
    routeModule ?? (isFinanceModule(requestedFinanceModule) ? requestedFinanceModule : "overview");

  useEffect(() => {
    if (isFinanceModule(requestedFinanceModule) && requestedFinanceModule !== filters.module) {
      filtersDispatch({ type: "SET_MODULE", module: requestedFinanceModule });
    }
  }, [filters.module, filtersDispatch, requestedFinanceModule]);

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
  // Baixa padronizada de lançamento manual (método + data + comprovante).
  const [settleLancamento, setSettleLancamento] = useState<SettleLancamentoTarget | null>(null);
  // Charge receipt modal — opens the cupom-fiscal-style receipt for a
  // generated charge. The id lookup against the live `charges` array
  // keeps the receipt in sync with any status change (e.g. PAID).
  // Charge receipt modal — estado centralizado no useFinancialModals.
  const receiptChargeId = modalState.modal === "receipt" ? modalState.chargeId : null;
  const setReceiptChargeId = useCallback((next: string | null) => {
    if (next) openReceiptModal(next);
    else closeAnyModal();
  }, [openReceiptModal, closeAnyModal]);

  // Edit Modal — tx + mode são sempre setados/limpos juntos.
  const [editing, setEditing] = useState<{ tx: Transaction; mode: 'cobranca' | 'repasse' } | null>(null);

  // Modal de nova cobrança. O repasse não possui criação avulsa: ele nasce da
  // liquidação canônica de cobrança/recebimento.
  const [showNovaCobranca, setShowNovaCobranca] = useState(false);

  // Mark Charge Paid Modal — id + form sempre abertos juntos.
  const [markingPaid, setMarkingPaid] = useState<{ chargeId: string; defaultAmount: number; charge?: Charge } | null>(null);

  // Novos: drawer/edit/cancel/QR dirigidos por id contra a lista live de
  // charges. Manter id (não objeto) evita estado obsoleto após optimistic
  // update — o lookup contra `charges` reflete sempre o estado mais novo.
  const [selectedChargeId, setSelectedChargeId] = useState<string | null>(null);
  const [editingChargeId, setEditingChargeId] = useState<string | null>(null);
  const [cancellingChargeId, setCancellingChargeId] = useState<string | null>(null);

  // Export Modal — estado centralizado no useFinancialModals (mantém nome/assinatura).
  const exportConfig = modalState.modal === "export" ? modalState.config : null;
  const setExportConfig = useCallback((next: SetStateAction<ExportConfig | null>) => {
    const config = typeof next === "function" ? null : next;
    if (config) openExportModal(config);
    else closeAnyModal();
  }, [openExportModal, closeAnyModal]);

  // Trilha de auditoria — entityId + label sempre setados/limpos juntos.
  const audit = modalState.modal === "audit" ? { entityId: modalState.entityId, label: modalState.label } : null;
  const setAudit = useCallback((next: SetStateAction<{ entityId: string; label: string } | null>) => {
    const value = typeof next === "function" ? null : next;
    if (value) openAuditModal(value.entityId, value.label);
    else closeAnyModal();
  }, [openAuditModal, closeAnyModal]);

  // Draft do Lançamento — formulário da aba Lançamentos & Comissões.
  // Reducer único valida shape via LancamentoSchema (Zod) no restore.
  const [draft, draftDispatch] = useLancamentoDraft(tenantDefaults.sale);
  // Seq incremental para descartar respostas de auto-fill obsoletas quando o
  // operador troca de contrato/negócio rapidamente.
  const contractFetchSeq = useRef(0);
  const lancamentoTipo = draft.lancamentoTipo;
  const lancamentoOrigem = draft.lancamentoOrigem;
  const selectedContractId = draft.selectedContractId;
  const selectedBeneficiaryId = draft.selectedBeneficiaryId || '';
  const selectedBeneficiaryName = draft.selectedBeneficiaryName || '';
  const baseValue = draft.baseValue;
  const commissionPercent = draft.commissionPercent;
  const distributeCommission = draft.distributeCommission;
  const participants = draft.participants;
  const paymentPlanLabel = draft.paymentPlanLabel ?? '';
  const firstDueDate = draft.firstDueDate ?? '';
  const discountSummary = draft.discountSummary ?? '';
  // A imobiliária é o residual econômico automático da distribuição. Mesmo
  // que um preview/draft legado traga uma linha explícita, ela nunca deve ser
  // exibida nem enviada como contraparte de corretor.
  const commissionBrokerParticipants = payableBrokerCommissionEntries(participants);
  const commissionDistribution = calculateManualCommissionDistribution(
    commissionBrokerParticipants.map((participant) => participant.percent),
  );
  const payableCommissionParticipants = commissionBrokerParticipants.filter(
    (participant) => participant.percent > 0,
  );
  const loadingCommission = draft.loadingCommission || false;
  const commissionDataLoaded = draft.commissionDataLoaded || false;
  const commissionDataError = draft.commissionDataError;

  // Validation & Preview
  const [formTouched, setFormTouched] = useState<Record<string, boolean>>({});
  const [showPreview, setShowPreview] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const isRestoringRef = useRef(false);
  const manualPostingInFlightRef = useRef(false);
  const manualPostingAttemptRef = useRef<ManualPostingAttempt | null>(null);
  const [manualPostingSaving, setManualPostingSaving] = useState(false);

  useEffect(() => {
    manualPostingAttemptRef.current = null;
    manualPostingInFlightRef.current = false;
    setManualPostingSaving(false);
  }, [activeTenantID]);

  // Despachante central de ações sobre uma cobrança. Compartilhado entre row
  // actions, drawer e atalhos de tecla — fonte única evita divergência (e.g.
  // um lugar mostrar "Cancelar" para PAID e outro não). availableChargeActions
  // já filtra por status; este handler aqui é só roteamento.
  const handleChargeAction = useCallback(async (action: 'pay' | 'edit' | 'cancel' | 'notify' | 'receipt' | 'reverse', charge: Charge) => {
    switch (action) {
      case 'pay':
        // Estado renomeado num refactor anterior (markingPaidChargeId/markPaidForm
        // → markingPaid { chargeId, defaultAmount }) sem atualizar este handler.
        // O MarkPaidModal gerencia o próprio form internamente; só precisamos
        // passar o chargeId e o defaultAmount inicial.
        {
          const amounts = chargeReceivableAmounts(charge);
          setMarkingPaid({ chargeId: charge.id, defaultAmount: amounts.pending + amounts.overdue, charge });
        }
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
      case 'reverse':
        openConfirm({
          title: "Estornar cobrança paga?",
          description: `O estorno de "${charge.description || "Cobrança"}" reverte o recebimento na contabilidade e registra o motivo na trilha de auditoria. Esta ação não pode ser desfeita.`,
          variant: "danger",
          confirmLabel: "Confirmar estorno",
          input: {
            label: "Motivo do estorno",
            placeholder: "Ex.: pagamento duplicado ou devolvido pelo banco",
            required: true,
            minLength: 5,
          },
          onConfirm: async (reason) => {
            await reverseCharge(charge.id, (reason ?? "").trim());
            closeConfirm();
          },
        });
        break;
    }
  }, [closeConfirm, notifyCharge, openConfirm, reverseCharge]);

  const draftStorageKey = activeTenantID
    ? `${LANCAMENTO_STORAGE_KEY}:${activeTenantID}`
    : LANCAMENTO_STORAGE_KEY;

  // localStorage persistence for lançamento form — envelope versionado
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
    try { localStorage.setItem(draftStorageKey, JSON.stringify(envelope)); } catch { }
  }, [draft, draftStorageKey]);

  // Save draft on changes (debounced)
  useEffect(() => {
    const hasData = selectedContractId || baseValue > 0 || participants.length > 0 || selectedBeneficiaryId;
    if (hasData) {
      const t = setTimeout(saveDraft, 500);
      return () => clearTimeout(t);
    }
  }, [saveDraft, selectedContractId, baseValue, participants, selectedBeneficiaryId]);

  // Restore draft on mount / company switch
  useEffect(() => {
    const raw = localStorage.getItem(draftStorageKey);
    if (!raw) return;
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch {
      localStorage.removeItem(draftStorageKey);
      return;
    }
    const envelope = LancamentoDraftEnvelopeSchema.safeParse(parsed);
    if (!envelope.success) {
      // Faltou _version ou shape do payload mudou. Descarta sem aplicar
      // valores quebrados, mas avisa o operador.
      localStorage.removeItem(draftStorageKey);
      toast.info('Rascunho antigo foi descartado');
      return;
    }
    const { _savedAt, payload } = envelope.data;
    if (Date.now() - _savedAt > DRAFT_TTL_MS) {
      localStorage.removeItem(draftStorageKey);
      return;
    }
    const hasData =
      payload.selectedContractId ||
      payload.baseValue > 0 ||
      payload.participants.length > 0 ||
      payload.selectedBeneficiaryId;
    if (!hasData) return;
    isRestoringRef.current = true;
    draftDispatch({ type: 'RESTORE', draft: payload });
    toast.info('Rascunho restaurado', {
      description: 'Um lançamento em andamento foi recuperado automaticamente.',
      action: {
        label: 'Descartar',
        onClick: () => {
          localStorage.removeItem(draftStorageKey);
          draftDispatch({ type: 'CLEAR', commissionPercent: tenantDefaults.sale });
          setFormTouched({});
        },
      },
    });
    setTimeout(() => { isRestoringRef.current = false; }, 100);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftStorageKey]);

  const clearDraft = () => {
    try { localStorage.removeItem(draftStorageKey); } catch { }
  };

  const markTouched = (field: string) => setFormTouched(prev => ({ ...prev, [field]: true }));

  const getFormErrors = () => {
    const errors: Record<string, string> = {};
    if (!selectedContractId) errors.contractId = 'Selecione um contrato';
    if (!baseValue || baseValue <= 0) errors.baseValue = 'Informe um valor maior que zero';

    // Validações específicas para comissão avulsa (lancamentoTipo === 'comissao')
    if (lancamentoTipo === 'comissao') {
      // Contrato de origem deve ser compatível com a origem selecionada (venda/locação)
      if (selectedContractId) {
        const contract = contracts.find(c => c.id === selectedContractId);
        const deal = deals.find(d => d.id === selectedContractId);
        const effectiveType = contract?.type || deal?.type?.toLowerCase();
        if (effectiveType && effectiveType !== lancamentoOrigem) {
          errors.contractId = `Este contrato é de ${effectiveType === 'venda' ? 'venda' : 'locação'}, mas a origem selecionada é ${lancamentoOrigem === 'venda' ? 'venda' : 'locação'}. Altere a origem ou selecione outro contrato.`;
        }
      }
      if (!selectedBeneficiaryId) errors.beneficiary = 'Selecione o corretor/parceiro beneficiário';
      if (commissionPercent <= 0 && selectedBeneficiaryId) errors.commissionPercent = 'Informe um percentual de comissão maior que zero';
      if (commissionDataError) errors.commissionData = 'Dados de comissionamento não foram carregados corretamente';
    }

    if (lancamentoTipo === 'recebimento' && lancamentoOrigem === 'venda') {
      if (!Number.isFinite(commissionPercent) || commissionPercent < 0 || commissionPercent > 100) {
        errors.commissionPercent = 'Informe uma comissão total entre 0% e 100%';
      }
    }

    if (lancamentoTipo === 'recebimento' && distributeCommission) {
      if (commissionDistribution.invalid) {
        errors.distribution = 'Cada percentual da distribuição deve estar entre 0% e 100%';
      } else if (commissionDistribution.overallocated) {
        errors.distribution = 'A soma destinada aos corretores não pode passar de 100%';
      }
      if (commissionDataError) errors.commissionData = 'Dados de comissionamento não foram carregados corretamente';
    }
    return errors;
  };

  const formErrors = getFormErrors();
  const hasErrors = Object.keys(formErrors).length > 0;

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
  const isRentReceipt = lancamentoTipo === 'recebimento' && lancamentoOrigem === 'locacao';

  const {
    handleOrigemChange,
    handleContractChange,
    handleBeneficiaryChange,
    handleParticipantPercentChange,
    handleParticipantBrokerChange,
    handleParticipantRoleChange,
    handleAddParticipant,
    handleRemoveParticipant,
    handleManualPosting,
  } = useLancamentoHandlers({
    contracts,
    deals,
    brokers,
    activeTenantID,
    tenantDefaults,
    commissionRulesByRole,
    lancamentoTipo,
    lancamentoOrigem,
    selectedContractId,
    selectedBeneficiaryId,
    selectedBeneficiaryName,
    baseValue,
    commissionPercent,
    distributeCommission,
    participants,
    paymentPlanLabel,
    firstDueDate,
    commissionDataError,
    payableCommissionParticipants,
    commissionDistribution,
    totalCommissionValue,
    isRentReceipt,
    foundContract,
    foundDeal,
    contractFetchSeq,
    manualPostingInFlightRef,
    manualPostingAttemptRef,
    draftDispatch,
    filtersDispatch,
    setFormTouched,
    setShowPreview,
    setManualPostingSaving,
    markTouched,
    clearDraft,
    appendAuditLogEntry,
    addTransactionBatch,
  });

  const totalCommissionPreviewCents = Math.max(0, Math.round(totalCommissionValue * 100));
  const commissionAllocationPreview = commissionDistribution.invalid || commissionDistribution.overallocated
    ? { brokerPoolCents: 0, brokerCents: [] as number[], agencyCents: 0 }
    : allocateManualCommissionCents(
      totalCommissionPreviewCents,
      distributeCommission ? payableCommissionParticipants.map((participant) => participant.percent) : [],
    );
  const ownerSalePreviewCents = Math.max(0, Math.round(baseValue * 100) - totalCommissionPreviewCents);
  const baseCentsForPreview = Math.round(baseValue * 100);
  const adminFeePreviewCents = isRentReceipt
    ? Math.round(baseCentsForPreview * (tenantDefaults.adminFeePct / 100))
    : 0;
  // A corretagem da locação é congelada na assinatura e financiada automaticamente
  // na baixa; o repasse exibido aqui é o valor antes da intermediação.
  const ownerRentPreviewCents = Math.max(0, baseCentsForPreview - adminFeePreviewCents);






  /**
   * Ponto único de "registrar recebimento/baixa" no módulo: qualquer entrada do
   * painel (detalhe do lançamento, tabela de cobranças/lançamentos) resolve a
   * mesma UX por origem — cobrança abre o painel de baixa de cobrança e as
   * demais origens abrem a baixa padronizada de lançamento (método + data +
   * comprovante + observação). Nenhuma origem cai em AlertDialog de status.
   */
  const handleRegisterPayment = (tx: any, defaultAmount?: number) => {
    const action = resolveReceivableAction(tx, {
      defaultAmount,
      readOnly: activeModule === 'repasses',
    });
    if (action.kind === 'blocked') {
      // Sem baixa possível: orienta em vez de abrir painel ou diálogo.
      toast.warning(
        action.reason === 'read-only'
          ? 'Registros a apurar são somente leitura. Concilie a origem antes de movimentar valores.'
          : 'Esta fatura é uma projeção sem cobrança vinculada. Concilie a origem em Conciliação antes de dar baixa.',
      );
      return;
    }
    if (action.kind === 'charge') {
      // Cobrança é o agregado canônico — mesma baixa para a linha de cobrança e
      // para a projeção de fatura vinculada a ela. Passa `charge` completa para
      // o MarkPaidModal exibir a prévia de distribuição ("Destinos do valor").
      const targetCharge = charges.find((c: Charge) => c.id === action.chargeId);
      setMarkingPaid({ chargeId: action.chargeId, defaultAmount: action.defaultAmount, charge: targetCharge });
      setSelectedTransaction(null);
      return;
    }
    // Lançamento independente: baixa padronizada (método + data + comprovante +
    // observação) no painel lateral. Antes a origem "invoice" abria um
    // AlertDialog que só trocava o status, sem capturar a evidência do
    // pagamento — a mesma ação tinha duas UX no módulo.
    setSettleLancamento({
      id: action.id,
      type: action.type,
      description: action.description,
      value: action.value,
    });
  };

  return (
    <div className="flex flex-col min-h-full bg-muted/50 font-sans relative">
      <div className="flex-none px-6 lg:px-8 py-4 border-b border-border bg-card sticky top-0 z-10 space-y-4">
        <PageHeader
          title="Visão financeira"
          description="Análise, geração e gestão do ciclo financeiro"
        >
          <Button variant="outline" size="sm" onClick={() => navigate('/financeiro/lancamentos')}>
            <Inbox className="w-4 h-4" /> Abrir lançamentos
          </Button>
        </PageHeader>
        <div className="flex bg-muted p-1 rounded-xl border border-border overflow-x-auto max-w-full w-fit" role="tablist" aria-label="Módulos financeiros">
          {FINANCE_AREA_TABS.map(tab => (
              <button
                key={tab.id}
                role="tab"
                aria-selected={activeModule === tab.id}
                onClick={() => navigate(tab.path)}
                className={clsx(
                  "px-4 py-2 text-sm font-bold rounded-lg transition-all whitespace-nowrap",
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

      <div className="flex-1 p-5 lg:p-6 space-y-4">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeModule}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
          >
            {activeModule === 'overview' && <FinanceDashboard embedded />}
            {activeModule === 'lancamentos' && (
              <LancamentosTab
                focusMode={focusMode}
                contracts={contracts}
                deals={deals}
                transactions={transactions}
                brokers={brokers}
                tenantDefaults={tenantDefaults}
                navigate={navigate}
                lancamentoTipo={lancamentoTipo}
                lancamentoOrigem={lancamentoOrigem}
                selectedContractId={selectedContractId}
                selectedBeneficiaryId={selectedBeneficiaryId}
                selectedBeneficiaryName={selectedBeneficiaryName}
                baseValue={baseValue}
                commissionPercent={commissionPercent}
                distributeCommission={distributeCommission}
                paymentPlanLabel={paymentPlanLabel}
                firstDueDate={firstDueDate}
                discountSummary={discountSummary}
                loadingCommission={loadingCommission}
                commissionDataLoaded={commissionDataLoaded}
                commissionDataError={commissionDataError}
                commissionBrokerParticipants={commissionBrokerParticipants}
                commissionDistribution={commissionDistribution}
                payableCommissionParticipants={payableCommissionParticipants}
                totalCommissionValue={totalCommissionValue}
                commissionAllocationPreview={commissionAllocationPreview}
                ownerSalePreviewCents={ownerSalePreviewCents}
                isRentReceipt={isRentReceipt}
                adminFeePreviewCents={adminFeePreviewCents}
                ownerRentPreviewCents={ownerRentPreviewCents}
                formTouched={formTouched}
                formErrors={formErrors}
                hasErrors={hasErrors}
                showPreview={showPreview}
                shakeKey={shakeKey}
                manualPostingSaving={manualPostingSaving}
                lancDateFrom={lancDateFrom}
                lancDateTo={lancDateTo}
                draftDispatch={draftDispatch}
                filtersDispatch={filtersDispatch}
                setFormTouched={setFormTouched}
                setShowPreview={setShowPreview}
                setShakeKey={setShakeKey}
                clearDraft={clearDraft}
                markTouched={markTouched}
                handleOrigemChange={handleOrigemChange}
                handleContractChange={handleContractChange}
                handleBeneficiaryChange={handleBeneficiaryChange}
                handleParticipantPercentChange={handleParticipantPercentChange}
                handleParticipantBrokerChange={handleParticipantBrokerChange}
                handleParticipantRoleChange={handleParticipantRoleChange}
                handleAddParticipant={handleAddParticipant}
                handleRemoveParticipant={handleRemoveParticipant}
                handleManualPosting={handleManualPosting}
                selectedContract={selectedContract}
              />
            )}
            {activeModule === 'cobrancas' && (
              <CobrancasSection
                charges={charges}
                contracts={contracts}
                transactions={transactions}
                focusMode={focusMode}
                loadingInvoices={loadingInvoices}
                activeTab={activeTab}
                cobrancaSearch={cobrancaSearch}
                cobrancaStatusFilter={cobrancaStatusFilter}
                cobrancaStatusOpen={cobrancaStatusOpen}
                filtersDispatch={filtersDispatch}
                navigate={navigate}
                onRegisterPayment={handleRegisterPayment}
                setSelectedTransaction={setSelectedTransaction}
                setEditing={setEditing}
                setShowNovaCobranca={setShowNovaCobranca}
                setSelectedChargeId={setSelectedChargeId}
                setExportConfig={setExportConfig}
                setAudit={setAudit}
                handleChargeAction={handleChargeAction}
              />
            )}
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
            {activeModule === 'repasses' && (
              <RepassesSection
                transfers={transfers}
                contracts={contracts}
                leads={leads}
                transactions={transactions}
                focusMode={focusMode}
                loadingInvoices={loadingInvoices}
                repasseSearch={repasseSearch}
                repasseStatusFilter={repasseStatusFilter}
                repasseStatusOpen={repasseStatusOpen}
                filtersDispatch={filtersDispatch}
                approveTransfer={approveTransfer}
                processTransfer={processTransfer}
                openProcessRepasse={openProcessRepasse}
                setSelectedTransaction={setSelectedTransaction}
                setExportConfig={setExportConfig}
                setAudit={setAudit}
                openConfirm={openConfirm}
                closeConfirm={closeConfirm}
              />
            )}
            {activeModule === 'split_payouts' && <Navigate to="/financeiro/payouts" replace />}
            {activeModule === 'contas' && (
              <ContasSection
                contracts={contracts}
                selectedContractId={selectedContractId}
                focusMode={focusMode}
                contasSearch={contasSearch}
                filtersDispatch={filtersDispatch}
                setExportConfig={setExportConfig}
              />
            )}
            {activeModule === 'conciliacao' && (
              <ConciliacaoSection
                contracts={contracts}
                transactions={contextTransactions}
                charges={charges}
                transfers={transfers}
                focusMode={focusMode}
                conciliacaoSearch={conciliacaoSearch}
                conciliacaoStatusFilter={conciliacaoStatusFilter}
                conciliacaoStatusOpen={conciliacaoStatusOpen}
                filtersDispatch={filtersDispatch}
                setExportConfig={setExportConfig}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

		{/* Slide-over Detail Modal for Cobranças */}
		<TransactionDetailSlideover
			transaction={selectedTransaction}
			isExpanded={isExpanded}
			onToggleExpand={toggleExpand}
			onClose={() => setSelectedTransaction(null)}
			title={activeModule === 'repasses' ? 'Detalhes do repasse' : 'Detalhes da movimentação'}
			canRegisterPayment={activeModule === 'repasses' ? false : undefined}
			operationalNotice={activeModule === 'repasses'
				? 'A apurar: este registro legado não possui vínculo econômico confiável e permanece somente leitura até a conciliação da origem.'
				: undefined}
			onRegisterPayment={handleRegisterPayment}
		/>

      {settleLancamento && (
        <SettleLancamentoModal
          lancamento={settleLancamento}
          onClose={() => setSettleLancamento(null)}
          onSaved={() => {
            setSettleLancamento(null);
            setSelectedTransaction(null);
            void refetchTransactions();
            void loadInvoices();
          }}
        />
      )}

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
          properties={properties}
          leads={leads}
          onClose={() => setShowNovaCobranca(false)}
          onSave={async (data) => {
            await addCharge(data as any);
            toast.success('Cobrança criada com sucesso');
          }}
        />
      )}

      {/* Mark Paid Modal */}
      {markingPaid && (
        <MarkPaidModal
          chargeId={markingPaid.chargeId}
          defaultAmount={markingPaid.defaultAmount || 0}
          charge={markingPaid.charge}
          earlierOpenCharge={findEarlierOpenRentCharge(markingPaid.charge, charges)}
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
              if (action !== 'notify' && action !== 'receipt') {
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
              discount_scope: live.discount_scope,
              // Preserva a composição econômica e os metadados de link ativo na
              // edição — evita suprimir o aviso de invalidação do link.
              line_items: live.line_items,
              payment_url: live.payment_url,
              stale_payment_link: live.stale_payment_link,
              payment_link_state: live.payment_link_state,
              is_sandbox: live.is_sandbox,
            }}
            contracts={contracts}
            properties={properties}
            leads={leads}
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
            chargeId={live.id}
            hasActivePaymentLink={Boolean(live.payment_url && !live.stale_payment_link)}
            supportsRemoteCancel={live.gateway_context?.supports_remote_cancel}
            providerName={live.payment_provider}
            isSandbox={live.is_sandbox}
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

      {/* Export Report Modal */}
      {exportConfig && (
        <ExportReportModal
          config={exportConfig}
          onClose={() => setExportConfig(null)}
        />
      )}

      {/* Audit Trail Panel */}
      {audit && (
        <SharedAuditTrailPanel
          entityId={audit.entityId === '__all__' ? undefined : audit.entityId}
          entityLabel={audit.label}
          onClose={() => setAudit(null)}
          getAuditLog={getAuditLog}
        />
      )}

      {/* Confirm Dialog */}
      <ConfirmDialog
        open={!!confirmDialog}
        title={confirmDialog?.title ?? ""}
        description={confirmDialog?.description ?? ""}
        confirmLabel={confirmDialog?.confirmLabel}
        variant={confirmDialog?.variant}
        doubleConfirm={confirmDialog?.doubleConfirm}
        doubleConfirmLabel={confirmDialog?.doubleConfirmLabel}
        input={confirmDialog?.input}
        onConfirm={confirmDialog?.onConfirm ?? (() => {})}
        onCancel={closeConfirm}
      />

      {/* Processar repasse (com upload de comprovante — fluxo externo) */}
      {modalState.modal === "processRepasse" && (
        <ProcessRepasseModal
          transferId={modalState.transferId}
          transfer={modalState.transfer}
          onClose={closeAnyModal}
          onProcess={async (transferId, evidence) => {
            await processTransfer(transferId, evidence);
            closeAnyModal();
            toast.success("Repasse processado", { description: "Comprovante registrado no Trilha de auditoria." });
          }}
        />
      )}
    </div>
  );
}
