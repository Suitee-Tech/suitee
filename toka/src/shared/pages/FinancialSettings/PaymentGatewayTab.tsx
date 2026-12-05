import { useCallback, useEffect, useState } from "react";
import { safeExternalUrl } from "../../utils/sanitizeHtmlUrl";
import {
  CheckCircle2,
  XCircle,
  Copy,
  Zap,
  AlertTriangle,
  ExternalLink,
  RefreshCw,
  FlaskConical,
  Shield,
  Globe,
  ChevronDown,
  ChevronRight,
  Loader2,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { paymentGatewayService, type GatewayStatus, type GatewayTestResult, type SimulateResult } from "../../services/paymentGateway.service";
import { PaymentGatewayAuditPanel } from "./PaymentGatewayAuditPanel";
import { NativeSelect } from "../../ui/native-select";

// Swagger UI: em dev o Vite proxia /api/v1/* → localhost:8080 (gateway).
// Em prod, gateway e frontend ficam na mesma origem via PUBLIC_GATEWAY_URL.
// A URL de docs é preferida do campo docs_url do status (configurada pelo servidor).

// ── helpers ────────────────────────────────────────────────────────────────

function copyToClipboard(text: string, label = "URL") {
  if (!navigator.clipboard) {
    // Fallback for non-secure contexts (HTTP) or older browsers
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      toast.success(`${label} copiada!`);
    } catch {
      toast.error("Não foi possível copiar.");
    }
    return;
  }
  navigator.clipboard.writeText(text).then(
    () => toast.success(`${label} copiada!`),
    () => toast.error("Não foi possível copiar.")
  );
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

// ── Provider badge ─────────────────────────────────────────────────────────

const PROVIDER_COLORS: Record<string, string> = {
  asaas: "bg-blue-100 text-blue-700",
  stripe: "bg-violet-100 text-violet-700",
  abacatepay: "bg-green-100 text-green-700",
  generic: "bg-orange-100 text-orange-700",
  sandbox: "bg-yellow-100 text-yellow-700",
  none: "bg-muted text-muted-foreground",
};

function ProviderBadge({ provider }: { provider: string }) {
  return (
    <span className={clsx("inline-flex items-center px-2.5 py-1 rounded-full text-sm font-semibold", PROVIDER_COLORS[provider] ?? PROVIDER_COLORS.none)}>
      {provider === "none" ? "Não configurado" : provider.charAt(0).toUpperCase() + provider.slice(1)}
    </span>
  );
}

// ── Indicadores rápidos ────────────────────────────────────────────────────

function IndicatorRow({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      {ok ? (
        <CheckCircle2 className="size-4 text-status-success shrink-0" />
      ) : (
        <XCircle className="size-4 text-muted-foreground shrink-0" />
      )}
      <span className={ok ? "text-foreground" : "text-muted-foreground"}>{label}</span>
    </div>
  );
}

// ── Guia de configuração por provider ─────────────────────────────────────

const PROVIDER_GUIDES: Record<string, { title: string; steps: string[] }> = {
  asaas: {
    title: "Asaas (Pix / Boleto)",
    steps: [
      "No painel Asaas → Configurações → Integrações → API, copie seu access_token.",
      "Defina PAYMENT_GATEWAY_PROVIDER=asaas no servidor.",
      "Defina PAYMENT_GATEWAY_API_KEY com o access_token.",
      'Registre a Webhook URL abaixo em "Configurações → Notificações".',
      "Escolha os eventos: PAYMENT_RECEIVED, PAYMENT_CONFIRMED, PAYMENT_OVERDUE.",
      "Reinicie o serviço toca-financial.",
    ],
  },
  stripe: {
    title: "Stripe (Cartão / Pix)",
    steps: [
      "No painel Stripe → Developers → API keys, copie a Secret key (sk_live_...).",
      "Defina PAYMENT_GATEWAY_PROVIDER=stripe e PAYMENT_GATEWAY_API_KEY=sk_live_... .",
      'No painel Stripe → Developers → Webhooks → "Add endpoint", cole a Webhook URL abaixo.',
      "Selecione o evento checkout.session.completed.",
      "Copie o Signing secret do webhook e defina em PAYMENT_GATEWAY_WEBHOOK_SECRET.",
      "Reinicie o serviço toca-financial.",
    ],
  },
  abacatepay: {
    title: "AbacatePay",
    steps: [
      "No painel AbacatePay, copie a API key.",
      "Defina PAYMENT_GATEWAY_PROVIDER=abacatepay e PAYMENT_GATEWAY_API_KEY.",
      "Registre a Webhook URL abaixo nas configurações do AbacatePay.",
      "Defina PAYMENT_GATEWAY_WEBHOOK_SECRET com o segredo do webhook.",
      "Reinicie o serviço toca-financial.",
    ],
  },
  generic: {
    title: "Gateway Genérico (custom)",
    steps: [
      "Defina PAYMENT_GATEWAY_PROVIDER=generic.",
      "Registre a Webhook URL abaixo no seu gateway.",
      "Configure seu gateway para enviar um JSON com: event_type, charge_id, amount_cents, paid_at.",
      "(Opcional) Defina PAYMENT_GATEWAY_WEBHOOK_SECRET para verificação HMAC-SHA256.",
      "(Opcional) Defina PAYMENT_GATEWAY_WEBHOOK_ALLOWED_IPS para allowlist de IP.",
      "Reinicie o serviço toca-financial.",
    ],
  },
  sandbox: {
    title: "Sandbox (desenvolvimento)",
    steps: [
      "PAYMENT_GATEWAY_PROVIDER=sandbox já está configurado. Nenhuma chamada externa é feita.",
      'Use a seção "Simular Webhook" abaixo para testar o fluxo completo de confirmação.',
      "Para produção, substitua por um provider real (asaas, stripe, abacatepay ou generic).",
    ],
  },
};

function ProviderGuide({ provider }: { provider: string }) {
  const [open, setOpen] = useState(false);
  const guide = PROVIDER_GUIDES[provider] ?? PROVIDER_GUIDES.generic;
  const isNone = provider === "none" || provider === "";

  return (
    <div className="border border-border rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center justify-between w-full px-4 py-3 text-sm font-medium hover:bg-muted/40 transition-colors"
      >
        <span className="flex items-center gap-2">
          <Globe className="size-4 text-muted-foreground" />
          {isNone ? "Como configurar um gateway" : `Guia: ${guide.title}`}
        </span>
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
      </button>
      {open && (
        <div className="px-4 pb-4 pt-1 border-t border-border bg-muted/20">
          {isNone && (
            <p className="text-sm text-muted-foreground mb-3">
              Escolha um provider e siga as instruções abaixo. Suportamos:
              <strong> asaas</strong>, <strong>stripe</strong>, <strong>abacatepay</strong> e <strong>generic</strong>.
            </p>
          )}
          {!isNone && (
            <ol className="space-y-2 mt-1">
              {guide.steps.map((step, i) => (
                <li key={i} className="flex gap-2 text-sm">
                  <span className="shrink-0 flex items-center justify-center w-5 h-5 rounded-full bg-primary-100 text-primary-700 text-xs font-bold">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          )}
          {isNone && (
            <div className="space-y-3 mt-2">
              {Object.entries(PROVIDER_GUIDES).map(([key, g]) => (
                <details key={key} className="text-sm">
                  <summary className="cursor-pointer font-medium list-inside">{g.title}</summary>
                  <ol className="space-y-1 mt-2 ml-4">
                    {g.steps.map((step, i) => (
                      <li key={i} className="flex gap-2 text-sm text-muted-foreground">
                        <span className="shrink-0 w-4 font-mono">{i + 1}.</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </details>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Resultado do teste ─────────────────────────────────────────────────────

function TestResultCard({ result, onClose }: { result: GatewayTestResult; onClose: () => void }) {
  return (
    <div
      className={clsx(
        "flex items-start gap-3 p-4 rounded-xl border text-sm",
        result.success
          ? "bg-status-success/10 border-status-success/30"
          : "bg-status-critical/10 border-status-critical/30"
      )}
    >
      {result.success ? (
        <CheckCircle2 className="size-5 text-status-success shrink-0 mt-0.5" />
      ) : (
        <XCircle className="size-5 text-status-critical shrink-0 mt-0.5" />
      )}
      <div className="flex-1 min-w-0">
        <p className="font-medium">{result.message}</p>
        {result.latency_ms > 0 && (
          <p className="text-xs text-muted-foreground mt-0.5">Latência: {result.latency_ms} ms</p>
        )}
        {result.http_status != null && (
          <p className="text-xs text-muted-foreground">HTTP {result.http_status}</p>
        )}
        {result.instruction && (
          <p className="text-xs mt-1 text-muted-foreground italic">{result.instruction}</p>
        )}
      </div>
      <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
        ✕
      </button>
    </div>
  );
}

// ── Simulação ──────────────────────────────────────────────────────────────

function SimulateSection() {
  const [chargeId, setChargeId] = useState("");
  const [amountCents, setAmountCents] = useState("100");
  const [eventType, setEventType] = useState("payment.confirmed");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SimulateResult | null>(null);

  const handleSimulate = async () => {
    if (!chargeId.trim()) {
      toast.error("Informe o ID da cobrança.");
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const res = await paymentGatewayService.simulate({
        charge_id: chargeId.trim(),
        amount_cents: parseInt(amountCents, 10) || 100,
        event_type: eventType,
      });
      setResult(res);
      if (res.success) {
        toast.success("Simulação executada com sucesso!");
      } else {
        toast.warning("Simulação enviada, mas o webhook retornou erro.");
      }
    } catch (err: unknown) {
      toast.error("Falha ao simular: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-3 bg-yellow-50 border border-yellow-200 rounded-xl flex items-start gap-2">
        <FlaskConical className="size-4 text-yellow-600 shrink-0 mt-0.5" />
        <p className="text-xs text-yellow-800">
          Injeta um webhook sintético no endpoint local. Útil para testar o fluxo completo de confirmação sem depender do gateway.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label htmlFor="sim-charge-id" className="block text-xs font-medium mb-1">ID da Cobrança</label>
          <input
            id="sim-charge-id"
            type="text"
            value={chargeId}
            onChange={(e) => setChargeId(e.target.value)}
            placeholder="ex: 01JDX3..."
            className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm font-mono"
          />
        </div>
        <div>
          <label htmlFor="sim-amount-cents" className="block text-xs font-medium mb-1">Valor (centavos)</label>
          <input
            id="sim-amount-cents"
            type="number"
            min={1}
            value={amountCents}
            onChange={(e) => setAmountCents(e.target.value)}
            className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm"
          />
        </div>
        <div>
          <label htmlFor="sim-event-type" className="block text-xs font-medium mb-1">Tipo do evento</label>
          <NativeSelect
            id="sim-event-type"
            value={eventType}
            onChange={(e) => setEventType(e.target.value)}
            className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm"
          >
            <option value="payment.confirmed">payment.confirmed</option>
            <option value="payment.failed">payment.failed</option>
            <option value="payment.refunded">payment.refunded</option>
          </NativeSelect>
        </div>
      </div>
      <Button onClick={handleSimulate} disabled={loading} variant="outline">
        {loading ? <Loader2 className="size-4 animate-spin mr-2" /> : <FlaskConical className="size-4 mr-2" />}
        Simular Webhook
      </Button>

      {result && (
        <div className={clsx(
          "rounded-xl border p-4 text-sm",
          result.success ? "bg-status-success/10 border-status-success/30" : "bg-status-critical/10 border-status-critical/30"
        )}>
          <p className="font-medium mb-2 flex items-center gap-2">
            {result.success
              ? <><CheckCircle2 className="size-4 text-status-success" /> Simulação bem-sucedida</>
              : <><XCircle className="size-4 text-status-critical" /> Simulação com erro</>
            }
          </p>
          <pre className="text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all bg-card rounded p-2 border border-border max-h-48">
            {JSON.stringify(result, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

// ── Componente principal ───────────────────────────────────────────────────

export function PaymentGatewayTab() {
  const [status, setStatus] = useState<GatewayStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<GatewayTestResult | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const s = await paymentGatewayService.getStatus();
      setStatus(s);
    } catch {
      // silencioso
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await paymentGatewayService.testConnection();
      setTestResult(res);
      if (res.success) {
        toast.success("Conexão com o gateway OK!");
      } else {
        toast.warning("Falha na conexão com o gateway.");
      }
    } catch (err: unknown) {
      toast.error("Erro ao testar: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-muted-foreground gap-2 text-sm">
        <Loader2 className="size-5 animate-spin" /> Carregando configuração do gateway…
      </div>
    );
  }

  const isSandbox = status?.sandbox_mode ?? false;
  const isConfigured = status?.configured ?? false;

  return (
    <div className="space-y-6">
      {/* ── Status card ─────────────────────────────────────── */}
      <Card className="p-6 space-y-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Shield className="size-5 text-primary-600" />
              Gateway de Pagamento
            </h2>
            <p className="text-sm text-muted-foreground">
              Configuração do fluxo de recebimento desta instância.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ProviderBadge provider={status?.provider ?? "none"} />
            {isSandbox && (
              <span className="px-2 py-0.5 rounded bg-yellow-100 text-yellow-800 text-xs font-medium">
                SANDBOX
              </span>
            )}
          </div>
        </div>

        {/* Indicadores */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <IndicatorRow ok={isConfigured} label="Gateway configurado" />
          <IndicatorRow ok={status?.signature_verification ?? false} label="Verificação HMAC ativa" />
          <IndicatorRow ok={status?.ip_allowlist_enabled ?? false} label="Allowlist de IP ativa" />
          <IndicatorRow ok={!isSandbox} label="Modo produção" />
        </div>

        {/* Webhook URL */}
        {status?.webhook_url && (
          <div>
            <p className="text-xs font-medium text-muted-foreground mb-1.5">URL do Webhook (registre no painel do gateway):</p>
            <div className="flex items-center gap-2 bg-muted/50 rounded-xl px-3 py-2 border border-border">
              <code className="text-xs font-mono flex-1 break-all">{status.webhook_url}</code>
              <button
                type="button"
                title="Copiar URL"
                onClick={() => copyToClipboard(status.webhook_url, "Webhook URL")}
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                <Copy className="size-4" />
              </button>
            </div>
          </div>
        )}

        {/* IP allowlist */}
        {status?.ip_allowlist_enabled && status.allowed_ips.length > 0 && (
          <div>
            <p className="text-xs font-medium text-muted-foreground mb-1.5">IPs permitidos:</p>
            <div className="flex flex-wrap gap-1.5">
              {status.allowed_ips.map((ip) => (
                <span key={ip} className="font-mono text-xs px-2 py-0.5 bg-muted rounded">
                  {ip}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Último webhook */}
        {status?.last_webhook_at && (
          <p className="text-xs text-muted-foreground">
            Último webhook recebido: <strong>{fmtDate(status.last_webhook_at)}</strong>
            {" "}
            <span className={clsx(
              "font-medium",
              status.last_webhook_status === "processed" ? "text-status-success" : "text-status-critical"
            )}>
              ({status.last_webhook_status})
            </span>
          </p>
        )}

        {/* Aviso: não configurado */}
        {!isConfigured && (
          <div className="flex items-start gap-2 p-3 bg-status-warning/10 border border-status-warning/30 rounded-xl">
            <AlertTriangle className="size-4 text-status-warning shrink-0 mt-0.5" />
            <p className="text-sm text-status-warning">
              Nenhum gateway configurado. Pagamentos automáticos não estão disponíveis.
              Siga o guia abaixo para configurar.
            </p>
          </div>
        )}

        {/* Ações */}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button onClick={handleTest} disabled={testing} variant="outline" size="sm">
            {testing
              ? <Loader2 className="size-4 animate-spin mr-2" />
              : <Zap className="size-4 mr-2" />
            }
            Testar conexão
          </Button>
          <Button
            onClick={() => { setLoading(true); loadStatus(); }}
            variant="ghost"
            size="sm"
            disabled={loading}
          >
            <RefreshCw className={clsx("size-4 mr-2", loading && "animate-spin")} />
            Atualizar
          </Button>
          <a
            href={safeExternalUrl(status?.docs_url, { allowRelative: true }) ?? `${typeof window !== "undefined" ? window.location.origin : ""}/api/v1/swagger/index.html`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[var(--radius)] text-sm font-medium border border-input bg-background hover:bg-accent hover:text-accent-foreground transition-colors"
          >
            <ExternalLink className="size-4" />
            Swagger / Docs
          </a>        </div>

        {/* Resultado do teste */}
        {testResult && (
          <TestResultCard result={testResult} onClose={() => setTestResult(null)} />
        )}
      </Card>

      {/* ── Guia de configuração ─────────────────────────────── */}
      <Card className="p-4">
        <ProviderGuide provider={status?.provider ?? "none"} />
      </Card>

      {/* ── Simulação (sandbox only) ─────────────────────────── */}
      {isSandbox && (
        <Card className="p-6 space-y-4">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <FlaskConical className="size-4 text-yellow-600" />
            Simular Webhook de Pagamento
          </h3>
          <SimulateSection />
        </Card>
      )}

      {/* ── Log de auditoria ─────────────────────────────────── */}
      <Card className="p-4">
        <button
          type="button"
          onClick={() => setAuditOpen((v) => !v)}
          className="flex items-center justify-between w-full text-sm font-semibold py-1"
        >
          <span className="flex items-center gap-2">
            {auditOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            Log de Auditoria de Webhooks
          </span>
          <span className="text-xs text-muted-foreground font-normal">
            Últimos eventos recebidos (auto-refresh 30s)
          </span>
        </button>
        {auditOpen && (
          <div className="mt-4">
            <PaymentGatewayAuditPanel />
          </div>
        )}
      </Card>

      {/* ── Variáveis de ambiente ─────────────────────────────── */}
      <Card className="p-6 space-y-4">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Shield className="size-4 text-muted-foreground" />
          Variáveis de Ambiente
        </h3>
        <p className="text-xs text-muted-foreground">
          Configure no servidor <code className="bg-muted px-1 py-0.5 rounded">toca-financial</code> (ou no <code className="bg-muted px-1 py-0.5 rounded">.env</code>):
        </p>
        <pre className="text-xs font-mono bg-muted/50 border border-border rounded-xl p-4 overflow-x-auto">{`# Provider ativo: asaas | stripe | abacatepay | generic | sandbox
PAYMENT_GATEWAY_PROVIDER=sandbox

# Credencial da API do gateway (não necessário para generic/sandbox)
PAYMENT_GATEWAY_API_KEY=

# Segredo HMAC para verificação de assinatura do webhook
PAYMENT_GATEWAY_WEBHOOK_SECRET=

# URL base da API do gateway (opcional — cada adapter tem default)
PAYMENT_GATEWAY_BASE_URL=

# IPs autorizados a enviar webhooks (virgula-separados, opcional)
PAYMENT_GATEWAY_WEBHOOK_ALLOWED_IPS=

# Header personalizado de assinatura (padrão: X-Gateway-Signature)
PAYMENT_GATEWAY_WEBHOOK_HEADER=

# URL pública desta instância (exibida no status e Swagger)
PUBLIC_GATEWAY_URL=https://api.suaplataforma.com`}</pre>
      </Card>
    </div>
  );
}
