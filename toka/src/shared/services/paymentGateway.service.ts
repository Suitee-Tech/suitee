import api from "./api";

// ── Tipos legados (compatibilidade IntegrationsTab) ─────────────────────────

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
  status:
    | "processed"
    | "duplicate"
    | "ignored"
    | "error"
    | "signature_invalid"
    | "ip_blocked"
    | "tenant_mismatch"
    | "environment_mismatch"
    | "amount_mismatch";
  error_code?: string;
  error_msg?: string;
  source_ip?: string;
  http_status: number;
  raw_payload?: string;
  payload_sanitized?: unknown;
  is_simulated?: boolean;
  environment?: string;
  payment_method_used?: string;
  gateway_fee_cents?: number;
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

// ── Tipos multi-tenant v3.0 ─────────────────────────────────────────────────

export type GatewayEnvironment = "sandbox" | "production";
export type GatewayStatusCode = "draft" | "active" | "webhook_only" | "disabled";

export interface ProviderCapabilities {
  provider: string;
  display_name: string;
  supports_pix: boolean;
  supports_boleto: boolean;
  supports_card: boolean;
  supports_payment_link: boolean;
  supports_cancel: boolean;
  supports_refund: boolean;
  supports_ping: boolean;
  supports_recurring_pix?: boolean;
  requires_customer_doc: boolean;
  requires_customer_phone: boolean;
  requires_customer_email: boolean;
  requires_intl_ack?: boolean;
  webhook_signature_mode: string;
  default_webhook_header: string;
  supported_webhook_events: string[];
  min_amount_cents?: Record<string, number>;
  suggested_allowed_ips?: string[];
  max_webhooks_note?: string;
}

export interface GatewayReadiness {
  ready: boolean;
  missing: string[];
}

export interface TenantGatewayConfig {
  id: string;
  provider: string;
  environment: GatewayEnvironment;
  status: GatewayStatusCode;
  is_default: boolean;
  webhook_url: string;
  webhook_key_last6?: string;
  previous_webhook_key_expires_at?: string;
  api_key_last4?: string;
  has_webhook_secret: boolean;
  webhook_header?: string;
  webhook_sig_encoding: "hex" | "base64";
  webhook_sig_algo: "sha256" | "sha1";
  allowed_ips: string[];
  enabled_methods: string[];
  gateway_fee_bearer: "agency" | "owner" | "payer";
  settlement_release_policy: "on_received" | "on_confirmed";
  auto_cancel_on_manual_pay: boolean;
  auto_cancel_on_edit: boolean;
  base_url_override?: string;
  success_url?: string;
  cancel_url?: string;
  key_version: number;
  revision: number;
  sandbox_allowed: boolean;
  last_tested_at?: string;
  last_test_ok?: boolean;
  last_test_error?: string;
  sandbox_validated_at?: string;
  duplicate_test_passed_at?: string;
  invalid_sig_test_passed_at?: string;
  last_simulated_at?: string;
  last_webhook_at?: string;
  last_webhook_status?: string;
  production_checklist_override_by?: string;
  production_checklist_override_at?: string;
  production_checklist_override_reason?: string;
  lgpd_dpa_accepted_at?: string;
  intl_transfer_ack_at?: string;
  tos_version?: string;
  open_charges_count?: number;
  pending_actions_count?: number;
  readiness: GatewayReadiness;
  updated_at: string;
}

export interface ListGatewaysResponse {
  configs: TenantGatewayConfig[];
  trusted_proxies_configured?: boolean;
  sandbox_enabled_in_env?: boolean;
  env_fallback_active?: boolean;
  catalog: ProviderCapabilities[];
}

export interface PendingGatewayActionItem {
  id: string;
  gateway_config_id: string;
  charge_id: string;
  action: "cancel_payment_link";
  status: "pending" | "processing" | "failed_permanent" | "not_supported" | "resolved_manual";
  attempts: number;
  max_attempts: number;
  manual_retry_count?: number;
  last_error?: string | null;
  next_retry_at?: string | null;
  updated_at?: string;
}

export interface GatewayHealthItem {
  gateway_config_id: string;
  provider: string;
  environment: GatewayEnvironment;
  status: GatewayStatusCode;
  is_default: boolean;
  circuit_state: "closed" | "open" | "half_open";
  open_until?: string | null;
  last_test_ok?: boolean | null;
  last_test_at?: string | null;
  last_test_latency_ms?: number | null;
  last_test_error?: string | null;
  last_webhook_at?: string | null;
  last_webhook_status?: string | null;
  webhook_age_seconds?: number | null;
  stats_24h: {
    processed: number;
    duplicate: number;
    error: number;
    signature_invalid: number;
    ip_blocked: number;
    amount_mismatch: number;
  };
  open_charges_count: number;
  pending_actions?: {
    pending: number;
    processing: number;
    stuck_leases: number;
    failed_permanent: number;
    recent: PendingGatewayActionItem[];
  };
  rotation_expires_at?: string | null;
}

