import api from "./api";

export interface BusinessHoursDTO {
  timezone?: string;
  windows?: Record<string, { start: string; end: string }>;
}

export interface BrokerDTO {
  id: string;
  name: string;
  role: string;
  email?: string;
  phone?: string;
  creci?: string;
  avatar?: string;
  active: boolean;
  max_active_leads?: number;
  specialties?: string[];
  regions?: string[];
  weight?: number;
  is_priority?: boolean;
  paused?: boolean;
  business_hours?: BusinessHoursDTO;
  tenant_id: string;
  created_at: string;
  updated_at: string;
}

export interface CreateBrokerDTO {
  id?: string;
  name: string;
  role: string;
  email?: string;
  phone?: string;
  creci?: string;
  avatar?: string;
  active?: boolean;
  max_active_leads?: number;
  specialties?: string[];
  regions?: string[];
  weight?: number;
  is_priority?: boolean;
  paused?: boolean;
  business_hours?: BusinessHoursDTO;
}

export interface UpdateBrokerDTO {
  name?: string;
  role?: string;
  email?: string;
  phone?: string;
  creci?: string;
  avatar?: string;
  active?: boolean;
  max_active_leads?: number;
  specialties?: string[];
  regions?: string[];
  weight?: number;
  is_priority?: boolean;
  paused?: boolean;
  business_hours?: BusinessHoursDTO;
}

class BrokerService {
  private readonly baseUrl = "/brokers";

  async getAll() {
    const pageLimit = 200;
    const firstRes = await api.get<{ data: BrokerDTO[]; meta?: { total?: number } }>(this.baseUrl, {
      params: { limit: pageLimit, offset: 0 },
    });
    const items = [...(firstRes.data?.data ?? [])];
    const total = typeof firstRes.data?.meta?.total === "number" ? firstRes.data.meta.total : items.length;
    let offset = items.length;
    while (offset < total && offset < 2000) {
      const nextRes = await api.get<{ data: BrokerDTO[] }>(this.baseUrl, {
        params: { limit: pageLimit, offset },
      });
      const nextItems = nextRes.data?.data ?? [];
      if (nextItems.length === 0) break;
      items.push(...nextItems);
      offset += nextItems.length;
    }
    return {
      ...firstRes,
      data: {
        ...firstRes.data,
        data: items,
      },
    };
  }

  async getById(id: string) {
    return api.get<{ data: BrokerDTO }>(`${this.baseUrl}/${id}`);
  }

  async getMyBroker(options?: { optional?: boolean }) {
    return api.get<{ data: BrokerDTO | null }>(
      `${this.baseUrl}/me`,
      options?.optional ? { params: { optional: "1" } } : undefined,
    );
  }

  async getPerformance(id: string) {
    return api.get<{ data: { sales_volume: number; active_leads: number; conversion_rate: number } }>(
      `${this.baseUrl}/${id}/performance`,
    );
  }

  async create(data: CreateBrokerDTO) {
    return api.post<{ data: BrokerDTO }>(this.baseUrl, data);
  }

  async update(id: string, data: UpdateBrokerDTO) {
    return api.put<{ data: BrokerDTO }>(`${this.baseUrl}/${id}`, data);
  }

  async updateMyQualification(
    data: Pick<UpdateBrokerDTO, "phone" | "creci" | "specialties" | "regions" | "business_hours">,
  ) {
    return api.patch<{ data: BrokerDTO }>(`${this.baseUrl}/me/qualification`, data);
  }

  async delete(id: string) {
    return api.delete(`${this.baseUrl}/${id}`);
  }
}

export const brokerService = new BrokerService();
