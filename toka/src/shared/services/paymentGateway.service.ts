import api from "./api";

// ── Tipos ──────────────────────────────────────────────────────────────────

export interface GatewayStatus {
  configured: boolean;
  provider: string;
  webhook_url: string;
  signature_verification: boolean;
  ip_allowlist_enabled: boolean;
  allowed_ips: string[];
  sandbox_mode: boolean;
  docs_url: string;
  last_webhook_at?: string;
  last_webhook_status?: string;
}

export interface GatewayTestResult {
  success: boolean;
  provider: string;
  message: string;
  latency_ms: number;
  http_status?: number;
  webhook_url: string;
  instruction?: string;
}

export interface WebhookAuditEntry {
  id: string;
  received_at: string;
  provider: string;
  event_type: string;
  charge_id?: string;
  external_id?: string;
  amount_cents?: number;
  status: "processed" | "ignored" | "error" | "signature_invalid" | "ip_blocked";
  error_msg?: string;
  source_ip: string;
  http_status: number;
  raw_payload?: string;
}

export interface AuditResponse {
  events: WebhookAuditEntry[];
  total: number;
  counts: Record<string, number>;
}

export interface SimulateRequest {
  charge_id: string;
  amount_cents?: number;
  event_type?: string;
}

export interface SimulateResult {
  success: boolean;
  http_status?: number;
  simulated_payload: Record<string, unknown>;
  webhook_url: string;
  response?: unknown;
  error?: string;
  note?: string;
}

// ── Serviço ────────────────────────────────────────────────────────────────

class PaymentGatewayService {
  private readonly base = "/financial-settings/payment-gateway";

  async getStatus(): Promise<GatewayStatus> {
    const res = await api.get<GatewayStatus>(`${this.base}/status`);
    return res.data;
  }

  async testConnection(): Promise<GatewayTestResult> {
    const res = await api.post<GatewayTestResult>(`${this.base}/test`);
    return res.data;
  }

  async getAudit(limit = 50, status?: string): Promise<AuditResponse> {
    const params: Record<string, string | number> = { limit };
    if (status) params.status = status;
    const res = await api.get<{ data: AuditResponse }>(`${this.base}/audit`, { params });
    // A API encapsula no campo "data" via response.Success
    return (res.data as unknown as { data: AuditResponse }).data ?? (res.data as unknown as AuditResponse);
  }

  async simulate(req: SimulateRequest): Promise<SimulateResult> {
    const res = await api.post<{ data: SimulateResult }>(`${this.base}/simulate`, req);
    return (res.data as unknown as { data: SimulateResult }).data ?? (res.data as unknown as SimulateResult);
  }
}

export const paymentGatewayService = new PaymentGatewayService();
