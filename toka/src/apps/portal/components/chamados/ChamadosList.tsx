import { Wrench } from "lucide-react";
import { EmptyState } from "../../../../shared/ui/EmptyState";
import { Skeleton } from "../../../../shared/ui/skeleton";
import { PortalError } from "../PortalState";
import { maintenanceStatusLabel, type ChamadosTab } from "../../hooks/usePortalChamados";
import { type PortalTicket } from "../../services/portal.service";
import { TicketCard, MaintenanceCard } from "./TicketCard";

export interface ChamadosListProps {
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

export function ChamadosList({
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
