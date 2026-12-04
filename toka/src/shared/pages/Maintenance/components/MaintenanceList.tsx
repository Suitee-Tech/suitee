import React from "react";
import {
  Wrench,
  ClipboardCheck,
  Search,
  AlertCircle,
  History,
  MessageSquare,
  Calendar,
  DollarSign,
} from "lucide-react";
import { clsx } from "clsx";
import { EmptyState } from "../../../ui/EmptyState";
import { Button } from "../../../ui/button";
import { Skeleton } from "../../../ui/skeleton";
import { formatISODateBR } from "../../../utils/format";
import type { MaintenanceTicket } from "../../../services/maintenance.service";
import type { ModalState } from "../types";
import { getStatusStyle, getPriorityIcon } from "../utils";
import { ResponsiveTable } from "../../../ui/responsive-table";
import { ContractInspectionsBoard } from "../../../components/inspection/ContractInspectionsBoard";

interface MaintenanceListProps {
  tickets: MaintenanceTicket[];
  isTicketsLoading: boolean;
  ticketsError: string | null;
  reloadTickets: () => void;
  activeTab: 'Todas' | 'Manutenção' | 'Vistoria';
  setActiveTab: (tab: 'Todas' | 'Manutenção' | 'Vistoria') => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  isMobile: boolean;
  contractText: (id?: string) => string;
  openModal: (type: ModalState, item?: MaintenanceTicket) => void;
  setAuditEntityId: (id: string) => void;
  setAuditEntityLabel: (label: string) => void;
  inspectionsCount?: number;
  hasInspectionsContext?: boolean;
  initialContractId?: string;
}

