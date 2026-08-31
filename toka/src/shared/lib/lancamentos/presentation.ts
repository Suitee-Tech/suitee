import type { Contract } from "../../contracts/types";
import type { Lead, Property } from "../../data";
import type { Agent } from "../../types/agent";
import type { Charge } from "../../services/charge.service";
import type { Commission } from "../../services/commission.service";
import type { OwnerTransfer } from "../../services/transfer.service";
import type { TransactionDTO } from "../../services/transaction.service";

import type { Lancamento, LancamentoStatus } from "./types";

export interface LancamentoPresentationContext {
  contracts?: Contract[];
  properties?: Property[];
  leads?: Lead[];
  agents?: Agent[];
}

export interface EconomicOperationBreakdown {
  gross: number;
  ownerPayable: number;
  commissionPayable: number;
  partnerPayable: number;
  agencyRevenue: number;
  discounts: number;
  availableToOwner?: number;
}

export interface EconomicOperation {
  key: string;
  title: string;
  subtitle?: string;
  items: Lancamento[];
  primary: Lancamento;
  latestAt: string;
  amount: number;
  openCount: number;
  divergenceCount: number;
  breakdown?: EconomicOperationBreakdown;
}

const OPEN_STATUSES = new Set<LancamentoStatus>(["pendente", "aprovado", "parcial", "vencido"]);

const ROLE_LABELS: Record<string, string> = {
  captador: "Captação",
  co_captador: "Co-captação",
  visitador: "Visitas",
  atendente: "Atendimento",
  fechamento: "Fechamento",
  imobiliaria: "Imobiliária",
};

function clean(value?: string): string | undefined {
  const next = value?.trim();
  return next || undefined;
}

function includesAny(value: string | undefined, needles: string[]): boolean {
  const normalized = value?.toLocaleLowerCase("pt-BR") ?? "";
  return needles.some((needle) => normalized.includes(needle));
}

function contractFlow(contract?: Contract): "sale" | "rent" | undefined {
  if (includesAny(contract?.type, ["sale", "venda", "compra"])) return "sale";
  if (includesAny(contract?.type, ["rent", "loca", "aluguel"])) return "rent";
  return undefined;
}

function contractIdOf(lancamento: Lancamento, contracts: Contract[]): string | undefined {
  if (lancamento.kind === "charge") return (lancamento.source as Charge).contract_id;
  if (lancamento.kind === "commission") {
    const commission = lancamento.source as Commission;
    return commission.contract_id || contracts.find((contract) => contract.deal_id === commission.deal_id)?.id;
  }
  if (lancamento.kind === "transfer") return (lancamento.source as OwnerTransfer).contract_id;
  if (lancamento.kind === "transaction") return (lancamento.source as TransactionDTO).contract_id || undefined;
  return lancamento.origin.entity_kind === "contract" ? lancamento.origin.entity_id : undefined;
}

function propertyIdOf(lancamento: Lancamento, contract?: Contract): string | undefined {
  if (lancamento.kind === "charge") return (lancamento.source as Charge).property_id || contract?.property_id;
  if (lancamento.kind === "transfer") return (lancamento.source as OwnerTransfer).property_id || contract?.property_id;
  return contract?.property_id;
}

function referenceMonthOf(lancamento: Lancamento): string | undefined {
  if (lancamento.kind === "charge") return clean((lancamento.source as Charge).reference_month);
  if (lancamento.kind === "transfer") return clean((lancamento.source as OwnerTransfer).reference_month);
  if (lancamento.kind === "transaction") return clean((lancamento.source as TransactionDTO).month);
  return undefined;
}

function flowOf(lancamento: Lancamento, contract?: Contract): "sale" | "rent" | string | undefined {
  if (lancamento.kind === "transfer") {
    const transfer = lancamento.source as OwnerTransfer;
    return transfer.economic_breakdown?.flow || transfer.settlement_type || contractFlow(contract);
  }
  if (lancamento.kind === "transaction") {
    return (lancamento.source as TransactionDTO).economic_breakdown?.flow || contractFlow(contract);
  }
  return contractFlow(contract);
}

function shortContract(contract?: Contract, fallback?: string): string | undefined {
  const displayId = clean(contract?.display_id);
  if (displayId) return displayId;
  const id = clean(contract?.id) || clean(fallback);
  return id ? `#${id.slice(0, 8)}` : undefined;
}

function partyById(id: string | undefined, leads: Lead[]): Lead | undefined {
  return id ? leads.find((lead) => lead.id === id || lead.accountId === id) : undefined;
}

function partyByName(name: string | undefined, leads: Lead[], agents: Agent[]): Lead | Agent | undefined {
  const normalized = name?.trim().toLocaleLowerCase("pt-BR");
  if (!normalized) return undefined;
  return (
    leads.find((lead) => lead.id === name || lead.name.trim().toLocaleLowerCase("pt-BR") === normalized) ||
    agents.find((agent) => agent.id === name || agent.name.trim().toLocaleLowerCase("pt-BR") === normalized)
  );
}

