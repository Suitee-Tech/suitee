import { ClipboardCheck, ExternalLink, Wrench } from "lucide-react";
import type { Inspection } from "../../services/inspection.service";
import type { MaintenanceTicket } from "../../services/maintenance.service";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/EmptyState";
import { LoadError } from "../../ui/load-error";
import { Skeleton } from "../../ui/skeleton";
import { formatCurrencyAutoBR, formatISODateBR } from "../../utils/format";
import { safeExternalUrl } from "../../utils/sanitizeHtmlUrl";

interface PropertyMaintenanceInspectionsCardProps {
  maintenances: MaintenanceTicket[];
  inspections: Inspection[];
  canInspect: boolean;
  canReadContracts?: boolean;
  loadingMaintenances: boolean;
  loadingInspections: boolean;
  maintenancesError: boolean;
  inspectionsError: boolean;
  onRetryMaintenances: () => void;
  onRetryInspections: () => void;
  resolveBrokerName: (brokerId?: string) => string;
  onNavigate: (path: string) => void;
}

const INSPECTION_TYPE_LABEL: Record<string, string> = {
  entry: "Vistoria de Entrada",
  exit: "Vistoria de Saída",
  periodic: "Vistoria Periódica",
  entrada: "Vistoria de Entrada",
  saida: "Vistoria de Saída",
  periodica: "Vistoria Periódica",
};

function resolveBadgeVariant(status: string): "success" | "warning" | "pending" | "critical" | "info" | "neutral" {
  const s = (status || "").trim().toLowerCase();
  if (s.includes("conclu") || s === "completed" || s === "aprovada" || s === "approved") return "success";
  if (s.includes("andamento") || s === "in_progress" || s === "agendada" || s === "scheduled") return "info";
  if (s.includes("cancel") || s === "rejected") return "critical";
  if (s.includes("análise") || s.includes("analise") || s === "pending") return "pending";
  return "neutral";
}

function payerRoleLabel(role?: string): string | null {
  if (role === "owner") return "Proprietário";
  if (role === "tenant") return "Inquilino";
  if (role === "shared") return "Compartilhado";
  return null;
}