export function MaintenanceList({
  tickets,
  isTicketsLoading,
  ticketsError,
  reloadTickets,
  activeTab,
  setActiveTab,
  searchTerm,
  setSearchTerm,
  isMobile,
  contractText,
  openModal,
  setAuditEntityId,
  setAuditEntityLabel,
  inspectionsCount = 0,
  hasInspectionsContext = false,
  initialContractId,
}: MaintenanceListProps) {
  const vistoriaTicketsCount = tickets.filter(t => t.type === 'Vistoria').length;
  const totalVistoriaCount = inspectionsCount + vistoriaTicketsCount;
  const filteredTickets = tickets.filter(t => {
    const matchesTab = activeTab === 'Todas' || t.type === activeTab;
    const matchesSearch = searchTerm === '' ||
      t.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.property_title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.requester.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesTab && matchesSearch;
  });

  return (
    <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col">
      {/* Tab bar */}
      <div className="p-4 border-b border-border bg-muted/50 flex items-center gap-4 overflow-x-auto">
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
          {totalVistoriaCount > 0 && (
            <span className="px-1.5 py-0.5 text-micro font-bold rounded-full bg-muted text-muted-foreground tabular-nums">
              {totalVistoriaCount}
            </span>
          )}
        </button>
      </div>

      {/* Search bar */}
      <div className="p-4 border-b border-border">
        <div className="relative max-w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            aria-label="Buscar manutenção por ID, imóvel ou solicitante"
            placeholder="Buscar por ID, imóvel, contrato, vistoriador ou solicitante..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-muted border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
          />
        </div>
        {activeTab === 'Todas' && inspectionsCount > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <span>
              Há <strong className="text-foreground">{inspectionsCount}</strong> vistoria{inspectionsCount === 1 ? "" : "s"} de contrato de locação conectada{inspectionsCount === 1 ? "" : "s"}.
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('Vistoria')}
              className="font-bold text-primary-600 hover:underline underline-offset-2"
            >
              Ver na guia Vistorias →
            </button>
          </div>
        )}
      </div>

      {activeTab === 'Vistoria' && hasInspectionsContext && (
        <ContractInspectionsBoard searchTerm={searchTerm} initialContractId={initialContractId} embedded />
      )}

      {/* Content */}
      {(activeTab !== 'Vistoria' || !hasInspectionsContext || inspectionsCount === 0 || filteredTickets.length > 0) && (
      <div className="overflow-x-auto">
        {activeTab === 'Vistoria' && filteredTickets.length > 0 && (
          <div className="px-5 py-3 border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Solicitações / OS de Vistoria ({filteredTickets.length})
          </div>
        )}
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
                      <button type="button" onClick={() => openModal('chat', item)} className="min-w-0 flex-1 text-left">
                        <div className="flex items-center gap-2 min-w-0">
                          {getPriorityIcon(item.priority)}
                          <span className="text-sm font-bold text-foreground hover:text-primary-600">{item.id}</span>
                          <span className={clsx("px-2.5 py-1 text-micro font-bold rounded-full whitespace-nowrap", getStatusStyle(item.status))}>
                            {item.status}
                          </span>
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">{item.type} • {item.category}</div>
                        <div className="mt-2">
                          <div className="text-sm font-medium text-foreground truncate" title={item.property_title}>{item.property_title}</div>
                          <div className="text-xs text-primary-600 font-bold mt-0.5">{contractText(item.contract_id)}</div>
                        </div>
                        <div className="mt-2 text-xs text-muted-foreground">{item.requester} • {item.profile}</div>
                        <div className="text-xs text-muted-foreground mt-0.5">{item.created_at ? formatISODateBR(item.created_at) : ''}</div>
                      </button>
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
              <ResponsiveTable<MaintenanceTicket>
                data={filteredTickets}
                caption="Lista de chamados de manutenção e vistoria"
                columns={[
                  {
                    key: "ticket",
                    header: "Ticket",
                    cell: (item) => (
                      <button
                        type="button"
                        onClick={() => openModal('chat', item)}
                        className="text-left group"
                      >
                        <div className="flex items-center gap-2">
                          {getPriorityIcon(item.priority)}
                          <span className="text-sm font-bold text-foreground group-hover:text-primary-600 transition-colors">{item.id}</span>
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">{item.created_at ? formatISODateBR(item.created_at) : ''}</div>
                      </button>
                    ),
                  },
                  {
                    key: "tipo",
                    header: "Tipo/Categoria",
                    cell: (item) => (
                      <>
                        <div className="flex items-center gap-2">
                          {item.type === 'Vistoria' ? <ClipboardCheck className="w-4 h-4 text-muted-foreground" /> : <Wrench className="w-4 h-4 text-muted-foreground" />}
                          <span className="text-sm font-bold text-foreground">{item.type}</span>
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">{item.category}</div>
                      </>
                    ),
                  },
                  {
                    key: "imovel",
                    header: "Imóvel/Contrato",
                    cell: (item) => (
                      <>
                        <div className="text-sm font-medium text-foreground truncate max-w-[200px]" title={item.property_title}>{item.property_title}</div>
                        <div className="text-xs text-primary-600 font-bold mt-0.5">{contractText(item.contract_id)}</div>
                      </>
                    ),
                  },
                  {
                    key: "solicitante",
                    header: "Solicitante",
                    cell: (item) => (
                      <>
                        <div className="text-sm font-bold text-foreground">{item.requester}</div>
                        <div className="text-micro font-bold uppercase tracking-wider text-muted-foreground mt-0.5">{item.profile}</div>
                      </>
                    ),
                  },
                  {
                    key: "status",
                    header: "Status",
                    cell: (item) => (
                      <span className={clsx("px-3 py-1 text-caption font-bold rounded-full whitespace-nowrap", getStatusStyle(item.status))}>
                        {item.status}
                      </span>
                    ),
                  },
                  {
                    key: "acoes",
                    header: "Ações",
                    cell: (item) => (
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
                    ),
                  },
                ]}
                getRowKey={(item) => item.id}
                onRowClick={(item) => openModal('chat', item)}
                getRowLabel={(item) => `${item.id} - ${item.category}`}
                empty={
                  <EmptyState
                    icon={Search}
                    message="Nenhuma solicitação encontrada."
                    className="border-none bg-transparent my-6"
                  />
                }
              />
            )}
          </>
        )}
      </div>
      )}
    </div>
  );
}
