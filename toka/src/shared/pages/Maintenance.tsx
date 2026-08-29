import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
 Wrench,
 ClipboardCheck,
 MessageSquare,
 DollarSign,
 Calendar,
 AlertCircle,
 CheckCircle2,
 Clock,
 RefreshCw,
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
import { EmptyState } from "../ui/EmptyState";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { useIsMobile } from "../ui/use-mobile";
import { useContractsContext } from "../context/ContractsContext";
import { useFinanceContext } from "../context/FinanceContext";
import { useLeadsContext } from "../context/LeadsContext";
import { useMaintenanceContext } from "../context/MaintenanceContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import type { MaintenanceTicket, PayerRole } from "../services/maintenance.service";
import { maintenanceService } from "../services/maintenance.service";
import { AuditTrailPanel } from "../components/AuditTrailPanel";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../ui/command";
import { PropertyPicker } from "../components/PropertyPicker";
import { useFocusMode } from "../context/FocusModeContext";
import { MoneyInput } from "../ui/money-input";
import { MediaImage } from "../components/MediaImage";
import { getMediaUrl } from "../media";

type ModalState = 'none' | 'chat' | 'cobranca' | 'agendamento' | 'nova';

export function Maintenance() {
 const { tickets, isTicketsLoading, ticketsError, reloadTickets, addTicket, updateTicket } = useMaintenanceContext();
 const { addTransaction } = useFinanceContext();
 const { properties } = usePropertiesContext();
 const { contracts } = useContractsContext();
 const { leads } = useLeadsContext();
 const { focusMode } = useFocusMode();
 const isMobile = useIsMobile();
 const navigate = useNavigate();
 const [activeModal, setActiveModal] = useState<ModalState>('none');
 const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
 const selectedItem = useMemo(
  () => tickets.find((ticket) => ticket.id === selectedItemId) ?? null,
  [selectedItemId, tickets],
 );
 const setSelectedItem = (item: MaintenanceTicket | null) => setSelectedItemId(item?.id ?? null);
 const closeTimerRef = useRef<number | null>(null);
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
 const [contractSearchOpen, setContractSearchOpen] = useState(false);
 const [requesterSearchOpen, setRequesterSearchOpen] = useState(false);
 const [newTicketSubmitting, setNewTicketSubmitting] = useState(false);
 const [schedulingTicketId, setSchedulingTicketId] = useState<string | null>(null);

 // Form states for Cobrança
 const [cobrancaValor, setCobrancaValor] = useState<number | null>(null);
 const [cobrancaDesc, setCobrancaDesc] = useState('');
 // PayerRole maps to the radio buttons. Default to "tenant" since that's
 // the radio pre-checked in the UI. "shared" is the avulsa flow — the
 // backend creates the charge but doesn't attach it to the rental boleto.
 const [cobrancaPayerRole, setCobrancaPayerRole] = useState<PayerRole>('tenant');
 const [cobrancaSubmitting, setCobrancaSubmitting] = useState(false);
 const modalMutationPending =
  newTicketSubmitting || cobrancaSubmitting || schedulingTicketId !== null;

 const openModal = (type: ModalState, item?: MaintenanceTicket) => {
 if (closeTimerRef.current != null) {
  window.clearTimeout(closeTimerRef.current);
  closeTimerRef.current = null;
 }
 if (item) setSelectedItem(item);
 if (type === 'nova') setSelectedItem(null);
 if (type === 'cobranca') {
  setCobrancaValor(null);
  setCobrancaDesc('');
  setCobrancaPayerRole('tenant');
 }
 setActiveModal(type);
 };

 const closeModal = () => {
 setActiveModal('none');
 closeTimerRef.current = window.setTimeout(() => {
  setSelectedItem(null);
  closeTimerRef.current = null;
 }, 300);
 };

 useEffect(() => {
  return () => {
   if (closeTimerRef.current != null) window.clearTimeout(closeTimerRef.current);
  };
 }, []);

 const handleCreateCobranca = async () => {
 if (!selectedItem || cobrancaValor === null) return;
 setCobrancaSubmitting(true);

 try {
 // Backend pipeline: PUT /maintenance/:id propagates payer_role +
 // estimated_cost, then PATCH /maintenance/:id/status = Concluído fires
 // both maintenance.requested and maintenance.completed so toca-financial
 // creates the Charge. We mirror it locally via addTransaction for the
 // optimistic UI; the polling refresh will reconcile.
 await maintenanceService.update(selectedItem.id, {
 payer_role: cobrancaPayerRole,
 estimated_cost: cobrancaValor,
 actual_cost: cobrancaValor,
 });
 await maintenanceService.changeStatus(selectedItem.id, 'Concluído');

 addTransaction({
 id: `TR-${Math.floor(Math.random() * 10000).toString().padStart(4, '0')}`,
 contractId: selectedItem.contract_id,
 type: 'despesa',
 description: cobrancaDesc || `Serviço de ${selectedItem.category} - OS ${selectedItem.id}`,
 value: cobrancaValor,
 date: new Date().toISOString().split('T')[0],
 status: 'Pendente',
 });
 await reloadTickets();
 closeModal();
 } catch (err) {
 console.error('Failed to record maintenance billing', err);
 } finally {
 setCobrancaSubmitting(false);
 }
 };

 const handleCreateTicket = async (event: React.FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  if (newTicketSubmitting) return;
  const fd = new FormData(event.currentTarget);

  const prop = properties.find((item) => item.id === selectedPropertyId);
  const propTitle = prop
   ? prop.displayId
    ? `${prop.displayId} - ${prop.title}`
    : prop.title
   : 'Imóvel não especificado';
  const contract = contracts.find((item) => item.id === selectedContractId);
  const contractDisplay = contract ? contract.display_id || contract.id : '';
  const requesterName =
   leads.find((item) => item.id === selectedRequesterId)?.name || 'Desconhecido';

  setNewTicketSubmitting(true);
  try {
   const applied = await addTicket({
    type: fd.get('type') as string,
    category: fd.get('category') as string,
    property_id: selectedPropertyId || 'P-XXX',
    property_title: propTitle,
    contract_id: contractDisplay,
    requester: requesterName,
    profile: fd.get('profile') as string,
    status: 'Em Análise',
    priority: fd.get('priority') as string,
    description: fd.get('description') as string,
   } as any);
   if (!applied) return;

   setSelectedPropertyId('');
   setSelectedContractId('');
   setSelectedRequesterId('');
   closeModal();
  } catch {
   // MaintenanceContext already surfaced the error; keep the form open for retry.
  } finally {
   setNewTicketSubmitting(false);
  }
 };

 const handleConfirmSchedule = async () => {
  if (!selectedItem || schedulingTicketId) return;
  setSchedulingTicketId(selectedItem.id);
  try {
   const applied = await updateTicket(selectedItem.id, { status: 'Em Andamento' });
   if (applied) closeModal();
  } catch {
   // Keep the scheduling drawer open after rollback/reconciliation.
  } finally {
   setSchedulingTicketId(null);
  }
 };

 const getStatusStyle = (status: string) => {
 switch (status) {
 case 'Em Análise': return 'bg-status-warning-soft text-status-warning border border-status-warning/30';
 case 'Em Andamento': return 'bg-primary-100 text-primary-800 border border-primary-200';
 case 'Concluído': return 'bg-status-ok-soft text-status-ok border border-status-ok/30';
 case 'Cancelado': return 'bg-status-critical-soft text-status-critical border border-status-critical/30';
 default: return 'bg-muted text-muted-foreground border border-border';
 }
 };

 const getPriorityIcon = (prioridade: string) => {
 switch (prioridade) {
 case 'Alta': return <AlertCircle className="w-4 h-4 text-status-critical" />;
 case 'Média': return <Clock className="w-4 h-4 text-status-warning" />;
 case 'Baixa': return <CheckCircle2 className="w-4 h-4 text-status-ok" />;
 default: return null;
 }
 };

 const renderModalHeader = (title: string, icon: React.ReactNode) => (
 <div className="px-6 py-4 border-b border-border flex items-start justify-between bg-card z-10">
 <div className="flex items-center gap-3">
 <div className="w-10 h-10 rounded-full bg-primary-50 flex items-center justify-center text-primary-600">
 {icon}
 </div>
 <div>
 <h2 className="text-xl font-bold text-foreground">{title}</h2>
 {selectedItem && (
 <p className="text-xs text-muted-foreground mt-0.5">{selectedItem.id} - {selectedItem.property_title}</p>
 )}
 </div>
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
 onClick={closeModal}
 disabled={modalMutationPending}
 className="size-8"
 >
 <X className="w-5 h-5" />
 </Button>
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
 emAnalise: tickets.filter(t => t.status === 'Em Análise').length,
 emAndamento: tickets.filter(t => t.status === 'Em Andamento').length,
 concluidas: tickets.filter(t => t.status === 'Concluído').length
 };

 return (
 <div className="flex flex-col h-full bg-muted/50 font-sans relative overflow-hidden">
 {/* Header */}
 <div className="flex-none px-6 lg:px-8 py-6 border-b border-border bg-card sticky top-0 z-10">
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
 <div>
 <h1 className="text-3xl font-bold text-foreground tracking-tight">Manutenção</h1>
 <p className="text-sm text-muted-foreground mt-1">Gerencie ordens de serviço, integre com atendimento e lance cobranças no financeiro</p>
 </div>
 <div className="flex items-center gap-3">
 <Button
 variant="outline"
 onClick={reloadTickets}
 disabled={isTicketsLoading}
 >
 <RefreshCw className={clsx("w-4 h-4", isTicketsLoading && "animate-spin")} /> Atualizar
 </Button>
 <Button
 variant="outline"
 onClick={() => { setAuditEntityId('__all_tickets__'); setAuditEntityLabel(''); }}
 >
 <History className="w-4 h-4" /> Histórico
 </Button>
 <Button onClick={() => openModal('nova')}>
 <Plus className="w-4 h-4" /> Nova Solicitação
 </Button>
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
 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
 <div className="flex items-center gap-3">
 <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center">
 <FileText className="w-4 h-4 text-muted-foreground" />
 </div>
 <span className="text-sm font-medium text-muted-foreground">Total de Solicitações</span>
 </div>
 <h2 className="text-3xl font-bold text-foreground">{kpis.total}</h2>
 </div>

 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
 <div className="flex items-center gap-3">
 <div className="w-8 h-8 rounded-full bg-status-warning-soft flex items-center justify-center">
 <Clock className="w-4 h-4 text-status-warning" />
 </div>
 <span className="text-sm font-medium text-muted-foreground">Em Análise</span>
 </div>
 <h2 className="text-3xl font-bold text-foreground">{kpis.emAnalise}</h2>
 </div>

 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
 <div className="flex items-center gap-3">
 <div className="w-8 h-8 rounded-full bg-primary-50 flex items-center justify-center">
 <AlertCircle className="w-4 h-4 text-primary-600" />
 </div>
 <span className="text-sm font-medium text-muted-foreground">Em Andamento</span>
 </div>
 <h2 className="text-3xl font-bold text-foreground">{kpis.emAndamento}</h2>
 </div>

 <div className="bg-card p-6 rounded-2xl border border-border shadow-sm flex flex-col gap-4">
 <div className="flex items-center gap-3">
 <div className="w-8 h-8 rounded-full bg-status-ok-soft flex items-center justify-center">
 <CheckCircle2 className="w-4 h-4 text-status-ok" />
 </div>
 <span className="text-sm font-medium text-muted-foreground">Concluídas</span>
 </div>
 <h2 className="text-3xl font-bold text-foreground">{kpis.concluidas}</h2>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 {/* Main Content Area */}
 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col">
 <div className="p-4 border-b border-border bg-muted/50 flex items-center gap-6 overflow-x-auto">
 <button
 onClick={() => setActiveTab('Todas')}
 className={clsx(
 "flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-lg shadow-sm border transition-colors whitespace-nowrap",
 activeTab === 'Todas' ? "bg-card text-foreground border-border" : "bg-transparent text-muted-foreground border-transparent hover:text-foreground"
 )}
 >
 <Wrench className="w-4 h-4" /> Todas
 </button>
 <button
 onClick={() => setActiveTab('Manutenção')}
 className={clsx(
 "flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-lg shadow-sm border transition-colors whitespace-nowrap",
 activeTab === 'Manutenção' ? "bg-card text-foreground border-border" : "bg-transparent text-muted-foreground border-transparent hover:text-foreground"
 )}
 >
 <Wrench className="w-4 h-4" /> Manutenções
 </button>
 <button
 onClick={() => setActiveTab('Vistoria')}
 className={clsx(
 "flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-lg shadow-sm border transition-colors whitespace-nowrap",
 activeTab === 'Vistoria' ? "bg-card text-foreground border-border" : "bg-transparent text-muted-foreground border-transparent hover:text-foreground"
 )}
 >
 <ClipboardCheck className="w-4 h-4" /> Vistorias
 </button>
 </div>

 <div className="p-4 border-b border-border">
 <div className="relative max-w-full">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 placeholder="Buscar por ID, imóvel ou solicitante..."
 value={searchTerm}
 onChange={(e) => setSearchTerm(e.target.value)}
 className="w-full pl-9 pr-4 py-2 bg-muted border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
 />
 </div>
 </div>

 <div className="overflow-x-auto">
 {ticketsError && (
 <div className="p-6">
 <EmptyState
 icon={AlertCircle}
 title="Não foi possível carregar"
 message={ticketsError}
 action={
 <Button onClick={reloadTickets}>
 Tentar novamente
 </Button>
 }
 />
 </div>
 )}

 {!ticketsError && isTicketsLoading && tickets.length === 0 && (
 <div className="p-6 space-y-3">
 <Skeleton className="h-14 w-full rounded-2xl" />
 <Skeleton className="h-14 w-full rounded-2xl" />
 <Skeleton className="h-14 w-full rounded-2xl" />
 </div>
 )}

 {!ticketsError && !(isTicketsLoading && tickets.length === 0) && (
 <>
 {isMobile ? (
 <div className="divide-y divide-border">
 {filteredTickets.map((item) => (
 <div key={item.id} className="p-4">
 <div className="flex items-start justify-between gap-3">
 <div className="min-w-0">
 <div className="flex items-center gap-2 min-w-0">
 {getPriorityIcon(item.priority)}
 <span className="text-sm font-bold text-foreground">{item.id}</span>
 <span className={clsx("px-2.5 py-1 text-micro font-bold rounded-full whitespace-nowrap", getStatusStyle(item.status))}>
 {item.status}
 </span>
 </div>
 <div className="text-xs text-muted-foreground mt-1">{item.type} • {item.category}</div>
 <div className="mt-2">
 <div className="text-sm font-medium text-foreground truncate" title={item.property_title}>{item.property_title}</div>
 <div className="text-xs text-primary-600 font-bold mt-0.5">{item.contract_id}</div>
 </div>
 <div className="mt-2 text-xs text-muted-foreground">{item.requester} • {item.profile}</div>
 <div className="text-xs text-muted-foreground mt-0.5">{item.created_at ? new Date(item.created_at).toLocaleDateString('pt-BR') : ''}</div>
 </div>
 </div>
 <div className="mt-3 flex items-center justify-end gap-2">
 <Button variant="ghost" size="icon" onClick={() => openModal('chat', item)} className="text-muted-foreground hover:text-primary-600 hover:bg-primary-50" title="Atendimento / Mensagens">
 <MessageSquare className="w-4 h-4" />
 </Button>
 <Button variant="ghost" size="icon" onClick={() => openModal('agendamento', item)} className="text-muted-foreground hover:text-primary-600 hover:bg-primary-50" title="Gestão da Locação / Agendar">
 <Calendar className="w-4 h-4" />
 </Button>
 <Button variant="ghost" size="icon" onClick={() => openModal('cobranca', item)} className="text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft" title="Financeiro / Gerar Cobrança">
 <DollarSign className="w-4 h-4" />
 </Button>
 <Button
 variant="ghost"
 size="icon"
 onClick={() => { setAuditEntityId(item.id); setAuditEntityLabel(`${item.id} - ${item.category}`); }}
 className="text-muted-foreground"
 title="Histórico de alterações"
 >
 <History className="w-4 h-4" />
 </Button>
 </div>
 </div>
 ))}
 {filteredTickets.length === 0 && (
 <EmptyState
 icon={Search}
 message="Nenhuma solicitação encontrada."
 className="border-none bg-transparent my-6"
 />
 )}
 </div>
 ) : (
 <>
 <table className="w-full text-left border-collapse min-w-[1000px]">
 <thead>
 <tr className="border-b border-border text-muted-foreground text-xs font-medium tracking-wide">
 <th className="px-6 py-4">Ticket</th>
 <th className="px-6 py-4">Tipo/Categoria</th>
 <th className="px-6 py-4">Imóvel/Contrato</th>
 <th className="px-6 py-4">Solicitante</th>
 <th className="px-6 py-4">Status</th>
 <th className="px-6 py-4 text-right">Ações</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-border">
 {filteredTickets.map((item) => (
 <tr key={item.id} className="hover:bg-muted/80 transition-colors group">
 <td className="px-6 py-4">
 <div className="flex items-center gap-2">
 {getPriorityIcon(item.priority)}
 <span className="text-sm font-bold text-foreground">{item.id}</span>
 </div>
 <div className="text-xs text-muted-foreground mt-0.5">{item.created_at ? new Date(item.created_at).toLocaleDateString('pt-BR') : ''}</div>
 </td>
 <td className="px-6 py-4">
 <div className="flex items-center gap-2">
 {item.type === 'Vistoria' ? <ClipboardCheck className="w-4 h-4 text-muted-foreground" /> : <Wrench className="w-4 h-4 text-muted-foreground" />}
 <span className="text-sm font-bold text-foreground">{item.type}</span>
 </div>
 <div className="text-xs text-muted-foreground mt-0.5">{item.category}</div>
 </td>
 <td className="px-6 py-4">
 <div className="text-sm font-medium text-foreground truncate max-w-[200px]" title={item.property_title}>{item.property_title}</div>
 <div className="text-xs text-primary-600 font-bold mt-0.5">{item.contract_id}</div>
 </td>
 <td className="px-6 py-4">
 <div className="text-sm font-bold text-foreground">{item.requester}</div>
 <div className="text-micro font-bold uppercase tracking-wider text-muted-foreground mt-0.5">{item.profile}</div>
 </td>
 <td className="px-6 py-4">
 <span className={clsx("px-3 py-1 text-caption font-bold rounded-full whitespace-nowrap", getStatusStyle(item.status))}>
 {item.status}
 </span>
 </td>
 <td className="px-6 py-4 text-right">
 <div className="flex items-center justify-end gap-1">
 <Button variant="ghost" size="icon" onClick={() => openModal('chat', item)} className="size-9 text-muted-foreground hover:text-primary-600 hover:bg-primary-50" title="Atendimento / Mensagens">
 <MessageSquare className="w-4 h-4" />
 </Button>
 <Button variant="ghost" size="icon" onClick={() => openModal('agendamento', item)} className="size-9 text-muted-foreground hover:text-primary-600 hover:bg-primary-50" title="Gestão da Locação / Agendar">
 <Calendar className="w-4 h-4" />
 </Button>
 <Button variant="ghost" size="icon" onClick={() => openModal('cobranca', item)} className="size-9 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft" title="Financeiro / Gerar Cobrança">
 <DollarSign className="w-4 h-4" />
 </Button>
 <Button
 variant="ghost"
 size="icon"
 onClick={() => { setAuditEntityId(item.id); setAuditEntityLabel(`${item.id} - ${item.category}`); }}
 className="size-9 text-muted-foreground"
 title="Histórico de alterações"
 >
 <History className="w-4 h-4" />
 </Button>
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
 </>
 )}
 </>
 )}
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
 onClick={() => {
 if (!modalMutationPending) closeModal();
 }}
 className="fixed inset-0 bg-foreground/40 backdrop-blur-sm z-40"
 />
 <motion.div
 initial={{ x: '100%' }}
 animate={{ x: 0 }}
 exit={{ x: '100%' }}
 transition={{ type: "spring", damping: 25, stiffness: 200 }}
 className={clsx(
 "fixed inset-y-0 right-0 bg-card shadow-2xl z-50 flex flex-col border-l border-border transition-[max-width] duration-300 ease-in-out",
 isExpanded ? "w-full max-w-full" : (activeModal === 'chat' ? "w-full max-w-lg" : "w-full max-w-md")
 )}
 >

 {/* MODAL: NOVA SOLICITAÇÃO */}
 {activeModal === 'nova' && (
 <form
 className="flex flex-col h-full"
 onSubmit={handleCreateTicket}
 >
 <div className="px-6 py-4 border-b border-border flex items-start justify-between bg-card z-10">
 <div className="flex items-center gap-3">
 <div className="w-10 h-10 rounded-full bg-primary-50 flex items-center justify-center text-primary-600">
 <Plus className="w-5 h-5" />
 </div>
 <div>
 <h2 className="text-xl font-bold text-foreground">Nova Solicitação</h2>
 <p className="text-xs text-muted-foreground mt-0.5">Criar OS ou agendar Vistoria</p>
 </div>
 </div>
 <Button
 type="button"
 variant="ghost"
 size="icon"
 onClick={closeModal}
 disabled={newTicketSubmitting}
 className="size-8"
 >
 <X className="w-5 h-5" />
 </Button>
 </div>

 <div className="flex-1 overflow-y-auto p-6 space-y-6">
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Tipo *</label>
 <select name="type" className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none" required>
 <option value="Manutenção">Manutenção</option>
 <option value="Vistoria">Vistoria</option>
 </select>
 </div>
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Prioridade *</label>
 <select name="priority" className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none" required>
 <option value="Baixa">Baixa</option>
 <option value="Média">Média</option>
 <option value="Alta">Alta</option>
 </select>
 </div>
 </div>

 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Categoria / Serviço *</label>
 <input type="text" name="category" placeholder="Ex: Elétrica, Hidráulica, Pintura..." className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" required />
 </div>

 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Imóvel Referência *</label>
 <PropertyPicker
  properties={properties}
  value={selectedPropertyId}
  includeNone={false}
  placeholder="Selecione um imóvel..."
  inputPlaceholder="Buscar por código ou título..."
  onChange={setSelectedPropertyId}
  buttonClassName="px-4 py-2.5 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 />
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Contrato Referência</label>
 <Popover open={contractSearchOpen} onOpenChange={setContractSearchOpen}>
 <PopoverTrigger asChild>
 <button
 type="button"
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm flex items-center justify-between focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
 >
 {selectedContractId ? (
 <span className="truncate">
 {contracts.find(c => c.id === selectedContractId)?.display_id || contracts.find(c => c.id === selectedContractId)?.id}
 </span>
 ) : (
 <span className="text-muted-foreground">Opcional</span>
 )}
 <ChevronDown className="w-4 h-4 text-muted-foreground" />
 </button>
 </PopoverTrigger>
 <PopoverContent className="w-(--radix-popover-trigger-width) p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
 <Command className="w-full">
 <CommandInput placeholder="Buscar por código..." className="h-10 text-sm border-b-0 focus:ring-0" />
 <CommandList className="max-h-[200px] overflow-y-auto">
 <CommandEmpty className="py-3 text-sm text-muted-foreground text-center">Nenhum contrato encontrado.</CommandEmpty>
 <CommandGroup>
 {contracts.map((ctr) => (
 <CommandItem
 key={ctr.id}
 value={ctr.display_id || ctr.id}
 onSelect={() => {
 setSelectedContractId(ctr.id);
 setContractSearchOpen(false);
 }}
 className="px-3 py-2 text-sm text-foreground hover:bg-primary-50 hover:text-primary-700 cursor-pointer flex items-center justify-between group"
 >
 <div className="min-w-0">
 <p className="font-medium text-foreground truncate">{ctr.display_id || ctr.id} - {ctr.type}</p>
 <p className="text-micro text-muted-foreground truncate">{ctr.customer_id}</p>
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
 <label className="block text-sm font-bold text-foreground mb-1.5">Perfil Solicitante *</label>
 <select name="profile" className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none" required>
 <option value="Inquilino">Inquilino</option>
 <option value="Proprietário">Proprietário</option>
 <option value="Sistema">Sistema</option>
 </select>
 </div>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <div className="col-span-2">
 <label className="block text-sm font-bold text-foreground mb-1.5">Nome do Solicitante *</label>
 <Popover open={requesterSearchOpen} onOpenChange={setRequesterSearchOpen}>
 <PopoverTrigger asChild>
 <button
 type="button"
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm flex items-center justify-between focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
 >
 {selectedRequesterId ? (
 <span className="truncate">
 {leads.find(l => l.id === selectedRequesterId)?.name}
 </span>
 ) : (
 <span className="text-muted-foreground">Selecione um solicitante (Cliente)...</span>
 )}
 <ChevronDown className="w-4 h-4 text-muted-foreground" />
 </button>
 </PopoverTrigger>
 <PopoverContent className="w-(--radix-popover-trigger-width) p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
 <Command className="w-full">
 <CommandInput placeholder="Buscar por nome ou email..." className="h-10 text-sm border-b-0 focus:ring-0" />
 <CommandList className="max-h-[200px] overflow-y-auto">
 <CommandEmpty className="py-3 text-sm text-muted-foreground text-center">Nenhum cliente encontrado.</CommandEmpty>
 <CommandGroup>
 {leads.filter(l => l.isClient).map((lead) => (
 <CommandItem
 key={lead.id}
 value={lead.name}
 onSelect={() => {
 setSelectedRequesterId(lead.id);
 setRequesterSearchOpen(false);
 }}
 className="px-3 py-2 text-sm text-foreground hover:bg-primary-50 hover:text-primary-700 cursor-pointer flex items-center justify-between group"
 >
 <div className="min-w-0">
 <p className="font-medium text-foreground truncate">{lead.name}</p>
 <p className="text-micro text-muted-foreground truncate">{lead.email}</p>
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
 <label className="block text-sm font-bold text-foreground mb-1.5">Descrição do Problema</label>
 <textarea name="description" rows={4} placeholder="Descreva os detalhes..." className="w-full px-4 py-3 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
 </div>
 </div>

 <div className="px-6 py-4 border-t border-border flex gap-3 bg-muted">
 <Button
 type="button"
 variant="outline"
 onClick={closeModal}
 disabled={newTicketSubmitting}
 className="flex-1"
 >
 Cancelar
 </Button>
 <Button
 type="submit"
 className="flex-2"
 loading={newTicketSubmitting}
 loadingText="Criando..."
 disabled={newTicketSubmitting}
 >
 <Plus className="w-4 h-4" /> Criar Solicitação
 </Button>
 </div>
 </form>
 )}

 {/* MODAL: MENSAGENS / ATENDIMENTO */}
 {activeModal === 'chat' && selectedItem && (
 <>
 {renderModalHeader('Atendimento Integrado', <MessageSquare className="w-5 h-5" />)}
 <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-muted/50">
 <div className="flex items-center justify-center">
 <span className="px-3 py-1 bg-muted text-muted-foreground text-micro font-bold rounded-full uppercase tracking-wider">Histórico de Mensagens</span>
 </div>

 {/* Chat Bubbles */}
 <div className="flex flex-col gap-4">
 <div className="flex items-start gap-3">
 <div className="w-8 h-8 rounded-full bg-primary-100 flex items-center justify-center shrink-0">
 <User className="w-4 h-4 text-primary-600" />
 </div>
 <div className="bg-card border border-border p-3 rounded-2xl rounded-tl-none shadow-sm max-w-[85%]">
 <p className="text-sm text-foreground">Olá, percebi uma infiltração no teto do banheiro social. Está pingando bastante.</p>
 <span className="text-micro text-muted-foreground mt-2 block">10/03/2026 09:15 • {selectedItem.requester}</span>
 </div>
 </div>

 <div className="flex items-start gap-3 flex-row-reverse">
 <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center shrink-0">
 <span className="text-xs font-bold text-primary-foreground">TK</span>
 </div>
 <div className="bg-primary-600 text-white p-3 rounded-2xl rounded-tr-none shadow-sm max-w-[85%]">
 <p className="text-sm">Bom dia! Recebemos sua solicitação. Vamos abrir um ticket de manutenção ({selectedItem.id}) e enviar um técnico para avaliação. Qual o melhor horário?</p>
 <span className="text-micro text-primary-200 mt-2 block">10/03/2026 09:22 • Você</span>
 </div>
 </div>

 {/* System Log */}
 <div className="flex items-center justify-center my-2">
 <span className="px-3 py-1 bg-status-warning-soft border border-status-warning/30 text-status-warning text-micro font-bold rounded-full flex items-center gap-1.5">
 <Wrench className="w-3 h-3" /> Status alterado para: Em Análise
 </span>
 </div>

 {selectedItem.attachments && selectedItem.attachments.length > 0 && (
 <div className="rounded-2xl border border-border bg-card p-4">
 <div className="flex items-center gap-2 text-sm font-bold text-foreground">
 <Paperclip className="w-4 h-4 text-primary-600" />
 Arquivos enviados pelo cliente ({selectedItem.attachments.length})
 </div>
 <div className="mt-3 grid grid-cols-2 gap-3">
 {selectedItem.attachments.map((attachment, index) => {
 const url = getMediaUrl(attachment);
 if (!url) return null;
 return (
 <a key={attachment} href={url} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl border border-border bg-card">
 <MediaImage src={url} alt={`Arquivo enviado ${index + 1}`} className="h-32 w-full object-cover" fallback={<div className="flex h-32 items-center justify-center text-xs text-muted-foreground">Arquivo indisponível</div>} />
 </a>
 );
 })}
 </div>
 </div>
 )}
 </div>
 </div>

 {/* Chat Input */}
 <div className="px-4 py-4 border-t border-border bg-card flex items-center gap-2">
 <Button variant="ghost" size="icon" className="rounded-full text-muted-foreground hover:text-primary-600 hover:bg-primary-50">
 <Paperclip className="w-5 h-5" />
 </Button>
 <input
 type="text"
 placeholder="Digite sua mensagem..."
 className="flex-1 px-4 py-2.5 bg-muted border border-border rounded-full text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 />
 <Button size="icon" className="rounded-full">
 <Send className="w-4 h-4" />
 </Button>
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
 <label className="block text-sm font-bold text-foreground mb-1.5">Valor do Serviço *</label>
 <div className="relative">
 <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-bold">R$</span>
 <MoneyInput
 placeholder="0,00"
 value={cobrancaValor ?? undefined}
 onChange={(v) => setCobrancaValor(v ?? null)}
 className="w-full pl-10 pr-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
 />
 </div>
 </div>

 <div className="space-y-3">
 <label className="block text-sm font-bold text-foreground mb-1.5">Responsabilidade Financeira *</label>

 <label className="flex items-start gap-3 p-4 bg-card border border-border rounded-xl cursor-pointer hover:border-primary-600 transition-colors group">
 <input
 type="radio"
 name="charge_target"
 value="tenant"
 checked={cobrancaPayerRole === 'tenant'}
 onChange={() => setCobrancaPayerRole('tenant')}
 className="mt-0.5 text-primary-600 focus:ring-primary-600 border-border"
 />
 <div>
 <span className="block text-sm font-bold text-foreground group-hover:text-primary-700">Cobrar do Inquilino</span>
 <span className="block text-xs text-muted-foreground mt-1">Adicionar valor ao próximo boleto de aluguel (Contrato: {selectedItem.contract_id})</span>
 </div>
 </label>

 <label className="flex items-start gap-3 p-4 bg-card border border-border rounded-xl cursor-pointer hover:border-primary-600 transition-colors group">
 <input
 type="radio"
 name="charge_target"
 value="owner"
 checked={cobrancaPayerRole === 'owner'}
 onChange={() => setCobrancaPayerRole('owner')}
 className="mt-0.5 text-primary-600 focus:ring-primary-600 border-border"
 />
 <div>
 <span className="block text-sm font-bold text-foreground group-hover:text-primary-700">Descontar do Proprietário</span>
 <span className="block text-xs text-muted-foreground mt-1">Deduzir valor no próximo repasse "Automático" do proprietário.</span>
 </div>
 </label>

 <label className="flex items-start gap-3 p-4 bg-card border border-border rounded-xl cursor-pointer hover:border-primary-600 transition-colors group">
 <input
 type="radio"
 name="charge_target"
 value="shared"
 checked={cobrancaPayerRole === 'shared'}
 onChange={() => setCobrancaPayerRole('shared')}
 className="mt-0.5 text-primary-600 focus:ring-primary-600 border-border"
 />
 <div>
 <span className="block text-sm font-bold text-foreground group-hover:text-primary-700">Cobrança Avulsa</span>
 <span className="block text-xs text-muted-foreground mt-1">Gerar link de pagamento/Pix avulso não vinculado ao aluguel.</span>
 </div>
 </label>
 </div>

 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Descrição na Fatura</label>
 <input
 type="text"
 value={cobrancaDesc}
 onChange={(e) => setCobrancaDesc(e.target.value)}
 placeholder={`Serviço de ${selectedItem.category} - OS ${selectedItem.id}`}
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
 />
 </div>
 </div>

 <div className="px-6 py-4 border-t border-border flex gap-3 bg-muted">
 <Button
 variant="outline"
 onClick={closeModal}
 disabled={schedulingTicketId === selectedItem.id}
 className="flex-1"
 >
 Cancelar
 </Button>
 <Button
 onClick={handleCreateCobranca}
 loading={cobrancaSubmitting}
 loadingText="Lançando..."
 disabled={cobrancaValor === null}
 className="flex-2"
 >
 <DollarSign className="w-4 h-4" /> Lançar no Financeiro
 </Button>
 </div>
 </>
 )}

 {/* MODAL: INTEGRAÇÃO LOCAÇÃO / AGENDAMENTO */}
 {activeModal === 'agendamento' && selectedItem && (
 <>
 {renderModalHeader('Gestão da Locação', <Calendar className="w-5 h-5" />)}
 <div className="flex-1 overflow-y-auto p-6 space-y-6">

 <div className="bg-muted border border-border p-4 rounded-xl flex items-center justify-between">
 <div>
 <p className="text-xs text-muted-foreground font-bold uppercase tracking-wider">Contrato Vinculado</p>
 <p className="text-sm font-bold text-primary-600 mt-1">{selectedItem.contract_id}</p>
 </div>
 {(() => {
 const linkedContract = contracts.find(c => c.id === selectedItem.contract_id || c.display_id === selectedItem.contract_id);
 return (
 <Button
 variant="outline"
 size="sm"
 disabled={!linkedContract}
 onClick={() => {
 if (!linkedContract) return;
 navigate(`/contratos/${linkedContract.id}`);
 closeModal();
 }}
 >
 Ver Contrato
 </Button>
 );
 })()}
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <div className="col-span-2">
 <label className="block text-sm font-bold text-foreground mb-1.5">Profissional / Fornecedor *</label>
 <div className="relative">
 <select className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none">
 <option>Selecione um profissional cadastrado...</option>
 <option>Carlos Silva (Eletricista)</option>
 <option>João Santos (Encanador)</option>
 <option>Vistoriador Interno - Roberto</option>
 </select>
 <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>

 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Data Agendada *</label>
 <div className="relative">
 <input type="text" placeholder="dd/mm/aaaa" className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
 <Calendar className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>

 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Horário *</label>
 <div className="relative">
 <input type="text" placeholder="00:00" className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" />
 <Clock className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>
 </div>

 <div>
 <label className="block text-sm font-bold text-foreground mb-1.5">Instruções para o Fornecedor/Vistoriador</label>
 <textarea rows={4} placeholder="Descreva os detalhes do serviço a ser realizado ou itens específicos para a vistoria..." className="w-full px-4 py-3 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
 </div>

 <div className="flex items-center gap-3 p-4 bg-status-ok-soft border border-status-ok/30 rounded-xl">
 <input type="checkbox" className="w-4 h-4 text-status-ok rounded border-status-ok/40 focus:ring-emerald-600" defaultChecked />
 <span className="text-sm font-medium text-status-ok">Notificar o {selectedItem.profile.toLowerCase()} automaticamente por WhatsApp sobre o agendamento.</span>
 </div>

 </div>

 <div className="px-6 py-4 border-t border-border flex gap-3 bg-muted">
 <Button
 variant="outline"
 onClick={closeModal}
 disabled={schedulingTicketId === selectedItem.id}
 className="flex-1"
 >
 Cancelar
 </Button>
 <Button
 onClick={handleConfirmSchedule}
 loading={schedulingTicketId === selectedItem.id}
 loadingText="Confirmando..."
 disabled={schedulingTicketId === selectedItem.id}
 className="flex-2"
 >
 <CheckCircle2 className="w-4 h-4" /> Confirmar Agendamento
 </Button>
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
 </div>
 );
}
