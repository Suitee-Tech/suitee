import { dealService, type DealDTO } from "../services/deal.service";
import { unwrapApiData } from "../services/api";

export const dealsListQueryKey = (limit = 100, offset = 0) => ["deals", limit, offset] as const;
export const dealQueryKey = (id: string) => ["deal", id] as const;

export const fetchDealsList = async (limit = 100, offset = 0): Promise<DealDTO[]> => {
  const res = await dealService.getAll(limit, offset);
  return unwrapApiData<DealDTO[]>(res);
};

export const fetchDeal = async (id: string): Promise<DealDTO> => {
  const res = await dealService.getById(id);
  return unwrapApiData<DealDTO>(res);
};

