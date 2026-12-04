import { Award, Briefcase, ExternalLink, History, UserCheck } from "lucide-react";
import type { Property } from "../../data";
import {
  aggregatePropertyDealBrokers,
  normalizePropertyTimestamp,
  resolveOwnerHistoryEntries,
} from "../../lib/properties/resources";
import type { Commission } from "../../services/commission.service";
import type { DealDTO } from "../../services/deal.service";
import type { OwnerHistoryEntryDTO } from "../../services/property.service";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/EmptyState";
import { LoadError } from "../../ui/load-error";
import { Skeleton } from "../../ui/skeleton";
import { formatCurrencyAutoBR, formatISODateBR } from "../../utils/format";

interface PropertyOwnerBrokerHistoryCardProps {
  ownerHistory?: OwnerHistoryEntryDTO[];
  property: Pick<Property, "id" | "ownerId" | "owners" | "capturingBrokers">;
  deals: DealDTO[];
  commissions: Commission[];
  canReadDeals: boolean;
  canReadFinance: boolean;
  canReadLeads?: boolean;
  canReadContracts?: boolean;
  loadingHistory: boolean;
  loadingDeals: boolean;
  historyError: boolean;
  dealsError?: boolean;
  commissionsError?: boolean;
  onRetryHistory: () => void;
  onRetryDeals?: () => void;
  onRetryCommissions?: () => void;
  resolveLeadName: (leadId?: string) => string;
  resolveBrokerName: (brokerId?: string) => string;
  onNavigate: (path: string) => void;
}

const OWNER_REASON_LABELS: Record<string, string> = {
  initial: "Captação inicial",
  sale_closed: "Transferência por venda",
  initial_capture: "Captação inicial",
  manual_update: "Atualização cadastral",
  backfill: "Proprietário registrado",
  current_registry: "Cadastro atual",
};

const BROKER_ROLE_LABELS: Record<string, string> = {
  fechamento: "Fechamento",
  responsavel: "Corretor principal",
  captador: "Captador",
  co_captador: "Co-captador",
  visitador: "Visitador",
  atendente: "Atendente",
  imobiliaria: "Imobiliária",
};

const COMMISSION_STATUS_LABELS: Record<
  string,
  { label: string; variant: "success" | "warning" | "pending" | "critical" | "neutral" }
> = {
  PAID: { label: "Paga", variant: "success" },
  APPROVED: { label: "Aprovada", variant: "warning" },
  PENDING: { label: "Pendente", variant: "pending" },
  CANCELLED: { label: "Cancelada", variant: "critical" },
  REVERSED: { label: "Estornada", variant: "critical" },
};

const DEAL_STATUS_LABELS: Record<string, string> = {
  NEGOTIATION: "Em Negociação",
  PROPOSAL: "Proposta",
  ANALYSIS: "Análise",
  CONTRACT: "Em Contrato",
  CONVERTED: "Concluído",
  CANCELLED: "Cancelado",
};

