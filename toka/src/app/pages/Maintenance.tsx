import React, { useState } from "react";
import { 
  Wrench, 
  ClipboardCheck, 
  MessageSquare, 
  DollarSign, 
  Calendar, 
  AlertCircle, 
  CheckCircle2, 
  Clock, 
  Search, 
  X, 
  Maximize2,
  Minimize2,
  FileText,
  User,
  Paperclip,
  Send,
  ChevronDown,
  Plus,
  History,
  Check
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { EmptyState } from "../components/ui/EmptyState";
import { useCRM } from "../context/CRMContext";
import type { MaintenanceTicket } from "../services/maintenance.service";
import { AuditTrailPanel } from "../components/AuditTrailPanel";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../components/ui/command";
import { useFocusMode } from "../context/FocusModeContext";

type ModalState = 'none' | 'chat' | 'cobranca' | 'agendamento' | 'nova';

export function Maintenance() {
  const { tickets, addTicket, updateTicket, addTransaction, properties, contracts, leads } = useCRM();
  const { focusMode } = useFocusMode();
  const [activeModal, setActiveModal] = useState<ModalState>('none');
  const [selectedItem, setSelectedItem] = useState<MaintenanceTicket | null>(null);
  const [activeTab, setActiveTab] = useState<'Todas' | 'Manutenção' | 'Vistoria'>('Todas');
  const [searchTerm, setSearchTerm] = useState('');
  const [auditEntityId, setAuditEntityId] = useState<string | null>(null);
  const [auditEntityLabel, setAuditEntityLabel] = useState('');
  
  const [isExpanded, setIsExpanded] = useState(false);
  const toggleExpand = () => setIsExpanded(prev => !prev);

  // Form states for Nova Solicitação
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('');
  const [selectedContractId, setSelectedContractId] = useState<string>('');
  const [selectedRequesterId, setSelectedRequesterId] = useState<string>('');
  const [propertySearchOpen, setPropertySearchOpen] = useState(false);
  const [contractSearchOpen, setContractSearchOpen] = useState(false);
  const [requesterSearchOpen, setRequesterSearchOpen] = useState(false);

  // Form states for Cobrança
  const [cobrancaValor, setCobrancaValor] = useState('');
  const [cobrancaDesc, setCobrancaDesc] = useState('');

  const openModal = (type: ModalState, item?: MaintenanceTicket) => {
    if (item) setSelectedItem(item);
    if (type === 'nova') setSelectedItem(null);
    setActiveModal(type);
  };

  const closeModal = () => {
    setActiveModal('none');
    setTimeout(() => setSelectedItem(null), 300);
  };

  const handleCreateCobranca = () => {
    if (!selectedItem || !cobrancaValor) return;
    const val = parseFloat(cobrancaValor.replace(',', '.'));
    if (isNaN(val)) return;

    addTransaction({
      id: `TR-${Math.floor(Math.random() * 10000).toString().padStart(4, '0')}`,
      contractId: selectedItem.contract_id,
      type: 'despesa',
      description: cobrancaDesc || `Serviço de ${selectedItem.category} - OS ${selectedItem.id}`,
      value: val,
      date: new Date().toISOString().split('T')[0],
      status: 'Pendente'
    });
    closeModal();
  };

  const getStatusStyle = (status: string) => {
    switch(status) {
      case 'Em Análise': return 'bg-amber-100 text-amber-800 border border-amber-200';
      case 'Agendado': return 'bg-primary-100 text-primary-800 border border-primary-200';
      case 'Aguardando Aprovação': return 'bg-rose-100 text-rose-800 border border-rose-200';
      case 'Orçamento Aprovado': return 'bg-primary-100 text-primary-800 border border-primary-200';
      case 'Concluído': return 'bg-emerald-100 text-emerald-800 border border-emerald-200';
      default: return 'bg-slate-100 text-slate-600 border border-slate-200';
    }
  };

  const getPriorityIcon = (prioridade: string) => {
    switch(prioridade) {
      case 'Alta': return <AlertCircle className="w-4 h-4 text-rose-500" />;
      case 'Média': return <Clock className="w-4 h-4 text-amber-500" />;
      case 'Baixa': return <CheckCircle2 className="w-4 h-4 text-emerald-500" />;
      default: return null;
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
          {selectedItem && (
            <p className="text-xs text-slate-500 mt-0.5">{selectedItem.id} - {selectedItem.property_title}</p>
          )}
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

  const filteredTickets = tickets.filter(t => {
    const matchesTab = activeTab === 'Todas' || t.type === activeTab;
    const matchesSearch = searchTerm === '' || 
      t.id.toLowerCase().includes(searchTerm.toLowerCase()) || 
      t.property_title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.requester.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesTab && matchesSearch;
  });

  const kpis = {
    total: tickets.length,
    emAndamento: tickets.filter(t => ['Em Análise', 'Agendado', 'Aguardando Aprovação'].includes(t.status)).length,
    aguardandoAprovacao: tickets.filter(t => t.status === 'Aguardando Aprovação').length,
    concluidas: tickets.filter(t => t.status === 'Concluído').length
  };

  return (
    <div className="flex flex-col h-full bg-slate-50/50 dark:bg-slate-900 font-sans relative overflow-hidden">
      {/* Header */}
      <div className="flex-none px-6 lg:px-8 py-6 border-b border-slate-200 bg-white sticky top-0 z-10">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Manutenções & Vistorias</h1>
            <p className="text-sm text-slate-500 mt-1">Gerencie ordens de serviço, integre com atendimento e lance cobranças no financeiro</p>
          </div>
          <div className="flex items-center gap-3">
          <button 
            onClick={() => { setAuditEntityId('__all_tickets__'); setAuditEntityLabel(''); }}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors shadow-sm"
          >
            <History className="w-4 h-4" /> Historico
          </button>
          <button 
            onClick={() => openModal('nova')}
            className="flex items-center gap-2 px-4 py-2 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" /> Nova Solicitação
          </button>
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
              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center">
                      <FileText className="w-4 h-4 text-slate-600" />
                    </div>
                    <span className="text-sm font-medium text-slate-600">Total de Solicitações</span>
                  </div>
                  <h2 className="text-3xl font-bold text-slate-900">{kpis.total}</h2>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-amber-50 flex items-center justify-center">
                      <Clock className="w-4 h-4 text-amber-600" />
                    </div>
                    <span className="text-sm font-medium text-slate-600">Em Andamento</span>
                  </div>
                  <h2 className="text-3xl font-bold text-slate-900">{kpis.emAndamento}</h2>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-rose-50 flex items-center justify-center">
                      <AlertCircle className="w-4 h-4 text-rose-600" />
                    </div>
                    <span className="text-sm font-medium text-slate-600">Aguardando Aprovação</span>
                  </div>
                  <h2 className="text-3xl font-bold text-slate-900">{kpis.aguardandoAprovacao}</h2>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-emerald-50 flex items-center justify-center">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    </div>
                    <span className="text-sm font-medium text-slate-600">Concluídas</span>
                  </div>
                  <h2 className="text-3xl font-bold text-slate-900">{kpis.concluidas}</h2>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Content Area */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-200 bg-slate-50/50 flex items-center gap-6 overflow-x-auto">
            <button 
              onClick={() => setActiveTab('Todas')}
              className={clsx(
                "flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-lg shadow-sm border transition-colors whitespace-nowrap",
                activeTab === 'Todas' ? "bg-white text-slate-900 border-slate-200" : "bg-transparent text-slate-500 border-transparent hover:text-slate-700"
              )}
            >
              <Wrench className="w-4 h-4" /> Todas
            </button>
            <button 
              onClick={() => setActiveTab('Manutenção')}
              className={clsx(
                "flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-lg shadow-sm border transition-colors whitespace-nowrap",
                activeTab === 'Manutenção' ? "bg-white text-slate-900 border-slate-200" : "bg-transparent text-slate-500 border-transparent hover:text-slate-700"
              )}
            >
              <Wrench className="w-4 h-4" /> Manutenções
            </button>
            <button 
              onClick={() => setActiveTab('Vistoria')}
              className={clsx(
                "flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-lg shadow-sm border transition-colors whitespace-nowrap",
                activeTab === 'Vistoria' ? "bg-white text-slate-900 border-slate-200" : "bg-transparent text-slate-500 border-transparent hover:text-slate-700"
              )}
            >
              <ClipboardCheck className="w-4 h-4" /> Vistorias
            </button>
          </div>

          <div className="p-4 border-b border-slate-200">
            <div className="relative max-w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input 
                type="text" 
                placeholder="Buscar por ID, imóvel ou solicitante..." 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1000px]">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400 text-xs font-medium tracking-wide">
                  <th className="px-6 py-4">Ticket</th>
                  <th className="px-6 py-4">Tipo/Categoria</th>
                  <th className="px-6 py-4">Imóvel/Contrato</th>
                  <th className="px-6 py-4">Solicitante</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4 text-right">Integrações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTickets.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition-colors group">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        {getPriorityIcon(item.priority)}
                        <span className="text-sm font-bold text-slate-900">{item.id}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">{item.created_at ? new Date(item.created_at).toLocaleDateString('pt-BR') : ''}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        {item.type === 'Vistoria' ? <ClipboardCheck className="w-4 h-4 text-slate-400" /> : <Wrench className="w-4 h-4 text-slate-400" />}
                        <span className="text-sm font-bold text-slate-700">{item.type}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">{item.category}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-sm font-medium text-slate-700 truncate max-w-[200px]" title={item.property_title}>{item.property_title}</div>
                      <div className="text-xs text-primary-600 font-bold mt-0.5">{item.contract_id}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-sm font-bold text-slate-700">{item.requester}</div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mt-0.5">{item.profile}</div>
                    </td>
                    <td className="px-6 py-4">
                      <span className={clsx("px-3 py-1 text-[11px] font-bold rounded-full whitespace-nowrap", getStatusStyle(item.status))}>
                        {item.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => openModal('chat', item)} className="p-2 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-all" title="Atendimento / Mensagens">
                          <MessageSquare className="w-4 h-4" />
                        </button>
                        <button onClick={() => openModal('agendamento', item)} className="p-2 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-all" title="Gestão da Locação / Agendar">
                          <Calendar className="w-4 h-4" />
                        </button>
                        <button onClick={() => openModal('cobranca', item)} className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all" title="Financeiro / Gerar Cobrança">
                          <DollarSign className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={() => { setAuditEntityId(item.id); setAuditEntityLabel(`${item.id} - ${item.category}`); }}
                          className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-all" 
                          title="Historico de alteracoes"
                        >
                          <History className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredTickets.length === 0 && (
              <EmptyState
                icon={Search}
                message="Nenhuma solicitação encontrada."
                className="border-none bg-transparent my-6"
              />
            )}
          </div>
        </div>
      </div>

      {/* Slide-over Modals */}
      <AnimatePresence>
        {activeModal !== 'none' && (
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
                isExpanded ? "w-full max-w-full" : (activeModal === 'chat' ? "w-full max-w-lg" : "w-full max-w-md")
              )}
            >
              
              {/* MODAL: NOVA SOLICITAÇÃO */}
              {activeModal === 'nova' && (
                <form 
                  className="flex flex-col h-full"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const fd = new FormData(e.currentTarget);
                    
                    const prop = properties.find(p => p.id === selectedPropertyId);
                    const propTitle = prop ? (prop.displayId ? `${prop.displayId} - ${prop.title}` : prop.title) : 'Imóvel não especificado';
                    
                    const contract = contracts.find(c => c.id === selectedContractId);
                    const contractDisplay = contract ? (contract.display_id || contract.id) : '';

                    const requesterName = leads.find(l => l.id === selectedRequesterId)?.name || 'Desconhecido';

                    addTicket({
                      type: fd.get('type') as any,
                      category: fd.get('category') as string,
                      property_id: selectedPropertyId || 'P-XXX',
                      property_title: propTitle,
                      contract_id: contractDisplay,
                      requester: requesterName,
                      profile: fd.get('profile') as any,
                      status: 'Em Análise',
                      priority: fd.get('priority') as any,
                      description: fd.get('description') as string,
                    } as any);
                    
                    // Reset forms
                    setSelectedPropertyId('');
                    setSelectedContractId('');
                    setSelectedRequesterId('');
                    closeModal();
                  }}
                >
                  <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between bg-white z-10">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-primary-50 flex items-center justify-center text-primary-600">
                        <Plus className="w-5 h-5" />
                      </div>
                      <div>
                        <h2 className="text-xl font-bold text-slate-900">Nova Solicitação</h2>
                        <p className="text-xs text-slate-500 mt-0.5">Criar OS ou agendar Vistoria</p>
                      </div>
                    </div>
                    <button type="button" onClick={closeModal} className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  
                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Tipo *</label>
                        <select name="type" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none" required>
                          <option value="Manutenção">Manutenção</option>
                          <option value="Vistoria">Vistoria</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Prioridade *</label>
                        <select name="priority" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none" required>
                          <option value="Baixa">Baixa</option>
                          <option value="Média">Média</option>
                          <option value="Alta">Alta</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Categoria / Serviço *</label>
                      <input type="text" name="category" placeholder="Ex: Elétrica, Hidráulica, Pintura..." className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" required />
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Imóvel Referência *</label>
                      <Popover open={propertySearchOpen} onOpenChange={setPropertySearchOpen}>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm flex items-center justify-between focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                          >
                            {selectedPropertyId ? (
                              <span className="truncate">
                                {properties.find(p => p.id === selectedPropertyId)?.displayId} - {properties.find(p => p.id === selectedPropertyId)?.title}
                              </span>
                            ) : (
                              <span className="text-slate-400">Selecione um imóvel...</span>
                            )}
                            <ChevronDown className="w-4 h-4 text-slate-400" />
                          </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-white border border-slate-200 shadow-xl rounded-lg z-50" align="start">
                          <Command className="w-full">
                            <CommandInput placeholder="Buscar por código ou título..." className="h-10 text-sm border-b-0 focus:ring-0" />
                            <CommandList className="max-h-[200px] overflow-y-auto">
                              <CommandEmpty className="py-3 text-sm text-slate-500 text-center">Nenhum imóvel encontrado.</CommandEmpty>
                              <CommandGroup>
                                {properties.map((prop) => (
                                  <CommandItem
                                    key={prop.id}
                                    value={`${prop.displayId} ${prop.title}`}
                                    onSelect={() => {
                                      setSelectedPropertyId(prop.id);
                                      setPropertySearchOpen(false);
                                    }}
                                    className="px-3 py-2 text-sm text-slate-700 hover:bg-primary-50 hover:text-primary-700 cursor-pointer flex items-center justify-between group"
                                  >
                                    <div className="min-w-0">
                                      <p className="font-medium text-slate-900 truncate">{prop.displayId} - {prop.title}</p>
                                      <p className="text-[10px] text-slate-500 truncate">{prop.address?.street}, {prop.address?.neighborhood}</p>
                                    </div>
                                    <Check className={clsx("w-4 h-4 shrink-0", selectedPropertyId === prop.id ? "opacity-100 text-primary-600" : "opacity-0")} />
                                  </CommandItem>
                                ))}
                              </CommandGroup>
                            </CommandList>
                          </Command>
                        </PopoverContent>
                      </Popover>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Contrato Referência</label>
                        <Popover open={contractSearchOpen} onOpenChange={setContractSearchOpen}>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm flex items-center justify-between focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                            >
                              {selectedContractId ? (
                                <span className="truncate">
                                  {contracts.find(c => c.id === selectedContractId)?.display_id || contracts.find(c => c.id === selectedContractId)?.id}
                                </span>
                              ) : (
                                <span className="text-slate-400">Opcional</span>
                              )}
                              <ChevronDown className="w-4 h-4 text-slate-400" />
                            </button>
                          </PopoverTrigger>
                          <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-white border border-slate-200 shadow-xl rounded-lg z-50" align="start">
                            <Command className="w-full">
                              <CommandInput placeholder="Buscar por código..." className="h-10 text-sm border-b-0 focus:ring-0" />
                              <CommandList className="max-h-[200px] overflow-y-auto">
                                <CommandEmpty className="py-3 text-sm text-slate-500 text-center">Nenhum contrato encontrado.</CommandEmpty>
                                <CommandGroup>
                                  {contracts.map((ctr) => (
                                    <CommandItem
                                      key={ctr.id}
                                      value={ctr.display_id || ctr.id}
                                      onSelect={() => {
                                        setSelectedContractId(ctr.id);
                                        setContractSearchOpen(false);
                                      }}
                                      className="px-3 py-2 text-sm text-slate-700 hover:bg-primary-50 hover:text-primary-700 cursor-pointer flex items-center justify-between group"
                                    >
                                      <div className="min-w-0">
                                        <p className="font-medium text-slate-900 truncate">{ctr.display_id || ctr.id} - {ctr.type}</p>
                                        <p className="text-[10px] text-slate-500 truncate">{ctr.customer_id}</p>
                                      </div>
                                      <Check className={clsx("w-4 h-4 shrink-0", selectedContractId === ctr.id ? "opacity-100 text-primary-600" : "opacity-0")} />
                                    </CommandItem>
                                  ))}
                                </CommandGroup>
                              </CommandList>
                            </Command>
                          </PopoverContent>
                        </Popover>
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Perfil Solicitante *</label>
                        <select name="profile" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none" required>
                          <option value="Inquilino">Inquilino</option>
                          <option value="Proprietário">Proprietário</option>
                          <option value="Sistema">Sistema</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="col-span-2">
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Nome do Solicitante *</label>
                        <Popover open={requesterSearchOpen} onOpenChange={setRequesterSearchOpen}>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm flex items-center justify-between focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                            >
                              {selectedRequesterId ? (
                                <span className="truncate">
                                  {leads.find(l => l.id === selectedRequesterId)?.name}
                                </span>
                              ) : (
                                <span className="text-slate-400">Selecione um solicitante (Cliente)...</span>
                              )}
                              <ChevronDown className="w-4 h-4 text-slate-400" />
                            </button>
                          </PopoverTrigger>
                          <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-white border border-slate-200 shadow-xl rounded-lg z-50" align="start">
                            <Command className="w-full">
                              <CommandInput placeholder="Buscar por nome ou email..." className="h-10 text-sm border-b-0 focus:ring-0" />
                              <CommandList className="max-h-[200px] overflow-y-auto">
                                <CommandEmpty className="py-3 text-sm text-slate-500 text-center">Nenhum cliente encontrado.</CommandEmpty>
                                <CommandGroup>
                                  {leads.filter(l => l.isClient).map((lead) => (
                                    <CommandItem
                                      key={lead.id}
                                      value={lead.name}
                                      onSelect={() => {
                                        setSelectedRequesterId(lead.id);
                                        setRequesterSearchOpen(false);
                                      }}
                                      className="px-3 py-2 text-sm text-slate-700 hover:bg-primary-50 hover:text-primary-700 cursor-pointer flex items-center justify-between group"
                                    >
                                      <div className="min-w-0">
                                        <p className="font-medium text-slate-900 truncate">{lead.name}</p>
                                        <p className="text-[10px] text-slate-500 truncate">{lead.email}</p>
                                      </div>
                                      <Check className={clsx("w-4 h-4 shrink-0", selectedRequesterId === lead.id ? "opacity-100 text-primary-600" : "opacity-0")} />
                                    </CommandItem>
                                  ))}
                                </CommandGroup>
                              </CommandList>
                            </Command>
                          </PopoverContent>
                        </Popover>
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Descrição do Problema</label>
                      <textarea name="description" rows={4} placeholder="Descreva os detalhes..." className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
                    </div>
                  </div>
                  
                  <div className="px-6 py-4 border-t border-slate-200 flex gap-3 bg-slate-50">
                    <button type="button" onClick={closeModal} className="flex-1 px-4 py-2.5 bg-white border border-slate-300 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors">
                      Cancelar
                    </button>
                    <button type="submit" className="flex-[2] px-4 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-md flex items-center justify-center gap-2">
                      <Plus className="w-4 h-4" /> Criar Solicitação
                    </button>
                  </div>
                </form>
              )}

              {/* MODAL: MENSAGENS / ATENDIMENTO */}
              {activeModal === 'chat' && selectedItem && (
                <>
                  {renderModalHeader('Atendimento Integrado', <MessageSquare className="w-5 h-5" />)}
                  <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/50">
                    <div className="flex items-center justify-center">
                      <span className="px-3 py-1 bg-slate-100 text-slate-500 text-[10px] font-bold rounded-full uppercase tracking-wider">Histórico de Mensagens</span>
                    </div>

                    {/* Chat Bubbles */}
                    <div className="flex flex-col gap-4">
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-primary-100 flex items-center justify-center flex-shrink-0">
                          <User className="w-4 h-4 text-primary-600" />
                        </div>
                        <div className="bg-white border border-slate-200 p-3 rounded-2xl rounded-tl-none shadow-sm max-w-[85%]">
                          <p className="text-sm text-slate-700">Olá, percebi uma infiltração no teto do banheiro social. Está pingando bastante.</p>
                          <span className="text-[10px] text-slate-400 mt-2 block">10/03/2026 09:15 • {selectedItem.requester}</span>
                        </div>
                      </div>

                      <div className="flex items-start gap-3 flex-row-reverse">
                        <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center flex-shrink-0">
                          <span className="text-xs font-bold text-white">TK</span>
                        </div>
                        <div className="bg-primary-600 text-white p-3 rounded-2xl rounded-tr-none shadow-sm max-w-[85%]">
                          <p className="text-sm">Bom dia! Recebemos sua solicitação. Vamos abrir um ticket de manutenção ({selectedItem.id}) e enviar um técnico para avaliação. Qual o melhor horário?</p>
                          <span className="text-[10px] text-primary-200 mt-2 block">10/03/2026 09:22 • Você</span>
                        </div>
                      </div>

                      {/* System Log */}
                      <div className="flex items-center justify-center my-2">
                        <span className="px-3 py-1 bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-bold rounded-full flex items-center gap-1.5">
                          <Wrench className="w-3 h-3" /> Status alterado para: Em Análise
                        </span>
                      </div>
                    </div>
                  </div>
                  
                  {/* Chat Input */}
                  <div className="px-4 py-4 border-t border-slate-200 bg-white flex items-center gap-2">
                    <button className="p-2 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-full transition-colors">
                      <Paperclip className="w-5 h-5" />
                    </button>
                    <input 
                      type="text" 
                      placeholder="Digite sua mensagem..." 
                      className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-full text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
                    />
                    <button className="p-2.5 bg-primary-600 text-white hover:bg-primary-700 rounded-full transition-colors shadow-sm">
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                </>
              )}

              {/* MODAL: INTEGRAÇÃO FINANCEIRA / COBRANÇA */}
              {activeModal === 'cobranca' && selectedItem && (
                <>
                  {renderModalHeader('Integração Financeira', <DollarSign className="w-5 h-5" />)}
                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    
                    <div className="bg-primary-50 border border-primary-100 p-4 rounded-xl">
                      <h3 className="text-sm font-bold text-primary-900 mb-1">Lançamento de Cobrança</h3>
                      <p className="text-xs text-primary-700">
                        Defina quem será o responsável pelo custo deste serviço. O sistema "Automático" irá gerar a cobrança no módulo financeiro.
                      </p>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Valor do Serviço *</label>
                      <div className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 font-bold">R$</span>
                        <input 
                          type="text" 
                          placeholder="0,00" 
                          value={cobrancaValor}
                          onChange={(e) => setCobrancaValor(e.target.value)}
                          className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" 
                        />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Responsabilidade Financeira *</label>
                      
                      <label className="flex items-start gap-3 p-4 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-primary-600 transition-colors group">
                        <input type="radio" name="charge_target" className="mt-0.5 text-primary-600 focus:ring-primary-600 border-slate-300" defaultChecked />
                        <div>
                          <span className="block text-sm font-bold text-slate-900 group-hover:text-primary-700">Cobrar do Inquilino</span>
                          <span className="block text-xs text-slate-500 mt-1">Adicionar valor ao próximo boleto de aluguel (Contrato: {selectedItem.contract_id})</span>
                        </div>
                      </label>

                      <label className="flex items-start gap-3 p-4 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-primary-600 transition-colors group">
                        <input type="radio" name="charge_target" className="mt-0.5 text-primary-600 focus:ring-primary-600 border-slate-300" />
                        <div>
                          <span className="block text-sm font-bold text-slate-900 group-hover:text-primary-700">Descontar do Proprietário</span>
                          <span className="block text-xs text-slate-500 mt-1">Deduzir valor no próximo repasse "Automático" do proprietário.</span>
                        </div>
                      </label>
                      
                      <label className="flex items-start gap-3 p-4 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-primary-600 transition-colors group">
                        <input type="radio" name="charge_target" className="mt-0.5 text-primary-600 focus:ring-primary-600 border-slate-300" />
                        <div>
                          <span className="block text-sm font-bold text-slate-900 group-hover:text-primary-700">Cobrança Avulsa</span>
                          <span className="block text-xs text-slate-500 mt-1">Gerar link de pagamento/Pix avulso não vinculado ao aluguel.</span>
                        </div>
                      </label>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Descrição na Fatura</label>
                      <input 
                        type="text" 
                        value={cobrancaDesc}
                        onChange={(e) => setCobrancaDesc(e.target.value)}
                        placeholder={`Serviço de ${selectedItem.category} - OS ${selectedItem.id}`} 
                        className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" 
                      />
                    </div>
                  </div>
                  
                  <div className="px-6 py-4 border-t border-slate-200 flex gap-3 bg-slate-50">
                    <button onClick={closeModal} className="flex-1 px-4 py-2.5 bg-white border border-slate-300 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors">
                      Cancelar
                    </button>
                    <button 
                      onClick={handleCreateCobranca}
                      className="flex-[2] px-4 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-md flex items-center justify-center gap-2"
                    >
                      <DollarSign className="w-4 h-4" /> Lançar no Financeiro
                    </button>
                  </div>
                </>
              )}

              {/* MODAL: INTEGRAÇÃO LOCAÇÃO / AGENDAMENTO */}
              {activeModal === 'agendamento' && selectedItem && (
                <>
                  {renderModalHeader('Gestão da Locação', <Calendar className="w-5 h-5" />)}
                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl flex items-center justify-between">
                      <div>
                        <p className="text-xs text-slate-500 font-bold uppercase tracking-wider">Contrato Vinculado</p>
                        <p className="text-sm font-bold text-primary-600 mt-1">{selectedItem.contract_id}</p>
                      </div>
                      <button className="text-xs font-bold text-primary-600 hover:text-primary-700 bg-primary-50 px-3 py-1.5 rounded-lg transition-colors">
                        Ver Contrato
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="col-span-2">
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Profissional / Fornecedor *</label>
                        <div className="relative">
                          <select className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none">
                            <option>Selecione um profissional cadastrado...</option>
                            <option>Carlos Silva (Eletricista)</option>
                            <option>João Santos (Encanador)</option>
                            <option>Vistoriador Interno - Roberto</option>
                          </select>
                          <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>

                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Data Agendada *</label>
                        <div className="relative">
                          <input type="text" placeholder="dd/mm/aaaa" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                          <Calendar className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>

                      <div>
                        <label className="block text-sm font-bold text-slate-900 mb-1.5">Horário *</label>
                        <div className="relative">
                          <input type="text" placeholder="00:00" className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
                          <Clock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-900 mb-1.5">Instruções para o Fornecedor/Vistoriador</label>
                      <textarea rows={4} placeholder="Descreva os detalhes do serviço a ser realizado ou itens específicos para a vistoria..." className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
                    </div>

                    <div className="flex items-center gap-3 p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
                      <input type="checkbox" className="w-4 h-4 text-emerald-600 rounded border-emerald-300 focus:ring-emerald-600" defaultChecked />
                      <span className="text-sm font-medium text-emerald-800">Notificar o {selectedItem.profile.toLowerCase()} automaticamente por WhatsApp sobre o agendamento.</span>
                    </div>

                  </div>
                  
                  <div className="px-6 py-4 border-t border-slate-200 flex gap-3 bg-slate-50">
                    <button onClick={closeModal} className="flex-1 px-4 py-2.5 bg-white border border-slate-300 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-50 transition-colors">
                      Cancelar
                    </button>
                    <button 
                      onClick={() => {
                        updateTicket(selectedItem.id, { status: 'Agendado' });
                        closeModal();
                      }}
                      className="flex-[2] px-4 py-2.5 bg-primary-600 text-white text-sm font-bold rounded-xl hover:bg-primary-700 transition-colors shadow-md flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Confirmar Agendamento
                    </button>
                  </div>
                </>
              )}

            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Audit Trail Panel */}
      {auditEntityId && (
        <AuditTrailPanel 
          entityId={auditEntityId === '__all_tickets__' ? undefined : auditEntityId}
          entityType={auditEntityId === '__all_tickets__' ? 'ticket' : undefined}
          entityLabel={auditEntityLabel}
          onClose={() => { setAuditEntityId(null); setAuditEntityLabel(''); }}
        />
      )}
    </div>
  );
}
