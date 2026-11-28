import { Link } from "react-router";
import { Plus, Wrench } from "lucide-react";
import { Badge } from "../../../shared/ui/badge";
import { Button } from "../../../shared/ui/button";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Input } from "../../../shared/ui/input";
import { Skeleton } from "../../../shared/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "../../../shared/ui/tabs";
import { DealSwitcher } from "../components/DealSwitcher";
import { PortalError } from "../components/PortalState";
import { PortalPageHeader } from "../shell/PortalPageHeader";
import { PortalPage } from "../shell/PortalPage";
import { usePortalChamados, maintenanceStatusLabel, type ChamadosTab } from "../hooks/usePortalChamados";
import { type PortalTicket } from "../services/portal.service";
import { TicketCard, MaintenanceCard } from "../components/chamados/TicketCard";
import { CriarChamadoForm } from "../components/chamados/CriarChamadoForm";
import { TicketDetailView } from "../components/chamados/TicketDetailView";
import { MaintenanceDetailView } from "../components/chamados/MaintenanceDetailView";

export function PortalChamados() {
  const {
    deals,
    activeDeal,
    activeDealId,
    isLoading,
    setActiveDealId,
    copy,
    tab,
    setTab,
    query,
    setQuery,
    createOpen,
    setCreateOpen,
    isSubmitting,
    form,
    setForm,
    maintenanceForm,
    setMaintenanceForm,
    maintenancePreviews,
    handleFileSelectMaintenance,
    handleCreateTicket,
    sorted,
    sortedMaintenance,
    counts,
    isTicketsLoading,
    isMaintenanceLoading,
    ticketsError,
    maintenanceError,
    reload,
    reloadMaintenance,
    selectedTicketId,
    setSelectedTicketId,
    selectedTicket,
    selectedTicketQuery,
    isSendingComment,
    newComment,
    setNewComment,
    commentPreviews,
    handleFileSelectComment,
    handleAddComment,
    selectedMaintenanceId,
    setSelectedMaintenanceId,
    selectedMaintenance,
  } = usePortalChamados();

  if (isLoading) {
    return (
      <PortalPage width="xl" className="flex flex-col gap-3 p-5">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
      </PortalPage>
    );
  }

  if (!activeDeal) {
    return (
      <PortalPage width="xl" className="px-5 pt-8">
        <h1 className="text-section font-bold text-foreground tracking-tight">Chamados</h1>
        <div className="mt-8">
          <EmptyState icon={Wrench} title="Nenhum atendimento encontrado" message="Você ainda não tem atendimentos ativos para abrir chamados." />
          <Button variant="outline" size="sm" className="mt-4 w-full" asChild>
            <Link to="/portal/mensagens">Falar com meu corretor</Link>
          </Button>
        </div>
      </PortalPage>
    );
  }

  return (
    <PortalPage width="xl">
      <PortalPageHeader title={tab === "maintenance" ? "Manutenção" : copy.ticketsTitle} />

      <div className="px-5 mt-2">
        {deals.length > 1 && (
          <div className="mb-4">
            <DealSwitcher
              deals={deals}
              activeDealId={activeDealId}
              onSelect={setActiveDealId}
              title="Selecionar transação (chamados)"
            />
          </div>
        )}

        <Tabs
          value={tab}
          onValueChange={(v) => {
            if (v === "all" || v === "support" || v === "maintenance" || v === "billing") setTab(v);
          }}
          className="w-full"
        >
          <TabsList className="w-full justify-start overflow-x-auto">
            <TabsTrigger value="all" className="flex-none px-4">
              Todos <Badge variant="secondary">{counts.all}</Badge>
            </TabsTrigger>
            <TabsTrigger value="support" className="flex-none px-4">
              Suporte <Badge variant="secondary">{counts.support}</Badge>
            </TabsTrigger>
            <TabsTrigger value="maintenance" className="flex-none px-4">
              Manutenção <Badge variant="secondary">{counts.maintenance}</Badge>
            </TabsTrigger>
            <TabsTrigger value="billing" className="flex-none px-4">
              Financeiro <Badge variant="secondary">{counts.billing}</Badge>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tab === "maintenance" ? "Buscar solicitações..." : "Buscar chamados..."}
          className="mt-3 h-11"
        />

        <Button
          type="button"
          onClick={() => setCreateOpen((v) => !v)}
          disabled={isSubmitting || (tab === "maintenance" ? isMaintenanceLoading : isTicketsLoading)}
          className="mt-3 w-full"
          size="lg"
        >
          <Plus className="w-4 h-4" />
          {tab === "maintenance" ? "Nova solicitação" : "Novo chamado"}
        </Button>

        {createOpen && (
          <CriarChamadoForm
            tab={tab}
            isSubmitting={isSubmitting}
            form={form}
            setForm={setForm}
            maintenanceForm={maintenanceForm}
            setMaintenanceForm={setMaintenanceForm}
            maintenancePreviews={maintenancePreviews}
            onFileSelectMaintenance={handleFileSelectMaintenance}
            onSubmit={handleCreateTicket}
          />
        )}
      </div>

      {/* Ticket detail skeleton */}
      {tab !== "maintenance" && selectedTicketId && selectedTicketQuery.isPending && (
        <section className="px-5 mt-6 space-y-3" aria-busy="true" aria-live="polite">
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-40 w-full rounded-2xl" />
        </section>
      )}

      {/* Ticket detail */}
      {tab !== "maintenance" && selectedTicket && (
        <TicketDetailView
          ticket={selectedTicket}
          newComment={newComment}
          setNewComment={setNewComment}
          commentPreviews={commentPreviews}
          isSendingComment={isSendingComment}
          onSendComment={handleAddComment}
          onFileSelect={handleFileSelectComment}
        />
      )}

      {/* Maintenance detail */}
      {tab === "maintenance" && selectedMaintenance && (
        <MaintenanceDetailView
          maintenance={selectedMaintenance}
          onClose={() => setSelectedMaintenanceId(null)}
        />
      )}

      {/* Lists */}
      <ChamadosList
        tab={tab}
        query={query}
        sorted={sorted}
        sortedMaintenance={sortedMaintenance}
        ticketsError={ticketsError}
        maintenanceError={maintenanceError}
        isTicketsLoading={isTicketsLoading}
        isMaintenanceLoading={isMaintenanceLoading}
        selectedTicketId={selectedTicketId}
        setSelectedTicketId={setSelectedTicketId}
        selectedMaintenanceId={selectedMaintenanceId}
        setSelectedMaintenanceId={setSelectedMaintenanceId}
        isSendingComment={isSendingComment}
        reload={reload}
        reloadMaintenance={reloadMaintenance}
      />
    </PortalPage>
  );
}

