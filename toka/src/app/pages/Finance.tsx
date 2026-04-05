import { useState, useEffect, useRef, useCallback } from "react";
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
import { useCRM, Transaction } from "../context/CRMContext";
import { ContractStatus } from "../types";
import { clsx } from "clsx";
import { toast } from "sonner";
import { TransactionEditModal } from "../components/TransactionEditModal";
import { NovaCobrancaModal } from "../components/NovaCobrancaModal";
import { NovoRepasseModal } from "../components/NovoRepasseModal";
import { MarkPaidModal } from "../components/MarkPaidModal";
import { ExportReportModal, ExportConfig } from "../components/ExportReportModal";
import { AuditTrailPanel } from "../components/AuditTrailPanel";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { invoiceService } from "../services/invoice.service";
import { Invoice, InvoiceStatus } from "../types";
import { Charge, CreateChargeDTO, MarkPaidDTO } from "../services/charge.service";
import { OwnerTransfer, CreateTransferDTO } from "../services/transfer.service";
import { EmptyState } from "../components/ui/EmptyState";
import { useFocusMode } from "../context/FocusModeContext";

const StatusBadge = ({ status, isVia }: { status: string, isVia?: string }) => {
  let bg = "bg-slate-50";
  let text = "text-slate-600";
  let border = "border-slate-200";
  let icon = null;

  if (status === 'Pendente' || status === InvoiceStatus.ISSUED) {
    bg = "bg-amber-50";
    text = "text-amber-700";
    border = "border-amber-200";
    icon = <Clock className="w-3 h-3 mr-1" />;
  } else if (status === 'Pago' || status === 'Concluído' || status === InvoiceStatus.PAID) {
    bg = "bg-emerald-50";
    text = "text-emerald-700";
    border = "border-emerald-200";
    icon = <CheckCircle2 className="w-3 h-3 mr-1" />;
  } else if (status === 'Em Atraso' || status === InvoiceStatus.OVERDUE) {
    bg = "bg-rose-50";
    text = "text-rose-700";
    border = "border-rose-200";
  }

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
    charges, overdueCharges, addCharge, markChargePaid,
    transfers, addTransfer, approveTransfer, processTransfer
  } = useCRM();
  const { focusMode } = useFocusMode();
  const [isExpanded, setIsExpanded] = useState(false);
  const toggleExpand = useCallback(() => setIsExpanded(prev => !prev), []);

  const [apiTransactions, setApiTransactions] = useState<Transaction[]>([]);
  // const [loadingInvoices, setLoadingInvoices] = useState(false);

  useEffect(() => {
    loadInvoices();
  }, []);

  const loadInvoices = async () => {
    try {
      // setLoadingInvoices(true);
      const invoices = await invoiceService.list();
      const mapped = invoices.map(mapInvoiceToTransaction);
      setApiTransactions(mapped);
    } catch (error) {
      console.error("Failed to load invoices", error);
      toast.error("Erro ao carregar faturas");
    } finally {
      // setLoadingInvoices(false);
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

  const [activeModule, setActiveModule] = useState<'cobrancas' | 'repasses' | 'contas' | 'conciliacao' | 'lancamentos'>('cobrancas');
  const [activeTab, setActiveTab] = useState('todas');
  const [selectedTransaction, setSelectedTransaction] = useState<any>(null);
  // const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);

  // Functional Filters
  const [cobrancaSearch, setCobrancaSearch] = useState('');
  const [cobrancaStatusFilter, setCobrancaStatusFilter] = useState('Todos');
  const [cobrancaStatusOpen, setCobrancaStatusOpen] = useState(false);
  const [repasseSearch, setRepasseSearch] = useState('');
  const [repasseStatusFilter, setRepasseStatusFilter] = useState('Todos');
  const [repasseStatusOpen, setRepasseStatusOpen] = useState(false);
  const [conciliacaoSearch, setConciliacaoSearch] = useState('');
  const [conciliacaoStatusFilter, setConciliacaoStatusFilter] = useState('Todos');
  const [conciliacaoStatusOpen, setConciliacaoStatusOpen] = useState(false);
  const [contasSearch, setContasSearch] = useState('');

  // Edit Modal
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [editMode, setEditMode] = useState<'cobranca' | 'repasse'>('cobranca');

  // Nova Cobrança Modal
  const [showNovaCobranca, setShowNovaCobranca] = useState(false);
  const [novaCobrancaForm, setNovaCobrancaForm] = useState<Partial<CreateChargeDTO>>({});
  const [savingCobranca, setSavingCobranca] = useState(false);

  // Novo Repasse Modal
  const [showNovoRepasse, setShowNovoRepasse] = useState(false);
  const [novoRepasseForm, setNovoRepasseForm] = useState<Partial<CreateTransferDTO>>({});
  const [savingRepasse, setSavingRepasse] = useState(false);

  // Mark Charge Paid Modal
  const [markingPaidChargeId, setMarkingPaidChargeId] = useState<string | null>(null);
  const [markPaidForm, setMarkPaidForm] = useState<MarkPaidDTO>({ payment_method: 'pix', paid_amount: 0 });

  // Export Modal
  const [exportConfig, setExportConfig] = useState<ExportConfig | null>(null);

  // Audit Trail
  const [auditEntityId, setAuditEntityId] = useState<string | null>(null);
  const [auditEntityLabel, setAuditEntityLabel] = useState<string>('');

  const [lancamentoTipo, setLancamentoTipo] = useState<'recebimento' | 'comissao'>('recebimento');
  const [lancamentoOrigem, setLancamentoOrigem] = useState<'venda' | 'locacao'>('venda');
  const [distributeCommission, setDistributeCommission] = useState(true);

  // Lançamentos Dynamic State
  const [selectedContractId, setSelectedContractId] = useState('');
  const [baseValue, setBaseValue] = useState<number>(0);
  const [commissionPercent, setCommissionPercent] = useState<number>(6);
  const [participants, setParticipants] = useState<any[]>([]);

  // Validation & Preview
  const [formTouched, setFormTouched] = useState<Record<string, boolean>>({});
  const [showPreview, setShowPreview] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const isRestoringRef = useRef(false);

  // Date range filter for lancamentos recentes
  const [lancDateFrom, setLancDateFrom] = useState('');
  const [lancDateTo, setLancDateTo] = useState('');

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

  // localStorage persistence for lancamento form
  const STORAGE_KEY = 'finance_lancamento_draft';

  const saveDraft = useCallback(() => {
    if (isRestoringRef.current) return;
    const draft = {
      lancamentoTipo,
      lancamentoOrigem,
      selectedContractId,
      baseValue,
      commissionPercent,
      distributeCommission,
      participants,
      _savedAt: Date.now(),
    };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(draft)); } catch { }
  }, [lancamentoTipo, lancamentoOrigem, selectedContractId, baseValue, commissionPercent, distributeCommission, participants]);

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
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw);
      // Only restore if less than 24h old
      if (draft._savedAt && Date.now() - draft._savedAt > 86400000) {
        localStorage.removeItem(STORAGE_KEY);
        return;
      }
      const hasData = draft.selectedContractId || draft.baseValue > 0 || (draft.participants && draft.participants.length > 0);
      if (!hasData) return;
      isRestoringRef.current = true;
      if (draft.lancamentoTipo) setLancamentoTipo(draft.lancamentoTipo);
      if (draft.lancamentoOrigem) setLancamentoOrigem(draft.lancamentoOrigem);
      if (draft.selectedContractId) setSelectedContractId(draft.selectedContractId);
      if (draft.baseValue) setBaseValue(draft.baseValue);
      if (draft.commissionPercent != null) setCommissionPercent(draft.commissionPercent);
      if (draft.distributeCommission != null) setDistributeCommission(draft.distributeCommission);
      if (draft.participants) setParticipants(draft.participants);
      toast.info('Rascunho restaurado', {
        description: 'Um lancamento em andamento foi recuperado automaticamente.',
        action: {
          label: 'Descartar',
          onClick: () => {
            localStorage.removeItem(STORAGE_KEY);
            setSelectedContractId('');
            setBaseValue(0);
            setParticipants([]);
            setFormTouched({});
          },
        },
      });
      setTimeout(() => { isRestoringRef.current = false; }, 100);
    } catch {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  const clearDraft = () => {
    try { localStorage.removeItem(STORAGE_KEY); } catch { }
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
    setLancamentoOrigem(origem);
    setSelectedContractId('');
    setBaseValue(0);
    setFormTouched({});
    setShowPreview(false);
    setCommissionPercent(origem === 'venda' ? 6 : 100);
    setParticipants([]);
  };

  const handleContractChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const cId = e.target.value;
    setSelectedContractId(cId);
    setShowPreview(false);
    markTouched('contractId');
    if (!cId) {
      setBaseValue(0);
      setParticipants([]);
      return;
    }

    const contract = contracts.find(c => c.id === cId);
    if (contract) {
      setBaseValue(contract.value || 0);
      setCommissionPercent(contract.commission_pct || 0);

      if (contract.type === 'venda') {
        setParticipants([
          { id: 1, role: 'Corretor Captador', name: 'João Corretor', percent: 20 },
          { id: 2, role: 'Corretor Atendente', name: 'Maria Silva', percent: 30 },
          { id: 3, role: 'Imobiliária Parceira', name: 'Nenhum', percent: 0 },
          { id: 4, role: 'Imobiliária (Retenção)', name: 'Imobiliária suitee', percent: 50 },
        ]);
      } else {
        setParticipants([
          { id: 1, role: 'Intermediação (1º Aluguel)', name: 'Imobiliária suitee', percent: 80 },
          { id: 2, role: 'Corretor Captador', name: 'João Corretor', percent: 10 },
          { id: 3, role: 'Corretor Atendente', name: 'Ana Souza', percent: 10 },
        ]);
      }
    }
  };

  const handleParticipantPercentChange = (id: number, newPercent: string) => {
    const val = parseFloat(newPercent) || 0;
    setParticipants(prev => prev.map(p => p.id === id ? { ...p, percent: val } : p));
  };

  const handleAddParticipant = () => {
    setParticipants([...participants, { id: Date.now(), role: 'Novo Participante', name: 'Selecione...', percent: 0 }]);
  };

  const handleRemoveParticipant = (id: number) => {
    setParticipants(prev => prev.filter(p => p.id !== id));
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
      <div className="flex items-center gap-3 bg-white p-3 rounded-xl border border-slate-200 group hover:border-slate-300 transition-colors">
        <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
          <Users className="w-4 h-4 text-slate-500" />
        </div>
        <div className="flex-1 min-w-0">
          <select className="w-full px-0 py-0 bg-transparent border-none text-sm font-medium text-slate-900 focus:outline-none focus:ring-0 cursor-pointer">
            <option>{name}</option>
            <option>Selecionar outro...</option>
          </select>
          <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider mt-0.5">{role}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="relative w-20">
            <input
              type="number"
              value={percent}
              onChange={(e) => handleParticipantPercentChange(id, e.target.value)}
              className="w-full pl-2 pr-6 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-sm text-center font-medium focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
            />
            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-medium">%</span>
          </div>
          <div className="w-28 text-right">
            <p className="text-sm font-bold text-slate-900">{formatCurrency(calculatedValue)}</p>
          </div>
          <button onClick={() => handleRemoveParticipant(id)} className="p-1.5 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors opacity-0 group-hover:opacity-100" title="Remover parte">
            <X className="w-3.5 h-3.5" />
          </button>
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
      { label: "Receitas Lancadas", value: formatCurrency(totalReceitas), icon: DollarSign, iconBg: "bg-emerald-100", iconColor: "text-emerald-600" },
      { label: "Comissoes Geradas", value: formatCurrency(totalComissoes), icon: TrendingDown, iconBg: "bg-primary-100", iconColor: "text-primary-600" },
      { label: "Pendentes", value: String(totalPendentes), icon: Clock, iconBg: "bg-amber-100", iconColor: "text-amber-600" },
      { label: "Contratos Ativos", value: String(contracts.length), icon: FileText, iconBg: "bg-slate-100", iconColor: "text-slate-600" },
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
                    <h3 className="text-base font-bold text-slate-900 mb-1">Fluxo de Lançamentos</h3>
                    <p className="text-sm text-slate-600">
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
                    <h2 className="text-2xl font-bold text-slate-900">Lancamentos e Comissoes</h2>
                    <span className="px-2.5 py-0.5 bg-slate-100 text-slate-600 text-xs font-bold rounded-full border border-slate-200">{transactions.length} lancamentos</span>
                  </div>
                  <p className="text-sm text-slate-500 mt-1">Gere recebimentos de contratos e distribua comissionamentos</p>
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
                  <div key={i} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                    <div className="flex items-center gap-3">
                      <div className={clsx("w-10 h-10 rounded-xl flex items-center justify-center", stat.iconBg)}>
                        <stat.icon className={clsx("w-5 h-5", stat.iconColor)} />
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">{stat.label}</p>
                        <p className="text-xl font-bold text-slate-900 mt-0.5">{stat.value}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Form Card */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {/* Form Header */}
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-primary-50 rounded-xl">
                {lancamentoTipo === 'recebimento' ? <DollarSign className="w-5 h-5 text-primary-600" /> : <TrendingDown className="w-5 h-5 text-primary-600" />}
              </div>
              <div>
                <h3 className="font-bold text-slate-900">
                  {lancamentoTipo === 'recebimento' ? 'Novo Recebimento' : 'Novo Comissionamento'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {lancamentoTipo === 'recebimento' ? 'Lance um recebimento vinculado a contrato' : 'Registre comissao para corretor ou parceiro'}
                </p>
              </div>
            </div>

            {/* Tipo Toggle */}
            <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                onClick={() => { setLancamentoTipo('recebimento'); setShowPreview(false); }}
                className={clsx(
                  "px-4 py-2 text-xs font-bold rounded-lg transition-all",
                  lancamentoTipo === 'recebimento' ? "bg-white text-primary-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
                )}
              >
                Recebimento
              </button>
              <button
                onClick={() => { setLancamentoTipo('comissao'); setShowPreview(false); }}
                className={clsx(
                  "px-4 py-2 text-xs font-bold rounded-lg transition-all",
                  lancamentoTipo === 'comissao' ? "bg-white text-primary-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
                )}
              >
                Comissao
              </button>
            </div>
          </div>

          <div className="p-6 space-y-6">
            {/* Section 1: Origem */}
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">Origem do Contrato</p>
              <div className="flex gap-3">
                <button
                  onClick={() => handleOrigemChange('venda')}
                  className={clsx(
                    "flex-1 py-2.5 rounded-xl text-sm font-bold transition-all border",
                    lancamentoOrigem === 'venda' ? "bg-primary-50 border-primary-200 text-primary-700" : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                  )}
                >
                  Venda de Imovel
                </button>
                <button
                  onClick={() => handleOrigemChange('locacao')}
                  className={clsx(
                    "flex-1 py-2.5 rounded-xl text-sm font-bold transition-all border",
                    lancamentoOrigem === 'locacao' ? "bg-primary-50 border-primary-200 text-primary-700" : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                  )}
                >
                  Locacao
                </button>
              </div>
            </div>

            {/* Section 2: Dados do formulario */}
            {lancamentoTipo === 'recebimento' ? (
              <>
                <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 space-y-4">
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Dados do Recebimento</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <motion.div
                      key={`contract-shake-${shakeKey}`}
                      animate={formTouched.contractId && formErrors.contractId && shakeKey > 0 ? { x: [0, -8, 8, -8, 8, -4, 4, 0] } : {}}
                      transition={{ duration: 0.4 }}
                    >
                      <label className="block text-sm font-medium text-slate-700 mb-1.5">
                        Contrato / Imovel <span className="text-rose-500">*</span>
                      </label>
                      <select
                        value={selectedContractId}
                        onChange={handleContractChange}
                        onBlur={() => markTouched('contractId')}
                        className={clsx(
                          "w-full px-3 py-2.5 bg-white border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
                          formTouched.contractId && formErrors.contractId
                            ? "border-rose-300 focus:ring-rose-600/20 focus:border-rose-600"
                            : "border-slate-200 focus:ring-primary-600/20 focus:border-primary-600"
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
                        <p className="text-[11px] text-rose-600 font-medium mt-1 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" /> {formErrors.contractId}
                        </p>
                      )}
                    </motion.div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1.5">Cliente Pagador</label>
                      <input type="text" className="w-full px-3 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-sm text-slate-500" disabled value={selectedContract?.client || ''} placeholder="Automatico ao selecionar contrato" />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <motion.div
                      key={`value-shake-${shakeKey}`}
                      animate={formTouched.baseValue && formErrors.baseValue && shakeKey > 0 ? { x: [0, -8, 8, -8, 8, -4, 4, 0] } : {}}
                      transition={{ duration: 0.4 }}
                    >
                      <label className="block text-sm font-medium text-slate-700 mb-1.5">
                        Valor Total (R$) <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="number"
                        value={baseValue || ''}
                        onChange={(e) => setBaseValue(Number(e.target.value) || 0)}
                        onBlur={() => markTouched('baseValue')}
                        placeholder="0,00"
                        className={clsx(
                          "w-full px-3 py-2.5 bg-white border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
                          formTouched.baseValue && formErrors.baseValue
                            ? "border-rose-300 focus:ring-rose-600/20 focus:border-rose-600"
                            : "border-slate-200 focus:ring-primary-600/20 focus:border-primary-600"
                        )}
                      />
                      {formTouched.baseValue && formErrors.baseValue && (
                        <p className="text-[11px] text-rose-600 font-medium mt-1 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" /> {formErrors.baseValue}
                        </p>
                      )}
                    </motion.div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1.5">
                        {lancamentoOrigem === 'venda' ? 'Parcelas' : 'Recorrencia'}
                      </label>
                      <select className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all">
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
                      <label className="block text-sm font-medium text-slate-700 mb-1.5">1o Vencimento</label>
                      <input type="date" className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all" />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">Categoria / Conta</label>
                    <select className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all">
                      <option>Receitas com Vendas</option>
                      <option>Receitas com Locacao</option>
                      <option>Taxas Administrativas</option>
                    </select>
                  </div>
                </div>

                {/* Commission Distribution Section */}
                <div className="bg-slate-50 rounded-xl border border-slate-200 overflow-hidden">
                  <button
                    onClick={() => setDistributeCommission(!distributeCommission)}
                    className="w-full flex items-center justify-between px-5 py-4 hover:bg-slate-100/50 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-primary-100 rounded-lg">
                        <Users className="w-4 h-4 text-primary-600" />
                      </div>
                      <div className="text-left">
                        <p className="text-sm font-bold text-slate-900">Distribuir Comissionamentos</p>
                        <p className="text-xs text-slate-500 mt-0.5">Gerar contas a pagar para corretores e parceiros</p>
                      </div>
                    </div>
                    <div className={clsx(
                      "w-10 h-6 rounded-full transition-colors relative cursor-pointer shrink-0",
                      distributeCommission ? "bg-primary-600" : "bg-slate-300"
                    )}>
                      <div className={clsx(
                        "absolute top-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform",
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
                        <div className="px-5 pb-5 space-y-4 border-t border-slate-200 pt-4">
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <label className="block text-xs font-medium text-slate-500 mb-1.5">Comissao Total (%)</label>
                              <div className="relative">
                                <input
                                  type="number"
                                  value={commissionPercent}
                                  onChange={(e) => setCommissionPercent(Number(e.target.value) || 0)}
                                  className="w-full pl-3 pr-8 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                                />
                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-medium">%</span>
                              </div>
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-slate-500 mb-1.5">Valor a Distribuir</label>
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
                              <div className="flex flex-col items-center justify-center py-6 text-center bg-white rounded-xl border border-dashed border-slate-200">
                                <Users className="w-8 h-8 text-slate-300 mb-2" />
                                <p className="text-sm text-slate-500">Selecione um contrato para carregar participantes</p>
                                <p className="text-xs text-slate-400 mt-0.5">ou adicione manualmente</p>
                              </div>
                            )}
                          </div>

                          {participants.length > 0 && (
                            <div className="bg-white rounded-xl border border-slate-200 p-3">
                              <div className="flex items-center justify-between text-xs mb-2">
                                <span className="font-medium text-slate-500">Distribuicao Total</span>
                                <span className={clsx("font-bold", totalDistribuido === 100 ? "text-emerald-600" : totalDistribuido > 100 ? "text-rose-600" : "text-amber-600")}>
                                  {totalDistribuido}% de 100%
                                </span>
                              </div>
                              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={clsx("h-full rounded-full transition-all", totalDistribuido === 100 ? "bg-emerald-500" : totalDistribuido > 100 ? "bg-rose-500" : "bg-primary-500")}
                                  style={{ width: `${Math.min(totalDistribuido, 100)}%` }}
                                />
                              </div>
                              {saldoRestante > 0 && saldoRestante < 100 && (
                                <p className="text-[10px] text-amber-600 font-medium mt-1.5">{saldoRestante}% restante sem alocacao</p>
                              )}
                              {totalDistribuido > 100 && (
                                <p className="text-[10px] text-rose-600 font-medium mt-1.5">Excede em {totalDistribuido - 100}% o valor total</p>
                              )}
                            </div>
                          )}

                          <button onClick={handleAddParticipant} className="flex items-center justify-center w-full gap-2 text-sm font-bold text-primary-600 hover:text-primary-700 bg-white border border-primary-100 hover:bg-primary-50 hover:border-primary-200 px-4 py-2.5 rounded-xl transition-colors">
                            <Plus className="w-4 h-4" /> Adicionar Parte
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </>
            ) : (
              <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 space-y-4">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Dados do Comissionamento</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <motion.div
                    key={`comissao-contract-shake-${shakeKey}`}
                    animate={formTouched.contractId && formErrors.contractId && shakeKey > 0 ? { x: [0, -8, 8, -8, 8, -4, 4, 0] } : {}}
                    transition={{ duration: 0.4 }}
                  >
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Contrato de Origem <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={selectedContractId}
                      onChange={handleContractChange}
                      onBlur={() => markTouched('contractId')}
                      className={clsx(
                        "w-full px-3 py-2.5 bg-white border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
                        formTouched.contractId && formErrors.contractId
                          ? "border-rose-300 focus:ring-rose-600/20 focus:border-rose-600"
                          : "border-slate-200 focus:ring-primary-600/20 focus:border-primary-600"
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
                      <p className="text-[11px] text-rose-600 font-medium mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" /> {formErrors.contractId}
                      </p>
                    )}
                  </motion.div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">Corretor / Parceiro</label>
                    <select className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all">
                      <option>Selecione o beneficiario</option>
                      {participants.length > 0 ? (
                        participants.map(p => (
                          <option key={p.id}>{p.name} ({p.role})</option>
                        ))
                      ) : (
                        <>
                          <option>Joao Corretor</option>
                          <option>Imobiliaria Parceira S/A</option>
                        </>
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
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Base de Calculo (R$) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="number"
                      value={baseValue || ''}
                      onChange={(e) => setBaseValue(Number(e.target.value) || 0)}
                      onBlur={() => markTouched('baseValue')}
                      placeholder="0,00"
                      className={clsx(
                        "w-full px-3 py-2.5 bg-white border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
                        formTouched.baseValue && formErrors.baseValue
                          ? "border-rose-300 focus:ring-rose-600/20 focus:border-rose-600"
                          : "border-slate-200 focus:ring-primary-600/20 focus:border-primary-600"
                      )}
                    />
                    {formTouched.baseValue && formErrors.baseValue && (
                      <p className="text-[11px] text-rose-600 font-medium mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" /> {formErrors.baseValue}
                      </p>
                    )}
                  </motion.div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">% Comissao</label>
                    <div className="relative">
                      <input
                        type="number"
                        value={commissionPercent}
                        onChange={(e) => setCommissionPercent(Number(e.target.value) || 0)}
                        className="w-full pl-3 pr-8 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-medium">%</span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">Valor a Pagar (R$)</label>
                    <div className="w-full px-3 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-sm font-bold text-emerald-900 text-right">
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
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">Condicao de Pagamento</label>
                    <select className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all">
                      <option>A vista (Ato do recebimento)</option>
                      <option>Parcelado (Conforme cliente pagar)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">Data Prevista de Pgto</label>
                    <input type="date" className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all" />
                  </div>
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-between pt-2">
              <button
                onClick={() => {
                  const hadData = selectedContractId || baseValue > 0;
                  setSelectedContractId('');
                  setBaseValue(0);
                  setParticipants([]);
                  setFormTouched({});
                  setShowPreview(false);
                  clearDraft();
                  if (hadData) toast.info('Formulario limpo', { description: 'Todos os campos foram resetados.' });
                }}
                className="px-5 py-2.5 text-slate-600 font-bold text-sm hover:bg-slate-100 rounded-xl transition-colors"
              >
                Limpar
              </button>
              <button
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
                className="flex items-center gap-2 px-6 py-2.5 bg-primary-600 text-white font-bold text-sm rounded-xl hover:bg-primary-700 transition-colors shadow-sm"
              >
                <Eye className="w-4 h-4" /> Revisar Lancamento
              </button>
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
                        <h4 className="font-bold text-slate-900">Resumo do Lancamento</h4>
                      </div>
                      <button
                        onClick={() => setShowPreview(false)}
                        className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-white rounded-lg transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
                      <div className="flex items-center justify-between px-4 py-3">
                        <span className="text-xs font-medium text-slate-500">Tipo</span>
                        <span className="text-sm font-bold text-slate-900">
                          {lancamentoTipo === 'recebimento' ? 'Recebimento' : 'Comissionamento'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between px-4 py-3">
                        <span className="text-xs font-medium text-slate-500">Origem</span>
                        <span className="text-sm font-bold text-slate-900">
                          {lancamentoOrigem === 'venda' ? 'Venda de Imovel' : 'Locacao'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between px-4 py-3">
                        <span className="text-xs font-medium text-slate-500">Contrato</span>
                        <span className="text-sm font-bold text-slate-900">
                          {selectedContract ? `${selectedContractId} - ${selectedContract.property_title}` : selectedContractId}
                        </span>
                      </div>
                      {selectedContract && (
                        <div className="flex items-center justify-between px-4 py-3">
                          <span className="text-xs font-medium text-slate-500">Cliente</span>
                          <span className="text-sm font-medium text-slate-700">{selectedContract.client}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between px-4 py-3">
                        <span className="text-xs font-medium text-slate-500">Valor Principal</span>
                        <span className="text-sm font-bold text-slate-900">{formatCurrency(baseValue)}</span>
                      </div>
                      <div className="flex items-center justify-between px-4 py-3">
                        <span className="text-xs font-medium text-slate-500">Status Inicial</span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                          <Clock className="w-3 h-3 mr-1" /> Pendente
                        </span>
                      </div>
                    </div>

                    {/* Commission split preview */}
                    {lancamentoTipo === 'recebimento' && distributeCommission && participants.length > 0 && (
                      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
                          <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Comissionamentos a Gerar</p>
                        </div>
                        <div className="divide-y divide-slate-100">
                          {participants.filter(p => p.percent > 0).map(p => {
                            const pValue = totalCommissionValue * (p.percent / 100);
                            return (
                              <div key={p.id} className="flex items-center justify-between px-4 py-2.5">
                                <div>
                                  <p className="text-sm font-medium text-slate-700">{p.name}</p>
                                  <p className="text-[10px] text-slate-400 uppercase">{p.role} - {p.percent}%</p>
                                </div>
                                <span className="text-sm font-bold text-rose-600">-{formatCurrency(pValue)}</span>
                              </div>
                            );
                          })}
                        </div>
                        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-500">Total Repasses</span>
                          <span className="text-sm font-bold text-rose-600">
                            -{formatCurrency(participants.filter(p => p.percent > 0).reduce((a, p) => a + totalCommissionValue * (p.percent / 100), 0))}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <p className="text-[11px] text-slate-500">
                        {lancamentoTipo === 'recebimento' && distributeCommission && participants.filter(p => p.percent > 0).length > 0
                          ? `Serao gerados ${1 + participants.filter(p => p.percent > 0).length} lancamentos no total`
                          : 'Sera gerado 1 lancamento'
                        }
                      </p>
                      <button
                        onClick={() => {
                          if (!selectedContractId) {
                            toast.error('Selecione um contrato ou negócio antes de prosseguir.');
                            return;
                          }
                          if (baseValue <= 0) {
                            toast.error('O valor deve ser maior que zero.');
                            return;
                          }

                          const createdIds: string[] = [];

                          const mainId = `TX-${Math.floor(Math.random() * 10000)}`;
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

                          let repasseCount = 0;
                          if (lancamentoTipo === 'recebimento' && distributeCommission) {
                            participants.forEach(p => {
                              const pValue = totalCommissionValue * (p.percent / 100);
                              if (pValue > 0) {
                                repasseCount++;
                                const repasseId = `TX-${Math.floor(Math.random() * 10000)}`;
                                createdIds.push(repasseId);
                                addTransaction({
                                  id: repasseId,
                                  contractId: selectedContractId,
                                  type: 'repasse',
                                  description: `Repasse - ${p.role} (${p.name})`,
                                  value: -pValue,
                                  date: new Date().toISOString().split('T')[0],
                                  status: 'Pendente'
                                });
                              }
                            });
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

                          setBaseValue(0);
                          setParticipants([]);
                          setSelectedContractId('');
                          setFormTouched({});
                          setShowPreview(false);
                        }}
                        className="flex items-center gap-2 px-6 py-2.5 bg-primary-600 text-white font-bold text-sm rounded-xl hover:bg-primary-700 transition-colors shadow-sm"
                      >
                        <Check className="w-4 h-4" /> Confirmar e Gerar
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Recent Launches Table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h3 className="font-bold text-slate-900">Lancamentos Recentes</h3>
              <span className="px-2 py-0.5 bg-slate-100 text-slate-600 text-[10px] font-bold rounded-full border border-slate-200">{recentLaunches.length}</span>
              {!hasDateFilter && <span className="text-[10px] text-slate-400">Ultimos 5</span>}
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <input
                  type="date"
                  value={lancDateFrom}
                  onChange={e => setLancDateFrom(e.target.value)}
                  className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
                  placeholder="De"
                />
                <span className="text-xs text-slate-400">ate</span>
                <input
                  type="date"
                  value={lancDateTo}
                  onChange={e => setLancDateTo(e.target.value)}
                  className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
                  placeholder="Ate"
                />
              </div>
              {hasDateFilter && (
                <button
                  onClick={() => { setLancDateFrom(''); setLancDateTo(''); }}
                  className="text-xs font-bold text-rose-600 hover:text-rose-700 px-2 py-1 rounded-lg hover:bg-rose-50 transition-colors"
                >
                  Limpar
                </button>
              )}
              <button
                onClick={() => setActiveModule('cobrancas')}
                className="text-xs font-bold text-primary-600 hover:text-primary-700 transition-colors"
              >
                Ver todos
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[600px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="px-6 py-3">ID</th>
                  <th className="px-6 py-3">Descricao</th>
                  <th className="px-6 py-3">Contrato</th>
                  <th className="px-6 py-3">Data</th>
                  <th className="px-6 py-3 text-right">Valor</th>
                  <th className="px-6 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentLaunches.map(tx => (
                  <tr key={tx.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-6 py-3">
                      <span className="text-[10px] font-mono font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">{tx.id}</span>
                    </td>
                    <td className="px-6 py-3 text-sm text-slate-700">{tx.description}</td>
                    <td className="px-6 py-3 text-sm text-slate-500">{tx.contractLabel}</td>
                    <td className="px-6 py-3 text-sm text-slate-500">
                      <span className="flex items-center gap-1"><Calendar className="w-3 h-3 text-slate-400" /> {tx.date}</span>
                    </td>
                    <td className="px-6 py-3 text-sm font-bold text-right">
                      <span className={tx.value < 0 ? "text-rose-600" : "text-slate-900"}>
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
    setActiveTab(tab);
    // setOpenDropdownId(null);
  };

  /*
  const toggleDropdown = (id: string) => {
    setOpenDropdownId(prev => prev === id ? null : id);
  };
  */

  const mapChargeStatus = (status: string): 'Pendente' | 'Pago' | 'Em Atraso' => {
    if (status === 'paid') return 'Pago';
    if (status === 'overdue') return 'Em Atraso';
    return 'Pendente';
  };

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

    // Summary: prefer charge data for financial totals
    const chargesPending = charges.filter((c: Charge) => c.status === 'pending' || c.status === 'overdue').reduce((acc, c: Charge) => acc + c.total_amount, 0);
    const chargesPaid = charges.filter((c: Charge) => c.status === 'paid').reduce((acc, c: Charge) => acc + (c.paid_amount || c.total_amount), 0);
    const chargesLate = charges.filter((c: Charge) => c.status === 'overdue').reduce((acc, c: Charge) => acc + c.total_amount, 0);
    const txPending = transactions.filter(t => t.status === 'Pendente').reduce((acc, t) => acc + Math.abs(t.value), 0);
    const txPaid = transactions.filter(t => t.status === 'Pago').reduce((acc, t) => acc + Math.abs(t.value), 0);
    const txLate = transactions.filter(t => t.status === 'Em Atraso').reduce((acc, t) => acc + Math.abs(t.value), 0);

    const pendingTotal = chargesPending + txPending;
    const paidTotal = chargesPaid + txPaid;
    const lateTotal = chargesLate + txLate;
    const allTotal = pendingTotal + paidTotal;

    const dynamicStats = [
      { label: "Total Transações", value: formatCurrency(allTotal), icon: TrendingDown, iconBg: "bg-slate-100", iconColor: "text-slate-600" },
      { label: "Pagas", value: formatCurrency(paidTotal), icon: CheckCircle2, iconBg: "bg-emerald-100", iconColor: "text-emerald-600" },
      { label: "Pendentes", value: formatCurrency(pendingTotal), icon: Clock, iconBg: "bg-amber-100", iconColor: "text-amber-600" },
      { label: "Em Atraso", value: formatCurrency(lateTotal), icon: AlertCircle, iconBg: "bg-rose-100", iconColor: "text-rose-600" },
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
              <div className="bg-indigo-50/50 border border-indigo-200 rounded-2xl p-5">
                <div className="flex items-start gap-4">
                  <div className="p-2.5 bg-indigo-100 rounded-xl shrink-0">
                    <CreditCard className="w-5 h-5 text-indigo-600" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 mb-1">Gestão de Cobranças</h3>
                    <p className="text-sm text-slate-600">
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
                  <h2 className="text-2xl font-bold text-slate-900">Cobranças e Transações</h2>
                  <p className="text-sm text-slate-500 mt-1">Visão geral do faturamento, incluindo cobranças de manutenções</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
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
                    className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors shadow-sm"
                  >
                    <Download className="w-4 h-4" /> Exportar
                  </button>
                  <button
                    onClick={() => { setAuditEntityId('__all__'); setAuditEntityLabel('Todas as Transacoes'); }}
                    className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors shadow-sm"
                  >
                    <History className="w-4 h-4" /> Historico
                  </button>
                  <button className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors shadow-sm">
                    <Settings className="w-4 h-4" /> Régua
                  </button>
                  <button
                    onClick={() => { setNovaCobrancaForm({}); setShowNovaCobranca(true); }}
                    className="flex items-center gap-2 px-5 py-2 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-md"
                  >
                    <Plus className="w-4 h-4" /> Nova Cobrança
                  </button>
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
                  <div key={idx} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-5 hover:border-primary-200 transition-colors">
                    <div className={`w-12 h-12 rounded-xl flex items-center justify-center border border-slate-100 ${stat.iconBg}`}>
                      <stat.icon className={`w-6 h-6 ${stat.iconColor}`} />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-500 mb-1">{stat.label}</p>
                      <h3 className="text-3xl font-bold text-slate-900">{stat.value}</h3>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row justify-between lg:items-center gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 mb-3">Lista de Movimentações</h2>
              <div className="flex items-center gap-4 text-sm text-slate-600">
                <div className="flex items-center gap-2 relative">
                  <span>Status:</span>
                  <button
                    onClick={() => setCobrancaStatusOpen(!cobrancaStatusOpen)}
                    className="flex items-center gap-2 px-3 py-1.5 border border-slate-200 rounded-xl hover:bg-slate-50 font-medium"
                  >
                    {cobrancaStatusFilter} <ChevronDown className="w-4 h-4 text-slate-400" />
                  </button>
                  {cobrancaStatusOpen && (
                    <div className="absolute top-full left-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-20 min-w-[140px] py-1">
                      {['Todos', 'Pendente', 'Pago', 'Em Atraso'].map(s => (
                        <button
                          key={s}
                          onClick={() => { setCobrancaStatusFilter(s); setCobrancaStatusOpen(false); }}
                          className={clsx("w-full text-left px-4 py-2 text-sm hover:bg-slate-50 transition-colors", cobrancaStatusFilter === s ? "font-bold text-primary-600 bg-primary-50" : "text-slate-700")}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col items-end gap-2 w-full lg:w-auto">
              <div className="relative w-full max-w-xs">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={cobrancaSearch}
                  onChange={e => setCobrancaSearch(e.target.value)}
                  placeholder="Buscar pessoa, imovel, descricao..."
                  className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
                />
              </div>
              <span className="text-xs text-slate-500">{filteredList.length} de {transactionsList.length} movimentacao(oes)</span>
            </div>
          </div>

          <div className="p-5">
            <div className="bg-primary-50 border border-primary-100 rounded-xl p-3 flex items-center gap-3 mb-5">
              <Info className="w-5 h-5 text-primary-600" />
              <p className="text-sm font-medium text-primary-700">
                As cobranças geradas nas <strong>Manutenções e Vistorias</strong> já estão refletidas aqui de forma unificada.
              </p>
            </div>

            <div className="flex bg-slate-100/50 p-1 rounded-xl mb-5 border border-slate-200">
              <button onClick={() => handleTabChange('todas')} className={clsx("flex-1 text-sm font-bold py-2.5 rounded-lg transition-colors", activeTab === 'todas' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>
                Todas Transações
              </button>
              <button onClick={() => handleTabChange('cobrancas')} className={clsx("flex-1 flex items-center justify-center gap-2 text-sm font-bold py-2.5 rounded-lg transition-colors", activeTab === 'cobrancas' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>
                <FileText className="w-4 h-4" /> Apenas Manutenções
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="text-slate-500 text-xs font-bold uppercase border-b border-slate-100">
                    <th className="py-3 px-4">Pessoa / Contrato</th>
                    <th className="py-3 px-4">Imóvel</th>
                    <th className="py-3 px-4">Categoria / Descrição</th>
                    <th className="py-3 px-4">Valor</th>
                    <th className="py-3 px-4">Data</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredList.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/50 transition-colors group">
                      <td className="py-4 px-4 font-bold text-slate-800">{tx.pessoa}</td>
                      <td className="py-4 px-4 text-slate-500">{tx.imovel}</td>
                      <td className="py-4 px-4">
                        <div className="flex flex-col gap-1">
                          <span className={clsx("inline-flex items-center w-fit gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold border", tx.categoria === 'Manutenção/Vistoria' ? 'bg-primary-50 text-primary-700 border-primary-200' : 'bg-slate-100 text-slate-600 border-slate-200')}>
                            <Zap className="w-3 h-3" /> {tx.categoria}
                          </span>
                          <span className="text-xs text-slate-500 truncate max-w-[200px]" title={tx.desc}>{tx.desc}</span>
                        </div>
                      </td>
                      <td className="py-4 px-4 font-bold text-slate-900">{formatCurrency(tx.valor)}</td>
                      <td className="py-4 px-4 text-slate-600 flex items-center gap-1.5 mt-2">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" /> {tx.data}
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
                              className="p-1.5 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors"
                              title="Pagar / Ver Link"
                            >
                              <Wallet className="w-4 h-4" />
                            </a>
                          )}
                          {tx.status === 'Pendente' && (
                            <button
                              onClick={() => {
                                if (tx._source === 'charge' && tx._chargeId) {
                                  setMarkingPaidChargeId(tx._chargeId);
                                  setMarkPaidForm({ paid_amount: tx.valor, paid_at: new Date().toISOString().split('T')[0], payment_method: 'Pix' });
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
                              className="flex items-center gap-1 text-emerald-600 hover:text-emerald-700 font-bold text-xs px-3 py-1.5 rounded-xl hover:bg-emerald-50 transition-colors border border-emerald-100"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Baixar
                            </button>
                          )}
                          {tx._source === 'transaction' && (
                            <button
                              onClick={() => {
                                const originalTx = transactions.find(t => t.id === tx.id);
                                if (originalTx) { setEditingTransaction(originalTx); setEditMode('cobranca'); }
                              }}
                              className="flex items-center gap-1 text-slate-500 hover:text-primary-600 font-bold text-xs px-2 py-1.5 rounded-xl hover:bg-primary-50 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Editar
                            </button>
                          )}
                          <button onClick={() => setSelectedTransaction(tx)} className="flex items-center gap-1.5 text-slate-600 hover:text-primary-600 font-bold text-xs px-3 py-1.5 rounded-xl hover:bg-primary-50 transition-colors">
                            <Eye className="w-4 h-4" /> Detalhes
                          </button>
                          <button
                            onClick={() => { setAuditEntityId(tx.id); setAuditEntityLabel(tx.desc); }}
                            className="flex items-center gap-1 text-slate-400 hover:text-slate-600 text-xs px-1.5 py-1.5 rounded-xl hover:bg-slate-100 transition-colors"
                            title="Historico de alteracoes"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredList.length === 0 && (
                <EmptyState
                  icon={Search}
                  message={cobrancaSearch || cobrancaStatusFilter !== 'Todos' ? 'Nenhuma transação encontrada com os filtros aplicados.' : 'Nenhuma transação encontrada.'}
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
              <div className="bg-rose-50/50 border border-rose-200 rounded-2xl p-5">
                <div className="flex items-start gap-4">
                  <div className="p-2.5 bg-rose-100 rounded-xl shrink-0">
                    <Hand className="w-5 h-5 text-rose-600" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 mb-1">Controle de Repasses</h3>
                    <p className="text-sm text-slate-600">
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
                    <h2 className="text-2xl font-bold text-slate-900">Repasses</h2>
                    <span className="px-2.5 py-0.5 bg-slate-100 text-slate-600 text-xs font-bold rounded-full border border-slate-200">{repassesList.length} repasses</span>
                  </div>
                  <p className="text-sm text-slate-500 mt-1">Gerencie os repasses aos proprietários de imóveis e parceiros</p>
                </div>
                <div className="flex items-center gap-3">
                  <button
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
                    className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors shadow-sm"
                  >
                    <Download className="w-4 h-4" /> Exportar
                  </button>
                  <button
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
                    className="px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors shadow-sm"
                  >
                    Processar Repasses Automáticos
                  </button>
                  <button
                    onClick={() => { setNovoRepasseForm({}); setShowNovoRepasse(true); }}
                    className="flex items-center gap-2 px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm"
                  >
                    <Plus className="w-4 h-4" /> Novo Repasse
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={repasseSearch}
                onChange={e => setRepasseSearch(e.target.value)}
                placeholder="Buscar por codigo, proprietario ou imovel..."
                className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
              />
            </div>
            <div className="relative">
              <button
                onClick={() => setRepasseStatusOpen(!repasseStatusOpen)}
                className="flex items-center gap-2 px-3 py-2 border border-slate-200 rounded-xl hover:bg-white font-medium text-sm text-slate-700 bg-white"
              >
                <Filter className="w-3.5 h-3.5 text-slate-400" /> {repasseStatusFilter} <ChevronDown className="w-4 h-4 text-slate-400" />
              </button>
              {repasseStatusOpen && (
                <div className="absolute top-full right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-20 min-w-[140px] py-1">
                  {['Todos', 'Pendente', 'Aprovado', 'Concluído'].map(s => (
                    <button
                      key={s}
                      onClick={() => { setRepasseStatusFilter(s); setRepasseStatusOpen(false); }}
                      className={clsx("w-full text-left px-4 py-2 text-sm hover:bg-slate-50 transition-colors", repasseStatusFilter === s ? "font-bold text-primary-600 bg-primary-50" : "text-slate-700")}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <span className="text-xs text-slate-500">{filteredRepasses.length} de {repassesList.length}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400 text-xs font-medium tracking-wide bg-white">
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
              <tbody className="divide-y divide-slate-100">
                {filteredRepasses.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-6 py-4 text-xs font-bold text-slate-900">{item.id}</td>
                    <td className="px-6 py-4 text-sm font-medium text-slate-700">{item.prop}</td>
                    <td className="px-6 py-4 text-sm text-slate-500">{item.imovel}</td>
                    <td className="px-6 py-4 text-sm text-slate-600">{item.periodo}</td>
                    <td className="px-6 py-4 text-sm font-medium text-slate-900">{formatCurrency(item.aluguel)}</td>
                    <td className="px-6 py-4 text-sm font-medium text-rose-500">-{formatCurrency(item.taxa)}</td>
                    <td className="px-6 py-4 text-sm font-bold text-slate-900">{formatCurrency(item.liquido)}</td>
                    <td className="px-6 py-4 text-sm text-slate-600">{item.data}</td>
                    <td className="px-6 py-4">
                      <span className={clsx(
                        "px-2.5 py-1 text-[11px] font-bold rounded-full",
                        item.status === 'Concluído' ? "bg-primary-900 text-white" :
                          item.status === 'Aprovado' ? "bg-emerald-100 text-emerald-700" :
                            "bg-amber-100 text-amber-700"
                      )}>
                        {item.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {item.status === 'Pendente' && item._transferId && (
                          <button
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
                            className="text-xs font-bold text-primary-600 hover:text-primary-700 transition-colors px-2 py-1 rounded-lg hover:bg-primary-50"
                          >
                            Aprovar
                          </button>
                        )}
                        {item.status === 'Aprovado' && item._transferId && (
                          <button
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
                            className="text-xs font-bold text-emerald-600 hover:text-emerald-700 transition-colors px-2 py-1 rounded-lg hover:bg-emerald-50"
                          >
                            Processar
                          </button>
                        )}
                        {item.status === 'Pendente' && !item._transferId && (
                          <button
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
                            className="text-xs font-bold text-emerald-600 hover:text-emerald-700 transition-colors px-2 py-1 rounded-lg hover:bg-emerald-50"
                          >
                            Dar Baixa
                          </button>
                        )}
                        {!item._transferId && (
                          <button
                            onClick={() => {
                              const originalTx = transactions.find(t => t.id === item.id);
                              if (originalTx) { setEditingTransaction(originalTx); setEditMode('repasse'); }
                            }}
                            className="text-xs font-bold text-slate-500 hover:text-primary-600 transition-colors px-2 py-1 rounded-lg hover:bg-primary-50 flex items-center gap-1"
                          >
                            <Pencil className="w-3 h-3" /> Editar
                          </button>
                        )}
                        <button
                          onClick={() => setSelectedTransaction(item)}
                          className="text-xs font-bold text-slate-600 hover:text-primary-600 transition-colors px-2 py-1 rounded-lg hover:bg-primary-50"
                        >
                          Detalhes
                        </button>
                        <button
                          onClick={() => { setAuditEntityId(item.id); setAuditEntityLabel(item.prop + ' - ' + item.periodo); }}
                          className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors"
                          title="Historico de alteracoes"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredRepasses.length === 0 && (
              <EmptyState
                icon={Search}
                message={repasseSearch || repasseStatusFilter !== 'Todos' ? 'Nenhum repasse encontrado com os filtros aplicados.' : 'Nenhum repasse encontrado no sistema. Gere repasses via Lançamentos.'}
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
      { label: "Manuais", value: countManuais.toString(), icon: Hand, colorClass: "text-slate-600", bgClass: "bg-slate-50" },
      { label: "Valor Automático", value: formatCurrency(valorAutomatico), icon: CheckCircle2, colorClass: "text-emerald-600", bgClass: "bg-emerald-50" },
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
                    <Zap className="w-5 h-5 text-sky-600" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 mb-1">Contas de Consumo</h3>
                    <p className="text-sm text-slate-600">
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
                    <h2 className="text-2xl font-bold text-slate-900">Gestão de Contas</h2>
                    <span className="px-2.5 py-0.5 bg-slate-100 text-slate-600 text-xs font-bold rounded-full border border-slate-200">{dynamicContas.length} contas configuradas</span>
                  </div>
                  <p className="text-sm text-slate-500 mt-1">Gerencie pagamentos realizados e contas configuradas dos contratos de locação</p>
                </div>
                <button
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
                  className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors shadow-sm"
                >
                  <Download className="w-4 h-4" /> Exportar
                </button>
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
              <div className="flex bg-slate-100/50 p-1 rounded-xl w-fit border border-slate-200 mb-6">
                <button onClick={() => toast.info('Em breve: Visualização de contas pagas.')} className="px-6 py-2 text-sm font-bold rounded-lg text-slate-500 hover:text-slate-700 transition-colors">Contas Pagas</button>
                <button className="px-6 py-2 text-sm font-bold rounded-lg bg-white text-slate-900 shadow-sm transition-colors">Contas Configuradas</button>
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
                  <div key={idx} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4 hover:border-primary-200 transition-colors">
                    <div className={clsx("w-12 h-12 rounded-xl flex items-center justify-center border border-slate-100", stat.bgClass)}>
                      <stat.icon className={clsx("w-6 h-6", stat.colorClass)} />
                    </div>
                    <div>
                      <p className="text-xs font-medium text-slate-500 mb-1">{stat.label}</p>
                      <h3 className="text-2xl font-bold text-slate-900">{stat.value}</h3>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row justify-between sm:items-center gap-4">
            <h3 className="text-lg font-bold text-slate-900">Contas Configuradas por Imóvel</h3>
            <div className="relative max-w-xs w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={contasSearch}
                onChange={e => setContasSearch(e.target.value)}
                placeholder="Buscar por imovel, inquilino ou tipo..."
                className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 bg-slate-50/50"
              />
            </div>
          </div>

          <div className="flex bg-slate-50 border-b border-slate-200">
            <button className="flex-1 py-3 text-sm font-medium text-slate-500 hover:text-slate-900 border-b-2 border-transparent">Todas ({dynamicContas.length})</button>
            <button className="flex-1 py-3 text-sm font-bold text-primary-600 border-b-2 border-primary-600">Automaticas ({countAutomaticas})</button>
            <button className="flex-1 py-3 text-sm font-medium text-slate-500 hover:text-slate-900 border-b-2 border-transparent">Manuais ({countManuais})</button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400 text-xs font-medium tracking-wide">
                  <th className="px-6 py-4">Imóvel</th>
                  <th className="px-6 py-4">Inquilino</th>
                  <th className="px-6 py-4">Tipo de Conta</th>
                  <th className="px-6 py-4">Valor Estimado</th>
                  <th className="px-6 py-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dynamicContas.filter(item => {
                  if (!contasSearch) return true;
                  const q = contasSearch.toLowerCase();
                  return item.imovel?.toLowerCase().includes(q) || item.inquilino?.toLowerCase().includes(q) || item.tipo?.toLowerCase().includes(q);
                }).map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-6 py-4 text-sm font-medium text-slate-700">{item.imovel}</td>
                    <td className="px-6 py-4 text-sm text-slate-600">{item.inquilino}</td>
                    <td className="px-6 py-4">
                      <span className={clsx(
                        "px-2.5 py-1 text-xs font-medium rounded-full border",
                        item.tipo === 'Água' ? "bg-primary-50 text-primary-600 border-primary-100" :
                          item.tipo === 'Luz' ? "bg-amber-50 text-amber-600 border-amber-100" :
                            item.tipo === 'Internet' ? "bg-primary-50 text-primary-600 border-primary-100" :
                              item.tipo === 'Condomínio' ? "bg-emerald-50 text-emerald-600 border-emerald-100" :
                                "bg-rose-50 text-rose-600 border-rose-100"
                      )}>
                        {item.tipo}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm font-bold text-slate-900">{formatCurrency(item.valor)}</td>
                    <td className="px-6 py-4">
                      {item.status === 'Automático' ? (
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold text-primary-900 bg-primary-50 border border-primary-200 rounded-lg">
                            <Zap className="w-3.5 h-3.5" /> Pagamento Automático
                          </span>
                          <span className="inline-flex items-center px-2 py-1 text-[10px] font-bold text-white bg-primary-500 rounded-md">
                            Automático
                          </span>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg">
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
      { label: "Conciliadas", value: conciliados.length.toString(), highlight: `(${pctConciliado}%)`, color: "text-emerald-500" },
      { label: "Pendentes", value: pendentes.length.toString(), highlight: "", color: "text-amber-500" },
      { label: "Divergências", value: divergencias.length.toString(), highlight: "", color: "text-rose-500" },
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
              <div className="bg-emerald-50/50 border border-emerald-200 rounded-2xl p-5">
                <div className="flex items-start gap-4">
                  <div className="p-2.5 bg-emerald-100 rounded-xl shrink-0">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 mb-1">Conciliação Bancária</h3>
                    <p className="text-sm text-slate-600">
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
                  <h2 className="text-2xl font-bold text-slate-900">Conciliação Bancária</h2>
                  <p className="text-sm text-slate-500 mt-1">Cruze informações financeiras com o extrato para resolver pendências</p>
                </div>
                <button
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
                  className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors shadow-sm"
                >
                  <Download className="w-4 h-4" /> Exportar
                </button>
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
                  <div key={idx} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                    <p className="text-sm font-medium text-slate-500 mb-2">{stat.label}</p>
                    <div className="flex items-baseline gap-2">
                      <h3 className={clsx("text-3xl font-bold", stat.color || "text-slate-900")}>{stat.value}</h3>
                      {stat.highlight && <span className={clsx("text-sm font-medium", stat.color)}>{stat.highlight}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Movimentações</h3>

            <div className="flex flex-wrap gap-4">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={conciliacaoSearch}
                  onChange={e => setConciliacaoSearch(e.target.value)}
                  placeholder="Buscar descricao, contrato..."
                  className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 bg-slate-50/50"
                />
              </div>
              <div className="flex items-center gap-3 relative">
                <button
                  onClick={() => setConciliacaoStatusOpen(!conciliacaoStatusOpen)}
                  className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-xl hover:bg-slate-50 transition-colors"
                >
                  <Filter className="w-4 h-4 text-slate-400" /> {conciliacaoStatusFilter} <ChevronDown className="w-4 h-4" />
                </button>
                {conciliacaoStatusOpen && (
                  <div className="absolute top-full right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-20 min-w-40 py-1">
                    {['Todos', 'Conciliado', 'Pendente', 'Divergência'].map(s => (
                      <button
                        key={s}
                        onClick={() => { setConciliacaoStatusFilter(s); setConciliacaoStatusOpen(false); }}
                        className={clsx("w-full text-left px-4 py-2 text-sm hover:bg-slate-50 transition-colors", conciliacaoStatusFilter === s ? "font-bold text-primary-600 bg-primary-50" : "text-slate-700")}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400 text-xs font-medium tracking-wide bg-slate-50/50">
                  <th className="px-6 py-4">Data</th>
                  <th className="px-6 py-4">Tipo</th>
                  <th className="px-6 py-4">Descricao</th>
                  <th className="px-6 py-4">Contrato</th>
                  <th className="px-6 py-4">Valor</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4 text-right">Acoes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {conciliacaoItems.filter(item => {
                  const matchesSearch = !conciliacaoSearch ||
                    item.desc.toLowerCase().includes(conciliacaoSearch.toLowerCase()) ||
                    item.contrato.toLowerCase().includes(conciliacaoSearch.toLowerCase());
                  const matchesStatus = conciliacaoStatusFilter === 'Todos' || item.status === conciliacaoStatusFilter;
                  return matchesSearch && matchesStatus;
                }).map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-6 py-4 text-sm font-medium text-slate-700">{item.data}</td>
                    <td className="px-6 py-4">
                      <span className={clsx(
                        "px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-md border",
                        item.tipo === 'Crédito' ? "bg-emerald-50 text-emerald-600 border-emerald-100" : "bg-rose-50 text-rose-600 border-rose-100"
                      )}>
                        {item.tipo}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <p className="text-sm font-medium text-slate-700">{item.desc}</p>
                      {item.subdesc && (
                        <p className={clsx("text-xs mt-0.5", item.isAlert ? "text-rose-500 font-medium" : "text-slate-400")}>
                          {item.subdesc}
                        </p>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <span className="px-2.5 py-1 bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-bold rounded-md">
                        {item.contrato}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className={clsx("text-sm font-bold", item.valor >= 0 ? "text-emerald-600" : "text-rose-600")}>
                        {item.valor >= 0 ? formatCurrency(item.valor) : `-${formatCurrency(item.valor)}`}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      {item.status === 'Conciliado' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Conciliado
                        </span>
                      )}
                      {item.status === 'Pendente' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-full">
                          <Clock className="w-3.5 h-3.5" /> Pendente
                        </span>
                      )}
                      {item.status === 'Divergência' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-full">
                          <AlertCircle className="w-3.5 h-3.5" /> Divergência
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      {item.status === 'Conciliado' && <Check className="w-5 h-5 text-emerald-500 ml-auto" />}
                      {item.status === 'Pendente' && (
                        <button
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
                          className="text-sm font-bold text-slate-600 hover:text-primary-600 transition-colors flex items-center gap-1.5 ml-auto"
                        >
                          <CheckCircle2 className="w-4 h-4" /> Conciliar
                        </button>
                      )}
                      {item.status === 'Divergência' && (
                        <button onClick={() => toast.info('Resolução de divergências em breve.')} className="text-sm font-bold text-rose-600 hover:text-rose-700 transition-colors flex items-center gap-1.5 ml-auto">
                          <AlertCircle className="w-4 h-4" /> Resolver
                        </button>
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

          <div className="p-6 border-t border-slate-200 bg-slate-50/80 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Total de Créditos</p>
              <p className="text-xl font-bold text-emerald-600">{formatCurrency(totalCreditos)}</p>
            </div>
            <div className="text-right">
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Total de Débitos</p>
              <p className="text-xl font-bold text-rose-600">{formatCurrency(totalDebitos)}</p>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full bg-slate-50/50 dark:bg-slate-900 overflow-auto font-sans relative">
      <div className="flex-none px-6 lg:px-8 py-6 border-b border-slate-200 bg-white sticky top-0 z-10">
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-6">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Financeiro</h1>
            <p className="text-sm text-slate-500 mt-1">Gestão centralizada de recebimentos e pagamentos</p>
          </div>
          <div className="flex bg-slate-100 p-1.5 rounded-xl border border-slate-200 overflow-x-auto max-w-full">
            {[
              { id: 'lancamentos', label: 'Lançamentos & Comissões' },
              { id: 'cobrancas', label: 'Cobranças' },
              { id: 'repasses', label: 'Repasses' },
              { id: 'contas', label: 'Contas de Consumo' },
              { id: 'conciliacao', label: 'Conciliação' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveModule(tab.id as any)}
                className={clsx(
                  "px-5 py-2 text-sm font-bold rounded-lg transition-all whitespace-nowrap",
                  activeModule === tab.id
                    ? "bg-white text-primary-700 shadow-sm"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 p-6 lg:p-8">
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
            {activeModule === 'repasses' && renderRepasses()}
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
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-40"
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              className={clsx(
                "fixed inset-y-0 right-0 bg-white shadow-2xl z-50 flex flex-col border-l border-slate-200 transition-[max-width] duration-300 ease-in-out",
                isExpanded ? "w-full max-w-full" : "w-full max-w-lg"
              )}
            >
              <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                    <FileText className="w-5 h-5 text-primary-600" />
                    Detalhes da Cobrança
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">Código: 8df9c0e0-6a32-424e-8f8b-3e6b41ff0589</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={toggleExpand}
                    className={clsx(
                      "p-2 rounded-lg border transition-all flex items-center gap-2 text-sm font-medium",
                      isExpanded
                        ? "text-primary-600 bg-primary-50 border-primary-200 hover:bg-primary-100"
                        : "text-slate-500 bg-white border-slate-200 hover:bg-slate-50 hover:text-slate-700 shadow-sm"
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
                  </button>
                  <button
                    onClick={() => setSelectedTransaction(null)}
                    className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-8">
                <div className="flex justify-end">
                  <StatusBadge status={selectedTransaction.status} />
                </div>

                <div className="grid grid-cols-2 gap-6">
                  <div>
                    <p className="text-xs font-bold text-slate-500 mb-1">Tipo de Cobrança / Transação</p>
                    <div className="flex items-center gap-2 font-bold text-slate-800 text-sm">
                      <FileText className="w-4 h-4 text-primary-600" /> {selectedTransaction.categoria || (selectedTransaction.type === 'despesa' ? 'Despesa' : 'Receita')}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-500 mb-1">Contrato</p>
                    <div className="flex items-center gap-2 font-bold text-slate-800 text-sm">
                      <FileText className="w-4 h-4 text-primary-600" /> {selectedTransaction.contractId || 'Avulso'}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-500 mb-1">Data</p>
                    <div className="flex items-center gap-2 font-bold text-slate-800 text-sm">
                      <Calendar className="w-4 h-4" /> {selectedTransaction.data || selectedTransaction.date}
                    </div>
                  </div>
                </div>

                <div className="bg-slate-50 rounded-xl p-5 border border-slate-100 space-y-4">
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-slate-500">Valor Original</span>
                    <span className="font-bold text-slate-800">{formatCurrency(selectedTransaction.valor || selectedTransaction.value)}</span>
                  </div>
                  <div className="h-px bg-slate-200 w-full" />
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-slate-900 text-base">Valor Total</span>
                    <span className="font-bold text-primary-600 text-xl">{formatCurrency(selectedTransaction.valor || selectedTransaction.value)}</span>
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-bold text-slate-900 mb-2">Descrição</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {selectedTransaction.desc || selectedTransaction.description}
                  </p>
                </div>
              </div>

              <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-3">
                <button
                  onClick={() => setSelectedTransaction(null)}
                  className="px-5 py-2.5 bg-white border border-slate-300 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors shadow-sm"
                >
                  Fechar
                </button>
                {selectedTransaction.status !== 'Pago' && selectedTransaction.status !== 'Concluído' && (
                  <button
                    onClick={() => {
                      const txId = selectedTransaction.id;
                      const txDesc = selectedTransaction.desc || selectedTransaction.description || txId;
                      const txVal = selectedTransaction.valor || selectedTransaction.value;
                      
                      if (selectedTransaction._source === 'charge') {
                        setMarkingPaidChargeId(selectedTransaction._chargeId);
                        setMarkPaidForm({ payment_method: 'pix', paid_amount: txVal });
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
                    className="flex items-center gap-2 px-6 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-md"
                  >
                    <DollarSign className="w-4 h-4" /> Registrar Pagamento
                  </button>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Edit Transaction Modal */}
      {editingTransaction && (
        <TransactionEditModal
          transaction={editingTransaction}
          mode={editMode}
          onClose={() => setEditingTransaction(null)}
        />
      )}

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
      {markingPaidChargeId && (
        <MarkPaidModal
          chargeId={markingPaidChargeId}
          defaultAmount={markPaidForm.paid_amount || 0}
          onClose={() => setMarkingPaidChargeId(null)}
          onSave={async (chargeId, data) => {
            await markChargePaid(chargeId, data);
            toast.success('Pagamento registrado com sucesso');
          }}
        />
      )}

      {/* Export Report Modal */}
      {exportConfig && (
        <ExportReportModal
          config={exportConfig}
          onClose={() => setExportConfig(null)}
        />
      )}

      {/* Audit Trail Panel */}
      {auditEntityId && (
        <AuditTrailPanel
          entityId={auditEntityId === '__all__' ? undefined : auditEntityId}
          entityLabel={auditEntityLabel}
          onClose={() => { setAuditEntityId(null); setAuditEntityLabel(''); }}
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