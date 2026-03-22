import { useState, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { List, LayoutGrid, Plus, Filter, Download, Search, X, Settings, Users, ToggleLeft, ToggleRight, Check, Home, ShoppingBag, Key, Building2 } from "lucide-react";
import { clsx } from "clsx";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { Lead, LeadStatus, LeadType, LeadSource } from "../data";
import { useCRM } from "../context/CRMContext";
import { BoardView } from "../components/BoardView";
import { ListView } from "../components/ListView";
import { motion, AnimatePresence } from "motion/react";
import { ExpandableSidePanel } from "../components/ExpandableSidePanel";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../components/ui/command";
import { ChevronsUpDown } from "lucide-react";

type ViewMode = "board" | "list";

export function Leads() {
  const { leads, addLead, agents, isRouletteEnabled, setIsRouletteEnabled, activeRouletteAgents, setActiveRouletteAgents, updateLeadStatus } = useCRM();
  const [viewMode, setViewMode] = useState<ViewMode>("board");

  // Filtering and Search States
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<LeadStatus | "Todos">("Todos");

  // Modal State
  const [isNewLeadModalOpen, setIsNewLeadModalOpen] = useState(false);
  const [isRouletteModalOpen, setIsRouletteModalOpen] = useState(false);

  const [isClientFilter, setIsClientFilter] = useState<boolean | "Todos">("Todos");
  const [leadTypeFilter, setLeadTypeFilter] = useState<LeadType | "Todos">("Todos");

  // Filtered Leads
  const filteredLeads = useMemo(() => {
    return leads.filter(lead => {
      const matchesSearch =
        (lead.name?.toLowerCase() || '').includes(searchTerm.toLowerCase()) ||
        (lead.email?.toLowerCase() || '').includes(searchTerm.toLowerCase()) ||
        (lead.phone || '').includes(searchTerm) ||
        (lead.property?.toLowerCase() || '').includes(searchTerm.toLowerCase());

      const matchesStatus = statusFilter === "Todos" || lead.status === statusFilter;
      const matchesClient = isClientFilter === "Todos" || lead.isClient === isClientFilter;
      const matchesLeadType = leadTypeFilter === "Todos" || lead.leadType === leadTypeFilter;

      return matchesSearch && matchesStatus && matchesClient && matchesLeadType;
    });
  }, [leads, searchTerm, statusFilter, isClientFilter, leadTypeFilter]);

  const moveLead = (leadId: string, newStatus: LeadStatus) => {
    updateLeadStatus(leadId, newStatus);
  };

  const handleExportCSV = () => {
    const headers = ["ID", "Nome", "Email", "Telefone", "Imovel de Interesse", "Orcamento", "Status", "Data de Criacao"];
    const csvRows = [headers.join(",")];

    for (const lead of filteredLeads) {
      const row = [
        lead.displayId || lead.id.substring(0, 8),
        `"${lead.name}"`, 
        `"${lead.email}"`,
        `"${lead.phone}"`,
        `"${lead.property}"`,
        lead.budget,
        `"${lead.status}"`,
        `"${lead.date}"`
      ];
      csvRows.push(row.join(","));
    }

    const csvContent = "data:text/csv;charset=utf-8," + csvRows.join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `leads_export_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <DndProvider backend={HTML5Backend}>
      <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 font-sans">
        <div className="flex-none px-6 py-4 lg:px-8 border-b border-slate-200 bg-white sticky top-0 z-10">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Gestão de Leads</h1>
              <p className="text-sm text-slate-500 mt-1">Acompanhe e mova seus contatos pelo funil de vendas.</p>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="flex bg-slate-100 p-1 rounded-lg border border-slate-200">
                <button
                  onClick={() => setViewMode("list")}
                  className={clsx(
                    "flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-all",
                    viewMode === "list"
                      ? "bg-white text-indigo-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <List className="w-4 h-4" />
                  <span className="hidden sm:inline">Lista</span>
                </button>
                <button
                  onClick={() => setViewMode("board")}
                  className={clsx(
                    "flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-all",
                    viewMode === "board"
                      ? "bg-white text-indigo-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <LayoutGrid className="w-4 h-4" />
                  <span className="hidden sm:inline">Quadro</span>
                </button>
              </div>

              <div className="h-6 w-px bg-slate-300 hidden sm:block"></div>

              <button
                onClick={handleExportCSV}
                className="hidden sm:flex items-center justify-center p-2 text-slate-600 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors"
                title="Exportar CSV"
              >
                <Download className="w-4 h-4" />
              </button>
              <button
                onClick={() => setIsNewLeadModalOpen(true)}
                className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
              >
                <Plus className="w-4 h-4" />
                Novo Lead
              </button>
              <button
                onClick={() => setIsRouletteModalOpen(true)}
                className="flex items-center justify-center p-2 text-slate-600 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors"
                title="Configurar Roleta de Leads"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Granular Filters Bar */}
          <div className="flex flex-col sm:flex-row gap-3 items-center bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div className="relative flex-1 w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar por nome, email, telefone ou imóvel..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-md text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none transition-all text-slate-900 placeholder:text-slate-400"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Filter className="w-4 h-4 text-slate-500 hidden sm:block" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="w-full sm:w-auto px-3 py-2 bg-white border border-slate-200 rounded-md text-sm text-slate-700 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none"
              >
                <option value="Todos">Todos os Status</option>
                <option value="Novo">Novo</option>
                <option value="Em Atendimento">Em Atendimento</option>
                <option value="Qualificado">Qualificado</option>
                <option value="Visita Agendada">Visita Agendada</option>
                <option value="Em Negociação">Em Negociação</option>
                <option value="Proposta Enviada">Proposta Enviada</option>
                <option value="Convertido">Convertido</option>
                <option value="Perdido">Perdido</option>
              </select>
              <select
                value={leadTypeFilter}
                onChange={(e) => setLeadTypeFilter(e.target.value as any)}
                className="w-full sm:w-auto px-3 py-2 bg-white border border-slate-200 rounded-md text-sm text-slate-700 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none"
              >
                <option value="Todos">Tipo de Lead</option>
                <option value="captacao">Captacao</option>
                <option value="compra_venda">Compra e Venda</option>
                <option value="locacao">Locacao</option>
              </select>
              <select
                value={isClientFilter as any}
                onChange={(e) => setIsClientFilter(e.target.value === "Todos" ? "Todos" : e.target.value === "true")}
                className="w-full sm:w-auto px-3 py-2 bg-white border border-slate-200 rounded-md text-sm text-slate-700 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none"
              >
                <option value="Todos">Leads e Clientes</option>
                <option value="false">Leads</option>
                <option value="true">Clientes</option>
              </select>
            </div>
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-hidden p-6 lg:p-8 relative">
          {leads.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center py-10 px-4">
              <div className="w-16 h-16 bg-indigo-50 dark:bg-indigo-900/20 rounded-full flex items-center justify-center mb-4">
                <Users className="w-8 h-8 text-indigo-400 dark:text-indigo-500" />
              </div>
              <h4 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">Sua base de leads está vazia</h4>
              <p className="text-sm text-slate-500 dark:text-slate-400 mb-6 max-w-[320px] leading-relaxed">
                Comece a construir sua carteira de clientes adicionando seu primeiro lead para acompanhar no funil de vendas.
              </p>
              <button 
                onClick={() => setIsNewLeadModalOpen(true)}
                className="text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 px-6 py-2.5 rounded-lg transition-colors shadow-sm flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Adicionar Novo Lead
              </button>
            </div>
          ) : filteredLeads.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center py-10 px-4">
              <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4">
                <Search className="w-8 h-8 text-slate-400 dark:text-slate-500" />
              </div>
              <h4 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">Nenhum lead encontrado</h4>
              <p className="text-sm text-slate-500 dark:text-slate-400 mb-6 max-w-[320px] leading-relaxed">
                Não encontramos nenhum lead com os filtros aplicados. Tente ajustar seus termos de busca.
              </p>
              <button
                onClick={() => { 
                  setSearchTerm(""); 
                  setStatusFilter("Todos"); 
                  setIsClientFilter("Todos");
                  setLeadTypeFilter("Todos");
                }}
                className="text-sm font-medium text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 px-6 py-2.5 rounded-lg transition-colors"
              >
                Limpar Filtros
              </button>
            </div>
          ) : viewMode === "board" ? (
            <BoardView leads={filteredLeads} onMoveLead={moveLead} />
          ) : (
            <ListView leads={filteredLeads} />
          )}
        </div>
      </div>

      {/* New Lead Panel */}
      <ExpandableSidePanel
        open={isNewLeadModalOpen}
        onClose={() => setIsNewLeadModalOpen(false)}
        defaultSize="lg"
        expandedSize="full"
        bgClass="bg-white dark:bg-slate-900"
        renderHeader={({ expandButton, closeButton }) => (
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between flex-shrink-0">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">Novo Lead</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Selecione o tipo de lead ou preencha os dados
              </p>
            </div>
            <div className="flex items-center gap-2">
              {expandButton}
              {closeButton}
            </div>
          </div>
        )}
      >
        <NewLeadPanel
          onClose={() => setIsNewLeadModalOpen(false)}
          onSave={(newLead) => {
            addLead(newLead);
            setIsNewLeadModalOpen(false);
          }}
        />
      </ExpandableSidePanel>

      <AnimatePresence>
        {isRouletteModalOpen && (
          <RouletteModal
            onClose={() => setIsRouletteModalOpen(false)}
          />
        )}
      </AnimatePresence>
    </DndProvider>
  );
}

// Subcomponent: New Lead Modal
type LeadFormData = {
  name: string;
  email: string;
  phone: string;
  property?: string;
  budget?: number;
  status: "Novo" | "Em Atendimento" | "Qualificado";
  source: LeadSource;
  agentId?: string;
};

const leadSchema: z.ZodType<LeadFormData> = z.object({
  name: z.string().min(2, "Nome deve ter pelo menos 2 caracteres"),
  email: z.string().email("E-mail inválido"),
  phone: z.string().regex(/^\(\d{2}\)\s\d{4,5}-\d{4}$/, "Telefone deve estar no formato (99) 99999-9999"),
  property: z.string().optional(),
  budget: z.coerce.number().min(0, "O orçamento não pode ser negativo").optional(),
  status: z.enum(["Novo", "Em Atendimento", "Qualificado"]),
  source: z.enum(["Site", "Indicacao", "Redes Sociais", "Manual", "Campanha", "Outros"]),
  agentId: z.string().optional(),
});

// Subcomponent: Roulette Configuration Modal
function RouletteModal({ onClose }: { onClose: () => void }) {
  const { isRouletteEnabled, setIsRouletteEnabled, agents, activeRouletteAgents, setActiveRouletteAgents } = useCRM();

  const toggleAgent = (agentId: string) => {
    if (activeRouletteAgents.includes(agentId)) {
      setActiveRouletteAgents(prev => prev.filter(id => id !== agentId));
    } else {
      setActiveRouletteAgents(prev => [...prev, agentId]);
    }
  };

  return (
    <div className="relative z-50">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col font-sans"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-indigo-600" />
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">Roleta de Leads</h2>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6">
          <div className="flex items-center justify-between p-4 bg-slate-50 border border-slate-200 rounded-xl mb-6">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Distribuição Automática</h3>
              <p className="text-xs text-slate-500 mt-0.5">Distribuir novos leads uniformemente</p>
            </div>
            <button
              onClick={() => setIsRouletteEnabled(!isRouletteEnabled)}
              className={clsx(
                "p-1 rounded-full transition-colors",
                isRouletteEnabled ? "text-indigo-600" : "text-slate-400"
              )}
            >
              {isRouletteEnabled ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
            </button>
          </div>

          <div className={clsx("transition-opacity", !isRouletteEnabled && "opacity-50 pointer-events-none")}>
            <h3 className="text-sm font-bold text-slate-900 mb-3">Corretores na Roleta</h3>
            <div className="space-y-2 max-h-60 overflow-y-auto pr-2 custom-scrollbar">
              {agents.map(agent => {
                const isActive = activeRouletteAgents.includes(agent.id);
                return (
                  <div
                    key={agent.id}
                    onClick={() => toggleAgent(agent.id)}
                    className={clsx(
                      "flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-all",
                      isActive ? "bg-indigo-50/50 border-indigo-200" : "bg-white border-slate-200 hover:border-indigo-200"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center text-xs font-bold text-slate-600">
                        {agent.name.charAt(0)}
                      </div>
                      <div>
                        <p className="text-sm font-bold text-slate-900">{agent.name}</p>
                        <p className="text-xs text-slate-500">{agent.role}</p>
                      </div>
                    </div>
                    <div className={clsx(
                      "w-5 h-5 rounded-md flex items-center justify-center border",
                      isActive ? "bg-indigo-600 border-indigo-600 text-white" : "bg-white border-slate-300"
                    )}>
                      {isActive && <Check className="w-3 h-3" />}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
          >
            Concluir
          </button>
        </div>
      </motion.div>
    </div>
  );
}

// Lead type definitions
const leadTypeOptions: { value: LeadType; label: string; description: string; icon: typeof Home }[] = [
  {
    value: "captacao",
    label: "Captacao de Imovel",
    description: "Proprietario que deseja cadastrar um imovel para venda ou locacao",
    icon: Building2,
  },
  {
    value: "compra_venda",
    label: "Compra e Venda",
    description: "Cliente interessado em comprar um imovel",
    icon: ShoppingBag,
  },
  {
    value: "locacao",
    label: "Locacao",
    description: "Cliente interessado em alugar um imovel",
    icon: Key,
  },
];

// Subcomponent: New Lead Side Panel
function NewLeadPanel({ onClose, onSave }: { onClose: () => void, onSave: (lead: Lead) => void }) {
  const { properties, agents } = useCRM();
  const [selectedLeadType, setSelectedLeadType] = useState<LeadType | null>(null);
  const [brokerComboOpen, setBrokerComboOpen] = useState(false);
  const [propertyComboOpen, setPropertyComboOpen] = useState(false);

  const { register, handleSubmit, formState: { errors }, setValue, watch } = useForm<LeadFormData>({
    resolver: zodResolver(leadSchema as any) as any,
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      property: "",
      budget: 0,
      status: "Novo",
      source: "Manual",
      agentId: ""
    }
  });

  const selectedBrokerId = watch("agentId");
  const selectedBroker = agents.find(a => a.id === selectedBrokerId);
  const selectedPropertyId = watch("property");
  const selectedProperty = properties.find(p => p.id === selectedPropertyId);

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let value = e.target.value.replace(/\D/g, "");
    if (value.length > 11) value = value.slice(0, 11);

    if (value.length > 10) {
      value = value.replace(/^(\d{2})(\d{5})(\d{4})/, "($1) $2-$3");
    } else if (value.length > 6) {
      value = value.replace(/^(\d{2})(\d{4})(\d{0,4})/, "($1) $2-$3");
    } else if (value.length > 2) {
      value = value.replace(/^(\d{2})(\d{0,5})/, "($1) $2");
    }

    setValue("phone", value, { shouldValidate: true });
  };

  const onSubmit = (data: LeadFormData) => {
    const newLead: Lead = {
      id: `L-${Math.floor(Math.random() * 10000)}`,
      name: data.name,
      email: data.email,
      phone: data.phone,
      property: data.property || "",
      budget: Number(data.budget) || 0,
      status: data.status as LeadStatus,
      avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(data.name)}&background=355872&color=fff`,
      date: new Date().toISOString(),
      leadType: selectedLeadType || undefined,
      source: data.source,
      agentId: data.agentId,
    };
    onSave(newLead);
  };

  const propertyLabel = selectedLeadType === "captacao" ? "Imovel para Captacao" : "Imovel de Interesse";
  const budgetLabel = selectedLeadType === "locacao" ? "Orcamento Mensal (R$)" : "Orcamento (R$)";

  return (
    <div className="flex flex-col h-full font-sans overflow-hidden">
      {!selectedLeadType ? (
        <div className="flex-1 p-6 space-y-3 overflow-y-auto">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300 mb-4">Qual o tipo deste lead?</p>
          {leadTypeOptions.map((option) => {
            const Icon = option.icon;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setSelectedLeadType(option.value)}
                className="w-full flex items-start gap-4 p-4 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/50 transition-all text-left group"
              >
                <div className="w-10 h-10 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center flex-shrink-0 group-hover:bg-indigo-200 transition-colors">
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">{option.label}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{option.description}</p>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit as any)} className="flex flex-col flex-1 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {/* Lead type badge */}
            <div className="flex items-center gap-2 mb-2">
            <button
              type="button"
              onClick={() => setSelectedLeadType(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-indigo-100 text-indigo-700 hover:bg-indigo-200 transition-colors"
            >
              {(() => { const Icon = leadTypeOptions.find(o => o.value === selectedLeadType)!.icon; return <Icon className="w-3.5 h-3.5" />; })()}
              {leadTypeOptions.find(o => o.value === selectedLeadType)?.label}
              <X className="w-3 h-3 ml-1" />
            </button>
          </div>

          {selectedLeadType === "captacao" && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
              Este lead e um proprietario que deseja cadastrar um imovel. Preencha os dados do proprietario abaixo.
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              {selectedLeadType === "captacao" ? "Nome do Proprietario *" : "Nome Completo *"}
            </label>
            <input
              {...register("name")}
              type="text"
              className={clsx(
                "w-full px-3 py-2 bg-white border rounded-md outline-none transition-all text-slate-900",
                errors.name ? "border-rose-500 focus:ring-1 focus:ring-rose-500" : "border-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              )}
              placeholder={selectedLeadType === "captacao" ? "Ex: Maria da Silva (Proprietaria)" : "Ex: Joao Silva"}
            />
            {errors.name && <span className="text-xs text-rose-500 mt-1 block">{errors.name.message}</span>}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">E-mail *</label>
            <input
              {...register("email")}
              type="email"
              className={clsx(
                "w-full px-3 py-2 bg-white border rounded-md outline-none transition-all text-slate-900",
                errors.email ? "border-rose-500 focus:ring-1 focus:ring-rose-500" : "border-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              )}
              placeholder="Ex: joao@email.com"
            />
            {errors.email && <span className="text-xs text-rose-500 mt-1 block">{errors.email.message}</span>}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Telefone / WhatsApp *</label>
            <input
              {...register("phone")}
              type="tel"
              onChange={handlePhoneChange}
              className={clsx(
                "w-full px-3 py-2 bg-white border rounded-md outline-none transition-all text-slate-900",
                errors.phone ? "border-rose-500 focus:ring-1 focus:ring-rose-500" : "border-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
              )}
              placeholder="Ex: (11) 99999-9999"
            />
            {errors.phone && <span className="text-xs text-rose-500 mt-1 block">{errors.phone.message}</span>}
          </div>
          
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Corretor Responsável</label>
            <Popover open={brokerComboOpen} onOpenChange={setBrokerComboOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="w-full flex items-center justify-between px-3 py-2 bg-white border border-slate-200 rounded-md text-sm text-slate-700 hover:bg-slate-50 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                >
                  {selectedBroker ? (
                    <div className="flex items-center gap-2">
                      <div className="w-5 h-5 rounded-full bg-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-600 shrink-0">
                        {selectedBroker.name.charAt(0)}
                      </div>
                      <span className="truncate">{selectedBroker.name}</span>
                    </div>
                  ) : (
                    <span className="text-slate-400">Distribuir automaticamente (Roleta)</span>
                  )}
                  <ChevronsUpDown className="w-4 h-4 text-slate-400 opacity-50" />
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl rounded-lg z-50" align="start">
                <Command>
                  <CommandInput placeholder="Buscar corretor..." />
                  <CommandList>
                    <CommandEmpty>Nenhum corretor encontrado.</CommandEmpty>
                    <CommandGroup>
                      <CommandItem
                        value="auto"
                        onSelect={() => {
                          setValue("agentId", "");
                          setBrokerComboOpen(false);
                        }}
                        className="cursor-pointer"
                      >
                        <Check className={clsx("w-4 h-4 mr-2", !selectedBrokerId ? "opacity-100" : "opacity-0")} />
                        <span className="italic text-slate-500">Distribuir automaticamente (Roleta)</span>
                      </CommandItem>
                      {agents.map((agent) => (
                        <CommandItem
                          key={agent.id}
                          value={agent.name}
                          onSelect={() => {
                            setValue("agentId", agent.id);
                            setBrokerComboOpen(false);
                          }}
                          className="cursor-pointer"
                        >
                          <Check className={clsx("w-4 h-4 mr-2", selectedBrokerId === agent.id ? "opacity-100" : "opacity-0")} />
                          <div className="flex items-center gap-2">
                            <div className="w-5 h-5 rounded-full bg-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-600 shrink-0">
                              {agent.name.charAt(0)}
                            </div>
                            <span>{agent.name}</span>
                          </div>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Origem do Lead *</label>
            <select
              {...register("source")}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none text-slate-900"
            >
              <option value="Manual">Manual</option>
              <option value="Site">Site</option>
              <option value="Indicacao">Indicacao</option>
              <option value="Redes Sociais">Redes Sociais</option>
              <option value="Campanha">Campanha</option>
              <option value="Outros">Outros</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">{propertyLabel}</label>
            <Popover open={propertyComboOpen} onOpenChange={setPropertyComboOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="w-full flex items-center justify-between px-3 py-2 bg-white border border-slate-200 rounded-md text-sm text-slate-700 hover:bg-slate-50 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                >
                  {selectedProperty ? (
                    <span className="truncate">{selectedProperty.title} (ID: {selectedProperty.displayId || selectedProperty.id})</span>
                  ) : (
                    <span className="text-slate-400">Selecione um imóvel (Opcional)</span>
                  )}
                  <ChevronsUpDown className="w-4 h-4 text-slate-400 opacity-50 shrink-0" />
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl rounded-lg z-50" align="start">
                <Command>
                  <CommandInput placeholder="Buscar imóvel..." />
                  <CommandList>
                    <CommandEmpty>Nenhum imóvel encontrado.</CommandEmpty>
                    <CommandGroup>
                      <CommandItem
                        value="nenhum"
                        onSelect={() => {
                          setValue("property", "");
                          setPropertyComboOpen(false);
                        }}
                        className="cursor-pointer"
                      >
                        <Check className={clsx("w-4 h-4 mr-2", !selectedPropertyId ? "opacity-100" : "opacity-0")} />
                        <span className="italic text-slate-500">Nenhum imóvel vinculado</span>
                      </CommandItem>
                      {properties.map((p) => (
                        <CommandItem
                          key={p.id}
                          value={`${p.title} ${p.displayId || p.id}`}
                          onSelect={() => {
                            setValue("property", p.id);
                            setPropertyComboOpen(false);
                          }}
                          className="cursor-pointer"
                        >
                          <Check className={clsx("w-4 h-4 mr-2", selectedPropertyId === p.id ? "opacity-100" : "opacity-0")} />
                          <div className="flex flex-col">
                            <span className="font-medium">{p.title}</span>
                            <span className="text-xs text-slate-500">ID: {p.displayId || p.id}</span>
                          </div>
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
              <label className="block text-sm font-medium text-slate-700 mb-1">{budgetLabel}</label>
              <input
                {...register("budget")}
                type="number"
                className={clsx(
                  "w-full px-3 py-2 bg-white border rounded-md outline-none transition-all text-slate-900",
                  errors.budget ? "border-rose-500 focus:ring-1 focus:ring-rose-500" : "border-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                )}
                placeholder={selectedLeadType === "locacao" ? "Ex: 3000" : "Ex: 500000"}
              />
              {errors.budget && <span className="text-xs text-rose-500 mt-1 block">{errors.budget.message}</span>}
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Status Inicial</label>
              <select
                {...register("status")}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none text-slate-900"
              >
                <option value="Novo">Novo</option>
                <option value="Em Atendimento">Em Atendimento</option>
                <option value="Qualificado">Qualificado</option>
              </select>
            </div>
          </div>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-end gap-3 flex-none shrink-0 border-t border-slate-200 dark:border-slate-700 relative z-10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
            >
              Criar Lead
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
