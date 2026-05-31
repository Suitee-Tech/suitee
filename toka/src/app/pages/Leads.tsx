import { useState, useMemo, useEffect, useRef, useDeferredValue } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { List, LayoutGrid, Plus, Filter, Download, Search, X, Settings, Users, ToggleLeft, ToggleRight, Check, Home, ShoppingBag, Key, Building2, Briefcase } from "lucide-react";
import { clsx } from "clsx";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { Lead, LeadStatus, LeadType, LeadSource } from "../data";
import { useLeadsContext } from "../context/LeadsContext";
import { useAgentsContext } from "../context/AgentsContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import { BoardView } from "../components/BoardView";
import { ListView } from "../components/ListView";
import { motion, AnimatePresence } from "motion/react";
import { ExpandableSidePanel } from "../components/ExpandableSidePanel";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../components/ui/command";
import { ChevronsUpDown } from "lucide-react";
import { EmptyState } from "../components/ui/EmptyState";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Avatar, AvatarImage, AvatarFallback } from "../components/ui/avatar";
import { getAvatarThumbUrl } from "../lib/media";
import { leadService, ApiLead } from "../services/lead.service";
import { RouletteUnassignedAlertDialog } from "../components/RouletteUnassignedAlertDialog";
import { PropertyPicker } from "../components/PropertyPicker";
import { CaptacaoWizard } from "../components/CaptacaoWizard";

import { useAuth } from "../context/AuthContext";
import { useViewPreferences } from "../context/ViewPreferencesContext";
import { Can } from "../../lib/permissions/Can";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { toast } from "sonner";
import { exportsService } from "../services/exports.service";
import { formatPhoneBR, parsePhoneBR } from "../utils/masks";
import { formatCurrencyBRL0, parseMoneyBR0 } from "../utils/format";
import { notifyApiError } from "../services/errorToast";

type ViewMode = "board" | "list";