export interface GatewayHealthResponse {
  instance_id?: string;
  circuit_scope?: "per_replica";
  trusted_proxies_configured?: boolean;
  env_fallback_active?: boolean;
  sandbox_enabled_in_env?: boolean;
  gateways: GatewayHealthItem[];
}

export interface UpsertGatewayPayload {
  api_key?: string;
  webhook_secret?: string;
  webhook_header?: string;
  webhook_sig_encoding?: "hex" | "base64";
  webhook_sig_algo?: "sha256" | "sha1";
  allowed_ips?: string[];
  enabled_methods?: string[];
  gateway_fee_bearer?: "agency" | "owner";
  settlement_release_policy?: "on_received" | "on_confirmed";
  auto_cancel_on_manual_pay?: boolean;
  auto_cancel_on_edit?: boolean;
  base_url_override?: string;
  success_url?: string;
  cancel_url?: string;
  lgpd_dpa_accepted?: boolean;
  intl_transfer_ack?: boolean;
  tos_version?: string;
  expected_revision?: number;
  security_code?: string;
}

export interface GatewayPingResult {
  ok: boolean;
  latency_ms: number;
  supports_ping?: boolean;
  status?: string;
  error_code?: string;
  error?: string;
}

export interface SandboxChargeResult {
  charge_id: string;
  description: string;
  amount_cents: number;
  is_sandbox: boolean;
  payment_link?: {
    URL?: string;
    url?: string;
    ExternalID?: string;
    external_id?: string;
    Provider?: string;
    provider?: string;
    ExpiresAt?: string;
    expires_at?: string;
  };
}

export interface GatewaySimulateV3Input {
  gateway_config_id: string;
  charge_id?: string;
  scenario: string;
  payment_method_used?: string;
  amount_cents?: number;
  fee_cents?: number;
  refund_cents?: number;
  duplicate_event_id?: string;
  failure_reason?: string;
  delay_ms?: number;
}

export interface GatewaySimulateV3Result {
  scenario: string;
  charge_id?: string;
  http_status: number;
  second_http_status?: number;
  external_event_id: string;
  response_body: string;
  stamp_column?: string;
  passed: boolean;
}

export interface WebhookAuditCursorResponse {
  events: WebhookAuditEntry[];
  next_cursor: string;
}

export interface SandboxCheckoutSummary {
  charge_id: string;
  description: string;
  amount_cents: number;
  status: string;
  due_date: string;
  provider: string;
  is_sandbox: boolean;
  banner: string;
  methods: string[];
}

function unwrapData<T>(payload: unknown): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

// ── Serviço ────────────────────────────────────────────────────────────────

class PaymentGatewayService {
  private readonly legacyBase = "/financial-settings/payment-gateway";
  private readonly base = "/financial-settings/payment-gateways";

  // Métodos legados (mantêm IntegrationsTab compatível).
  async getStatus(): Promise<GatewayStatus> {
    const res = await api.get<GatewayStatus>(`${this.legacyBase}/status`);
    return res.data;
  }

  async testConnection(): Promise<GatewayTestResult> {
    const res = await api.post<GatewayTestResult>(`${this.legacyBase}/test`);
    return res.data;
  }

  async getAudit(limit = 50, status?: string): Promise<AuditResponse> {
    const params: Record<string, string | number> = { limit };
    if (status) params.status = status;
    const res = await api.get<{ data: AuditResponse }>(`${this.legacyBase}/audit`, { params });
    return unwrapData<AuditResponse>(res.data);
  }

  async simulate(req: SimulateRequest): Promise<SimulateResult> {
    const res = await api.post<{ data: SimulateResult }>(`${this.legacyBase}/simulate`, req);
    return unwrapData<SimulateResult>(res.data);
  }

  // Métodos multi-tenant v3.0.
  async listGateways(): Promise<ListGatewaysResponse> {
    const res = await api.get<{ data: ListGatewaysResponse }>(this.base);
    return unwrapData<ListGatewaysResponse>(res.data);
  }

  async upsertGateway(
    provider: string,
    environment: GatewayEnvironment,
    payload: UpsertGatewayPayload,
  ): Promise<TenantGatewayConfig> {
    const res = await api.put<{ data: TenantGatewayConfig }>(
      `${this.base}/${encodeURIComponent(provider)}/${encodeURIComponent(environment)}`,
      payload,
    );
    return unwrapData<TenantGatewayConfig>(res.data);
  }

  async testGateway(payload: {
    gateway_config_id?: string;
    provider?: string;
    environment?: GatewayEnvironment;
    api_key?: string;
    base_url_override?: string;
  }): Promise<GatewayPingResult> {
    const res = await api.post<{ data: GatewayPingResult }>(`${this.base}/test`, payload);
    return unwrapData<GatewayPingResult>(res.data);
  }

  async activateGateway(
    id: string,
    payload: { expected_revision?: number; override_reason?: string; security_code?: string },
  ): Promise<TenantGatewayConfig> {
    const res = await api.post<{ data: TenantGatewayConfig }>(`${this.base}/${encodeURIComponent(id)}/activate`, payload);
    return unwrapData<TenantGatewayConfig>(res.data);
  }

