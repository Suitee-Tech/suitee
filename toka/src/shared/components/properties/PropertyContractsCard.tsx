import { useMemo, useState } from "react";
import { Briefcase, Building2, ExternalLink, FileCheck2, KeyRound, RotateCcw } from "lucide-react";
import type { Contract } from "../../contracts/types";
import { classifyContractModality, safeDateMs } from "../../lib/properties/resources";
import type { DealDTO } from "../../services/deal.service";
import type { RentalDTO } from "../../services/rental.service";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/EmptyState";
import { LoadError } from "../../ui/load-error";
import { Skeleton } from "../../ui/skeleton";
import { formatCurrencyAutoBR, formatISODateBR } from "../../utils/format";

interface PropertyContractsCardProps {
  contracts: Contract[];
  rentals: RentalDTO[];
  deals: DealDTO[];
  canReadContracts: boolean;
  canReadRentals: boolean;
  canReadDeals: boolean;
  loadingContracts: boolean;
  loadingRentals: boolean;
  loadingDeals: boolean;
  contractsError: boolean;
  rentalsError: boolean;
  dealsError: boolean;
  onRetryContracts: () => void;
  onRetryRentals: () => void;
  onRetryDeals: () => void;
  resolveLeadName: (leadId?: string) => string;
  resolveBrokerName: (brokerId?: string) => string;
  onNavigate: (path: string) => void;
}

type ModalityFilter = "all" | "sale" | "rent";

const CONTRACT_STATUS_META: Record<
  string,
  { label: string; variant: "success" | "warning" | "pending" | "critical" | "info" | "neutral" }
> = {
  DRAFT: { label: "Rascunho", variant: "neutral" },
  PENDING_SIGNATURE: { label: "Aguardando assinatura", variant: "pending" },
  PARTIALLY_SIGNED: { label: "Parcialmente assinado", variant: "warning" },
  SIGNED: { label: "Assinado", variant: "success" },
  ACTIVE: { label: "Ativo", variant: "success" },
  SUPERSEDED: { label: "Substituído", variant: "neutral" },
  EXPIRED: { label: "Expirado", variant: "neutral" },
  TERMINATED: { label: "Rescindido", variant: "critical" },
};

const DEAL_STATUS_META: Record<
  string,
  { label: string; variant: "success" | "warning" | "pending" | "critical" | "info" | "neutral" }
> = {
  NEGOTIATION: { label: "Em Negociação", variant: "info" },
  PROPOSAL: { label: "Proposta", variant: "warning" },
  ANALYSIS: { label: "Análise", variant: "pending" },
  CONTRACT: { label: "Em Contrato", variant: "info" },
  CONVERTED: { label: "Concluído", variant: "success" },
  CANCELLED: { label: "Cancelado", variant: "critical" },
};

const RENTAL_STATUS_META: Record<
  string,
  { label: string; variant: "success" | "warning" | "critical" | "neutral" }
> = {
  ACTIVE: { label: "Locação ativa", variant: "success" },
  ENDED: { label: "Encerrada", variant: "neutral" },
  RESCINDED: { label: "Rescindida", variant: "critical" },
};

