import api, { unwrapApiData } from './api';

/**
 * exports.service.ts — Issue #474. Async export de CSV/PDF processado
 * pelo backend (pkg/exports). Para listas grandes onde o export
 * client-side trava o browser.
 *
 * Fluxo:
 *  1. POST /leads/export (ou outro entity) retorna { job: { id, status: QUEUED } }
 *  2. Frontend faz polling em GET /exports/:id até status === 'SUCCEEDED'
 *  3. Quando SUCCEEDED, abre/baixa direto da result_url (presigned 7d)
 */

export type ExportStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
export type ExportFormat = 'csv' | 'pdf';

export interface ExportJob {
  id: string;
  tenant_id: string;
  requested_by: string;
  entity_type: string;
  format: ExportFormat;
  status: ExportStatus;
  filters?: Record<string, unknown>;
  result_url?: string;
  result_bucket?: string;
  result_path?: string;
  row_count?: number;
  error_message?: string;
  created_at: string;
  started_at?: string;
  completed_at?: string;
}

export interface CreateLeadExportRequest {
  format: ExportFormat;
  filters?: Record<string, unknown>;
}

export const exportsService = {
  /** Enfileira um export de leads. Backend retorna 202 + job em QUEUED. */
  createLeadExport: async (req: CreateLeadExportRequest): Promise<ExportJob> => {
    const response = await api.post<{ data: ExportJob }>('/leads/export', req);
    return unwrapApiData<ExportJob>(response);
  },

  /** Status atual do job. Usar pra polling. */
  getJob: async (id: string): Promise<ExportJob> => {
    const response = await api.get<{ data: ExportJob }>(`/exports/${id}`);
    return unwrapApiData<ExportJob>(response);
  },

  /** Lista os exports do usuário corrente (mais recentes primeiro). */
  listMine: async (limit = 50, offset = 0): Promise<ExportJob[]> => {
    const response = await api.get<{ data: ExportJob[] }>('/exports/mine', {
      params: { limit, offset },
    });
    return unwrapApiData<ExportJob[]>(response) ?? [];
  },

  /**
   * Helper: dispara o export e faz polling até terminar. Retorna a URL
   * pronta. Útil em chamadas one-shot ("clicou em Exportar, esperar
   * resultado, abrir") onde o usuário pode esperar 5-30s sem sair da
   * tela. Para listas muito grandes, usar createLeadExport + tela
   * própria de "Meus exports".
   *
   * pollEveryMs: 2s default. timeoutMs: 5min default.
   */
  pollUntilDone: async (
    id: string,
    opts?: { pollEveryMs?: number; timeoutMs?: number; onProgress?: (j: ExportJob) => void },
  ): Promise<ExportJob> => {
    const pollEvery = opts?.pollEveryMs ?? 2000;
    const timeout = opts?.timeoutMs ?? 5 * 60 * 1000;
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const j = await exportsService.getJob(id);
      opts?.onProgress?.(j);
      if (j.status === 'SUCCEEDED' || j.status === 'FAILED') {
        return j;
      }
      await new Promise((r) => setTimeout(r, pollEvery));
    }
    throw new Error('Export timeout — tente novamente em "Meus exports"');
  },
};