function operationKey(
  lancamento: Lancamento,
  contractId: string | undefined,
  flow: string | undefined,
  referenceMonth: string | undefined,
): string {
  // Contrato + fluxo representam a origem econômica autoritativa. O
  // operation_id identifica o lote de escrituração e não deve dividir a venda
  // em outro cartão separado das obrigações geradas no mesmo evento.
  if (contractId && flow === "sale") return `contract:${contractId}:sale`;
  if (contractId && flow === "rent" && referenceMonth) return `contract:${contractId}:rent:${referenceMonth}`;
  if (lancamento.kind === "transaction") {
    const transaction = lancamento.source as TransactionDTO;
    if (transaction.operation_id) return `batch:${transaction.operation_id}`;
  }
  if (lancamento.kind === "commission") {
    const commission = lancamento.source as Commission;
    if (contractId) return `contract:${contractId}:commission`;
    if (commission.deal_id) return `deal:${commission.deal_id}:commission`;
  }
  if (contractId && referenceMonth) return `contract:${contractId}:${referenceMonth}`;
  return `${lancamento.kind}:${lancamento.id}`;
}

function operationTitle(flow: string | undefined, propertyTitle: string | undefined, lancamento: Lancamento): string {
  const subject = propertyTitle || lancamento.origin.label || lancamento.counterparty.label;
  if (flow === "sale") return `Venda · ${subject}`;
  if (flow === "rent") return `Locação · ${subject}`;
  if (lancamento.kind === "commission") return `Comissões · ${subject}`;
  if (lancamento.kind === "transaction" && lancamento.kind_data.manual) return lancamento.counterparty.label;
  return subject;
}

/** Resolve nomes e relações já carregados no app, sem alterar a linha de origem. */
export function enrichLancamentos(
  lancamentos: Lancamento[],
  context: LancamentoPresentationContext,
): Lancamento[] {
  const contracts = context.contracts ?? [];
  const properties = context.properties ?? [];
  const leads = context.leads ?? [];
  const agents = context.agents ?? [];

  return lancamentos.map((lancamento) => {
    const contractId = contractIdOf(lancamento, contracts);
    const contract = contracts.find((item) => item.id === contractId);
    const propertyId = propertyIdOf(lancamento, contract);
    const property = properties.find((item) => item.id === propertyId);
    const propertyTitle = clean(property?.title) || clean(contract?.property_title);
    const referenceMonth = referenceMonthOf(lancamento);
    const flow = flowOf(lancamento, contract);
    const contractLabel = shortContract(contract, contractId);
    const subtitle = [contractLabel ? `Contrato ${contractLabel}` : undefined, clean(contract?.client), referenceMonth ? `Competência ${referenceMonth}` : undefined]
      .filter(Boolean)
      .join(" · ") || undefined;

    let counterparty = lancamento.counterparty;
    if (lancamento.kind === "charge") {
      const charge = lancamento.source as Charge;
      const tenant = partyById(charge.tenant_party_id, leads);
      counterparty = {
        ...counterparty,
        id: tenant?.id || charge.tenant_party_id || counterparty.id,
        label: clean(tenant?.name) || clean(contract?.client) || counterparty.label,
      };
    } else if (lancamento.kind === "commission") {
      const commission = lancamento.source as Commission;
      const agent = agents.find((item) => item.id === commission.broker_id);
      const lead = partyById(commission.broker_id, leads);
      const role = commission.role ? ROLE_LABELS[commission.role] || commission.role : undefined;
      counterparty = {
        ...counterparty,
        label: clean(agent?.name) || clean(lead?.name) || (role ? `Corretor · ${role}` : counterparty.label),
      };
    } else if (lancamento.kind === "transfer") {
      const transfer = lancamento.source as OwnerTransfer;
      const owner = partyById(transfer.owner_id, leads);
      counterparty = { ...counterparty, id: owner?.id || transfer.owner_id, label: clean(owner?.name) || counterparty.label };
    } else if (lancamento.kind === "transaction") {
      const transaction = lancamento.source as TransactionDTO;
      const party = partyByName(transaction.payer_name, leads, agents);
      counterparty = {
        ...counterparty,
        id: party?.id,
        label: clean((party as Lead | Agent | undefined)?.name) || counterparty.label,
      };
    }

    const title = operationTitle(flow, propertyTitle, { ...lancamento, counterparty });
    const originLabel = flow === "sale"
      ? `Venda${propertyTitle ? ` · ${propertyTitle}` : ""}`
      : flow === "rent"
        ? `Locação${propertyTitle ? ` · ${propertyTitle}` : ""}${referenceMonth ? ` · ${referenceMonth}` : ""}`
        : propertyTitle
          ? `${propertyTitle}${contractLabel ? ` · Contrato ${contractLabel}` : ""}`
          : lancamento.origin.label;

    return {
      ...lancamento,
      counterparty,
      origin: { ...lancamento.origin, entity_id: contractId || lancamento.origin.entity_id, label: originLabel },
      presentation: {
        operation_key: operationKey(lancamento, contractId, flow, referenceMonth),
        operation_title: title,
        operation_subtitle: subtitle,
        contract_id: contractId,
        property_title: propertyTitle,
        reference_month: referenceMonth,
        flow,
      },
    };
  });
}

