import type { RentalChargeConfig } from "../rentals/types";
import { inspectionService, type Inspection } from "../services/inspection.service";
import { keyService, type Key } from "../services/key.service";
import { rentalChargeConfigService } from "../services/rentalChargeConfig.service";
import { utilityAccountService, type UtilityAccount } from "../services/utilityAccount.service";

export interface ContractOperationalData {
  rentalChargeConfig: RentalChargeConfig | null;
  utilityAccounts: UtilityAccount[];
  entryInspection: Inspection | null;
  propertyKeys?: Key[];
}

export interface FetchContractOperationalParams {
  contractId?: string;
  entryInspectionId?: string;
  propertyId?: string;
  isRentalDeal: boolean;
  canReadCharges: boolean;
  canInspectRentals: boolean;
}

function unwrapList<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  const nested = (res as { data?: unknown } | null)?.data;
  if (Array.isArray(nested)) return nested as T[];
  return [];
}

function unwrapSingle<T>(res: unknown): T | null {
  if (!res || typeof res !== "object") return null;
  const wrapped = res as { data?: T };
  return (wrapped.data ?? res) as T;
}

function pickEntryInspection(items: Inspection[]): Inspection | null {
  const entries = items.filter((item) => /^(entry|entrada)$/i.test((item.type || "").trim()));
  if (entries.length === 0) return null;
  const active = entries.find((item) => !/cancel/i.test(item.status || ""));
  return active ?? entries[0];
}

/**
 * Carrega contexto operacional opcional para preencher variáveis de locação,
 * contas de consumo, vistoria de entrada e chaves do imóvel. Cada consulta é
 * estritamente protegida pela permissão exigida no backend para evitar 403.
 */
export async function fetchContractOperationalData({
  contractId,
  entryInspectionId,
  propertyId,
  isRentalDeal,
  canReadCharges,
  canInspectRentals,
}: FetchContractOperationalParams): Promise<ContractOperationalData> {
  const [rentalChargeConfig, utilityAccounts, entryInspection, propertyKeys] = await Promise.all([
    contractId && isRentalDeal && canReadCharges
      ? rentalChargeConfigService.getByContractId(contractId).catch(() => null)
      : Promise.resolve(null),
    contractId && isRentalDeal && canReadCharges
      ? utilityAccountService.list(contractId).catch(() => [])
      : Promise.resolve<UtilityAccount[]>([]),
    !canInspectRentals
      ? Promise.resolve(null)
      : entryInspectionId
        ? inspectionService
            .getById(entryInspectionId)
            .then((res) => unwrapSingle<Inspection>(res))
            .catch(() => null)
        : isRentalDeal && contractId
          ? inspectionService
              .getAll({ contract_id: contractId, limit: 20 })
              .then((res) => pickEntryInspection(unwrapList<Inspection>(res)))
              .catch(() => null)
          : isRentalDeal && propertyId
            ? inspectionService
                .getAll({ property_id: propertyId, limit: 20 })
                .then((res) => pickEntryInspection(unwrapList<Inspection>(res)))
                .catch(() => null)
            : Promise.resolve(null),
    canInspectRentals && propertyId
      ? keyService
          .getAll({ property_id: propertyId, limit: 100 })
          .then((res) => unwrapList<Key>(res))
          .catch(() => undefined)
      : Promise.resolve(undefined),
  ]);

  return {
    rentalChargeConfig,
    utilityAccounts,
    entryInspection,
    propertyKeys,
  };
}
