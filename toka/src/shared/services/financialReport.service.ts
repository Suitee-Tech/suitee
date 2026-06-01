import api from './api';

export interface CategoryBucket {
  category: string;
  count: number;
  total_cents: number;
}

export interface DREReport {
  tenant_id: string;
  from: string;
  to: string;
  generated_at: string;
  revenue: CategoryBucket[];
  expense: CategoryBucket[];
  net_cents: number;
}

export type CashFlowGranularity = 'day' | 'week' | 'month';

export interface CashFlowEntry {
  period: string;
  inflow_cents: number;
  outflow_cents: number;
  net_cents: number;
}

export interface CashFlowReport {
  tenant_id: string;
  from: string;
  to: string;
  granularity: CashFlowGranularity;
  generated_at: string;
  entries: CashFlowEntry[];
}

export interface KPIs {
  tenant_id: string;
  generated_at: string;
  revenue_month_cents: number;
  revenue_last_30_cents: number;
  receivable_cents: number;
  overdue_cents: number;
  overdue_count: number;
  delinquency_pct: number;
  average_ticket_cents: number;
  active_contract_count: number;
  commission_paid_month_cents: number;
}

interface DateRange {
  from: string;
  to: string;
}

class FinancialReportService {
  private readonly baseUrl = '/reports/financial';

  async kpis(): Promise<KPIs> {
    const res = await api.get<{ data: KPIs }>(`${this.baseUrl}/kpis`);
    return res.data?.data;
  }

  async dre(range: DateRange): Promise<DREReport> {
    const res = await api.get<{ data: DREReport }>(`${this.baseUrl}/dre`, {
      params: range,
    });
    return res.data?.data;
  }

  async cashflow(
    range: DateRange,
    granularity: CashFlowGranularity = 'day',
  ): Promise<CashFlowReport> {
    const res = await api.get<{ data: CashFlowReport }>(
      `${this.baseUrl}/cashflow`,
      {
        params: { ...range, granularity },
      },
    );
    return res.data?.data;
  }
}

export const financialReportService = new FinancialReportService();