function safeTime(value?: string): number {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

function statusPriority(status: LancamentoStatus): number {
  if (status === "vencido") return 0;
  if (status === "pendente" || status === "parcial") return 1;
  if (status === "aprovado") return 2;
  return 3;
}

/** Ordenação operacional: urgências primeiro; histórico recente depois. */
export function sortLancamentosForOperations(lancamentos: Lancamento[]): Lancamento[] {
  return [...lancamentos].sort((left, right) => {
    const priority = statusPriority(left.status) - statusPriority(right.status);
    if (priority !== 0) return priority;
    const leftOpen = OPEN_STATUSES.has(left.status);
    const rightOpen = OPEN_STATUSES.has(right.status);
    if (leftOpen || rightOpen) {
      const leftDue = left.due_at ? safeTime(left.due_at) : Number.POSITIVE_INFINITY;
      const rightDue = right.due_at ? safeTime(right.due_at) : Number.POSITIVE_INFINITY;
      const due = leftDue - rightDue;
      if (due !== 0) return due;
    }
    const recency = safeTime(right.settled_at || right.updated_at || right.created_at) - safeTime(left.settled_at || left.updated_at || left.created_at);
    return recency || `${left.kind}:${left.id}`.localeCompare(`${right.kind}:${right.id}`);
  });
}

function breakdownOf(items: Lancamento[]): EconomicOperationBreakdown | undefined {
  const transaction = items.find(
    (item) => item.kind === "transaction" && item.kind_data.economic_breakdown,
  );
  if (transaction?.kind === "transaction" && transaction.kind_data.economic_breakdown) {
    const value = transaction.kind_data.economic_breakdown;
    return {
      gross: value.gross_cents / 100,
      ownerPayable: value.owner_payable_cents / 100,
      commissionPayable: value.commission_payable_cents / 100,
      partnerPayable: value.partner_payable_cents / 100,
      agencyRevenue: value.agency_retained_cents / 100,
      discounts: value.discount_cents / 100,
    };
  }

  const transfer = items.find((item) => item.kind === "transfer" && item.kind_data.economic_breakdown);
  if (transfer?.kind === "transfer" && transfer.kind_data.economic_breakdown) {
    const value = transfer.kind_data.economic_breakdown;
    return {
      gross: value.gross_cents / 100,
      ownerPayable: value.owner_payable_cents / 100,
      commissionPayable: value.commission_payable_cents / 100,
      partnerPayable: value.partner_payable_cents / 100,
      agencyRevenue: (value.agency_revenue_cents || value.agency_retained_cents) / 100,
      discounts: value.discount_cents / 100,
      availableToOwner: value.available_cents / 100,
    };
  }
  return undefined;
}

export function groupEconomicOperations(lancamentos: Lancamento[]): EconomicOperation[] {
  const groups = new Map<string, Lancamento[]>();
  for (const lancamento of sortLancamentosForOperations(lancamentos)) {
    const key = lancamento.presentation?.operation_key || `${lancamento.kind}:${lancamento.id}`;
    const group = groups.get(key) ?? [];
    group.push(lancamento);
    groups.set(key, group);
  }

  return Array.from(groups, ([key, items]) => {
    const primary = items.find((item) => item.kind === "transaction" && item.kind_data.economic_breakdown) || items[0];
    const breakdown = breakdownOf(items);
    const latestAt = items.reduce((latest, item) => {
      const candidate = item.settled_at || item.updated_at || item.created_at;
      return safeTime(candidate) > safeTime(latest) ? candidate : latest;
    }, primary.updated_at || primary.created_at);
    return {
      key,
      title: primary.presentation?.operation_title || primary.origin.label || primary.counterparty.label,
      subtitle: primary.presentation?.operation_subtitle,
      items,
      primary,
      latestAt,
      amount: breakdown?.gross ?? primary.amount,
      openCount: items.filter((item) => OPEN_STATUSES.has(item.status)).length,
      divergenceCount: items.filter((item) => item.timeline_summary.divergence_flag).length,
      breakdown,
    };
  }).sort((left, right) => {
    const leftUrgent = left.items.some((item) => item.status === "vencido") ? 0 : left.openCount > 0 ? 1 : 2;
    const rightUrgent = right.items.some((item) => item.status === "vencido") ? 0 : right.openCount > 0 ? 1 : 2;
    return leftUrgent - rightUrgent || safeTime(right.latestAt) - safeTime(left.latestAt) || left.key.localeCompare(right.key);
  });
}