export function Leads() {
  const { leads, addLead, updateLead, updateLeadStatus } = useLeadsContext();
  const { agents } = useAgentsContext();
  const { user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  const [leadsView, setLeadsView] = useViewPreferences<{
    viewMode: ViewMode;
    statusFilter: LeadStatus | "Todos";
    isClientFilter: boolean | "Todos";
    leadTypeFilter: LeadType | "Todos";
  }>("leads", {
    viewMode: "board",
    statusFilter: "Todos",
    isClientFilter: "Todos",
    leadTypeFilter: "Todos",
  });
  const { viewMode, statusFilter, isClientFilter, leadTypeFilter } = leadsView;
  const setViewMode = (v: ViewMode) => setLeadsView({ viewMode: v });
  const setStatusFilter = (v: LeadStatus | "Todos") => setLeadsView({ statusFilter: v });
  const setIsClientFilter = (v: boolean | "Todos") => setLeadsView({ isClientFilter: v });
  const setLeadTypeFilter = (v: LeadType | "Todos") => setLeadsView({ leadTypeFilter: v });

  // Filtering and Search States (search term remains ephemeral)
  const [searchTerm, setSearchTerm] = useState("");

  // Onda 9 — aba de origem: "Todos" (carteira própria + compartilhados) ou
  // "Compartilhados" (só leads vindos de parceiros). Só disponível com
  // `shared_content:read`. Estado efêmero — não persiste entre sessões.
  const canSeeShared = !permissionsLoading && can("shared_content:read");
  const [sharedTab, setSharedTab] = useState<"todos" | "compartilhados">("todos");

  // Modal State
  const [isNewLeadModalOpen, setIsNewLeadModalOpen] = useState(false);
  const [isRouletteModalOpen, setIsRouletteModalOpen] = useState(false);
  const [isCaptacaoWizardOpen, setIsCaptacaoWizardOpen] = useState(false);

  const deferredSearchTerm = useDeferredValue(searchTerm);

  // Filtered Leads
  const filteredLeads = useMemo(() => {
    const normalizedSearch = (deferredSearchTerm || "").trim().toLowerCase();
    const role = user?.permission?.toLowerCase() || user?.role?.toLowerCase() || '';
    const isAdmin = role.includes('admin') || role.includes('owner') || role.includes('gestor') || role.includes('operacoes');

    return leads.filter(lead => {
      const matchesSearch =
        normalizedSearch === "" ||
        (lead.name?.toLowerCase() || '').includes(normalizedSearch) ||
        (lead.email?.toLowerCase() || '').includes(normalizedSearch) ||
        (lead.phone || '').includes(normalizedSearch) ||
        (lead.property?.toLowerCase() || '').includes(normalizedSearch);

      const matchesStatus = statusFilter === "Todos" || lead.status === statusFilter;
      const matchesClient = isClientFilter === "Todos" || lead.isClient === isClientFilter;
      const matchesLeadType = leadTypeFilter === "Todos" || lead.leadType === leadTypeFilter;

      // Aba "Compartilhados" — só leads vindos de parceiros. Na aba "Todos"
      // os compartilhados também aparecem (cada um com o selo de procedência).
      const matchesShared = sharedTab === "todos" || !!lead.sharedFrom;

      // Se o usuário logado for um corretor (não-admin), ele deve ver apenas os próprios leads.
      // Leads compartilhados por parceiros não têm dono interno — ficam sempre visíveis.
      const matchesAgent = isAdmin || lead.agentId === user?.id || !!lead.sharedFrom;

      return matchesSearch && matchesStatus && matchesClient && matchesLeadType && matchesShared && matchesAgent;
    });
  }, [deferredSearchTerm, isClientFilter, leadTypeFilter, leads, sharedTab, statusFilter, user]);

  const moveLead = (leadId: string, newStatus: LeadStatus) => {
    updateLeadStatus(leadId, newStatus);
  };

  const canAssignLead = !permissionsLoading && can("leads:write");
  const assignLead = (leadId: string, agentId: string) => {
    updateLead(leadId, { agentId });
  };

  const handleExportCSV = () => {
    const headers = ["ID", "Nome", "Email", "Telefone", "Imóvel de Interesse", "Orçamento", "Status", "Data de Criação"];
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

  // Issue #474 — Async export. Server-side processing pra listas
  // grandes onde o client-side trava o browser. Backend enfileira,
  // worker gera, sobe pro S3 e devolve URL pré-assinada (7 dias).
  const [asyncExporting, setAsyncExporting] = useState(false);
  const handleAsyncExport = async () => {
    if (asyncExporting) return;
    setAsyncExporting(true);
    try {
      const job = await exportsService.createLeadExport({ format: 'csv' });
      toast.success("Export enfileirado. Gerando arquivo...");
      const done = await exportsService.pollUntilDone(job.id, { pollEveryMs: 2000, timeoutMs: 5 * 60 * 1000 });
      if (done.status === 'FAILED') {
        toast.error(`Falha no export: ${done.error_message || 'erro desconhecido'}`);
        return;
      }
      if (done.result_url) {
        // Abre em nova aba — browser baixa direto (Content-Disposition
        // setado pelo backend storage).
        window.open(done.result_url, '_blank');
        toast.success(`Pronto! ${done.row_count ?? 0} leads exportados.`);
      }
    } catch (err) {
      const msg = (err as Error)?.message || "Erro ao processar export.";
      toast.error(msg);
    } finally {
      setAsyncExporting(false);
    }
  };

  return (
    <DndProvider backend={HTML5Backend}>
      <div className="flex flex-col h-full bg-muted font-sans">
        <div className="flex-none px-6 py-4 lg:px-8 border-b border-border bg-card sticky top-0 z-10">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
            <div>
              <h1 className="text-2xl font-bold text-foreground tracking-tight">Gestão de Leads</h1>
              <p className="text-sm text-muted-foreground mt-1">Acompanhe e mova seus contatos pelo funil de vendas.</p>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="flex bg-muted p-1 rounded-lg border border-border" role="group" aria-label="Modo de visualização">
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  aria-pressed={viewMode === "list"}
                  aria-label="Exibir leads em lista"
                  className={clsx(
                    "flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-all",
                    viewMode === "list"
                      ? "bg-card text-primary-700 shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <List className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Lista</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("board")}
                  aria-pressed={viewMode === "board"}
                  aria-label="Exibir leads em quadro kanban"
                  className={clsx(
                    "flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-all",
                    viewMode === "board"
                      ? "bg-card text-primary-700 shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <LayoutGrid className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Quadro</span>
                </button>
              </div>

              <div className="h-6 w-px bg-muted-foreground/30 hidden sm:block"></div>

              <Can permission="leads:import_export">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={handleExportCSV}
                  className="hidden sm:flex"
                  title="Exportar CSV (página atual)"
                >
                  <Download className="w-4 h-4" />
                </Button>
                {/* Issue #474 — Async export server-side. Para listas
                    grandes (>1000 rows) o client-side trava o browser.
                    Backend processa em background e devolve URL S3. */}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleAsyncExport}
                  loading={asyncExporting}
                  loadingText="Gerando..."
                  className="hidden text-xs sm:flex"
                  title="Exportar tudo (servidor)"
                >
                  <Download className="w-4 h-4" />
                  Tudo
                </Button>
              </Can>
              <Can permission="leads:write">
                <Button
                  onClick={() => setIsNewLeadModalOpen(true)}
                  className="flex-1 sm:flex-none"
                >
                  <Plus className="w-4 h-4" />
                  Novo Lead
                </Button>
              </Can>
              {/* Phase 6.2 — Iniciar Captação. Sits next to Novo Lead so the broker
     can pick the right entry point without hunting through PropertyModal.
     Permission gate uses `properties:capture` (Phase 1.4) so only roles
     authorised to add new portfolio entries see the action. */}
              <Can permission="properties:capture">
                <Button
                  variant="outline"
                  onClick={() => setIsCaptacaoWizardOpen(true)}
                  className="flex-1 sm:flex-none"
                >
                  <Briefcase className="w-4 h-4" />
                  Iniciar Captação
                </Button>
              </Can>
              <Can permission="leads:configure_roulette">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => setIsRouletteModalOpen(true)}
                  title="Configurar Roleta de Leads"
                >
                  <Settings className="w-4 h-4" />
                </Button>
              </Can>
            </div>
          </div>

          {/* Granular Filters Bar */}
          <div className="flex flex-col sm:flex-row gap-3 items-center bg-muted p-3 rounded-lg border border-border">
            <div className="relative flex-1 w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="text"
                placeholder="Buscar por nome, email, telefone ou imóvel..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="Buscar leads por nome, email, telefone ou imóvel"
                className="w-full pl-9 pr-4 py-2 bg-card border border-border rounded-md text-sm focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none transition-all text-foreground placeholder:text-muted-foreground"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              {/* Onda 9 — origem: carteira própria + compartilhados ou só compartilhados. */}
              {canSeeShared && (
                <div className="flex bg-card p-1 rounded-md border border-border" role="group" aria-label="Origem dos leads">
                  <button
                    type="button"
                    onClick={() => setSharedTab("todos")}
                    aria-pressed={sharedTab === "todos"}
                    className={clsx(
                      "px-3 py-1.5 rounded-sm text-sm font-medium transition-all whitespace-nowrap",
                      sharedTab === "todos"
                        ? "bg-primary-50 text-primary-700"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setSharedTab("compartilhados")}
                    aria-pressed={sharedTab === "compartilhados"}
                    className={clsx(
                      "px-3 py-1.5 rounded-sm text-sm font-medium transition-all whitespace-nowrap",
                      sharedTab === "compartilhados"
                        ? "bg-primary-50 text-primary-700"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Compartilhados
                  </button>
                </div>
              )}
              <Filter className="w-4 h-4 text-muted-foreground hidden sm:block" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                aria-label="Filtrar por status do lead"
                className="w-full sm:w-auto px-3 py-2 bg-card border border-border rounded-md text-sm text-foreground focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none"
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
                aria-label="Filtrar por tipo de lead"
                className="w-full sm:w-auto px-3 py-2 bg-card border border-border rounded-md text-sm text-foreground focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none"
              >
                <option value="Todos">Tipo de Lead</option>
                <option value="captacao">Captação</option>
                <option value="compra_venda">Compra e Venda</option>
                <option value="locacao">Locação</option>
              </select>
              <select
                value={isClientFilter as any}
                onChange={(e) => setIsClientFilter(e.target.value === "Todos" ? "Todos" : e.target.value === "true")}
                aria-label="Filtrar leads ou clientes"
                className="w-full sm:w-auto px-3 py-2 bg-card border border-border rounded-md text-sm text-foreground focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none"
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
            <div className="h-full flex items-center justify-center">
              <EmptyState
                icon={Users}
                title="Sua base de leads está vazia"
                message="Comece a construir sua carteira de clientes adicionando seu primeiro lead para acompanhar no funil de vendas."
                action={
                  <Can permission="leads:write">
                    <Button onClick={() => setIsNewLeadModalOpen(true)}>
                      <Plus className="w-4 h-4" />
                      Adicionar Novo Lead
                    </Button>
                  </Can>
                }
              />
            </div>
          ) : filteredLeads.length === 0 ? (
            <div className="h-full flex items-center justify-center">
              <EmptyState
                icon={Search}
                title="Nenhum lead encontrado"
                message="Não encontramos nenhum lead com os filtros aplicados. Tente ajustar seus termos de busca."
                action={
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSearchTerm("");
                      setStatusFilter("Todos");
                      setIsClientFilter("Todos");
                      setLeadTypeFilter("Todos");
                    }}
                  >
                    Limpar Filtros
                  </Button>
                }
              />
            </div>
          ) : viewMode === "board" ? (
            <BoardView leads={filteredLeads} onMoveLead={moveLead} agents={agents} user={user} canAssign={canAssignLead} onAssignLead={assignLead} />
          ) : (
            <ListView leads={filteredLeads} agents={agents} user={user} canAssign={canAssignLead} onAssignLead={assignLead} />
          )}
        </div>
      </div>

      {/* New Lead Panel */}
      <ExpandableSidePanel
        open={isNewLeadModalOpen}
        onClose={() => setIsNewLeadModalOpen(false)}
        defaultSize="lg"
        expandedSize="full"
        bgClass="bg-card "
        renderHeader={({ expandButton, closeButton }) => (
          <div className="px-6 py-4 border-b border-border bg-muted /50 flex items-center justify-between flex-shrink-0">
            <div>
              <h2 className="text-lg font-bold text-foreground tracking-tight">Novo Lead</h2>
              <p className="text-sm text-muted-foreground">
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
          onCreate={async (newLead) => {
            await addLead(newLead);
            setIsNewLeadModalOpen(false);
          }}
          onUpdate={async (id, updates) => {
            await updateLead(id, updates);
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

      {/* Phase 6.2 — Captação wizard. Renders outside the DndProvider scope
     so its <Dialog> portal isn't subject to drag handlers. */}
      <CaptacaoWizard
        open={isCaptacaoWizardOpen}
        onClose={() => setIsCaptacaoWizardOpen(false)}
      />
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
  phone: z.preprocess(
    (value) => (typeof value === "string" ? parsePhoneBR(value) : value),
    z.string().regex(/^\d{10,11}$/, "Telefone deve ter DDD + número (10 ou 11 dígitos)"),
  ),
  property: z.string().optional(),
  budget: z.preprocess(
    (value) => {
      if (value === null || value === undefined) return undefined;
      if (typeof value === "string") {
        const s = value.trim();
        if (!s) return undefined;
        return parseMoneyBR0(s) ?? undefined;
      }
      return value;
    },
    z.number().int().min(0, "O orçamento não pode ser negativo").optional(),
  ),
  status: z.enum(["Novo", "Em Atendimento", "Qualificado"]),
  source: z.enum(["Site", "Indicacao", "Redes Sociais", "Manual", "Campanha", "Outros"]),
  agentId: z.string().optional(),
});

// Subcomponent: Roulette Configuration Modal
function RouletteModal({ onClose }: { onClose: () => void }) {
  const { isRouletteEnabled, setIsRouletteEnabled, activeRouletteAgents, setActiveRouletteAgents } = useLeadsContext();
  const { agents } = useAgentsContext();
  const [unassignedDialogOpen, setUnassignedDialogOpen] = useState(false);
  const [unassignedCount, setUnassignedCount] = useState(0);
  const [unassignedDialogLoading, setUnassignedDialogLoading] = useState(false);

  const handleToggleRoulette = async () => {
    if (isRouletteEnabled) {
      await setIsRouletteEnabled(false);
      return;
    }

    try {
      const status = await leadService.getRouletteUnassignedStatus();
      const hasUnassigned = !!status?.has_unassigned;
      const count = Number(status?.count || 0);
      if (hasUnassigned && count > 0) {
        setUnassignedCount(count);
        setUnassignedDialogOpen(true);
        return;
      }
      await setIsRouletteEnabled(true);
    } catch {
      await setIsRouletteEnabled(true);
    }
  };

  const handleEnableAssignAutomatically = async () => {
    setUnassignedDialogLoading(true);
    try {
      await setIsRouletteEnabled(true, { assignUnassignedLeads: true });
    } finally {
      setUnassignedDialogLoading(false);
      setUnassignedDialogOpen(false);
    }
  };

  const handleEnableKeepManual = async () => {
    setUnassignedDialogLoading(true);
    try {
      await setIsRouletteEnabled(true, { assignUnassignedLeads: false });
    } finally {
      setUnassignedDialogLoading(false);
      setUnassignedDialogOpen(false);
    }
  };

  const handleUnassignedDialogCancel = () => {
    if (unassignedDialogLoading) return;
    setUnassignedDialogOpen(false);
  };

  const toggleAgent = (agentId: string) => {
    setActiveRouletteAgents(prev => {
      if (prev.includes(agentId)) {
        return prev.filter(id => id !== agentId);
      }
      return [...prev, agentId];
    });
  };

  return (
    <div className="relative z-50">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-foreground/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-card rounded-xl shadow-2xl overflow-hidden flex flex-col font-sans"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-primary-600" />
            <h2 className="text-lg font-bold text-foreground tracking-tight">Roleta de Leads</h2>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} className="size-8">
            <X className="w-5 h-5" />
          </Button>
        </div>

        <div className="p-6">
          <div className="flex items-center justify-between p-4 bg-muted border border-border rounded-xl mb-6">
            <div>
              <h3 className="text-sm font-bold text-foreground">Distribuição Automática</h3>
              <p className="text-xs text-muted-foreground mt-0.5">Distribuir novos leads uniformemente</p>
            </div>
            <button
              onClick={handleToggleRoulette}
              className={clsx(
                "p-1 rounded-full transition-colors",
                isRouletteEnabled ? "text-primary-600" : "text-muted-foreground"
              )}
            >
              {isRouletteEnabled ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
            </button>
          </div>
          <RouletteUnassignedAlertDialog
            open={unassignedDialogOpen}
            count={unassignedCount}
            isLoading={unassignedDialogLoading}
            onAssignAutomatically={handleEnableAssignAutomatically}
            onKeepManual={handleEnableKeepManual}
            onCancel={handleUnassignedDialogCancel}
          />

          <div className={clsx("transition-opacity", !isRouletteEnabled && "opacity-50 pointer-events-none")}>
            <h3 className="text-sm font-bold text-foreground mb-3">Corretores na Roleta</h3>
            <div className="space-y-2 max-h-60 overflow-y-auto pr-2 custom-scrollbar">
              {agents.map(agent => {
                const isActive = activeRouletteAgents.includes(agent.id);
                return (
                  <div
                    key={agent.id}
                    onClick={() => toggleAgent(agent.id)}
                    className={clsx(
                      "flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-all",
                      isActive ? "bg-primary-50/50 border-primary-200" : "bg-card border-border hover:border-primary-200"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <Avatar className="w-8 h-8 border border-border">
                        <AvatarImage src={agent.avatar} alt={agent.name} />
                        <AvatarFallback className="text-xs font-bold">{agent.name.charAt(0).toUpperCase()}</AvatarFallback>
                      </Avatar>
                      <div>
                        <p className="text-sm font-bold text-foreground">{agent.name}</p>
                        <p className="text-xs text-muted-foreground">{agent.role}</p>
                      </div>
                    </div>
                    <div className={clsx(
                      "w-5 h-5 rounded-md flex items-center justify-center border",
                      isActive ? "bg-primary-600 border-primary-600 text-white" : "bg-card border-border"
                    )}>
                      {isActive && <Check className="w-3 h-3" />}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-muted border-t border-border flex justify-end">
          <Button onClick={onClose}>
            Concluir
          </Button>
        </div>
      </motion.div>
    </div>
  );
}

// Lead type definitions
const leadTypeOptions: { value: LeadType; label: string; description: string; icon: typeof Home }[] = [
  {
    value: "captacao",
    label: "Captação de imóvel",
    description: "Proprietário que quer cadastrar um imóvel para venda ou locação",
    icon: Building2,
  },
  {
    value: "compra_venda",
    label: "Compra e venda",
    description: "Cliente interessado em comprar um imóvel",
    icon: ShoppingBag,
  },
  {
    value: "locacao",
    label: "Locação",
    description: "Cliente interessado em alugar um imóvel",
    icon: Key,
  },
];

// Subcomponent: New Lead Side Panel
function NewLeadPanel({
  onClose,
  onCreate,
  onUpdate,
}: {
  onClose: () => void;
  onCreate: (lead: Lead) => Promise<void>;
  onUpdate: (id: string, updates: Partial<Lead>) => Promise<void>;
}) {
  const { properties } = usePropertiesContext();
  const { agents } = useAgentsContext();
  const { isRouletteEnabled } = useLeadsContext();
  const { user } = useAuth();
  const [selectedLeadType, setSelectedLeadType] = useState<LeadType | null>(null);
  const [leadMode, setLeadMode] = useState<"new" | "existing">("new");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [leadComboOpen, setLeadComboOpen] = useState(false);
  const [searchLeadTerm, setSearchLeadTerm] = useState("");
  const [suggestedLeads, setSuggestedLeads] = useState<ApiLead[]>([]);
  const [searchingLeads, setSearchingLeads] = useState(false);
  const [selectedExistingLead, setSelectedExistingLead] = useState<ApiLead | null>(null);
  const [duplicateCandidates, setDuplicateCandidates] = useState<ApiLead[]>([]);
  const [duplicateQueryKey, setDuplicateQueryKey] = useState("");
  const [dismissedDuplicateQueryKey, setDismissedDuplicateQueryKey] = useState("");
  const [brokerComboOpen, setBrokerComboOpen] = useState(false);
  const [leadTypeComboOpen, setLeadTypeComboOpen] = useState(false);
  const hasPreSelected = useRef(false);

  const displayAgents = useMemo(() => {
    const currentAgents = Array.isArray(agents) ? [...agents] : [];
    if (user && !currentAgents.some(a => a.id === user.id || (a as any).email === user.email)) {
      // Adiciona o usuário logado à lista de seleção mesmo que ele não tenha permissão para listar todos os membros
      currentAgents.push({
        id: user.id,
        name: user.fullname || `${user.firstname || ''} ${user.lastname || ''}`.trim() || 'Você',
        role: user.role || user.permission || 'Corretor',
        avatar: user.avatar_url || ''
      });
    }
    return currentAgents;
  }, [agents, user]);

  const { register, handleSubmit, formState: { errors }, setValue, watch } = useForm<LeadFormData>({
    resolver: zodResolver(leadSchema as any) as any,
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      property: "",
      budget: undefined,
      status: "Novo",
      source: "Manual",
      agentId: ""
    }
  });

  useEffect(() => {
    if (user && !hasPreSelected.current) {
      // Para administradores, a lista agents é preenchida. Para corretores, pode não ser.
      // De qualquer forma, o corretor logado deve ser o responsável padrão.
      const role = user.permission?.toLowerCase() || user.role?.toLowerCase() || '';
      const isAdmin = role.includes('admin') || role.includes('owner') || role.includes('gestor') || role.includes('operacoes');

      if (isRouletteEnabled && isAdmin) {
        setValue("agentId", "", { shouldDirty: true, shouldValidate: true });
      } else if (!isAdmin) {
        setValue("agentId", user.id, { shouldDirty: true, shouldValidate: true });
      } else {
        setValue("agentId", user.id, { shouldDirty: true, shouldValidate: true });
      }

      hasPreSelected.current = true;
    }
  }, [user, setValue, isRouletteEnabled]);

  const selectedBrokerId = watch("agentId");
  const selectedBroker = displayAgents.find(a => a.id === selectedBrokerId) ||
    (user && selectedBrokerId === user.id
      ? { id: user.id, name: user.fullname || `${user.firstname || ''} ${user.lastname || ''}`.trim() || 'Você', avatar: user.avatar_url }
      : undefined);
  const selectedPropertyId = watch("property");
  const selectedProperty = properties.find(p => p.id === selectedPropertyId);
  const watchName = watch("name");
  const watchEmail = watch("email");
  const watchPhone = watch("phone");
  const watchBudget = watch("budget");
  const budgetField = register("budget");

  const roleToLeadTypeMap: Record<string, LeadType> = {
    owner: "captacao",
    buyer: "compra_venda",
    tenant: "locacao",
  };

  const apiStatusToFormStatus: Record<string, LeadFormData["status"]> = {
    NEW: "Novo",
    CONTACTED: "Em Atendimento",
    QUALIFIED: "Qualificado",
    PROPOSAL: "Qualificado",
    NEGOTIATION: "Qualificado",
    CONVERTED: "Qualificado",
    LOST: "Qualificado",
  };

  const apiSourceToFormSource: Record<string, LeadSource> = {
    WEBSITE: "Site",
    REFERRAL: "Indicacao",
    SOCIAL: "Redes Sociais",
    MANUAL: "Manual",
    CAMPAIGN: "Campanha",
    OTHER: "Outros",
  };

  const applyExistingLeadToForm = (lead: ApiLead) => {
    setSelectedExistingLead(lead);
    setLeadMode("existing");
    setSearchLeadTerm("");
    setSuggestedLeads([]);
    setLeadComboOpen(false);

    const mappedType = lead.role ? roleToLeadTypeMap[lead.role] : null;
    if (mappedType) setSelectedLeadType(mappedType);

    setValue("name", lead.name || "", { shouldDirty: true, shouldValidate: true });
    setValue("email", lead.email || "", { shouldDirty: true, shouldValidate: true });
    setValue("phone", parsePhoneBR(lead.phone || ""), { shouldDirty: true, shouldValidate: true });
    setValue("agentId", lead.assigned_broker_id || "", { shouldDirty: true, shouldValidate: true });

    const budget = lead.property_interest?.price_range?.max ?? 0;
    setValue("budget", budget, { shouldDirty: true, shouldValidate: true });

    const status = apiStatusToFormStatus[lead.status] || "Novo";
    setValue("status", status, { shouldDirty: true, shouldValidate: true });

    const source = (lead.source && apiSourceToFormSource[lead.source]) ? apiSourceToFormSource[lead.source] : "Manual";
    setValue("source", source, { shouldDirty: true, shouldValidate: true });

    const propertyId = lead.property_ids?.[0] || "";
    setValue("property", propertyId, { shouldDirty: true, shouldValidate: true });
  };

  useEffect(() => {
    if (leadMode === "new") {
      if (selectedExistingLead) {
        setSelectedExistingLead(null);
        setValue("name", "", { shouldDirty: true, shouldValidate: true });
        setValue("email", "", { shouldDirty: true, shouldValidate: true });
        setValue("phone", "", { shouldDirty: true, shouldValidate: true });
        setValue("property", "", { shouldDirty: true, shouldValidate: true });
        setValue("budget", 0, { shouldDirty: true, shouldValidate: true });
        setValue("status", "Novo", { shouldDirty: true, shouldValidate: true });
        setValue("source", "Manual", { shouldDirty: true, shouldValidate: true });
        setDismissedDuplicateQueryKey("");
      }
    }
  }, [leadMode, selectedExistingLead, setValue]);

  useEffect(() => {
    if (!leadComboOpen) return;

    if (!searchLeadTerm || searchLeadTerm.length < 2) {
      setSearchingLeads(false);
      setSuggestedLeads([]);
      return;
    }

    const timer = setTimeout(() => {
      setSearchingLeads(true);
      leadService.getAll({ search: searchLeadTerm, limit: 10, scope: "tenant" })
        .then(data => setSuggestedLeads(data.data || []))
        .catch(() => setSuggestedLeads([]))
        .finally(() => setSearchingLeads(false));
    }, 300);

    return () => clearTimeout(timer);
  }, [searchLeadTerm, leadComboOpen]);

  useEffect(() => {
    if (leadMode !== "new") return;
    if (selectedExistingLead) return;

    const email = (watchEmail || "").trim();
    const name = (watchName || "").trim();
    const digits = (watchPhone || "").replace(/\D/g, "");

    let query = "";
    if (email.includes("@") && email.length >= 5) query = email;
    else if (digits.length >= 8) query = digits;
    else if (name.length >= 3) query = name;

    setDuplicateQueryKey(query);

    if (!query || query.length < 2) {
      setDuplicateCandidates([]);
      return;
    }

    const timer = setTimeout(() => {
      leadService.getAll({ search: query, limit: 5, scope: "tenant" })
        .then(data => setDuplicateCandidates(data.data || []))
        .catch(() => setDuplicateCandidates([]));
    }, 400);

    return () => clearTimeout(timer);
  }, [watchName, watchEmail, watchPhone, leadMode, selectedExistingLead]);

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = parsePhoneBR(e.target.value);
    setValue("phone", digits, { shouldValidate: true, shouldDirty: true, shouldTouch: true });
  };

  const handleBudgetChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const parsed = parseMoneyBR0(e.target.value);
    setValue("budget", (parsed ?? undefined) as any, { shouldValidate: true, shouldDirty: true, shouldTouch: true });
  };

  const onSubmit = async (data: LeadFormData) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (leadMode === "existing" && selectedExistingLead) {
        const updates: Partial<Lead> = {
          name: data.name,
          email: data.email,
          phone: data.phone,
          property: data.property || "",
          budget: Number(data.budget) || 0,
          status: data.status as LeadStatus,
          leadType: selectedLeadType || undefined,
          source: data.source,
          agentId: data.agentId,
        };
        await onUpdate(selectedExistingLead.id, updates);
        toast.success(`Cadastro do lead "${data.name}" atualizado.`);
        return;
      }

      const newLead: Lead = {
        id: `L-${Math.floor(Math.random() * 10000)}`,
        name: data.name,
        email: data.email,
        phone: data.phone,
        property: data.property || "",
        budget: Number(data.budget) || 0,
        status: data.status as LeadStatus,
        avatar: undefined,
        date: new Date().toISOString(),
        leadType: selectedLeadType || undefined,
        source: data.source,
        agentId: data.agentId,
      };
      await onCreate(newLead);
    } catch (err) {
      notifyApiError(err, { context: 'Criar lead' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const propertyLabel = selectedLeadType === "captacao" ? "Imóvel para captação" : "Imóvel de interesse";
  const budgetLabel = selectedLeadType === "locacao" ? "Orçamento mensal (R$)" : "Orçamento (R$)";

  return (
    <div className="flex flex-col h-full font-sans overflow-hidden">
      {!selectedLeadType ? (
        <div className="flex-1 p-6 space-y-3 overflow-y-auto">
          <div className="p-4 rounded-xl border border-border bg-muted/30">
            <p className="text-sm font-semibold text-foreground mb-2">Cadastro</p>
            <div className="flex items-center gap-2 mb-3">
              <button
                type="button"
                onClick={() => setLeadMode("new")}
                className={clsx(
                  "px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors",
                  leadMode === "new" ? "bg-primary-600 text-white border-primary-600" : "bg-card text-foreground border-border hover:bg-muted"
                )}
              >
                Criar do zero
              </button>
              <button
                type="button"
                onClick={() => setLeadMode("existing")}
                className={clsx(
                  "px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors",
                  leadMode === "existing" ? "bg-primary-600 text-white border-primary-600" : "bg-card text-foreground border-border hover:bg-muted"
                )}
              >
                Aproveitar existente
              </button>
            </div>

            {leadMode === "existing" && (
              <>
                <Popover open={leadComboOpen} onOpenChange={setLeadComboOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="w-full flex items-center justify-between px-3 py-2 bg-card border border-border rounded-md text-sm text-foreground hover:bg-muted focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none transition-all"
                    >
                      {selectedExistingLead ? (
                        <div className="flex items-center gap-2">
                          <Avatar className="w-5 h-5 border border-border">
                            <AvatarImage src={selectedExistingLead.avatar} alt={selectedExistingLead.name} />
                            <AvatarFallback className="text-micro font-bold">{selectedExistingLead.name?.charAt(0)?.toUpperCase()}</AvatarFallback>
                          </Avatar>
                          <span className="truncate">{selectedExistingLead.name}</span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Buscar por nome, e-mail ou telefone...</span>
                      )}
                      <ChevronsUpDown className="w-4 h-4 text-muted-foreground opacity-50" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
                    <Command>
                      <CommandInput placeholder="Buscar lead na imobiliária..." value={searchLeadTerm} onValueChange={setSearchLeadTerm} />
                      <CommandList>
                        {searchingLeads ? (
                          <CommandEmpty>Buscando...</CommandEmpty>
                        ) : searchLeadTerm.length < 2 ? (
                          <CommandEmpty>Digite pelo menos 2 caracteres para buscar.</CommandEmpty>
                        ) : (
                          <CommandEmpty>Nenhum lead encontrado.</CommandEmpty>
                        )}
                        <CommandGroup>
                          {suggestedLeads.map((lead) => (
                            <CommandItem
                              key={lead.id}
                              value={`${lead.name} ${lead.email} ${lead.phone} ${formatPhoneBR(lead.phone)}`}
                              onSelect={() => applyExistingLeadToForm(lead)}
                              className="cursor-pointer"
                            >
                              <div className="flex items-center justify-between gap-3 w-full">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Avatar className="w-6 h-6 border border-border">
                                    {lead.avatar ? <AvatarImage src={getAvatarThumbUrl(lead.avatar, 48)} alt={lead.name} /> : null}
                                    <AvatarFallback className="text-micro font-bold">{lead.name?.charAt(0)?.toUpperCase()}</AvatarFallback>
                                  </Avatar>
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-foreground truncate">{lead.name}</p>
                                    <p className="text-xs text-muted-foreground truncate">{lead.email} • {formatPhoneBR(lead.phone)}</p>
                                  </div>
                                </div>
                                <Badge variant="secondary" className="shrink-0">{lead.display_id || lead.id.slice(0, 8)}</Badge>
                              </div>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                {!selectedExistingLead ? (
                  <p className="text-xs text-muted-foreground mt-2">Selecione um lead para continuar. Ao salvar, você atualizará o cadastro existente.</p>
                ) : (
                  <div className="flex items-center justify-between mt-2">
                    <p className="text-xs text-muted-foreground">Ao salvar, você atualizará o cadastro existente.</p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setSelectedExistingLead(null);
                        setSearchLeadTerm("");
                        setSuggestedLeads([]);
                      }}
                      className="h-auto p-0 text-xs text-muted-foreground hover:text-foreground hover:bg-transparent"
                    >
                      Limpar
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>

          <p className="text-sm font-semibold text-foreground mt-2">Tipo do lead</p>
          <div className="grid grid-cols-1 gap-3">
            {leadTypeOptions.map((option) => {
              const Icon = option.icon;
              const disabled = leadMode === "existing" && !selectedExistingLead;
              const tone = option.value === "captacao"
                ? { icon: "bg-status-warning-soft text-status-warning group-hover:bg-status-warning-soft/60", hover: "hover:border-status-warning/40 hover:bg-status-warning-soft/50" }
                : option.value === "compra_venda"
                  ? { icon: "bg-status-ok-soft text-status-ok group-hover:bg-status-ok-soft/60", hover: "hover:border-status-ok/40 hover:bg-status-ok-soft/50" }
                  : { icon: "bg-status-info-soft text-status-info group-hover:bg-status-info-soft/60", hover: "hover:border-status-info/40 hover:bg-status-info-soft/50" };
              return (
                <button
                  key={option.value}
                  type="button"
                  disabled={disabled}
                  onClick={() => setSelectedLeadType(option.value)}
                  className={clsx(
                    "w-full flex items-start gap-4 p-4 rounded-xl border transition-all text-left group",
                    disabled
                      ? "bg-muted/30 border-border text-muted-foreground cursor-not-allowed opacity-60"
                      : clsx("bg-card border-border", tone.hover)
                  )}
                >
                  <div className={clsx(
                    "w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors",
                    disabled ? "bg-muted text-muted-foreground" : tone.icon
                  )}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{option.label}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{option.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit as any)} noValidate className="flex flex-col flex-1 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 mb-2">
              <div className="flex items-center gap-3 min-w-0">
                <p className="text-sm font-semibold text-foreground whitespace-nowrap">Tipo do lead</p>
                <Popover open={leadTypeComboOpen} onOpenChange={setLeadTypeComboOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="w-full min-w-[220px] max-w-[340px] inline-flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold bg-card border border-border hover:bg-muted transition-colors"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {(() => { const Icon = leadTypeOptions.find(o => o.value === selectedLeadType)!.icon; return <Icon className="w-3.5 h-3.5 shrink-0" />; })()}
                        <span className="truncate">{leadTypeOptions.find(o => o.value === selectedLeadType)?.label}</span>
                      </span>
                      <ChevronsUpDown className="w-3.5 h-3.5 text-muted-foreground opacity-70 shrink-0" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[280px] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
                    <Command>
                      <CommandInput placeholder="Trocar tipo..." />
                      <CommandList>
                        <CommandEmpty>Nenhum tipo encontrado.</CommandEmpty>
                        <CommandGroup>
                          {leadTypeOptions.map((opt) => {
                            const OptIcon = opt.icon;
                            return (
                              <CommandItem
                                key={opt.value}
                                value={opt.label}
                                onSelect={() => {
                                  setSelectedLeadType(opt.value);
                                  setLeadTypeComboOpen(false);
                                }}
                                className="cursor-pointer"
                              >
                                <Check className={clsx("w-4 h-4 mr-2", selectedLeadType === opt.value ? "opacity-100" : "opacity-0")} />
                                <div className="flex items-center gap-2">
                                  <OptIcon className="w-4 h-4 text-muted-foreground" />
                                  <div className="flex flex-col">
                                    <span className="text-sm font-semibold text-foreground">{opt.label}</span>
                                    <span className="text-xs text-muted-foreground">{opt.description}</span>
                                  </div>
                                </div>
                              </CommandItem>
                            );
                          })}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelectedLeadType(null)}
                className="h-auto p-0 text-xs text-muted-foreground hover:text-foreground hover:bg-transparent whitespace-nowrap"
              >
                Voltar
              </Button>
            </div>

            {selectedLeadType === "captacao" && (
              <div className="p-3 rounded-lg bg-status-warning-soft border border-status-warning/30 text-xs text-status-warning">
                Este lead é um proprietário que deseja cadastrar um imóvel. Preencha os dados do proprietário abaixo.
              </div>
            )}

            {leadMode === "new" && duplicateCandidates.length > 0 && dismissedDuplicateQueryKey !== duplicateQueryKey && (
              <div className="p-3 rounded-lg bg-status-warning-soft border border-status-warning/30">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-status-warning">Este lead já pode existir na imobiliária</p>
                    <p className="text-xs text-status-warning mt-0.5 truncate">
                      Encontramos {duplicateCandidates.length} resultado(s) parecido(s). Você pode aproveitar e atualizar o cadastro.
                    </p>
                    <div className="flex items-center gap-2 mt-2">
                      <Button
                        type="button"
                        variant="warning"
                        size="sm"
                        onClick={() => applyExistingLeadToForm(duplicateCandidates[0])}
                      >
                        Aproveitar e atualizar
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setDismissedDuplicateQueryKey(duplicateQueryKey)}
                        className="border-status-warning/30 text-status-warning hover:bg-status-warning-soft hover:text-status-warning"
                      >
                        Criar mesmo assim
                      </Button>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setDismissedDuplicateQueryKey(duplicateQueryKey)}
                    className="size-7 text-status-warning hover:text-status-warning"
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            )}

            {leadMode === "existing" && (
              <div className="p-3 rounded-xl border border-border bg-muted/30">
                <div className="flex items-center justify-between gap-3 mb-2">
                  <p className="text-sm font-semibold text-foreground truncate">Atualizando cadastro existente</p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setLeadMode("new")}
                    className="h-auto p-0 text-xs text-muted-foreground hover:text-foreground hover:bg-transparent"
                  >
                    Criar do zero
                  </Button>
                </div>
                <Popover open={leadComboOpen} onOpenChange={setLeadComboOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="w-full flex items-center justify-between px-3 py-2 bg-card border border-border rounded-md text-sm text-foreground hover:bg-muted focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none transition-all"
                    >
                      {selectedExistingLead ? (
                        <div className="flex items-center gap-2">
                          <Avatar className="w-5 h-5 border border-border">
                            <AvatarImage src={selectedExistingLead.avatar} alt={selectedExistingLead.name} />
                            <AvatarFallback className="text-micro font-bold">{selectedExistingLead.name?.charAt(0)?.toUpperCase()}</AvatarFallback>
                          </Avatar>
                          <span className="truncate">{selectedExistingLead.name}</span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Buscar por nome, e-mail ou telefone...</span>
                      )}
                      <ChevronsUpDown className="w-4 h-4 text-muted-foreground opacity-50" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
                    <Command>
                      <CommandInput placeholder="Buscar lead na imobiliária..." value={searchLeadTerm} onValueChange={setSearchLeadTerm} />
                      <CommandList>
                        {searchingLeads ? (
                          <CommandEmpty>Buscando...</CommandEmpty>
                        ) : searchLeadTerm.length < 2 ? (
                          <CommandEmpty>Digite pelo menos 2 caracteres para buscar.</CommandEmpty>
                        ) : (
                          <CommandEmpty>Nenhum lead encontrado.</CommandEmpty>
                        )}
                        <CommandGroup>
                          {suggestedLeads.map((lead) => (
                            <CommandItem
                              key={lead.id}
                              value={`${lead.name} ${lead.email} ${lead.phone} ${formatPhoneBR(lead.phone)}`}
                              onSelect={() => applyExistingLeadToForm(lead)}
                              className="cursor-pointer"
                            >
                              <div className="flex items-center justify-between gap-3 w-full">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Avatar className="w-6 h-6 border border-border">
                                    {lead.avatar ? <AvatarImage src={getAvatarThumbUrl(lead.avatar, 48)} alt={lead.name} /> : null}
                                    <AvatarFallback className="text-micro font-bold">{lead.name?.charAt(0)?.toUpperCase()}</AvatarFallback>
                                  </Avatar>
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-foreground truncate">{lead.name}</p>
                                    <p className="text-xs text-muted-foreground truncate">{lead.email} • {formatPhoneBR(lead.phone)}</p>
                                  </div>
                                </div>
                                <Badge variant="secondary" className="shrink-0">{lead.display_id || lead.id.slice(0, 8)}</Badge>
                              </div>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                {!selectedExistingLead ? (
                  <p className="text-xs text-muted-foreground mt-2">Selecione um lead para atualizar o cadastro.</p>
                ) : (
                  <p className="text-xs text-muted-foreground mt-2">Ao salvar, você atualizará este lead.</p>
                )}
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-foreground mb-1">
                {selectedLeadType === "captacao" ? "Nome do proprietário *" : "Nome completo *"}
              </label>
              <input
                {...register("name")}
                type="text"
                className={clsx(
                  "w-full px-3 py-2 bg-card border rounded-md outline-none transition-all text-foreground",
                  errors.name ? "border-status-critical focus:ring-1 focus:ring-status-critical" : "border-border focus:border-primary-500 focus:ring-1 focus:ring-primary-500"
                )}
                placeholder={selectedLeadType === "captacao" ? "Ex: Maria da Silva (Proprietária)" : "Ex: João Silva"}
              />
              {errors.name && <span className="text-xs text-status-critical mt-1 block">{errors.name.message}</span>}
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">E-mail *</label>
              <input
                {...register("email")}
                type="email"
                className={clsx(
                  "w-full px-3 py-2 bg-card border rounded-md outline-none transition-all text-foreground",
                  errors.email ? "border-status-critical focus:ring-1 focus:ring-status-critical" : "border-border focus:border-primary-500 focus:ring-1 focus:ring-primary-500"
                )}
                placeholder="Ex: joao@email.com"
              />
              {errors.email && <span className="text-xs text-status-critical mt-1 block">{errors.email.message}</span>}
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">Telefone / WhatsApp *</label>
              <input
                {...register("phone")}
                type="tel"
                value={formatPhoneBR(watchPhone || "")}
                onChange={handlePhoneChange}
                className={clsx(
                  "w-full px-3 py-2 bg-card border rounded-md outline-none transition-all text-foreground",
                  errors.phone ? "border-status-critical focus:ring-1 focus:ring-status-critical" : "border-border focus:border-primary-500 focus:ring-1 focus:ring-primary-500"
                )}
                placeholder="Ex: (11) 99999-9999"
              />
              {errors.phone && <span className="text-xs text-status-critical mt-1 block">{errors.phone.message}</span>}
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground mb-1">Corretor Responsável</label>
              <Popover open={brokerComboOpen} onOpenChange={setBrokerComboOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="w-full flex items-center justify-between px-3 py-2 bg-card border border-border rounded-md text-sm text-foreground hover:bg-muted focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none transition-all"
                  >
                    {selectedBroker ? (
                      <div className="flex items-center gap-2">
                        <Avatar className="w-5 h-5 border border-border">
                          <AvatarImage src={selectedBroker.avatar} alt={selectedBroker.name} />
                          <AvatarFallback className="text-micro font-bold">{selectedBroker.name.charAt(0).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <span className="truncate">{selectedBroker.name}</span>
                      </div>
                    ) : (
                      <span className="text-muted-foreground">Distribuir automaticamente (Roleta)</span>
                    )}
                    <ChevronsUpDown className="w-4 h-4 text-muted-foreground opacity-50" />
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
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
                          <span className="italic text-muted-foreground">Distribuir automaticamente (Roleta)</span>
                        </CommandItem>
                        {displayAgents.map((agent) => (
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
                              <Avatar className="w-5 h-5 border border-border">
                                <AvatarImage src={agent.avatar} alt={agent.name} />
                                <AvatarFallback className="text-micro font-bold">{agent.name.charAt(0).toUpperCase()}</AvatarFallback>
                              </Avatar>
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
              <label className="block text-sm font-medium text-foreground mb-1">Origem do Lead *</label>
              <select
                {...register("source")}
                className="w-full px-3 py-2 bg-card border border-border rounded-md focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none text-foreground"
              >
                <option value="Manual">Manual</option>
                <option value="Site">Site</option>
                <option value="Indicacao">Indicação</option>
                <option value="Redes Sociais">Redes Sociais</option>
                <option value="Campanha">Campanha</option>
                <option value="Outros">Outros</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{propertyLabel}</label>
              <PropertyPicker
                properties={properties}
                value={selectedPropertyId}
                includeNone={true}
                noneLabel="Nenhum imóvel vinculado"
                placeholder="Selecione um imóvel (Opcional)"
                onChange={(next) => setValue("property", next)}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">{budgetLabel}</label>
                <input
                  {...budgetField}
                  type="text"
                  inputMode="numeric"
                  value={(() => {
                    if (typeof watchBudget === "number") return formatCurrencyBRL0(watchBudget);
                    if (typeof watchBudget === "string") {
                      const parsed = parseMoneyBR0(watchBudget);
                      return parsed === null ? "" : formatCurrencyBRL0(parsed);
                    }
                    return "";
                  })()}
                  onChange={handleBudgetChange}
                  onBlur={(e) => {
                    const parsed = parseMoneyBR0(e.target.value);
                    setValue("budget", (parsed ?? undefined) as any, { shouldValidate: true, shouldDirty: true, shouldTouch: true });
                  }}
                  className={clsx(
                    "w-full px-3 py-2 bg-card border rounded-md outline-none transition-all text-foreground",
                    errors.budget ? "border-status-critical focus:ring-1 focus:ring-status-critical" : "border-border focus:border-primary-500 focus:ring-1 focus:ring-primary-500"
                  )}
                  placeholder={selectedLeadType === "locacao" ? "Ex: 3000" : "Ex: 500000"}
                />
                {errors.budget && <span className="text-xs text-status-critical mt-1 block">{errors.budget.message}</span>}
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">Status Inicial</label>
                <select
                  {...register("status")}
                  className="w-full px-3 py-2 bg-card border border-border rounded-md focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none text-foreground"
                >
                  <option value="Novo">Novo</option>
                  <option value="Em Atendimento">Em Atendimento</option>
                  <option value="Qualificado">Qualificado</option>
                </select>
              </div>
            </div>
          </div>

          <div className="p-4 bg-muted /50 flex items-center justify-end gap-3 flex-none shrink-0 border-t border-border relative z-10">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              loading={isSubmitting}
              disabled={leadMode === "existing" && !selectedExistingLead}
            >
              {leadMode === "existing" ? "Atualizar Cadastro" : "Criar Lead"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
