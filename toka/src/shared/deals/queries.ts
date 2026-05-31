import { dealService, type DealAuditLogEntry, type DealDTO } from "../../app/services/deal.service";
import { unwrapApiData } from "../../app/services/api";

export const dealsListQueryKey = (limit = 100, offset = 0) => ["deals", limit, offset] as const;
export const dealQueryKey = (id: string) => ["deal", id] as const;
export const dealAuditLogQueryKey = (id: string) => ["deal", id, "audit-log"] as const;

export const fetchDealsList = async (limit = 100, offset = 0): Promise<DealDTO[]> => {
  const res = await dealService.getAll(limit, offset);
  return unwrapApiData<DealDTO[]>(res);
};

export const fetchDeal = async (id: string): Promise<DealDTO> => {
  const res = await dealService.getById(id);
  return unwrapApiData<DealDTO>(res);
};

export const fetchDealAuditLog = async (id: string, limit = 100): Promise<DealAuditLogEntry[]> => {
  const res = await dealService.getAuditLog(id, limit);
  return unwrapApiData<DealAuditLogEntry[]>(res);
};

