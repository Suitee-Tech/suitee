import api, { unwrapApiData } from './api';

/**
 * KPIs de inadimplência calculados no SERVIDOR (`GET /delinquency/stats` e
 * `GET /delinquency/dashboard`). Espelha `charge.DelinquencyStats` do
 * toca-financial — a tela nunca soma a lista paginada para produzir KPI.
 */
export interface DelinquencyStats {
  total_overdue: number;
  total_debt_amount: number;
  average_debt_amount: number;
  average_days_overdue: number;
  active_collections: number;
  recovery_rate: number;
}

/** Faixa do relatório de aging — espelha `charge.AgingBucket`. */
export interface AgingBucket {
  label: string;
  min_days: number;
  max_days: number;
  count: number;
  total_debt: number;
}

/** Estatísticas por status do caso — espelha `collection.CollectionStats`. */
export interface CollectionStats {
  active: number;
  negotiated: number;
  guarantee_activated: number;
  judicial: number;
  resolved: number;
  total_debt: number;
  recovered_amount: number;
}

export interface DelinquencyDashboard {
  stats: DelinquencyStats | null;
  aging_report: AgingBucket[] | null;
  collection_stats: CollectionStats | null;
}

/** Resultado de `POST /delinquency/process` — espelha `service.ProcessResult`. */
export interface DelinquencyProcessResult {
  charges_marked_overdue: number;
  /**
   * Cobranças cuja marcação de atraso foi DESFEITA por não estarem vencidas na
   * regra de dia civil (vence hoje não é atraso). Opcional: só o backend que já
   * corrigiu a régua devolve o campo.
   */
  charges_reverted?: number;
  late_fees_calculated: number;
  collections_created: number;
  collections_updated: number;
  processed_at: string;
}

class DelinquencyService {
  private readonly baseUrl = '/delinquency';

  async getDashboard(): Promise<DelinquencyDashboard> {
    const response = await api.get<{ data: DelinquencyDashboard }>(`${this.baseUrl}/dashboard`);
    return unwrapApiData<DelinquencyDashboard>(response.data) ?? { stats: null, aging_report: null, collection_stats: null };
  }

  async getAging(): Promise<AgingBucket[]> {
    const response = await api.get<{ data: AgingBucket[] }>(`${this.baseUrl}/aging`);
    return unwrapApiData<AgingBucket[]>(response.data) ?? [];
  }

  async getStats(): Promise<DelinquencyStats | null> {
    const response = await api.get<{ data: DelinquencyStats }>(`${this.baseUrl}/stats`);
    return unwrapApiData<DelinquencyStats>(response.data) ?? null;
  }

  /** Dispara o processamento manual da régua (exige `charges:write`). */
  async process(): Promise<DelinquencyProcessResult> {
    const response = await api.post<{ data: DelinquencyProcessResult }>(`${this.baseUrl}/process`);
    return unwrapApiData<DelinquencyProcessResult>(response.data);
  }
}

export const delinquencyService = new DelinquencyService();
