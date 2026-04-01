import React, { useState, useMemo } from "react";
import {
  AlertCircle,
  Phone,
  Shield,
  Gavel,
  Search,
  FileText,
  DollarSign,
  Maximize2,
  Minimize2,
  X,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Info
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { useCRM } from "../context/CRMContext";
import { useFocusMode } from "../context/FocusModeContext";

const STATUS_MAP: Record<string, string> = {
  'ACTIVE': 'Em Cobrança',
  'NEGOTIATED': 'Negociado',
  'GUARANTEE_ACTIVATED': 'Garantia Acionada',
  'JUDICIAL': 'Judicial',
  'RESOLVED': 'Resolvido',
};

type DisplayItem = { 
  id: string; 
  collectionId: string;
  inquilino: string; 
  imovel: string; 
  valor: number; 
  dias: number; 
  status: string 
};
type ModalState = 'none' | 'procedimento' | 'negociacao' | 'garantia' | 'rescisao' | 'judicial';

export function Inadimplencia() {
  const { collections, addCollectionAction, updateCollection, processDelinquency } = useCRM();
  const { focusMode } = useFocusMode();
  const [activeModal, setActiveModal] = useState<ModalState>('none');
  const [selectedItem, setSelectedItem] = useState<DisplayItem | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  // Form states
  const [actionType, setActionType] = useState('Ligação Telefônica');
  const [actionDesc, setActionDesc] = useState('');
  const [loading, setLoading] = useState(false);
  const [negotiatedValue, setNegotiatedValue] = useState('');
  const [negotiationNotes, setNegotiationNotes] = useState('');

  const handleNegotiation = async () => {
    if (!selectedItem || !negotiatedValue) {
      toast.error("Informe o valor negociado.");
      return;
    }
    setLoading(true);
    try {
      // Remove currency formatting if any
      const amount = parseFloat(negotiatedValue.replace(/[^\d.,]/g, '').replace(',', '.'));
      
      await updateCollection(selectedItem.collectionId, {
        status: 'NEGOTIATED',
        negotiated_amount: amount,
        notes: negotiationNotes
      });
      toast.success("Negociação registrada com sucesso!");
      closeModal();
      setNegotiatedValue('');
      setNegotiationNotes('');
    } catch (error) {
      console.error(error);
      toast.error("Erro ao registrar negociação.");
    } finally {
      setLoading(false);
    }
  };

  const handleGarantia = async () => {
    if (!selectedItem) return;
    setLoading(true);
    try {
      await updateCollection(selectedItem.collectionId, {
        status: 'LEGAL_ACTION', // Usando LEGAL_ACTION para representar acionamento de garantia temporariamente
        notes: "Garantia acionada"
      });
      toast.success("Garantia acionada com sucesso!");
      closeModal();
    } catch (error) {
      toast.error("Erro ao acionar garantia.");
    } finally {
      setLoading(false);
    }
  };

  const handleRescisao = async () => {
    if (!selectedItem) return;
    setLoading(true);
    try {
      await updateCollection(selectedItem.collectionId, {
        status: 'LEGAL_ACTION', // Usando LEGAL_ACTION para representar processo de rescisão
        notes: "Processo de rescisão iniciado"
      });
      toast.success("Processo de rescisão iniciado!");
      closeModal();
    } catch (error) {
      toast.error("Erro ao iniciar rescisão.");
    } finally {
      setLoading(false);
    }
  };

  const handleJudicial = async () => {
    if (!selectedItem) return;
    setLoading(true);
    try {
      await updateCollection(selectedItem.collectionId, {
        status: 'LEGAL_ACTION',
        notes: "Processo judicial iniciado"
      });
      toast.success("Ação judicial registrada!");
      closeModal();
    } catch (error) {
      toast.error("Erro ao registrar ação judicial.");
    } finally {
      setLoading(false);
    }
  };

  const inadimplentesData: DisplayItem[] = useMemo(() => {
    let data = collections.map(c => ({
      id: c.contract_id,
      collectionId: c.id,
      inquilino: c.debtor_name,
      imovel: c.contract_id, // Idealmente viria do backend o nome do imóvel
      valor: c.total_debt,
      dias: c.days_overdue,
      status: STATUS_MAP[c.status] || c.status,
    }));

    if (searchTerm) {
      const lower = searchTerm.toLowerCase();
      data = data.filter(item => 
        item.inquilino.toLowerCase().includes(lower) ||
        item.id.toLowerCase().includes(lower) ||
        item.imovel.toLowerCase().includes(lower)
      );
    }

    return data;
  }, [collections, searchTerm]);
  
  const [isExpanded, setIsExpanded] = useState(false);
  const toggleExpand = () => setIsExpanded(prev => !prev);

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val);
  };

  const openModal = (type: ModalState, item: typeof inadimplentesData[0]) => {
    setSelectedItem(item);
    setActiveModal(type);
  };

  const closeModal = () => {
    setActiveModal('none');
    setTimeout(() => setSelectedItem(null), 300);
  };

  const handleRegisterAction = async () => {
    if (!selectedItem || !actionDesc) {
      toast.error("Preencha a descrição da ação.");
      return;
    }
    setLoading(true);
    try {
      await addCollectionAction(selectedItem.collectionId, {
        type: actionType,
        description: actionDesc
      });
      toast.success("Ação registrada com sucesso!");
      
      // Auto-trigger WhatsApp message generation intent
      if (actionType === "Mensagem WhatsApp") {
         const messageTemplate = `Olá ${selectedItem.inquilino}, identificamos uma pendência no valor de ${formatCurrency(selectedItem.valor)} referente ao contrato ${selectedItem.imovel}. Por favor, entre em contato conosco para regularização.`;
         toast.info("Acesse a aba de Mensagens para enviar a cobrança ao cliente.", {
            description: "O texto sugerido foi copiado para a área de transferência.",
            duration: 8000,
         });
         navigator.clipboard.writeText(messageTemplate).catch(() => {});
      }
      
      closeModal();
      setActionDesc('');
    } catch (error) {
      console.error(error);
      toast.error("Erro ao registrar ação.");
    } finally {
      setLoading(false);
    }
  };

  const getStatusStyle = (status: string) => {
    switch(status) {
      case 'Em Cobrança': return 'bg-primary-100 text-primary-800';
      case 'Garantia Acionada': return 'bg-amber-100 text-amber-800 border border-amber-200';
      case 'Judicial': return 'bg-rose-600 text-white';
      case 'Negociado': return 'bg-slate-100 text-slate-600 border border-slate-200';
      default: return 'bg-slate-100 text-slate-600';
    }
  };

  const handleProcessDelinquency = async () => {
    setIsProcessing(true);
    try {
      const result = await processDelinquency();
      toast.success(
        `Processamento concluído! ` +
        `${result?.collections_created || 0} criados, ` +
        `${result?.charges_marked_overdue || 0} cobranças atualizadas.`
      );
    } catch (error) {
      toast.error("Erro ao processar inadimplência manualmente.");
    } finally {
      setIsProcessing(false);
    }
  };

  const renderModalHeader = (title: string, icon: React.ReactNode) => (
    <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between bg-white z-10">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-primary-50 flex items-center justify-center text-primary-600">
          {icon}
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{selectedItem?.id} - {selectedItem?.inquilino}</p>
        </div>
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
        <button onClick={closeModal} className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors">
          <X className="w-5 h-5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full bg-slate-50/50 dark:bg-slate-900 font-sans relative overflow-hidden">
      {/* Header */}
      <div className="flex-none px-6 lg:px-8 py-6 border-b border-slate-200 bg-white sticky top-0 z-10">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Gestão de Inadimplência</h1>
            <p className="text-sm text-slate-500 mt-1">Gerencie cobranças, garantias e processos judiciais de forma eficiente</p>
          </div>
          <button 
            onClick={handleProcessDelinquency}
            disabled={isProcessing}
            className={clsx(
              "flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-lg shadow-sm transition-colors",
              isProcessing ? "bg-slate-100 text-slate-400 cursor-not-allowed" : "bg-primary-600 text-white hover:bg-primary-700"
            )}
          >
            {isProcessing ? "Processando..." : "Processar Inadimplência"}
          </button>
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
              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center">
                      <AlertCircle className="w-4 h-4 text-slate-600" />
                    </div>
                    <span className="text-sm font-medium text-slate-600">Total em Atraso</span>
                  </div>
                  <h2 className="text-3xl font-bold text-slate-900">{formatCurrency(inadimplentesData.reduce((s, i) => s + i.valor, 0))}</h2>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center">
                      <Phone className="w-4 h-4 text-slate-600" />
                    </div>
                    <span className="text-sm font-medium text-slate-600">Em Cobrança</span>
                  </div>
                  <h2 className="text-3xl font-bold text-slate-900">{inadimplentesData.filter(i => i.status === 'Em Cobrança').length}</h2>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center">
                      <Shield className="w-4 h-4 text-slate-600" />
                    </div>
                    <span className="text-sm font-medium text-slate-600">Garantias Acionadas</span>
                  </div>
                  <h2 className="text-3xl font-bold text-slate-900">{inadimplentesData.filter(i => i.status === 'Garantia Acionada').length}</h2>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center">
                      <Gavel className="w-4 h-4 text-slate-600" />
                    </div>
                    <span className="text-sm font-medium text-slate-600">Processos Judiciais</span>
                  </div>
                  <h2 className="text-3xl font-bold text-slate-900">{inadimplentesData.filter(i => i.status === 'Judicial').length}</h2>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Content Area */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-200 bg-slate-50/50 flex items-center gap-6 overflow-x-auto">
            <button className="flex items-center gap-2 px-4 py-2 bg-white text-slate-900 text-sm font-bold rounded-lg shadow-sm border border-slate-200 whitespace-nowrap">
              <AlertCircle className="w-4 h-4" /> Inadimplentes
            </button>
            <button className="flex items-center gap-2 px-4 py-2 text-slate-500 hover:text-slate-700 text-sm font-medium transition-colors whitespace-nowrap">
              <Phone className="w-4 h-4" /> Cobrança
            </button>
            <button className="flex items-center gap-2 px-4 py-2 text-slate-500 hover:text-slate-700 text-sm font-medium transition-colors whitespace-nowrap">
              <Shield className="w-4 h-4" /> Garantias
            </button>
            <button className="flex items-center gap-2 px-4 py-2 text-slate-500 hover:text-slate-700 text-sm font-medium transition-colors whitespace-nowrap">
              <Gavel className="w-4 h-4" /> Judicial
            </button>
          </div>

          <div className="p-4 border-b border-slate-200">
            <div className="relative max-w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input 
                type="text" 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por inquilino, contrato ou imóvel..." 
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1000px]">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400 text-xs font-medium tracking-wide">
                  <th className="px-6 py-4">Contrato</th>
                  <th className="px-6 py-4">Inquilino</th>
                  <th className="px-6 py-4">Imóvel</th>
                  <th className="px-6 py-4">Valor em Atraso</th>
                  <th className="px-6 py-4">Dias Atraso</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {inadimplentesData.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition-colors group">
                    <td className="px-6 py-4 text-sm font-bold text-slate-900">{item.id}</td>
                    <td className="px-6 py-4 text-sm font-medium text-slate-700">{item.inquilino}</td>
                    <td className="px-6 py-4 text-sm text-slate-500 truncate max-w-[200px]" title={item.imovel}>{item.imovel}</td>
                    <td className="px-6 py-4 text-sm font-bold text-rose-600">{formatCurrency(item.valor)}</td>
                    <td className="px-6 py-4">
                      <span className="px-2 py-0.5 bg-rose-600 text-white text-[10px] font-bold rounded-full">
                        {item.dias} dias
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className={clsx("px-3 py-1 text-[11px] font-bold rounded-full", getStatusStyle(item.status))}>
                        {item.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => openModal('procedimento', item)} className="p-2 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-all" title="Procedimento de Cobrança">
                          <Phone className="w-4 h-4" />
                        </button>
                        <button onClick={() => openModal('negociacao', item)} className="p-2 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-all" title="Negociação de Dívida">
                          <DollarSign className="w-4 h-4" />
                        </button>
                        <button onClick={() => openModal('garantia', item)} className="p-2 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-all" title="Acionamento de Garantia">
                          <Shield className="w-4 h-4" />
                        </button>
                        <button onClick={() => openModal('rescisao', item)} className="p-2 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-all" title="Rescisão de Contrato">
                          <FileText className="w-4 h-4" />
                        </button>
                        <button onClick={() => openModal('judicial', item)} className="p-2 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-all" title="Processo Judicial">
                          <Gavel className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Slide-over Modals */}
      <AnimatePresence>
        {activeModal !== 'none' && selectedItem && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={closeModal}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40"
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              className={clsx(
                "fixed inset-y-0 right-0 bg-white shadow-2xl z-50 flex flex-col border-l border-slate-200 transition-[max-width] duration-300 ease-in-out",
                isExpanded ? "w-full max-w-full" : (activeModal === 'rescisao' ? "w-full max-w-2xl" : "w-full max-w-lg")
              )}
            >
              {/* MODAL: PROCEDIMENTO DE COBRANÇA */}
              {activeModal === 'procedimento' && (
                <>
                  {renderModalHeader('Procedimento de Cobrança', <Phone className="w-5 h-5" />)}
                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Tipo de Procedimento *</label>
                      <div className="relative">
                        <select 
                          value={actionType}
                          onChange={(e) => setActionType(e.target.value)}
                          className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none"
                        >
                          <option>Ligação Telefônica</option>
                          <option>Mensagem WhatsApp</option>
                          <option>E-mail</option>
                          <option>Notificação Extrajudicial</option>
                        </select>
                        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Data do Contato *</label>
                        <div className="relative">
                          <input type="text" defaultValue="11/03/2026" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                          <Calendar className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Pessoa Contatada *</label>
                        <input type="text" placeholder="Nome da pessoa" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Resposta/Retorno *</label>
                      <textarea 
                        rows={4} 
                        value={actionDesc}
                        onChange={(e) => setActionDesc(e.target.value)}
                        placeholder="Descreva o retorno obtido no contato..." 
                        className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"
                      ></textarea>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Próxima Ação</label>
                      <textarea rows={3} placeholder="Descreva a próxima ação a ser tomada..." className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Data da Próxima Ação</label>
                      <div className="relative max-w-[50%]">
                        <input type="text" placeholder="dd/mm/aaaa" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                        <Calendar className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>
                  </div>
                  <div className="px-6 py-4 border-t border-slate-200 flex gap-3 bg-slate-50">
                    <button onClick={closeModal} className="flex-1 px-4 py-2.5 bg-white border border-slate-300 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors">
                      Cancelar
                    </button>
                    <button 
                      onClick={handleRegisterAction}
                      disabled={loading}
                      className={clsx(
                        "flex-[2] px-4 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-md",
                        loading && "opacity-70 cursor-not-allowed"
                      )}
                    >
                      {loading ? "Registrando..." : "Registrar Procedimento"}
                    </button>
                  </div>
                </>
              )}

              {/* MODAL: NEGOCIAÇÃO DE DÍVIDA */}
              {activeModal === 'negociacao' && (
                <>
                  {renderModalHeader('Negociação de Dívida', <DollarSign className="w-5 h-5" />)}
                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    <div className="bg-slate-50 border border-slate-200 p-5 rounded-xl space-y-3">
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-slate-500">Valor Original:</span>
                        <span className="font-bold text-slate-900">{formatCurrency(selectedItem.valor)}</span>
                      </div>
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-slate-500">Desconto:</span>
                        <span className="font-bold text-emerald-600">- R$ 0,00</span>
                      </div>
                      <div className="h-px bg-slate-200 w-full my-2"></div>
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-slate-900">Valor Negociado:</span>
                        <span className="text-xl font-bold text-primary-600">{negotiatedValue ? formatCurrency(parseFloat(negotiatedValue)) : 'R$ 0,00'}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Valor Original *</label>
                        <input type="text" defaultValue={formatCurrency(selectedItem.valor)} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none text-slate-500" readOnly />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Valor Negociado *</label>
                        <input 
                          type="number" 
                          value={negotiatedValue}
                          onChange={(e) => setNegotiatedValue(e.target.value)}
                          placeholder="0,00" 
                          className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" 
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Número de Parcelas *</label>
                        <input type="number" defaultValue="1" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Primeiro Vencimento *</label>
                        <div className="relative">
                          <input type="text" defaultValue="11/03/2026" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                          <Calendar className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Plano de Pagamento</label>
                      <textarea rows={3} placeholder="Descreva os detalhes do plano de pagamento..." className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Observações</label>
                      <textarea 
                        rows={3} 
                        value={negotiationNotes}
                        onChange={(e) => setNegotiationNotes(e.target.value)}
                        placeholder="Informações adicionais sobre a negociação..." 
                        className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"
                      ></textarea>
                    </div>
                  </div>
                  <div className="px-6 py-4 border-t border-slate-200 flex gap-3 bg-slate-50">
                    <button onClick={closeModal} className="flex-1 px-4 py-2.5 bg-white border border-slate-300 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors">
                      Cancelar
                    </button>
                    <button 
                      onClick={handleNegotiation}
                      disabled={loading}
                      className={clsx(
                        "flex-[2] px-4 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-md",
                        loading && "opacity-70 cursor-not-allowed"
                      )}
                    >
                      {loading ? "Registrando..." : "Propor Negociação"}
                    </button>
                  </div>
                </>
              )}

              {/* MODAL: ACIONAMENTO DE GARANTIA */}
              {activeModal === 'garantia' && (
                <>
                  {renderModalHeader('Acionamento de Garantia', <Shield className="w-5 h-5" />)}
                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Tipo de Garantia *</label>
                      <div className="relative">
                        <select className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none">
                          <option>Depósito Caução</option>
                          <option>Fiador</option>
                          <option>Seguro Fiança</option>
                          <option>Título de Capitalização</option>
                        </select>
                        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Valor a Acionar *</label>
                        <input type="text" placeholder="0,00" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Data do Acionamento *</label>
                        <div className="relative">
                          <input type="text" defaultValue="11/03/2026" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                          <Calendar className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Motivo do Acionamento *</label>
                      <textarea rows={4} placeholder="Descreva o motivo do acionamento da garantia..." className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Observações</label>
                      <textarea rows={3} placeholder="Informações adicionais..." className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
                    </div>
                  </div>
                  <div className="px-6 py-4 border-t border-slate-200 flex gap-3 bg-slate-50">
                    <button onClick={closeModal} className="flex-1 px-4 py-2.5 bg-white border border-slate-300 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors">
                      Cancelar
                    </button>
                    <button 
                      onClick={handleGarantia}
                      disabled={loading}
                      className={clsx(
                        "flex-[2] px-4 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-md",
                        loading && "opacity-70 cursor-not-allowed"
                      )}
                    >
                      {loading ? "Acionando..." : "Acionar Garantia"}
                    </button>
                  </div>
                </>
              )}

              {/* MODAL: PROCESSO JUDICIAL */}
              {activeModal === 'judicial' && (
                <>
                  {renderModalHeader('Processo Judicial', <Gavel className="w-5 h-5" />)}
                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Tipo de Processo *</label>
                      <div className="relative">
                        <select className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none">
                          <option>Ação de Despejo</option>
                          <option>Ação de Cobrança</option>
                          <option>Execução de Título Extrajudicial</option>
                        </select>
                        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Número do Processo</label>
                        <input type="text" placeholder="0000000-00.0000.0.00.0000" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Data de Ajuizamento *</label>
                        <div className="relative">
                          <input type="text" defaultValue="11/03/2026" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                          <Calendar className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                      <div className="col-span-2">
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Vara/Comarca *</label>
                        <input type="text" placeholder="Ex: 1ª Vara Cível de São Paulo" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Nome do Advogado *</label>
                        <input type="text" placeholder="Nome completo" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Contato do Advogado</label>
                        <input type="text" placeholder="Telefone ou e-mail" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Valor da Causa</label>
                        <input type="text" placeholder="0,00" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Data da Audiência</label>
                        <div className="relative">
                          <input type="text" placeholder="dd/mm/aaaa" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                          <Calendar className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Observações</label>
                      <textarea rows={4} placeholder="Informações adicionais sobre o processo..." className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
                    </div>
                  </div>
                  <div className="px-6 py-4 border-t border-slate-200 flex gap-3 bg-slate-50">
                    <button onClick={closeModal} className="flex-1 px-4 py-2.5 bg-white border border-slate-300 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors">
                      Cancelar
                    </button>
                    <button 
                      onClick={handleJudicial}
                      disabled={loading}
                      className={clsx(
                        "flex-[2] px-4 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-md",
                        loading && "opacity-70 cursor-not-allowed"
                      )}
                    >
                      {loading ? "Registrando..." : "Registrar Processo"}
                    </button>
                  </div>
                </>
              )}

              {/* MODAL: RESCISÃO DE CONTRATO (More Complex) */}
              {activeModal === 'rescisao' && (
                <>
                  {renderModalHeader('Rescisão de Contrato', <FileText className="w-5 h-5 text-rose-600" />)}
                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    
                    {/* Resumo do Encerramento */}
                    <div className="bg-primary-50 border border-primary-100 rounded-xl p-5 space-y-3">
                      <div className="flex items-center gap-2 text-primary-800 font-bold mb-2">
                        <Info className="w-4 h-4" /> Resumo do Encerramento
                      </div>
                      <div className="flex justify-between items-center text-sm text-primary-700">
                        <span>Cobranças a liquidar:</span>
                        <span className="font-bold">2</span>
                      </div>
                      <div className="flex justify-between items-center text-sm text-primary-700">
                        <span>Valor total proporcional:</span>
                        <span className="font-bold">R$ 1.639,78</span>
                      </div>
                      <div className="h-px bg-primary-200/60 w-full my-1"></div>
                      <div className="flex justify-between items-center text-sm text-primary-700">
                        <span>Cobranças futuras a cancelar:</span>
                        <span className="font-bold">3</span>
                      </div>
                      <div className="flex justify-between items-center text-sm text-primary-700">
                        <span>Pagamentos de contas a cancelar:</span>
                        <span className="font-bold">2</span>
                      </div>
                      <div className="flex justify-between items-center text-sm text-primary-700">
                        <span>Repasses a cancelar:</span>
                        <span className="font-bold">1</span>
                      </div>
                    </div>

                    {/* Cobranças a Liquidar */}
                    <div className="space-y-3">
                      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Cobranças a Liquidar
                      </h3>
                      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                        <div className="p-4 flex items-center justify-between">
                          <div>
                            <p className="text-sm font-bold text-slate-900">Aluguel 2024-11-01 <span className="font-normal text-slate-500">(10/31 dias)</span></p>
                            <span className="inline-block mt-1 px-2 py-0.5 bg-amber-50 text-amber-700 text-[10px] font-bold rounded-md border border-amber-200">Pendente</span>
                          </div>
                          <span className="text-sm font-bold text-emerald-600">R$ 806,45</span>
                        </div>
                        <div className="p-4 flex items-center justify-between">
                          <div>
                            <p className="text-sm font-bold text-slate-900">Aluguel 2024-10-01 <span className="font-normal text-slate-500">(10/30 dias)</span></p>
                            <span className="inline-block mt-1 px-2 py-0.5 bg-rose-50 text-rose-700 text-[10px] font-bold rounded-md border border-rose-200">Vencida</span>
                          </div>
                          <span className="text-sm font-bold text-emerald-600">R$ 833,33</span>
                        </div>
                      </div>
                    </div>

                    {/* Itens Futuros a Cancelar */}
                    <div className="space-y-3">
                      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <X className="w-4 h-4 text-rose-500" /> Itens Futuros a Cancelar
                      </h3>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between bg-rose-50/50 border border-rose-100 p-3 rounded-lg text-sm text-slate-700">
                          <span>Cobranças futuras</span>
                          <span className="w-6 h-6 rounded-md bg-rose-100 text-rose-700 flex items-center justify-center font-bold text-xs">3</span>
                        </div>
                        <div className="flex items-center justify-between bg-rose-50/50 border border-rose-100 p-3 rounded-lg text-sm text-slate-700">
                          <span>Pagamentos de contas programados</span>
                          <span className="w-6 h-6 rounded-md bg-rose-100 text-rose-700 flex items-center justify-center font-bold text-xs">2</span>
                        </div>
                        <div className="flex items-center justify-between bg-rose-50/50 border border-rose-100 p-3 rounded-lg text-sm text-slate-700">
                          <span>Repasses programados</span>
                          <span className="w-6 h-6 rounded-md bg-rose-100 text-rose-700 flex items-center justify-center font-bold text-xs">1</span>
                        </div>
                      </div>
                    </div>

                    {/* Rescisão Form */}
                    <div className="grid grid-cols-2 gap-4 pt-4 border-t border-slate-100">
                      <div className="col-span-2">
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Tipo de Rescisão *</label>
                        <div className="relative">
                          <select className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none">
                            <option>Quebra de Contrato</option>
                            <option>Fim de Contrato</option>
                            <option>Acordo Mútuo</option>
                          </select>
                          <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Data da Rescisão *</label>
                        <div className="relative">
                          <input type="text" defaultValue="11/03/2026" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                          <Calendar className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Data da Notificação</label>
                        <div className="relative">
                          <input type="text" placeholder="dd/mm/aaaa" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                          <Calendar className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                      <div className="col-span-2">
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Motivo da Rescisão *</label>
                        <textarea rows={2} placeholder="Descreva o motivo da rescisão do contrato..." className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Saldo Devedor</label>
                        <input type="text" placeholder="0,00" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Devolução de Caução</label>
                        <input type="text" placeholder="0,00" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Estado do Imóvel</label>
                        <textarea rows={2} placeholder="Descreva o estado em que o imóvel foi entregue..." className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
                      </div>
                      
                      <div className="col-span-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" className="w-4 h-4 text-primary-600 rounded border-slate-300 focus:ring-primary-600" />
                          <span className="text-sm font-bold text-slate-700">Chaves devolvidas</span>
                        </label>
                      </div>

                      {/* Cobrança do Saldo Devedor */}
                      <div className="col-span-2 mt-4 space-y-4">
                        <h4 className="text-sm font-bold text-slate-900">Cobrança do Saldo Devedor</h4>
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                          <label className="flex items-start gap-3 cursor-pointer">
                            <div className="mt-0.5">
                              <input type="checkbox" defaultChecked className="w-4 h-4 text-primary-600 rounded border-slate-300 focus:ring-primary-600" />
                            </div>
                            <div>
                              <span className="block text-sm font-bold text-slate-900">Gerar cobrança automática do saldo devedor</span>
                              <span className="block text-xs text-slate-500 mt-0.5">Uma cobrança de R$ 1.639,78 será criada e adicionada à lista de cobranças</span>
                            </div>
                          </label>
                        </div>
                        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex justify-between items-center">
                          <div>
                            <p className="text-sm font-bold text-emerald-800">Cobrança Automática</p>
                            <p className="text-xs text-emerald-600 mt-0.5">Rescisão - {selectedItem.id}</p>
                          </div>
                          <div className="text-right">
                            <p className="text-base font-bold text-emerald-700">R$ 1.639,78</p>
                            <p className="text-xs text-emerald-600 mt-0.5">Saldo devedor</p>
                          </div>
                        </div>
                      </div>

                      <div className="col-span-2 mt-2">
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Observações</label>
                        <textarea rows={3} placeholder="Informações adicionais..." className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
                      </div>
                    </div>
                  </div>
                  <div className="px-6 py-4 border-t border-slate-200 flex gap-3 bg-slate-50">
                    <button onClick={closeModal} className="flex-1 px-4 py-2.5 bg-white border border-slate-300 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors">
                      Cancelar
                    </button>
                    <button 
                      onClick={handleRescisao}
                      disabled={loading}
                      className={clsx(
                        "flex-[2] px-4 py-2.5 bg-rose-600 text-white text-sm font-bold rounded-xl hover:bg-rose-700 transition-colors shadow-md",
                        loading && "opacity-70 cursor-not-allowed"
                      )}
                    >
                      {loading ? "Encerrando..." : "Confirmar Encerramento"}
                    </button>
                  </div>
                </>
              )}

            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}