  async disableGateway(id: string, securityCode?: string): Promise<TenantGatewayConfig> {
    const res = await api.post<{ data: TenantGatewayConfig }>(
      `${this.base}/${encodeURIComponent(id)}/disable`,
      securityCode ? { security_code: securityCode } : {},
    );
    return unwrapData<TenantGatewayConfig>(res.data);
  }

  async rotateWebhookKey(
    id: string,
    payload: { expected_revision?: number; grace_hours: number; force?: boolean; security_code?: string },
  ): Promise<TenantGatewayConfig> {
    const res = await api.post<{ data: TenantGatewayConfig }>(
      `${this.base}/${encodeURIComponent(id)}/rotate-webhook-key`,
      payload,
    );
    return unwrapData<TenantGatewayConfig>(res.data);
  }

  async deleteGateway(id: string, securityCode?: string): Promise<void> {
    await api.delete(`${this.base}/${encodeURIComponent(id)}`, {
      headers: securityCode ? { "X-Step-Up-Code": securityCode } : undefined,
      data: securityCode ? { security_code: securityCode } : undefined,
    });
  }

  async getHealth(): Promise<GatewayHealthResponse> {
    const res = await api.get<{ data: GatewayHealthResponse }>(`${this.base}/health`);
    return unwrapData<GatewayHealthResponse>(res.data);
  }

  async pingAllHealth(): Promise<{ results: Array<{ gateway_config_id: string; ok: boolean; latency_ms: number; error?: string }> }> {
    const res = await api.post<{ data: { results: Array<{ gateway_config_id: string; ok: boolean; latency_ms: number; error?: string }> } }>(`${this.base}/health/ping`, {});
    return unwrapData(res.data);
  }

  async retryPendingAction(id: string, securityCode?: string): Promise<void> {
    await api.post(
      `${this.base}/pending-actions/${encodeURIComponent(id)}/retry`,
      securityCode ? { security_code: securityCode } : {},
    );
  }

  async resolvePendingActionManual(id: string, note: string, securityCode?: string): Promise<void> {
    await api.post(`${this.base}/pending-actions/${encodeURIComponent(id)}/resolve-manual`, {
      note,
      ...(securityCode ? { security_code: securityCode } : {}),
    });
  }

  async listAuditCursor(params: {
    status?: string;
    environment?: string;
    provider?: string;
    charge_id?: string;
    gateway_config_id?: string;
    limit?: number;
    cursor?: string;
  }): Promise<WebhookAuditCursorResponse> {
    const res = await api.get<{ data: WebhookAuditCursorResponse }>(`${this.base}/audit`, { params });
    return unwrapData<WebhookAuditCursorResponse>(res.data);
  }

  async createSandboxCharge(
    gatewayConfigId: string,
    amountCents: number,
    description?: string,
  ): Promise<SandboxChargeResult> {
    const res = await api.post<{ data: SandboxChargeResult }>(
      `${this.base}/${encodeURIComponent(gatewayConfigId)}/sandbox-charge`,
      { amount_cents: amountCents, description },
    );
    return unwrapData<SandboxChargeResult>(res.data);
  }

  async simulateV3(input: GatewaySimulateV3Input): Promise<GatewaySimulateV3Result> {
    const res = await api.post<{ data: GatewaySimulateV3Result }>(`${this.base}/simulate`, input);
    return unwrapData<GatewaySimulateV3Result>(res.data);
  }
}

export const paymentGatewayService = new PaymentGatewayService();

// ── Checkout público isolado (sem JWT, usa Authorization: Sandbox <token>) ───

export async function fetchSandboxCheckout(
  chargeId: string,
  token: string,
): Promise<SandboxCheckoutSummary> {
  const res = await fetch(`/api/v1/public/sandbox-checkout/${encodeURIComponent(chargeId)}`, {
    method: "GET",
    headers: { Authorization: `Sandbox ${token}` },
    referrerPolicy: "no-referrer",
    cache: "no-store",
  });
  const json = (await res.json().catch(() => null)) as { data?: SandboxCheckoutSummary; message?: string } | null;
  if (!res.ok || !json?.data) {
    throw new Error(json?.message || `HTTP ${res.status}`);
  }
  return json.data;
}

export async function simulateSandboxCheckout(
  chargeId: string,
  token: string,
  action: "confirm" | "delay" | "fail" | "refund",
  paymentMethodUsed: "PIX" | "BOLETO" | "CARD",
  delayMs?: number,
): Promise<GatewaySimulateV3Result> {
  const res = await fetch(`/api/v1/public/sandbox-checkout/${encodeURIComponent(chargeId)}/simulate`, {
    method: "POST",
    headers: {
      Authorization: `Sandbox ${token}`,
      "Content-Type": "application/json",
    },
    referrerPolicy: "no-referrer",
    cache: "no-store",
    body: JSON.stringify({ action, payment_method_used: paymentMethodUsed, delay_ms: delayMs }),
  });
  const json = (await res.json().catch(() => null)) as { data?: GatewaySimulateV3Result; message?: string } | null;
  if (!res.ok || !json?.data) {
    throw new Error(json?.message || `HTTP ${res.status}`);
  }
  return json.data;
}
