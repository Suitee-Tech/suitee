import React, { useState, useMemo, useRef, useEffect } from "react";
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
  History
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";
import { EmptyState } from "../components/ui/EmptyState";
import { useCRM } from "../context/CRMContext";
import { ContractStatus } from "../types";
import { NovaCobrancaModal, NovoRepasseModal } from "../components/RentalCreateModals";
import { DocumentsTab } from "../components/DocumentsTab";
import { AuditTrailPanel } from "../components/AuditTrailPanel";
import { ExpandableSidePanel } from "../components/ExpandableSidePanel";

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
  const { contracts, deals, properties, transactions, updateTransaction, charges: contextCharges, markChargePaid } = useCRM();
  
  // State for filtering
  const [contractTypeFilter, setContractTypeFilter] = useState<'Todos' | 'locacao' | 'venda'>('Todos');

  const filteredContracts = useMemo(() => {
    // Pegar contratos normais
    const normalContracts = contracts.filter(c => 
      contractTypeFilter === 'Todos' ? true : c.type === contractTypeFilter
    );

    // Pegar negócios ganhos (deals) que podem atuar como contratos/locações ativas
    const convertedDeals = deals.filter(d => 
      d.stage === 'Concluído' && 
      (contractTypeFilter === 'Todos' || d.type.toLowerCase() === contractTypeFilter || (d.type === 'Locação' && contractTypeFilter === 'locacao'))
    ).map(d => {
      // Find property to get owner info
      const prop = properties.find(p => p.title === d.property || p.id === d.property_id);
      let ownerName = 'Não informado';
      let ownerEmail = '';
      let ownerPhone = '';

      if (prop && prop.owners && prop.owners.length > 0) {
        ownerName = prop.owners[0].name;
        ownerEmail = prop.owners[0].email || '';
        ownerPhone = prop.owners[0].phone || '';
      } else if (prop && prop.owner) {
        ownerName = prop.owner.name;
        ownerEmail = prop.owner.email || '';
        ownerPhone = prop.owner.phone || '';
      }

      return {
        id: d.id,
        property_title: d.property,
        client: d.client,
        client_email: d.client_email || 'Não informado',
        client_phone: d.client_phone || 'Não informado',
        client_doc: d.client_doc || 'Não informado',
        owner_name: ownerName,
        owner_email: ownerEmail,
        owner_phone: ownerPhone,
        type: d.type.toLowerCase() === 'locação' ? 'locacao' : 'venda',
        status: 'Ativo',
        start_date: d.created_at, // Mocking start date from deal creation
        end_date: '2027-01-01', // Mocking end date
        value: d.value,
        isDeal: true
      };
    });

    return [...normalContracts, ...convertedDeals];
  }, [contracts, deals, properties, contractTypeFilter]);

  const [view, setView] = useState<ViewState>('list');
  const [activeModal, setActiveModal] = useState<ModalState>('none');
  const [selectedContract, setSelectedContract] = useState<any>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('geral');
  const [auditContractId, setAuditContractId] = useState<string | null>(null);
  const [auditLabel, setAuditLabel] = useState('');
  const [chargeFilter, setChargeFilter] = useState<string>('Todos');
  
  // Settings Panel Tabs
  const [settingsTab, setSettingsTab] = useState<'taxas' | 'pagamento' | 'regua'>('taxas');

  const formatCurrency = (val: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val);

  // --- Derive charges from CRMContext transactions AND charges ---
  const charges = useMemo(() => {
    if (!selectedContract) return [];
    
    // 1. Map context charges (real financial records)
    const realCharges = contextCharges
      .filter(c => c.contract_id === selectedContract.id)
      .map(c => ({
        id: c.id,
        description: c.description || `Cobrança ${c.reference_month}`,
        type: c.type || 'Aluguel',
        value: c.total_amount,
        dueDate: c.due_date ? c.due_date.split('T')[0] : '',
        paymentDate: c.paid_at ? c.paid_at.split('T')[0] : null,
        status: c.status === 'paid' ? 'Pago' : (c.status === 'overdue' ? 'Em Atraso' : 'A Vencer'),
        method: c.payment_method || null,
        _source: 'charge'
      }));

    // 2. Map legacy transactions
    const txCharges = transactions
      .filter(t => t.contractId === selectedContract.id && t.type === 'receita' && t.dueDate)
      .map(t => ({
        id: t.id,
        description: t.description,
        type: t.category || 'Outros',
        value: t.value,
        dueDate: t.dueDate!,
        paymentDate: t.paymentDate || null,
        status: t.status === 'Pendente' ? 'A Vencer' : t.status,
        method: t.paymentMethod || null,
        _source: 'transaction'
      }));

    return [...realCharges, ...txCharges].sort((a, b) => b.dueDate.localeCompare(a.dueDate));
  }, [selectedContract, transactions, contextCharges]);

  // --- Derive repasses from CRMContext transactions ---
  const repasses = useMemo(() => {
    if (!selectedContract) return [];
    return transactions
      .filter(t => t.contractId === selectedContract.id && t.type === 'repasse')
      .map(t => ({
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
  }, [selectedContract, transactions]);

  // --- Derive financial history from context transactions ---
  const financialHistory = useMemo(() => {
    if (!selectedContract) return [];
    const contractTxs = transactions.filter(t => t.contractId === selectedContract.id);
    const monthLabels = ['Out', 'Nov', 'Dez', 'Jan', 'Fev', 'Mar'];
    const monthMap: Record<string, { receita: number; despesa: number; repasse: number }> = {};
    monthLabels.forEach(m => { monthMap[m] = { receita: 0, despesa: 0, repasse: 0 }; });
    
    const monthMapping: Record<string, string> = {
      '10': 'Out', '11': 'Nov', '12': 'Dez', '01': 'Jan', '02': 'Fev', '03': 'Mar'
    };
    
    contractTxs.forEach(t => {
      const monthNum = t.date.split('-')[1];
      const label = monthMapping[monthNum];
      if (!label || !monthMap[label]) return;
      if (t.type === 'receita' && t.status === 'Pago') monthMap[label].receita += t.value;
      else if (t.type === 'despesa') monthMap[label].despesa += t.value;
      else if (t.type === 'repasse' && t.status === 'Pago') monthMap[label].repasse += t.value;
    });
    
    return monthLabels.map(m => ({ month: m, ...monthMap[m] }));
  }, [selectedContract, transactions]);

  const openModal = (type: ModalState, contract: any) => {
    setSelectedContract(contract);
    setActiveModal(type);
  };

  const viewDetail = (contract: any) => {
    setSelectedContract(contract);
    setDetailTab('geral');
    setView('detail');
  };

  // --- Dar Baixa: update transaction in CRMContext ---
  const handleMarkAsPaid = async (chargeId: string) => {
    const charge = charges.find(c => c.id === chargeId);
    
    if (charge?._source === 'charge') {
      try {
        await markChargePaid(chargeId, { 
          paid_amount: charge.value, 
          payment_method: 'Manual', 
          paid_at: new Date().toISOString().split('T')[0] 
        });
      } catch (error) {
        console.error("Erro ao baixar cobrança:", error);
      }
    } else {
      updateTransaction(chargeId, {
        status: 'Pago',
        paymentDate: new Date().toISOString().split('T')[0],
        paymentMethod: 'Manual',
      });
    }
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
        bgClass="bg-slate-50"
        renderHeader={({ expandButton, closeButton }) => (
          <div className="bg-white px-6 py-4 border-b border-slate-200 flex items-center justify-between z-10 flex-shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-indigo-50 text-indigo-700 rounded-lg">
                {activeModal === 'cobrancas' ? <Settings className="w-5 h-5" /> : <TrendingUp className="w-5 h-5" />}
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {activeModal === 'cobrancas' ? `Configuracao de Cobrancas - ${selectedContract.id}` : 'Aplicar Reajuste Contratual'}
                </h2>
                <p className="text-sm text-slate-500">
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
                  <div className="flex p-1 bg-slate-100 rounded-xl mb-6">
                    <button onClick={() => setSettingsTab('taxas')} className={clsx("flex-1 py-2 text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-2", settingsTab === 'taxas' ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700")}>
                      <DollarSign className="w-4 h-4" /> Taxas e Parametros
                    </button>
                    <button onClick={() => setSettingsTab('pagamento')} className={clsx("flex-1 py-2 text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-2", settingsTab === 'pagamento' ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700")}>
                      <Settings className="w-4 h-4" /> Pagamento Automatico
                    </button>
                    <button onClick={() => setSettingsTab('regua')} className={clsx("flex-1 py-2 text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-2", settingsTab === 'regua' ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700")}>
                      <Bell className="w-4 h-4" /> Regua de Comunicacao
                    </button>
                  </div>
                  {settingsTab === 'taxas' && (
                    <div className="space-y-8">
                      <div className="grid grid-cols-2 gap-6 bg-white p-5 rounded-xl border border-slate-200">
                        <div><p className="text-xs text-slate-500 mb-1">Inquilino:</p><p className="text-sm font-semibold text-slate-900">{selectedContract.client}</p></div>
                        <div><p className="text-xs text-slate-500 mb-1">Imovel:</p><p className="text-sm font-semibold text-slate-900">{selectedContract.property_title}</p></div>
                      </div>
                      <section>
                        <h3 className="text-sm font-bold text-slate-900 mb-4">Valores e Vencimento</h3>
                        <div className="grid grid-cols-2 gap-4">
                          <div><label className="block text-xs font-medium text-slate-700 mb-1">Valor do Aluguel (R$)</label><input type="text" defaultValue={selectedContract.value} className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all" /></div>
                          <div><label className="block text-xs font-medium text-slate-700 mb-1">Dia de Vencimento</label><input type="number" defaultValue="5" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all" /></div>
                          <div className="col-span-2"><label className="block text-xs font-medium text-slate-700 mb-1">Emitir cobranca com antecedencia (dias)</label><input type="number" defaultValue="5" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all" /><p className="text-[10px] text-slate-400 mt-1">Quantos dias antes do vencimento a cobranca sera emitida</p></div>
                        </div>
                      </section>
                      <section>
                        <h3 className="text-sm font-bold text-slate-900 mb-4">Taxas e Encargos</h3>
                        <div className="grid grid-cols-2 gap-4">
                          <div><label className="block text-xs font-medium text-slate-700 mb-1">Taxa de Administracao (%)</label><input type="number" defaultValue="8" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all" /><p className="text-[10px] text-slate-400 mt-1">Percentual cobrado pela gestao do contrato</p></div>
                          <div><label className="block text-xs font-medium text-slate-700 mb-1">Multa por Atraso (%)</label><input type="number" defaultValue="2" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all" /><p className="text-[10px] text-slate-400 mt-1">Percentual aplicado sobre o valor em atraso</p></div>
                          <div className="col-span-2"><label className="block text-xs font-medium text-slate-700 mb-1">Juros por Atraso (% ao mes)</label><input type="number" defaultValue="1" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all" /><p className="text-[10px] text-slate-400 mt-1">Juros mensais aplicados sobre o valor em atraso</p></div>
                        </div>
                      </section>
                      <div className="flex justify-end pt-4"><button className="px-6 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors shadow-sm">Salvar Configuracoes</button></div>
                    </div>
                  )}
                  {settingsTab === 'pagamento' && (
                    <div className="space-y-4">
                      <div className="mb-6"><h3 className="text-base font-bold text-slate-900">Pagamento Automatico via Sistema</h3><p className="text-sm text-slate-500">Vincule contas da plataforma para pagamento automatico das contas inclusas no contrato</p></div>
                      {[1, 2].map((i) => (
                        <div key={i} className="bg-white border border-slate-200 p-4 rounded-xl flex items-center justify-between shadow-sm">
                          <div className="flex items-center gap-4"><div className="w-10 h-10 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center"><Zap className="w-5 h-5" /></div><div><h4 className="text-sm font-bold text-slate-900">Energia Eletrica</h4><p className="text-xs text-slate-500 mt-0.5">Valor estimado: R$ 800,00 - Pago por: Inquilino</p></div></div>
                          <button className="px-4 py-2 border border-slate-200 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 flex items-center gap-2 transition-colors"><Settings className="w-4 h-4" /> Configurar Pagamento</button>
                        </div>
                      ))}
                      <div className="bg-indigo-50 border border-indigo-100 p-4 rounded-xl mt-6"><h4 className="text-sm font-bold text-indigo-600 flex items-center gap-2 mb-1"><Zap className="w-4 h-4" /> Como funciona o pagamento automatico?</h4><p className="text-xs text-indigo-700 leading-relaxed">As contas serao pagas automaticamente pela conta vinculada na data de vencimento. Voce recebera notificacoes sobre cada pagamento realizado.</p></div>
                    </div>
                  )}
                  {settingsTab === 'regua' && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between mb-6">
                        <p className="text-sm text-slate-500">Configure quando e como os inquilinos serao notificados sobre suas cobrancas.</p>
                        <button className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors flex items-center gap-2"><Plus className="w-4 h-4" /> Nova Regra</button>
                      </div>
                      {[
                        { title: '1 dia de atraso', badge: 'Apos o vencimento', days: '1 dia', desc: 'Ola {tenant_name}, sua cobranca de {amount} venceu ontem ({due_date}). Multa e juros foram aplicados. Valor atualizado: {total_amount}.' },
                        { title: '7 dias de atraso', badge: 'Apos o vencimento', days: '7 dias', desc: 'Ola {tenant_name}, sua cobranca esta 7 dias em atraso. Valor atualizado com multa e juros: {total_amount}. Por favor, regularize.' },
                        { title: '15 dias de atraso', badge: 'Apos o vencimento', days: '15 dias', desc: 'URGENTE: {tenant_name}, sua cobranca esta 15 dias em atraso. Valor atualizado: {total_amount}. Entre em contato conosco.' },
                        { title: 'Lembrete 3 dias antes', badge: 'Antes do vencimento', days: '3 dias', desc: 'Ola {tenant_name}, sua cobranca de {amount} vence em 3 dias ({due_date}). Por favor, realize o pagamento para evitar multa e juros.' },
                        { title: 'Vencimento hoje', badge: 'No dia do vencimento', days: '', desc: 'Ola {tenant_name}, sua cobranca de {amount} vence hoje ({due_date}). Por favor, realize o pagamento o quanto antes.' }
                      ].map((rule, i) => (
                        <div key={i} className="bg-white border border-slate-200 p-5 rounded-xl shadow-sm flex gap-4">
                          <div className="mt-1 text-slate-400"><Mail className="w-5 h-5" /></div>
                          <div className="flex-1">
                            <div className="flex items-center gap-3 mb-2">
                              <h4 className="text-sm font-bold text-slate-900">{rule.title}</h4>
                              {rule.badge && <span className="text-[10px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">{rule.badge}</span>}
                              {rule.days && <span className="text-[10px] font-semibold text-slate-500 flex items-center gap-1"><Clock className="w-3 h-3" /> {rule.days}</span>}
                            </div>
                            <p className="text-xs text-slate-500 leading-relaxed pr-8">{rule.desc}</p>
                          </div>
                          <div className="flex flex-col items-end justify-between border-l border-slate-100 pl-4">
                            <div className="w-10 h-6 bg-indigo-600 rounded-full relative cursor-pointer shadow-inner"><div className="absolute right-1 top-1 w-4 h-4 bg-white rounded-full shadow"></div></div>
                            <div className="flex items-center gap-2 mt-4">
                              <button className="p-1.5 text-slate-400 hover:text-slate-600"><Bell className="w-4 h-4" /></button>
                              <button className="p-1.5 text-red-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-6 space-y-6">
                  <div className="grid grid-cols-2 gap-6 bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                    <div><p className="text-xs text-slate-500 mb-1">Valor Atual:</p><p className="text-lg font-bold text-slate-900">{formatCurrency(selectedContract.value)}</p></div>
                    <div className="text-right"><p className="text-xs text-slate-500 mb-1">Indice:</p><p className="text-lg font-bold text-slate-900">{selectedContract.index}</p></div>
                    <div className="col-span-2 pt-4 border-t border-slate-100 flex justify-between items-center"><span className="font-bold text-indigo-600">Novo Valor:</span><span className="text-2xl font-bold text-indigo-600">R$ 0,00</span></div>
                  </div>
                  <div className="space-y-4">
                    <div><label className="block text-sm font-medium text-slate-900 mb-1">Indice de Reajuste *</label><div className="relative"><select className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none appearance-none transition-all"><option>{selectedContract.index}</option><option>IPCA</option><option>INPC</option></select><ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" /></div></div>
                    <div className="grid grid-cols-2 gap-4">
                      <div><label className="block text-sm font-medium text-slate-900 mb-1">Percentual do Indice *</label><input type="text" placeholder="0,00" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all" /></div>
                      <div><label className="block text-sm font-medium text-slate-900 mb-1">Data Base *</label><div className="relative"><input type="text" defaultValue="11/03/2026" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all" /><Calendar className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" /></div></div>
                    </div>
                    <div><label className="block text-sm font-medium text-slate-900 mb-1">Observacoes</label><textarea rows={4} placeholder="Informacoes adicionais sobre o reajuste..." className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none resize-none transition-all"></textarea></div>
                  </div>
                  <div className="flex gap-4 pt-4">
                    <button onClick={() => setActiveModal('none')} className="flex-1 py-3 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl hover:bg-slate-50 transition-colors">Cancelar</button>
                    <button className="flex-1 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-md">Aplicar Reajuste</button>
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
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <h3 className="text-base font-bold text-slate-900 mb-6 flex items-center gap-2 pb-4 border-b border-slate-100"><Building2 className="w-5 h-5 text-indigo-600" /> Informacoes do Imovel</h3>
          <div className="space-y-4">
            <div className="flex items-start gap-3"><MapPin className="w-4 h-4 text-slate-400 mt-0.5" /><div><p className="text-xs text-slate-500 mb-1">Endereco</p><p className="text-sm font-bold text-slate-900">{selectedContract.property_title}</p></div></div>
            <div className="flex items-start gap-3"><DollarSign className="w-4 h-4 text-slate-400 mt-0.5" /><div><p className="text-xs text-slate-500 mb-1">Valor Mensal</p><p className="text-sm font-bold text-slate-900">{formatCurrency(selectedContract.value)}</p></div></div>
          </div>
        </div>
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <h3 className="text-base font-bold text-slate-900 mb-6 flex items-center gap-2 pb-4 border-b border-slate-100"><Calendar className="w-5 h-5 text-indigo-600" /> Periodo do Contrato</h3>
          <div className="grid grid-cols-2 gap-6 mb-6">
            <div><p className="text-xs text-slate-500 mb-1">Inicio</p><p className="text-sm font-bold text-slate-900">{selectedContract.start_date ? new Date(selectedContract.start_date).toLocaleDateString('pt-BR') : 'N/A'}</p></div>
            <div><p className="text-xs text-slate-500 mb-1">Termino</p><p className="text-sm font-bold text-slate-900">{selectedContract.end_date ? new Date(selectedContract.end_date).toLocaleDateString('pt-BR') : 'N/A'}</p></div>
          </div>
          <div className="grid grid-cols-2 gap-6">
            <div><p className="text-xs text-slate-500 mb-1">Dia de vencimento</p><p className="text-sm font-bold text-slate-900">Dia 10 de cada mes</p></div>
            <div><p className="text-xs text-slate-500 mb-1">Indice de Reajuste</p><p className="text-sm font-bold text-slate-900">{selectedContract.index || 'IGPM'}</p></div>
          </div>
        </div>
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <h3 className="text-base font-bold text-slate-900 mb-6 flex items-center gap-2 pb-4 border-b border-slate-100"><User className="w-5 h-5 text-indigo-600" /> Inquilino</h3>
          <div className="space-y-4">
            <div><p className="text-xs text-slate-500 mb-1">Nome</p><p className="text-sm font-bold text-slate-900">{selectedContract.client}</p></div>
            <div className="flex items-center gap-2 text-sm text-slate-600"><Mail className="w-4 h-4 text-slate-400" /> {selectedContract.client_email || 'Não informado'}</div>
            <div className="flex items-center gap-2 text-sm text-slate-600"><Phone className="w-4 h-4 text-slate-400" /> {selectedContract.client_phone || 'Não informado'}</div>
            <div className="flex items-center gap-2 text-sm text-slate-600"><FileText className="w-4 h-4 text-slate-400" /> CPF/CNPJ: {selectedContract.client_doc || 'Não informado'}</div>
          </div>
        </div>
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <h3 className="text-base font-bold text-slate-900 mb-6 flex items-center gap-2 pb-4 border-b border-slate-100"><Crown className="w-5 h-5 text-indigo-600" /> Proprietario</h3>
          <div className="space-y-4">
            <div><p className="text-xs text-slate-500 mb-1">Nome</p><p className="text-sm font-bold text-slate-900">{selectedContract.owner_name || 'Não informado'}</p></div>
            <div className="flex items-center gap-2 text-sm text-slate-600"><Mail className="w-4 h-4 text-slate-400" /> {selectedContract.owner_email || 'Não informado'}</div>
            <div className="flex items-center gap-2 text-sm text-slate-600"><Phone className="w-4 h-4 text-slate-400" /> {selectedContract.owner_phone || 'Não informado'}</div>
            <div className="flex items-center gap-2 text-sm text-slate-600"><CreditCard className="w-4 h-4 text-slate-400" /> Dados Bancários não cadastrados</div>
          </div>
        </div>
        {/* Garantia */}
        <div className="md:col-span-2 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <h3 className="text-base font-bold text-slate-900 mb-6 flex items-center gap-2 pb-4 border-b border-slate-100"><ShieldCheck className="w-5 h-5 text-indigo-600" /> Garantia Locaticia</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div><p className="text-xs text-slate-500 mb-1">Tipo de Garantia</p><p className="text-sm font-bold text-slate-900">{selectedContract.guarantee_type || 'Não informada'}</p></div>
            <div><p className="text-xs text-slate-500 mb-1">Valor Depositado</p><p className="text-sm font-bold text-slate-900">{selectedContract.guarantee_value ? formatCurrency(selectedContract.guarantee_value) : 'N/A'}</p></div>
            <div><p className="text-xs text-slate-500 mb-1">Status</p>
              {selectedContract.guarantee_type ? (
                <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-[11px] font-bold uppercase tracking-wider rounded-md border border-emerald-100 inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Ativa</span>
              ) : (
                <span className="px-2.5 py-1 bg-slate-50 text-slate-500 text-[11px] font-bold uppercase tracking-wider rounded-md border border-slate-200 inline-flex items-center gap-1"><AlertCircle className="w-3 h-3" /> Pendente</span>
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
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2 rounded-lg bg-indigo-50 text-indigo-600"><DollarSign className="w-5 h-5" /></div>
            <h3 className="text-sm font-medium text-slate-500">Aluguel Vigente</h3>
          </div>
          <p className="text-2xl font-bold text-slate-900">{formatCurrency(selectedContract.value)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600"><CheckCircle2 className="w-5 h-5" /></div>
            <h3 className="text-sm font-medium text-slate-500">Recebido (6m)</h3>
          </div>
          <p className="text-2xl font-bold text-slate-900">{formatCurrency(chargeStats.paid)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2 rounded-lg bg-red-50 text-red-600"><AlertCircle className="w-5 h-5" /></div>
            <h3 className="text-sm font-medium text-slate-500">Em Atraso</h3>
          </div>
          <p className="text-2xl font-bold text-slate-900">{formatCurrency(chargeStats.overdue)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2 rounded-lg bg-purple-50 text-purple-600"><Percent className="w-5 h-5" /></div>
            <h3 className="text-sm font-medium text-slate-500">Taxa Admin. (8%)</h3>
          </div>
          <p className="text-2xl font-bold text-slate-900">{formatCurrency(selectedContract.value * 0.08)}</p>
        </div>
      </div>

      {/* Chart */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2"><BarChart3 className="w-5 h-5 text-indigo-600" /> Fluxo Financeiro - Ultimos 6 meses</h3>
          <button className="px-3 py-1.5 text-xs font-bold text-slate-600 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors flex items-center gap-1.5"><Download className="w-3.5 h-3.5" /> Exportar</button>
        </div>
        <RC height={280}>
            <BarChart data={financialHistory} barGap={4}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#94a3b8' }} />
            <YAxis tick={{ fontSize: 12, fill: '#94a3b8' }} tickFormatter={(v) => `${(v/1000).toFixed(0)}k`} />
            <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 13 }} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="receita" name="Receita" fill="#6366f1" radius={[4,4,0,0]} />
            <Bar dataKey="despesa" name="Despesa" fill="#f43f5e" radius={[4,4,0,0]} />
            <Bar dataKey="repasse" name="Repasse" fill="#10b981" radius={[4,4,0,0]} />
          </BarChart>
        </RC>
      </div>

      {/* Recent Transactions */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-200 bg-slate-50/50">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2"><Wallet className="w-5 h-5 text-indigo-600" /> Resumo de Pagamentos Recentes</h3>
        </div>
        <div className="divide-y divide-slate-100">
          {charges.filter(c => c.status === 'Pago').slice(0, 5).map(charge => (
            <div key={charge.id} className="flex items-center justify-between px-6 py-4 hover:bg-slate-50/50 transition-colors">
              <div className="flex items-center gap-4">
                <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center"><CheckCircle2 className="w-4 h-4" /></div>
                <div>
                  <p className="text-sm font-medium text-slate-900">{charge.description}</p>
                  <p className="text-xs text-slate-500">Pago em {charge.paymentDate} via {charge.method}</p>
                </div>
              </div>
              <span className="text-sm font-bold text-slate-900">{formatCurrency(charge.value)}</span>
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
          <h3 className="text-base font-bold text-slate-900">Contas de Consumo Vinculadas</h3>
          <p className="text-sm text-slate-500 mt-1">Gerencie todas as contas de consumo associadas a este contrato</p>
        </div>
        <button className="px-4 py-2 bg-indigo-600 text-white text-sm font-bold rounded-lg hover:bg-indigo-700 transition-colors shadow-sm flex items-center gap-2"><Plus className="w-4 h-4" /> Vincular Conta</button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <p className="text-xs text-slate-500 mb-1">Total Contas Inquilino</p>
          <p className="text-xl font-bold text-slate-900">{formatCurrency(MOCK_UTILITY_ACCOUNTS.filter(u => u.responsibleParty === 'Inquilino').reduce((s, u) => s + u.value, 0))}</p>
          <p className="text-[10px] text-slate-400 mt-1">{MOCK_UTILITY_ACCOUNTS.filter(u => u.responsibleParty === 'Inquilino').length} contas vinculadas</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <p className="text-xs text-slate-500 mb-1">Total Contas Proprietario</p>
          <p className="text-xl font-bold text-slate-900">{formatCurrency(MOCK_UTILITY_ACCOUNTS.filter(u => u.responsibleParty === 'Proprietario').reduce((s, u) => s + u.value, 0))}</p>
          <p className="text-[10px] text-slate-400 mt-1">{MOCK_UTILITY_ACCOUNTS.filter(u => u.responsibleParty === 'Proprietario').length} contas vinculadas</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <p className="text-xs text-slate-500 mb-1">Pendencias</p>
          <p className="text-xl font-bold text-red-600">{MOCK_UTILITY_ACCOUNTS.filter(u => u.status === 'Pendente').length}</p>
          <p className="text-[10px] text-slate-400 mt-1">contas com pagamento pendente</p>
        </div>
      </div>

      {/* Account Cards */}
      <div className="space-y-3">
        {MOCK_UTILITY_ACCOUNTS.map(account => (
          <div key={account.id} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm hover:border-indigo-200 transition-colors">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-4">
                <div className={clsx(
                  "w-11 h-11 rounded-xl flex items-center justify-center shrink-0",
                  account.status === 'Pendente' ? "bg-red-50 text-red-600" : "bg-indigo-50 text-indigo-600"
                )}>
                  {UTILITY_ICONS[account.icon]}
                </div>
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <h4 className="text-sm font-bold text-slate-900">{account.type}</h4>
                    <span className={clsx(
                      "text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border",
                      account.status === 'Em Dia' ? "bg-emerald-50 text-emerald-700 border-emerald-100" : "bg-red-50 text-red-700 border-red-100"
                    )}>{account.status}</span>
                  </div>
                  <p className="text-xs text-slate-500">{account.provider} - Conta: {account.account}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-slate-500">
                    <span>Responsavel: <span className="font-medium text-slate-700">{account.responsibleParty}</span></span>
                    <span>Pagamento: <span className="font-medium text-slate-700">{account.paymentMethod}</span></span>
                    <span>Ultimo Pgto: <span className="font-medium text-slate-700">{account.lastPayment}</span></span>
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-lg font-bold text-slate-900">{formatCurrency(account.value)}</p>
                <p className="text-[10px] text-slate-400 mt-1">Prox. Venc: {account.nextDue}</p>
                <div className="flex items-center gap-1.5 mt-2 justify-end">
                  <button className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-md transition-colors"><Eye className="w-3.5 h-3.5" /></button>
                  <button className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-md transition-colors"><Settings className="w-3.5 h-3.5" /></button>
                  <button className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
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
          <h3 className="text-base font-bold text-slate-900">Historico de Cobrancas</h3>
          <p className="text-sm text-slate-500 mt-1">Gerencie todas as cobrancas emitidas para este contrato</p>
        </div>
        <div className="flex items-center gap-3">
          <button className="px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-2"><Send className="w-4 h-4" /> Enviar Lembrete</button>
          <button onClick={() => setActiveModal('novaCobranca')} className="px-4 py-2 bg-indigo-600 text-white text-sm font-bold rounded-lg hover:bg-indigo-700 transition-colors shadow-sm flex items-center gap-2"><Plus className="w-4 h-4" /> Nova Cobranca</button>
        </div>
      </div>

      {/* Stats Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl p-3 border bg-slate-50 border-slate-200">
          <p className="text-[10px] font-medium text-slate-600">Total Cobrado</p>
          <p className="text-lg font-bold text-slate-900">{formatCurrency(chargeStats.total)}</p>
        </div>
        <div className="rounded-xl p-3 border bg-emerald-50 border-emerald-100">
          <p className="text-[10px] font-medium text-emerald-600">Recebido</p>
          <p className="text-lg font-bold text-emerald-900">{formatCurrency(chargeStats.paid)}</p>
        </div>
        <div className="rounded-xl p-3 border bg-red-50 border-red-100">
          <p className="text-[10px] font-medium text-red-600">Em Atraso</p>
          <p className="text-lg font-bold text-red-900">{formatCurrency(chargeStats.overdue)}</p>
        </div>
        <div className="rounded-xl p-3 border bg-blue-50 border-blue-100">
          <p className="text-[10px] font-medium text-blue-600">A Vencer</p>
          <p className="text-lg font-bold text-blue-900">{formatCurrency(chargeStats.pending)}</p>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex items-center gap-2">
        {['Todos', 'Pago', 'A Vencer', 'Em Atraso'].map(filter => (
          <button key={filter} onClick={() => setChargeFilter(filter)} className={clsx(
            "px-3 py-1.5 text-xs font-bold rounded-lg transition-all border",
            chargeFilter === filter ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
          )}>
            {filter} {filter !== 'Todos' && `(${charges.filter(c => c.status === filter).length})`}
          </button>
        ))}
      </div>

      {/* Charges Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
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
                <tr key={charge.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-6 py-4 font-mono text-xs text-slate-500">{charge.id}</td>
                  <td className="px-6 py-4 font-medium text-slate-900">{charge.description}</td>
                  <td className="px-6 py-4"><span className="text-xs font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded">{charge.type}</span></td>
                  <td className="px-6 py-4 text-slate-600">{charge.dueDate}</td>
                  <td className="px-6 py-4 font-bold text-slate-900">{formatCurrency(charge.value)}</td>
                  <td className="px-6 py-4">
                    <span className={clsx(
                      "inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full text-[11px] font-bold border uppercase tracking-wider",
                      charge.status === 'Pago' ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                      charge.status === 'A Vencer' ? "bg-blue-50 text-blue-700 border-blue-200" :
                      "bg-red-50 text-red-700 border-red-200"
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
                        <button className="text-xs font-bold text-indigo-600 hover:text-indigo-800 px-2 py-1 rounded hover:bg-indigo-50 transition-colors">Ver Recibo</button>
                      ) : charge.status === 'Em Atraso' ? (
                        <>
                          <button onClick={() => handleMarkAsPaid(charge.id)} className="text-xs font-bold text-emerald-600 hover:text-emerald-800 px-2 py-1 rounded hover:bg-emerald-50 transition-colors flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Dar Baixa</button>
                          <button className="text-xs font-bold text-slate-600 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-50 transition-colors flex items-center gap-1"><Send className="w-3 h-3" /> Notificar</button>
                        </>
                      ) : (
                        <>
                          <button className="text-xs font-bold text-indigo-600 hover:text-indigo-800 px-2 py-1 rounded hover:bg-indigo-50 transition-colors">Gerar Boleto</button>
                          <button onClick={() => handleMarkAsPaid(charge.id)} className="text-xs font-bold text-emerald-600 hover:text-emerald-800 px-2 py-1 rounded hover:bg-emerald-50 transition-colors flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Dar Baixa</button>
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
            <h3 className="text-base font-bold text-slate-900">Repasses ao Proprietario</h3>
            <p className="text-sm text-slate-500 mt-1">Controle de repasses mensais com deducoes e taxas aplicadas</p>
          </div>
          <div className="flex items-center gap-3">
            <button className="px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-lg hover:bg-slate-50 transition-colors shadow-sm flex items-center gap-2"><Download className="w-4 h-4" /> Exportar Extrato</button>
            <button onClick={() => setActiveModal('novoRepasse')} className="px-4 py-2 bg-indigo-600 text-white text-sm font-bold rounded-lg hover:bg-indigo-700 transition-colors shadow-sm flex items-center gap-2"><Plus className="w-4 h-4" /> Novo Repasse</button>
          </div>
        </div>

        {/* Next Repasse Card */}
        {nextRepasse && (
          <div className="bg-gradient-to-r from-indigo-600 to-indigo-700 rounded-2xl p-6 text-white shadow-lg">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <p className="text-indigo-200 text-xs font-medium mb-1">Proximo Repasse - {nextRepasse.month}</p>
                <p className="text-3xl font-bold">{formatCurrency(nextRepasse.netRepasse)}</p>
                <div className="flex flex-wrap gap-4 mt-3 text-xs text-indigo-200">
                  <span>Aluguel Bruto: {formatCurrency(nextRepasse.grossRent)}</span>
                  <span>Taxa Admin: -{formatCurrency(nextRepasse.adminFee)}</span>
                  <span>Deducoes: -{formatCurrency(nextRepasse.utilityDeductions + nextRepasse.maintenanceDeductions)}</span>
                </div>
              </div>
              <button onClick={() => handleProcessRepasse(nextRepasse.id)} className="px-6 py-3 bg-white text-indigo-700 font-bold rounded-xl hover:bg-indigo-50 transition-colors shadow-md flex items-center gap-2">
                <Banknote className="w-5 h-5" /> Processar Repasse
              </button>
            </div>
          </div>
        )}

        {/* Repasse Breakdown (Demonstrativo) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h4 className="text-sm font-bold text-slate-900 mb-4 flex items-center gap-2"><Receipt className="w-4 h-4 text-indigo-600" /> Demonstrativo de Repasse - {nextRepasse?.month || 'Mensal'}</h4>
          <div className="space-y-3">
            <div className="flex justify-between items-center py-2"><span className="text-sm text-slate-600">Aluguel Bruto</span><span className="text-sm font-bold text-slate-900">{formatCurrency(nextRepasse?.grossRent || selectedContract?.value || 0)}</span></div>
            <div className="flex justify-between items-center py-2 text-red-600"><span className="text-sm">(-) Taxa de Administracao (8%)</span><span className="text-sm font-bold">-{formatCurrency(nextRepasse?.adminFee || 0)}</span></div>
            <div className="flex justify-between items-center py-2 text-red-600"><span className="text-sm">(-) Deducoes de contas</span><span className="text-sm font-bold">-{formatCurrency(nextRepasse?.utilityDeductions || 0)}</span></div>
            <div className="flex justify-between items-center py-2 text-red-600"><span className="text-sm">(-) Manutencoes pendentes</span><span className="text-sm font-bold">-{formatCurrency(nextRepasse?.maintenanceDeductions || 0)}</span></div>
            <div className="border-t-2 border-slate-200 pt-3 flex justify-between items-center">
              <span className="text-base font-bold text-slate-900">Valor Liquido do Repasse</span>
              <span className="text-xl font-bold text-emerald-600">{formatCurrency(nextRepasse?.netRepasse || 0)}</span>
            </div>
          </div>
        </div>

        {/* History Table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200 bg-slate-50/50">
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2"><Wallet className="w-4 h-4 text-indigo-600" /> Historico de Repasses</h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-white text-slate-500 border-b border-slate-200">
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
                  <tr key={rep.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-6 py-4 font-medium text-slate-900">{rep.month}</td>
                    <td className="px-6 py-4 text-slate-600">{formatCurrency(rep.grossRent)}</td>
                    <td className="px-6 py-4 text-red-600">-{formatCurrency(rep.adminFee)}</td>
                    <td className="px-6 py-4 text-red-600">-{formatCurrency(rep.utilityDeductions + rep.maintenanceDeductions)}</td>
                    <td className="px-6 py-4 font-bold text-emerald-700">{formatCurrency(rep.netRepasse)}</td>
                    <td className="px-6 py-4">
                      <span className={clsx(
                        "inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full text-[11px] font-bold border uppercase tracking-wider",
                        rep.status === 'Processado' ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-700 border-amber-200"
                      )}>
                        {rep.status === 'Processado' ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                        {rep.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      {rep.status === 'Processado' ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <button className="text-xs font-bold text-indigo-600 hover:text-indigo-800 px-2 py-1 rounded hover:bg-indigo-50 transition-colors">Comprovante</button>
                          <button className="text-xs font-bold text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-50 transition-colors flex items-center gap-1"><Download className="w-3 h-3" /> PDF</button>
                        </div>
                      ) : (
                        <button onClick={() => handleProcessRepasse(rep.id)} className="text-xs font-bold text-emerald-600 hover:text-emerald-800 px-2 py-1 rounded hover:bg-emerald-50 transition-colors flex items-center gap-1"><Banknote className="w-3 h-3" /> Processar</button>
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
    <div className="flex-1 overflow-y-auto bg-slate-50 p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-sm text-slate-500 mb-4">
          <button onClick={() => setView('list')} className="hover:text-slate-900 flex items-center gap-1"><Home className="w-3.5 h-3.5" /> Inicio</button>
          <span>/</span>
          <button onClick={() => setView('list')} className="hover:text-slate-900">Contratos Ativos</button>
          <span>/</span>
          <span className="text-slate-900 font-medium">{selectedContract.id}</span>
        </div>

        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <div>
            <button onClick={() => setView('list')} className="flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900 mb-2"><ArrowLeft className="w-4 h-4" /> Voltar</button>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-slate-900">{selectedContract.id}</h1>
              <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-[11px] font-bold uppercase tracking-wider rounded-md border border-emerald-100 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> {selectedContract.status === ContractStatus.ACTIVE ? 'Ativo' : 'Encerrado'}</span>
            </div>
            <p className="text-sm text-slate-500 mt-1">{selectedContract.client} - {selectedContract.property_title}</p>
          </div>
          <div className="flex items-center gap-3">
            <button 
              onClick={() => { setAuditContractId(selectedContract.id); setAuditLabel(`${selectedContract.id} - ${selectedContract.client}`); }}
              className="px-4 py-2 border border-slate-200 text-slate-700 bg-white text-sm font-bold rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-2"
            ><History className="w-4 h-4" /> Historico</button>
            <button className="px-4 py-2 border border-red-200 text-red-600 bg-red-50 text-sm font-bold rounded-lg hover:bg-red-100 transition-colors flex items-center gap-2"><X className="w-4 h-4" /> Encerrar</button>
            <button className="px-4 py-2 bg-indigo-600 text-white text-sm font-bold rounded-lg hover:bg-indigo-700 transition-colors shadow-sm flex items-center gap-2"><Settings className="w-4 h-4" /> Editar</button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex bg-white border border-slate-200 rounded-xl p-1 shadow-sm overflow-x-auto">
          {DETAIL_TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setDetailTab(tab.id)}
              className={clsx(
                "flex-1 py-2.5 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-2 min-w-[120px]",
                detailTab === tab.id
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-500 hover:text-slate-700 hover:bg-slate-50"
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
    <div className="flex flex-col h-full bg-slate-50/50 dark:bg-slate-900 font-sans relative overflow-hidden">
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
          <div className="flex-none px-6 lg:px-8 py-6 border-b border-slate-200 bg-white sticky top-0 z-10">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Contratos</h1>
                <p className="text-sm text-slate-500 mt-1">Gerencie todos os contratos de locacao e configuracoes</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors shadow-sm"><Droplet className="w-4 h-4" /> Registrar Conta</button>
                <button className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors shadow-sm"><FileText className="w-4 h-4" /> Gerar Repasse</button>
                <button className="flex items-center gap-2 px-5 py-2 bg-indigo-600 text-white text-sm font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-md"><Plus className="w-4 h-4" /> Novo Contrato</button>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-6 lg:p-8 space-y-8">
            {/* KPIs */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-5 hover:border-indigo-200 transition-colors">
                <div className="w-12 h-12 rounded-xl bg-slate-50 flex items-center justify-center border border-slate-100"><Calendar className="w-6 h-6 text-slate-500" /></div>
                <div><p className="text-sm font-medium text-slate-500 mb-1">Contratos Ativos</p><h2 className="text-3xl font-bold text-slate-900">68</h2></div>
              </div>
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-5 hover:border-indigo-200 transition-colors">
                <div className="w-12 h-12 rounded-xl bg-slate-50 flex items-center justify-center border border-slate-100"><DollarSign className="w-6 h-6 text-slate-500" /></div>
                <div><p className="text-sm font-medium text-slate-500 mb-1">Receita Mensal</p><div className="flex items-baseline gap-2"><h2 className="text-3xl font-bold text-slate-900">R$ 287,5K</h2><span className="text-xs font-bold text-emerald-600 flex items-center"><TrendingUp className="w-3 h-3 mr-0.5" /> 12,3%</span></div></div>
              </div>
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-5 hover:border-indigo-200 transition-colors">
                <div className="w-12 h-12 rounded-xl bg-slate-50 flex items-center justify-center border border-slate-100"><Clock className="w-6 h-6 text-slate-500" /></div>
                <div><p className="text-sm font-medium text-slate-500 mb-1">Renovacoes Proximas</p><h2 className="text-3xl font-bold text-slate-900">12</h2></div>
              </div>
            </div>

            {/* List */}
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-slate-900">Lista de Contratos</h2>
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                {/* Filters */}
                <div className="p-4 border-b border-slate-200 flex flex-wrap gap-4 items-center justify-between bg-slate-50/50">
                  <div className="relative flex-1 min-w-[280px] max-w-md">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input type="text" placeholder="Buscar por inquilino ou imovel..." className="w-full pl-9 pr-4 py-2 bg-slate-100 border-transparent rounded-xl text-sm focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 outline-none transition-all" />
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-500">Tipo:</span>
                      <select 
                        value={contractTypeFilter}
                        onChange={(e) => setContractTypeFilter(e.target.value as any)}
                        className="bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-lg px-3 py-2 outline-none"
                      >
                        <option value="Todos">Todos</option>
                        <option value="locacao">Locação</option>
                        <option value="venda">Venda</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-500">Status:</span>
                      <select className="bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-lg px-3 py-2 outline-none"><option>Todos</option><option>Ativos</option></select>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-500">Ordenar por:</span>
                      <select className="bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-lg px-3 py-2 outline-none"><option>Inquilino</option><option>Valor</option></select>
                    </div>
                  </div>
                  <div className="text-xs text-slate-400 font-medium ml-auto hidden xl:block">{filteredContracts.length} contratos</div>
                </div>

                {/* Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[1000px]">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-400 text-xs font-medium tracking-wide">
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
                        <tr key={contract.id} className="hover:bg-slate-50/80 transition-colors group">
                          <td className="px-6 py-4">
                            <div className={clsx(
                              "w-8 h-8 rounded-lg flex items-center justify-center",
                              contract.type === 'venda' ? "bg-emerald-50 text-emerald-700" : "bg-indigo-50 text-indigo-700"
                            )}>
                              {contract.type === 'venda' ? <DollarSign className="w-4 h-4" /> : <Home className="w-4 h-4" />}
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                              {contract.display_id || contract.id.substring(0, 8)}
                              {(contract as any).isDeal && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 text-[9px] uppercase tracking-wider">Negócio</span>}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <div className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center text-slate-400"><User className="w-3 h-3" /></div>
                              <span className="text-sm font-medium text-slate-700">{contract.client}</span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2 text-sm text-slate-600"><MapPin className="w-3.5 h-3.5 text-slate-400" /><span className="truncate max-w-[200px]" title={contract.property_title}>{contract.property_title}</span></div>
                          </td>
                          <td className="px-6 py-4"><span className="text-sm font-bold text-slate-900">{formatCurrency(contract.value)}</span></td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-700">{contract.index || (contract.type === 'venda' ? 'À Vista' : 'IGPM')}</span>
                              {contract.autoIndex && <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100">Auto</span>}
                            </div>
                          </td>
                          <td className="px-6 py-4"><span className="text-sm text-slate-600">{contract.nextAdjustment || '-'}</span></td>
                          <td className="px-6 py-4"><span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-[11px] font-bold uppercase tracking-wider rounded-md border border-emerald-100">{contract.status}</span></td>
                          <td className="px-6 py-4">
                            <div className="flex items-center justify-end gap-2">
                              <button onClick={() => openModal('cobrancas', contract)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg transition-colors"><Settings className="w-3.5 h-3.5" /> Cobrancas</button>
                              {contract.type === 'locacao' && (
                                <button onClick={() => openModal('reajuste', contract)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg transition-colors"><TrendingUp className="w-3.5 h-3.5" /> Reajustar</button>
                              )}
                              <button onClick={() => viewDetail(contract)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg transition-colors"><Eye className="w-3.5 h-3.5" /> Ver</button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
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