export function PropertyOwnerBrokerHistoryCard({
  ownerHistory,
  property,
  deals,
  commissions,
  canReadDeals,
  canReadFinance,
  canReadLeads = true,
  canReadContracts = true,
  loadingHistory,
  loadingDeals,
  historyError,
  dealsError = false,
  commissionsError = false,
  onRetryHistory,
  onRetryDeals,
  onRetryCommissions,
  resolveLeadName,
  resolveBrokerName,
  onNavigate,
}: PropertyOwnerBrokerHistoryCardProps) {
  const owners = resolveOwnerHistoryEntries({
    ownerHistory,
    property,
    resolveLeadName,
  });

  const currentOwners = owners.filter((o) => o.isCurrent);
  const previousOwners = owners.filter((o) => !o.isCurrent);

  const dealBrokers = aggregatePropertyDealBrokers({
    deals,
    commissions,
    resolveBrokerName,
  });

  const capturingBrokers = property.capturingBrokers || [];

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-border bg-card p-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <History className="w-4 h-4 text-primary-500" />
              Histórico de Proprietários do Imóvel ({owners.length})
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Proprietários atuais e anteriores com participação, período e origem da transferência.
            </p>
          </div>
          {previousOwners.length > 0 ? (
            <Badge variant="neutral">
              {previousOwners.length} {previousOwners.length === 1 ? "anterior" : "anteriores"}
            </Badge>
          ) : null}
        </div>

        {loadingHistory ? (
          <Skeleton className="h-24 rounded-xl" />
        ) : historyError && owners.length === 0 ? (
          <LoadError
            title="Erro ao carregar histórico de proprietários"
            description="Não foi possível carregar os registros históricos de titularidade."
            onRetry={onRetryHistory}
          />
        ) : owners.length === 0 ? (
          <EmptyState
            icon={UserCheck}
            title="Nenhum proprietário vinculado"
            message="Vincule o(s) proprietário(s) ao imóvel na edição para iniciar o histórico."
            className="p-6"
          />
        ) : (
          <div className="space-y-4">
            {historyError ? (
              <LoadError
                title="Histórico completo de proprietários indisponível"
                description="Exibindo o cadastro atual do imóvel enquanto a consulta de histórico falhou."
                onRetry={onRetryHistory}
              />
            ) : null}
            {currentOwners.length > 0 ? (
              <div className="space-y-2">
                <p className="text-caption font-bold uppercase tracking-wider text-muted-foreground">
                  Proprietário(s) Atual(is)
                </p>
                <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                  {currentOwners.map((owner) => (
                    <div
                      key={owner.id}
                      className="p-4 bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-foreground">{owner.ownerName}</span>
                          <Badge variant="success">Proprietário atual</Badge>
                          {owner.percentage !== undefined ? (
                            <Badge variant="outline">{owner.percentage}%</Badge>
                          ) : null}
                          <Badge variant="neutral">
                            {OWNER_REASON_LABELS[owner.reason] || owner.reason}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {owner.startedAt ? `Desde ${formatISODateBR(owner.startedAt)}` : "Titular vigente"}
                          {" · "}
                          {owner.ownerType === "company" ? "Pessoa Jurídica" : "Pessoa Física"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {owner.dealId && canReadDeals ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => onNavigate(`/esteira/deals/${owner.dealId}`)}
                          >
                            Negócio da transferência
                          </Button>
                        ) : null}
                        {owner.contractId && canReadContracts ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => onNavigate(`/contratos/${owner.contractId}`)}
                          >
                            Contrato
                          </Button>
                        ) : null}
                        {canReadLeads ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onNavigate(`/leads/${owner.leadId}`)}
                          >
                            Ver cadastro <ExternalLink className="w-3.5 h-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {previousOwners.length > 0 ? (
              <div className="space-y-2">
                <p className="text-caption font-bold uppercase tracking-wider text-muted-foreground">
                  Proprietários Anteriores
                </p>
                <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                  {previousOwners.map((owner) => (
                    <div
                      key={owner.id}
                      className="p-4 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-foreground">{owner.ownerName}</span>
                          <Badge variant="neutral">Anterior</Badge>
                          {owner.percentage !== undefined ? (
                            <Badge variant="outline">{owner.percentage}%</Badge>
                          ) : null}
                          <Badge variant="outline">
                            {OWNER_REASON_LABELS[owner.reason] || owner.reason}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Período: {owner.startedAt ? formatISODateBR(owner.startedAt) : "Início"}
                          {owner.endedAt ? ` até ${formatISODateBR(owner.endedAt)}` : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {owner.dealId && canReadDeals ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => onNavigate(`/esteira/deals/${owner.dealId}`)}
                          >
                            Negócio
                          </Button>
                        ) : null}
                        {canReadLeads ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onNavigate(`/leads/${owner.leadId}`)}
                          >
                            Ver cadastro <ExternalLink className="w-3.5 h-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card p-6 space-y-5">
        <div>
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-primary-500" />
            Corretores que Fizeram o Negócio ({dealBrokers.length})
          </h3>
          <p className="text-xs text-muted-foreground mt-1">
            Corretores participantes em negociações de venda e locação deste imóvel, funções exercidas e rateio.
          </p>
        </div>

        {!canReadDeals && !canReadFinance ? (
          <div className="rounded-xl border border-border bg-muted/40 p-4 text-xs text-muted-foreground">
            Seu perfil não possui acesso aos negócios (<code className="font-mono">deals:read</code>) para listar os corretores participantes.
          </div>
        ) : loadingDeals ? (
          <Skeleton className="h-24 rounded-xl" />
        ) : (dealsError || commissionsError) && dealBrokers.length === 0 ? (
          <LoadError
            title="Não foi possível carregar os corretores envolvidos"
            description="Falha ao consultar negociações ou comissões deste imóvel."
            onRetry={() => {
              if (dealsError) onRetryDeals?.();
              if (commissionsError) onRetryCommissions?.();
            }}
          />
        ) : dealBrokers.length === 0 ? (
          <EmptyState
            icon={Award}
            title="Nenhum negócio com corretores vinculados"
            message="Quando negócios forem conduzidos e fechados neste imóvel, os corretores responsáveis e participantes aparecerão aqui."
            className="p-6"
          />
        ) : (
          <div className="space-y-4">
            {dealsError || commissionsError ? (
              <LoadError
                title="Dados de corretores parcialmente carregados"
                description="Parte das negociações ou comissões falhou ao carregar."
                onRetry={() => {
                  if (dealsError) onRetryDeals?.();
                  if (commissionsError) onRetryCommissions?.();
                }}
              />
            ) : null}
            {dealBrokers.map((group) => {
              const dealLabel = group.displayId || `Negócio #${group.dealId.slice(0, 8)}`;
              const isClosed = group.dealStatus === "CONVERTED";
              return (
                <div key={group.dealId} className="rounded-xl border border-border overflow-hidden">
                  <div className="px-4 py-3 bg-muted/40 border-b border-border flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-foreground">{dealLabel}</span>
                      {group.dealType ? (
                        <Badge variant={group.dealType === "SALE" ? "info" : "pending"}>
                          {group.dealType === "SALE" ? "Venda" : "Locação"}
                        </Badge>
                      ) : null}
                      {group.dealStatus ? (
                        <Badge variant={isClosed ? "success" : "neutral"}>
                          {DEAL_STATUS_LABELS[group.dealStatus] || group.dealStatus}
                        </Badge>
                      ) : null}
                      {group.dealValue ? (
                        <span className="text-xs font-semibold text-foreground">
                          {formatCurrencyAutoBR(group.dealValue)}
                        </span>
                      ) : null}
                    </div>
                    {canReadDeals ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onNavigate(`/esteira/deals/${group.dealId}`)}
                      >
                        Abrir negócio <ExternalLink className="w-3.5 h-3.5" />
                      </Button>
                    ) : null}
                  </div>
                  <div className="divide-y divide-border bg-card">
                    {group.brokers.map((broker) => {
                      const commStatusMeta = broker.commissionStatus
                        ? COMMISSION_STATUS_LABELS[broker.commissionStatus]
                        : undefined;
                      return (
                        <div
                          key={`${group.dealId}-${broker.brokerId}`}
                          className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-foreground">
                              {broker.brokerName}
                            </span>
                            {broker.roles.map((role) => (
                              <Badge
                                key={role}
                                variant={role === "fechamento" ? "success" : role === "responsavel" ? "info" : "neutral"}
                              >
                                {BROKER_ROLE_LABELS[role] || role}
                              </Badge>
                            ))}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            {broker.percentage !== undefined ? (
                              <Badge variant="outline">Participação: {broker.percentage}%</Badge>
                            ) : null}
                            {canReadFinance && broker.commissionAmount !== undefined && broker.commissionAmount > 0 ? (
                              <span className="font-bold text-foreground">
                                Comissão: {formatCurrencyAutoBR(broker.commissionAmount)}
                              </span>
                            ) : null}
                            {commStatusMeta ? (
                              <Badge variant={commStatusMeta.variant}>{commStatusMeta.label}</Badge>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="pt-4 border-t border-border space-y-3">
          <p className="text-caption font-bold uppercase tracking-wider text-muted-foreground">
            Corretores Captadores do Imóvel ({capturingBrokers.length})
          </p>
          {capturingBrokers.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhum corretor captador registrado no imóvel.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {capturingBrokers.map((broker, idx) => (
                <div
                  key={`${broker.id}-${broker.role}-${idx}`}
                  className="rounded-xl border border-border bg-muted/20 px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {resolveBrokerName(broker.id)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {BROKER_ROLE_LABELS[broker.role] || broker.role}
                      {broker.creci ? ` · CRECI ${broker.creci}` : ""}
                      {normalizePropertyTimestamp(broker.capturedAt)
                        ? ` · Desde ${formatISODateBR(broker.capturedAt)}`
                        : ""}
                    </p>
                  </div>
                  {broker.commissionPct !== undefined ? (
                    <Badge variant="outline">{broker.commissionPct}%</Badge>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