export function PropertyMaintenanceInspectionsCard({
  maintenances,
  inspections,
  canInspect,
  canReadContracts = true,
  loadingMaintenances,
  loadingInspections,
  maintenancesError,
  inspectionsError,
  onRetryMaintenances,
  onRetryInspections,
  resolveBrokerName,
  onNavigate,
}: PropertyMaintenanceInspectionsCardProps) {
  if (!canInspect) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6">
        <h3 className="text-sm font-bold text-foreground flex items-center gap-2 mb-2">
          <Wrench className="w-4 h-4 text-primary-500" />
          Manutenção & Vistorias
        </h3>
        <p className="text-xs text-muted-foreground">
          Seu perfil não possui permissão de consulta operacional (<code className="font-mono">rentals:inspect</code>).
        </p>
      </div>
    );
  }

  const totalCost = maintenances.reduce((acc, item) => {
    const cost = item.actual_cost && item.actual_cost > 0 ? item.actual_cost : item.estimated_cost || 0;
    return acc + cost;
  }, 0);

  const completedMaintenances = maintenances.filter((m) =>
    (m.status || "").toLowerCase().includes("conclu"),
  ).length;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-border bg-card p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Wrench className="w-4 h-4 text-primary-500" />
              Manutenções do Imóvel ({maintenances.length})
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Chamados preventivos e corretivos, custos e execução registrados neste imóvel.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">Concluídas: {completedMaintenances}</Badge>
            <Badge variant="info">Custo acumulado: {formatCurrencyAutoBR(totalCost)}</Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onNavigate("/manutencao?tab=manutencao")}
            >
              Módulo Manutenção <ExternalLink className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>

        {loadingMaintenances ? (
          <div className="space-y-2.5" aria-busy="true">
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-20 rounded-xl" />
          </div>
        ) : maintenancesError ? (
          <LoadError
            title="Não foi possível carregar manutenções"
            description="Falha ao buscar os chamados de manutenção deste imóvel."
            onRetry={onRetryMaintenances}
          />
        ) : maintenances.length === 0 ? (
          <EmptyState
            icon={Wrench}
            title="Nenhuma manutenção registrada"
            message="Solicitações preventivas ou corretivas associadas ao imóvel serão exibidas aqui."
            className="p-6"
          />
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {maintenances.map((ticket) => {
              const cost =
                ticket.actual_cost && ticket.actual_cost > 0
                  ? { label: "Custo final", value: ticket.actual_cost }
                  : ticket.estimated_cost && ticket.estimated_cost > 0
                    ? { label: "Estimativa", value: ticket.estimated_cost }
                    : null;
              const payer = payerRoleLabel(ticket.payer_role);
              const dateText =
                formatISODateBR(ticket.completed_at) ||
                formatISODateBR(ticket.scheduled_at) ||
                formatISODateBR(ticket.created_at);

              return (
                <div key={ticket.id} className="p-4 bg-card hover:bg-muted/30 transition-colors space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-foreground capitalize">
                        {ticket.category || ticket.type || "Manutenção"}
                      </span>
                      {ticket.type ? <Badge variant="outline">{ticket.type}</Badge> : null}
                      {ticket.priority ? <Badge variant="neutral">Prioridade: {ticket.priority}</Badge> : null}
                      <Badge variant={resolveBadgeVariant(ticket.status)}>{ticket.status}</Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      {ticket.contract_id && canReadContracts ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => onNavigate(`/contratos/${ticket.contract_id}`)}
                        >
                          Contrato
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onNavigate("/manutencao?tab=manutencao")}
                      >
                        Abrir <ExternalLink className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                  {ticket.description ? (
                    <p className="text-xs text-muted-foreground">{ticket.description}</p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    {ticket.requester ? (
                      <span>
                        Solicitante: <strong className="text-foreground">{ticket.requester}</strong> ({ticket.profile})
                      </span>
                    ) : null}
                    {dateText ? <span>Data: {dateText}</span> : null}
                    {cost ? (
                      <span>
                        {cost.label}: <strong className="text-foreground">{formatCurrencyAutoBR(cost.value)}</strong>
                      </span>
                    ) : null}
                    {payer ? <span>Responsável financeiro: {payer}</span> : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-primary-500" />
              Vistorias do Imóvel ({inspections.length})
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Vistorias de entrada, saída e periódicas com apontamentos e laudos anexados.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onNavigate("/manutencao?tab=vistorias")}
          >
            Módulo Vistorias <ExternalLink className="w-3.5 h-3.5" />
          </Button>
        </div>

        {loadingInspections ? (
          <div className="space-y-2.5" aria-busy="true">
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-20 rounded-xl" />
          </div>
        ) : inspectionsError ? (
          <LoadError
            title="Não foi possível carregar vistorias"
            description="Falha ao consultar o histórico de vistorias deste imóvel."
            onRetry={onRetryInspections}
          />
        ) : inspections.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title="Nenhuma vistoria registrada"
            message="Vistorias realizadas na entrega de chaves ou devolução aparecerão aqui."
            className="p-6"
          />
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {inspections.map((inspection) => {
              const typeLabel =
                INSPECTION_TYPE_LABEL[(inspection.type || "").toLowerCase()] || inspection.type || "Vistoria";
              const inspectorLabel =
                inspection.inspector_name?.trim() ||
                (inspection.inspector_id ? resolveBrokerName(inspection.inspector_id) : "Não informado");
              const findingsCount = Array.isArray(inspection.findings) ? inspection.findings.length : 0;
              const scheduledText = formatISODateBR(inspection.scheduled_date);
              const completedText = formatISODateBR(inspection.completed_date);

              return (
                <div key={inspection.id} className="p-4 bg-card hover:bg-muted/30 transition-colors space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-foreground">{typeLabel}</span>
                      <Badge variant={resolveBadgeVariant(inspection.status)}>{inspection.status}</Badge>
                      {findingsCount > 0 ? (
                        <Badge variant="warning">
                          {findingsCount} {findingsCount === 1 ? "apontamento" : "apontamentos"}
                        </Badge>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {safeExternalUrl(inspection.report_url, { allowBlob: true }) ? (
                        <Button asChild variant="outline" size="sm">
                          <a href={safeExternalUrl(inspection.report_url, { allowBlob: true })} target="_blank" rel="noopener noreferrer">
                            Laudo PDF <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </Button>
                      ) : null}
                      {inspection.contract_id && canReadContracts ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => onNavigate(`/contratos/${inspection.contract_id}`)}
                        >
                          Contrato
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onNavigate("/manutencao?tab=vistorias")}
                      >
                        Abrir <ExternalLink className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                  {inspection.notes ? (
                    <p className="text-xs text-muted-foreground">{inspection.notes}</p>
                  ) : null}
                  {findingsCount > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {inspection.findings!.slice(0, 4).map((finding, idx) => (
                        <span
                          key={`${inspection.id}-f-${idx}`}
                          className="text-caption px-2 py-0.5 rounded-md border border-border bg-muted/50 text-foreground"
                        >
                          {finding.room}: {finding.condition || finding.description}
                        </span>
                      ))}
                      {findingsCount > 4 ? (
                        <span className="text-caption text-muted-foreground self-center">
                          +{findingsCount - 4} itens
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      Vistoriador: <strong className="text-foreground">{inspectorLabel}</strong>
                    </span>
                    {scheduledText ? <span>Agendada: {scheduledText}</span> : null}
                    {completedText ? <span>Concluída: {completedText}</span> : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