export function PropertyContractsCard({
  contracts,
  rentals,
  deals,
  canReadContracts,
  canReadRentals,
  canReadDeals,
  loadingContracts,
  loadingRentals,
  loadingDeals,
  contractsError,
  rentalsError,
  dealsError,
  onRetryContracts,
  onRetryRentals,
  onRetryDeals,
  resolveLeadName,
  resolveBrokerName,
  onNavigate,
}: PropertyContractsCardProps) {
  const [filter, setFilter] = useState<ModalityFilter>("all");

  const rentalByContractId = useMemo(() => {
    const map = new Map<string, RentalDTO>();
    for (const r of rentals) {
      if (r.contract_id) map.set(r.contract_id, r);
    }
    return map;
  }, [rentals]);

  const saleContractsCount = useMemo(
    () => contracts.filter((c) => classifyContractModality(c) === "sale").length,
    [contracts],
  );
  const rentContractsCount = useMemo(
    () => contracts.filter((c) => classifyContractModality(c) === "rent").length,
    [contracts],
  );

  const filteredContracts = useMemo(() => {
    if (filter === "all") return contracts;
    return contracts.filter((c) => classifyContractModality(c) === filter);
  }, [contracts, filter]);

  const sortedDeals = useMemo(
    () => deals.slice().sort((a, b) => safeDateMs(b.created_at) - safeDateMs(a.created_at)),
    [deals],
  );

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-border bg-card p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-primary-500" />
              Contratos do Imóvel (Compra e Locação)
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Histórico completo de contratos de venda e locação celebrados para este imóvel.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={filter === "all" ? "default" : "outline"}
              onClick={() => setFilter("all")}
            >
              Todos ({contracts.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filter === "sale" ? "default" : "outline"}
              onClick={() => setFilter("sale")}
            >
              Compra e Venda ({saleContractsCount})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filter === "rent" ? "default" : "outline"}
              onClick={() => setFilter("rent")}
            >
              Locação ({rentContractsCount})
            </Button>
          </div>
        </div>

        {!canReadContracts ? (
          <div className="rounded-xl border border-border bg-muted/40 p-4 text-xs text-muted-foreground">
            Seu perfil não possui permissão de leitura para contratos (<code className="font-mono">contracts:read</code>).
          </div>
        ) : loadingContracts ? (
          <div className="space-y-2.5" aria-busy="true">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
          </div>
        ) : contractsError ? (
          <LoadError
            title="Não foi possível carregar os contratos"
            description="Falha ao consultar contratos deste imóvel."
            onRetry={onRetryContracts}
          />
        ) : filteredContracts.length === 0 ? (
          <EmptyState
            icon={FileCheck2}
            title={filter === "all" ? "Nenhum contrato registrado" : "Nenhum contrato nesta modalidade"}
            message="Quando contratos de venda ou locação forem gerados para este imóvel, eles aparecerão aqui."
            className="p-6"
          />
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {filteredContracts.map((contract) => {
              const modality = classifyContractModality(contract);
              const statusMeta = CONTRACT_STATUS_META[contract.status] ?? {
                label: contract.status,
                variant: "neutral" as const,
              };
              const linkedRental = rentalByContractId.get(contract.id);
              const resolvedFromLead = contract.customer_id ? resolveLeadName(contract.customer_id) : "";
              const clientName =
                (resolvedFromLead && !resolvedFromLead.startsWith("Cadastro #") ? resolvedFromLead : "") ||
                contract.client ||
                resolvedFromLead ||
                "Cliente não identificado";
              const startText = formatISODateBR(contract.start_date);
              const endText = formatISODateBR(contract.end_date);

              return (
                <div
                  key={contract.id}
                  className="p-4 bg-card hover:bg-muted/30 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-foreground">
                        {contract.display_id || `Contrato #${contract.id.slice(0, 8)}`}
                      </span>
                      <Badge variant={modality === "sale" ? "info" : modality === "rent" ? "pending" : "neutral"}>
                        {modality === "sale" ? "Compra e Venda" : modality === "rent" ? "Locação" : "Contrato"}
                      </Badge>
                      <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        Parte / Cliente: <strong className="text-foreground font-semibold">{clientName}</strong>
                      </span>
                      {contract.value !== undefined && contract.value > 0 ? (
                        <span>
                          Valor: <strong className="text-foreground font-semibold">{formatCurrencyAutoBR(contract.value)}</strong>
                        </span>
                      ) : null}
                      {startText ? (
                        <span>
                          Vigência: {startText}
                          {endText ? ` até ${endText}` : ""}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {linkedRental && canReadRentals ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onNavigate(`/locacao/${linkedRental.id}`)}
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        Ver locação
                      </Button>
                    ) : null}
                    {contract.deal_id && canReadDeals ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onNavigate(`/esteira/deals/${contract.deal_id}`)}
                      >
                        Negócio
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onNavigate(`/contratos/${contract.id}`)}
                    >
                      Abrir contrato <ExternalLink className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {canReadRentals && (loadingRentals || rentalsError || rentals.length > 0) ? (
        <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-primary-500" />
                Locações e Administração ({rentals.length})
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                Registros de locação mensal ativos ou encerrados vinculados ao imóvel.
              </p>
            </div>
            {rentalsError ? (
              <Button type="button" variant="ghost" size="sm" onClick={onRetryRentals}>
                <RotateCcw className="w-3.5 h-3.5" /> Tentar novamente
              </Button>
            ) : null}
          </div>

          {loadingRentals ? (
            <Skeleton className="h-16 rounded-xl" />
          ) : rentalsError ? (
            <LoadError
              title="Erro ao carregar locações"
              description="Não foi possível carregar as locações deste imóvel."
              onRetry={onRetryRentals}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {rentals.map((rental) => {
                const statusMeta = RENTAL_STATUS_META[rental.status] ?? {
                  label: rental.status,
                  variant: "neutral" as const,
                };
                return (
                  <div
                    key={rental.id}
                    className="rounded-xl border border-border bg-muted/20 p-4 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-foreground">
                          {formatCurrencyAutoBR((rental.monthly_value_cents || 0) / 100)}/mês
                        </span>
                        <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground truncate">
                        Inquilino: <strong className="text-foreground">{resolveLeadName(rental.tenant_lead_id)}</strong>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Período: {formatISODateBR(rental.start_date)} até {formatISODateBR(rental.end_date)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onNavigate(`/locacao/${rental.id}`)}
                    >
                      Detalhes <ExternalLink className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-primary-500" />
              Negócios na Esteira ({sortedDeals.length})
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Propostas, negociações em andamento e negócios fechados vinculados ao imóvel.
            </p>
          </div>
          {dealsError ? (
            <Button type="button" variant="ghost" size="sm" onClick={onRetryDeals}>
              <RotateCcw className="w-3.5 h-3.5" /> Tentar novamente
            </Button>
          ) : null}
        </div>

        {!canReadDeals ? (
          <div className="rounded-xl border border-border bg-muted/40 p-4 text-xs text-muted-foreground">
            Seu perfil não possui permissão para visualizar negócios (<code className="font-mono">deals:read</code>).
          </div>
        ) : loadingDeals ? (
          <Skeleton className="h-16 rounded-xl" />
        ) : dealsError ? (
          <LoadError
            title="Não foi possível carregar os negócios"
            description="Falha ao consultar negociações deste imóvel."
            onRetry={onRetryDeals}
          />
        ) : sortedDeals.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="Nenhum negócio iniciado"
            message="Negociações criadas na Esteira Digital para este imóvel aparecerão aqui."
            className="p-6"
          />
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {sortedDeals.map((deal) => {
              const statusMeta = DEAL_STATUS_META[deal.status] ?? {
                label: deal.status,
                variant: "neutral" as const,
              };
              const isSale = deal.type === "SALE";
              return (
                <div
                  key={deal.id}
                  className="p-4 bg-card hover:bg-muted/30 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-foreground">
                        {deal.display_id || `Negócio #${deal.id.slice(0, 8)}`}
                      </span>
                      <Badge variant={isSale ? "info" : "pending"}>{isSale ? "Venda" : "Locação"}</Badge>
                      <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        Cliente: <strong className="text-foreground">{resolveLeadName(deal.customer_id)}</strong>
                      </span>
                      <span>
                        Corretor principal: <strong className="text-foreground">{resolveBrokerName(deal.broker_id)}</strong>
                      </span>
                      <span>
                        Valor: <strong className="text-foreground">{formatCurrencyAutoBR(deal.value)}</strong>
                      </span>
                      {deal.created_at ? <span>Criado em {formatISODateBR(deal.created_at)}</span> : null}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onNavigate(`/esteira/deals/${deal.id}`)}
                  >
                    Abrir negócio <ExternalLink className="w-3.5 h-3.5" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
