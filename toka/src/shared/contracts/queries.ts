import { contractService } from "../services/contract.service";
import { chargeService, type Charge } from "../services/charge.service";
import { transferService, type OwnerTransfer } from "../services/transfer.service";
import type { Contract } from "./types";

export const contractsKeys = {
  all: (tenantId?: string | null) => ["contracts", tenantId ?? "no-tenant"] as const,
  list: (tenantId?: string | null) => ["contracts", tenantId ?? "no-tenant", "list"] as const,
  detail: (id: string, tenantId?: string | null) => ["contracts", tenantId ?? "no-tenant", "detail", id] as const,
  byDeal: (dealId: string, tenantId?: string | null) => ["contracts", tenantId ?? "no-tenant", "by-deal", dealId] as const,
  charges: (contractId: string, tenantId?: string | null, dealId?: string | null) =>
    dealId
      ? (["contracts", tenantId ?? "no-tenant", contractId, "charges", dealId] as const)
      : (["contracts", tenantId ?? "no-tenant", contractId, "charges"] as const),
  transfers: (contractIdOrIds: string | string[], tenantId?: string | null) => {
    const normalized = Array.isArray(contractIdOrIds)
      ? Array.from(new Set(contractIdOrIds.map((id) => id.trim()).filter(Boolean))).sort().join(",")
      : contractIdOrIds;
    return ["contracts", tenantId ?? "no-tenant", normalized, "transfers"] as const;
  },
};

export function matchContractTransfersQuery(
  queryKey: readonly unknown[],
  contractId: string,
  tenantId?: string | null,
): boolean {
  if (
    queryKey[0] !== "contracts" ||
    queryKey[1] !== (tenantId ?? "no-tenant") ||
    queryKey[3] !== "transfers"
  ) {
    return false;
  }
  const rawIds = typeof queryKey[2] === "string" ? queryKey[2] : "";
  return rawIds.split(",").filter(Boolean).includes(contractId);
}

export const fetchContractsList = async (): Promise<Contract[]> => {
  return contractService.getAll();
};

export const fetchContractsByDeal = async (dealId: string): Promise<Contract[]> => {
  return (await contractService.listByDeal(dealId)) ?? [];
};

export const fetchContractCharges = async (contractId: string, dealId?: string): Promise<Charge[]> => {
  if (!dealId) {
    const res = await chargeService.getAll({ contract_id: contractId, limit: 200 });
    return res?.data ?? [];
  }
  const [byContract, byDeal] = await Promise.all([
    chargeService.getAll({ contract_id: contractId, limit: 200 }),
    chargeService.getAll({ deal_id: dealId, limit: 200 }),
  ]);
  const merged = new Map<string, Charge>();
  for (const item of [...(byContract?.data ?? []), ...(byDeal?.data ?? [])]) {
    merged.set(item.id, item);
  }
  return Array.from(merged.values());
};

export const fetchContractTransfers = async (contractIdOrIds: string | string[]): Promise<OwnerTransfer[]> => {
  const ids = Array.from(
    new Set(
      (Array.isArray(contractIdOrIds) ? contractIdOrIds : [contractIdOrIds])
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  );
  if (ids.length === 0) return [];
  if (ids.length === 1) {
    const res = await transferService.getAll({ contract_id: ids[0], limit: 200 });
    return res?.data ?? [];
  }
  const responses = await Promise.all(
    ids.map((id) => transferService.getAll({ contract_id: id, limit: 200 })),
  );
  const byId = new Map<string, OwnerTransfer>();
  for (const res of responses) {
    for (const item of res?.data ?? []) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values());
};
