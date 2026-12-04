import type { Contract } from "../../contracts/types";
import type { Property } from "../../data";
import type { Commission } from "../../services/commission.service";
import type { DealDTO, DealStatus } from "../../services/deal.service";
import type {
  OwnerHistoryEntryDTO,
  PriceHistoryEntryDTO,
  PriceKind,
} from "../../services/property.service";
import { formatCurrencyBRL0, formatMoneyBR } from "../../utils/format";

export type ContractModality = "sale" | "rent" | "other";

export interface PriceKindSummary {
  kind: PriceKind;
  initialAmount: number;
  currentAmount: number;
  totalDeltaAmount: number;
  totalDeltaPct: number | null;
  totalIncreasedAmount: number;
  increasesCount: number;
  totalDecreasedAmount: number;
  decreasesCount: number;
  entries: PriceHistoryEntryDTO[];
}

export interface DealBrokerRoleSummary {
  brokerId: string;
  brokerName: string;
  roles: string[];
  percentage?: number;
  commissionAmount?: number;
  commissionNetAmount?: number;
  commissionStatus?: string;
}

export interface DealBrokersGroup {
  dealId: string;
  displayId?: string;
  dealType?: "SALE" | "RENT";
  dealStatus?: DealStatus;
  dealValue?: number;
  createdAt?: string;
  brokers: DealBrokerRoleSummary[];
}

export interface ResolvedOwnerHistoryItem {
  id: string;
  leadId: string;
  ownerName: string;
  ownerType: string;
  percentage?: number;
  startedAt?: string;
  endedAt?: string;
  isCurrent: boolean;
  reason: string;
  dealId?: string;
  contractId?: string;
}

export function classifyContractModality(contract: Pick<Contract, "type">): ContractModality {
  const normalized = (contract.type || "").trim().toLowerCase();
  if (normalized === "venda" || normalized === "sale" || normalized === "compra" || normalized === "compra_venda") {
    return "sale";
  }
  if (
    normalized === "locacao" ||
    normalized === "locação" ||
    normalized === "rent" ||
    normalized === "aluguel" ||
    normalized === "administracao" ||
    normalized === "administração"
  ) {
    return "rent";
  }
  return "other";
}

export function formatSignedCurrencyDelta(amount: number, fractionDigits: 0 | 2 = 0): string {
  if (!Number.isFinite(amount) || amount === 0) {
    return formatMoneyBR(0, { withSymbol: true, fractionDigits });
  }
  const absFormatted = formatMoneyBR(Math.abs(amount), { withSymbol: true, fractionDigits });
  return amount > 0 ? `+${absFormatted}` : `-${absFormatted}`;
}

export function formatSignedPctDelta(pct?: number | null): string {
  if (pct === undefined || pct === null || !Number.isFinite(pct)) return "—";
  const rounded = Math.abs(pct).toFixed(1).replace(".", ",");
  if (pct > 0.005) return `+${rounded}%`;
  if (pct < -0.005) return `-${rounded}%`;
  return "0,0%";
}

export function safeDateMs(raw?: string | null): number {
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

export function computePriceHistorySummary(
  entries: PriceHistoryEntryDTO[] | undefined,
  kind: PriceKind,
  currentAmount?: number,
  originalAmount?: number,
): PriceKindSummary | null {
  const filtered = (entries || [])
    .filter((entry) => entry && entry.price_kind === kind)
    .slice()
    .sort((a, b) => safeDateMs(a.recorded_at) - safeDateMs(b.recorded_at));

  const safeCurrent = typeof currentAmount === "number" && Number.isFinite(currentAmount) ? currentAmount : 0;
  const safeOriginal = typeof originalAmount === "number" && Number.isFinite(originalAmount) ? originalAmount : 0;

  if (filtered.length === 0) {
    if (safeCurrent <= 0 && safeOriginal <= 0) return null;
    const initial = safeOriginal > 0 ? safeOriginal : safeCurrent;
    const current = safeCurrent > 0 ? safeCurrent : initial;
    const totalDeltaAmount = current - initial;
    const totalDeltaPct = initial > 0 ? (totalDeltaAmount / initial) * 100 : null;
    return {
      kind,
      initialAmount: initial,
      currentAmount: current,
      totalDeltaAmount,
      totalDeltaPct,
      totalIncreasedAmount: totalDeltaAmount > 0 ? totalDeltaAmount : 0,
      increasesCount: totalDeltaAmount > 0 ? 1 : 0,
      totalDecreasedAmount: totalDeltaAmount < 0 ? Math.abs(totalDeltaAmount) : 0,
      decreasesCount: totalDeltaAmount < 0 ? 1 : 0,
      entries: [],
    };
  }

  const first = filtered[0];
  const last = filtered[filtered.length - 1];
  const initialAmount =
    first.previous_amount !== undefined && first.previous_amount !== null && first.previous_amount > 0
      ? first.previous_amount
      : first.new_amount;
  const latestAmount = safeCurrent > 0 ? safeCurrent : last.new_amount;
  const totalDeltaAmount = latestAmount - initialAmount;
  const totalDeltaPct = initialAmount > 0 ? (totalDeltaAmount / initialAmount) * 100 : null;

  let totalIncreasedAmount = 0;
  let increasesCount = 0;
  let totalDecreasedAmount = 0;
  let decreasesCount = 0;

  for (const entry of filtered) {
    const hasPrevious = entry.previous_amount !== undefined && entry.previous_amount !== null && entry.previous_amount > 0;
    if (!hasPrevious) continue;
    if (entry.delta_amount > 0) {
      totalIncreasedAmount += entry.delta_amount;
      increasesCount += 1;
    } else if (entry.delta_amount < 0) {
      totalDecreasedAmount += Math.abs(entry.delta_amount);
      decreasesCount += 1;
    }
  }

  return {
    kind,
    initialAmount,
    currentAmount: latestAmount,
    totalDeltaAmount,
    totalDeltaPct,
    totalIncreasedAmount,
    increasesCount,
    totalDecreasedAmount,
    decreasesCount,
    entries: filtered.slice().reverse(),
  };
}

export function normalizePropertyTimestamp(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("0001-")) return undefined;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime()) || parsed.getUTCFullYear() < 1900) return undefined;
  return trimmed;
}