interface ChamadosListProps {
  tab: ChamadosTab;
  query: string;
  sorted: PortalTicket[];
  sortedMaintenance: {
    id: string;
    category?: string;
    type?: string;
    priority?: string;
    created_at: string;
    description?: string;
    status?: string;
    attachments?: string[];
  }[];
  ticketsError: boolean;
  maintenanceError: boolean;
  isTicketsLoading: boolean;
  isMaintenanceLoading: boolean;
  selectedTicketId: string | null;
  setSelectedTicketId: (id: string) => void;
  selectedMaintenanceId: string | null;
  setSelectedMaintenanceId: (id: string) => void;
  isSendingComment: boolean;
  reload: () => void;
  reloadMaintenance: () => void;
}

function ChamadosList({
  tab,
  query,
  sorted,
  sortedMaintenance,
  ticketsError,
  maintenanceError,
  isTicketsLoading,
  isMaintenanceLoading,
  selectedTicketId,
  setSelectedTicketId,
  selectedMaintenanceId,
  setSelectedMaintenanceId,
  isSendingComment,
  reload,
  reloadMaintenance,
}: ChamadosListProps) {
  return (
    <section className="px-5 mt-6 space-y-3">
      {tab === "maintenance" ? (
        <>
          {maintenanceError && (
            <PortalError
              title="Não foi possível carregar"
              description="Não foi possível carregar suas solicitações. Tente novamente."
              onRetry={reloadMaintenance}
            />
          )}

          {!maintenanceError && isMaintenanceLoading && (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full rounded-2xl" />
              <Skeleton className="h-24 w-full rounded-2xl" />
            </div>
          )}

          {!maintenanceError &&
            !isMaintenanceLoading &&
            sortedMaintenance.map((t) => (
              <MaintenanceCard
                key={t.id}
                ticket={t}
                selected={selectedMaintenanceId === t.id}
                statusLabel={maintenanceStatusLabel}
                onClick={setSelectedMaintenanceId}
              />
            ))}

          {!maintenanceError && !isMaintenanceLoading && sortedMaintenance.length === 0 && (
            <div className="mt-10">
              <EmptyState
                icon={Wrench}
                title="Nenhuma solicitação"
                message={query.trim() ? "Nenhuma solicitação encontrada para esta busca." : "Nenhuma solicitação de manutenção encontrada."}
              />
            </div>
          )}
        </>
      ) : (
        <>
          {ticketsError && (
            <PortalError
              title="Não foi possível carregar"
              description="Não foi possível carregar seus chamados. Tente novamente."
              onRetry={reload}
            />
          )}

          {!ticketsError && isTicketsLoading && (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full rounded-2xl" />
              <Skeleton className="h-20 w-full rounded-2xl" />
            </div>
          )}

          {!ticketsError &&
            !isTicketsLoading &&
            sorted.map((t) => (
              <TicketCard
                key={t.id}
                ticket={t}
                selected={selectedTicketId === t.id}
                isSendingComment={isSendingComment}
                onClick={setSelectedTicketId}
              />
            ))}

          {!ticketsError && !isTicketsLoading && sorted.length === 0 && (
            <div className="mt-10">
              <EmptyState
                icon={Wrench}
                title="Nenhum chamado"
                message={query.trim() ? "Nenhum chamado encontrado para esta busca." : "Nenhum chamado encontrado."}
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