export function resolveOwnerHistoryEntries(params: {
  ownerHistory?: OwnerHistoryEntryDTO[];
  property: Pick<Property, "id" | "ownerId" | "owners">;
  resolveLeadName: (leadId?: string) => string;
}): ResolvedOwnerHistoryItem[] {
  const { ownerHistory, property, resolveLeadName } = params;
  if (Array.isArray(ownerHistory) && ownerHistory.length > 0) {
    return ownerHistory
      .slice()
      .sort((a, b) => {
        if (a.is_current !== b.is_current) return a.is_current ? -1 : 1;
        return safeDateMs(b.started_at) - safeDateMs(a.started_at);
      })
      .map((entry) => ({
        id: entry.id,
        leadId: entry.lead_id,
        ownerName: (entry.owner_name || "").trim() || resolveLeadName(entry.lead_id),
        ownerType: entry.owner_type || "person",
        percentage: entry.percentage,
        startedAt: normalizePropertyTimestamp(entry.started_at),
        endedAt: normalizePropertyTimestamp(entry.ended_at),
        isCurrent: entry.is_current,
        reason: entry.reason || "initial_capture",
        dealId: entry.deal_id,
        contractId: entry.contract_id,
      }));
  }

  const fallbackOwners =
    property.owners && property.owners.length > 0
      ? property.owners
      : property.ownerId
        ? [{ id: property.ownerId, percentage: 100 }]
        : [];

  return fallbackOwners.map((owner, idx) => ({
    id: `fallback-${owner.id}-${idx}`,
    leadId: owner.id,
    ownerName: resolveLeadName(owner.id),
    ownerType: "person",
    percentage: owner.percentage,
    startedAt: normalizePropertyTimestamp(owner.since),
    isCurrent: true,
    reason: "current_registry",
  }));
}

export function aggregatePropertyDealBrokers(params: {
  deals?: DealDTO[];
  commissions?: Commission[];
  resolveBrokerName: (brokerId?: string) => string;
}): DealBrokersGroup[] {
  const { deals = [], commissions = [], resolveBrokerName } = params;
  const dealsById = new Map<string, DealDTO>();
  for (const deal of deals) {
    if (deal?.id) dealsById.set(deal.id, deal);
  }

  const commissionsByDeal = new Map<string, Commission[]>();
  for (const comm of commissions) {
    if (!comm?.deal_id) continue;
    const list = commissionsByDeal.get(comm.deal_id) || [];
    list.push(comm);
    commissionsByDeal.set(comm.deal_id, list);
  }

  const allDealIds = Array.from(new Set([...dealsById.keys(), ...commissionsByDeal.keys()]));
  const groups: DealBrokersGroup[] = [];

  for (const dealId of allDealIds) {
    const deal = dealsById.get(dealId);
    const dealComms = commissionsByDeal.get(dealId) || [];
    const byBroker = new Map<string, DealBrokerRoleSummary>();

    const upsertBroker = (brokerId: string, role?: string) => {
      const cleanId = (brokerId || "").trim();
      if (!cleanId) return null;
      let current = byBroker.get(cleanId);
      if (!current) {
        current = {
          brokerId: cleanId,
          brokerName: resolveBrokerName(cleanId),
          roles: [],
        };
        byBroker.set(cleanId, current);
      }
      if (role && !current.roles.includes(role)) {
        current.roles.push(role);
      }
      return current;
    };

    for (const part of deal?.broker_participations || []) {
      const entry = upsertBroker(part.broker_id, part.role);
      if (entry && part.percentage !== undefined && entry.percentage === undefined) {
        entry.percentage = part.percentage;
      }
    }

    if (deal?.broker_id) {
      upsertBroker(deal.broker_id, "responsavel");
    }

    for (const comm of dealComms) {
      const entry = upsertBroker(comm.broker_id, comm.role || "fechamento");
      if (!entry) continue;
      if (comm.percentage !== undefined && comm.percentage > 0) {
        entry.percentage = comm.percentage;
      }
      const amt = comm.amount || 0;
      const net = comm.net_amount && comm.net_amount > 0 ? comm.net_amount : amt;
      entry.commissionAmount = (entry.commissionAmount || 0) + amt;
      entry.commissionNetAmount = (entry.commissionNetAmount || 0) + net;
      entry.commissionStatus = comm.status;
    }

    const brokers = Array.from(byBroker.values()).sort((a, b) => {
      const aClosing = a.roles.includes("fechamento") ? 1 : 0;
      const bClosing = b.roles.includes("fechamento") ? 1 : 0;
      if (aClosing !== bClosing) return bClosing - aClosing;
      return (b.commissionAmount || 0) - (a.commissionAmount || 0);
    });

    if (brokers.length === 0) continue;

    groups.push({
      dealId,
      displayId: deal?.display_id,
      dealType: deal?.type,
      dealStatus: deal?.status,
      dealValue: deal?.value,
      createdAt: deal?.created_at,
      brokers,
    });
  }

  return groups.sort((a, b) => safeDateMs(b.createdAt) - safeDateMs(a.createdAt));
}

export function formatPropertyAmountBRL0(amount?: number | null): string {
  return formatCurrencyBRL0(amount ?? 0);
}
