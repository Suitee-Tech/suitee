import { useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, FlaskConical, Loader2, Play, XCircle } from "lucide-react";
import { toast } from "sonner";
import { notifyApiError } from "../../services/errorToast";
import { Alert, AlertDescription } from "../../ui/alert";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { inputClassNames } from "../../ui/input";
import { Label } from "../../ui/label";
import { MoneyInput } from "../../ui/money-input";
import { NativeSelect } from "../../ui/native-select";
import {
  paymentGatewayService,
  type GatewaySimulateV3Result,
  type SandboxChargeResult,
  type TenantGatewayConfig,
} from "../../services/paymentGateway.service";
import { safeExternalUrl } from "../../utils/sanitizeHtmlUrl";

const SCENARIOS = [
  { id: "payment.confirmed", label: "1. Pagamento confirmado", needsCharge: true },
  { id: "payment.confirmed_duplicate", label: "2. Entrega duplicada (sem baixa dupla)", needsCharge: true },
  { id: "payment.confirmed_partial", label: "3. Pagamento parcial", needsCharge: true },
  { id: "payment.confirmed_with_fees", label: "4. Confirmado com tarifa", needsCharge: true },
  { id: "payment.pending", label: "5. Pagamento pendente", needsCharge: true },
  { id: "payment.failed", label: "6. Falha no pagamento", needsCharge: true },
  { id: "payment.refunded", label: "7. Estorno ou contestação", needsCharge: true },
  { id: "signature_invalid", label: "8. Notificação com assinatura falsa (bloqueada)", needsCharge: false },
  { id: "ip_blocked", label: "9. Origem não autorizada (bloqueada)", needsCharge: false },
  { id: "tenant_mismatch", label: "10. Notificação de outra empresa (ignorada)", needsCharge: false },
  { id: "environment_mismatch", label: "11. Mistura teste × produção (bloqueada)", needsCharge: false },
  { id: "delayed_confirmation", label: "12. Confirmação atrasada (1,5s)", needsCharge: true },
];

const STAMP_LABELS: Record<string, string> = {
  sandbox_validated_at: "Checklist: ciclo de teste concluído",
  duplicate_test_passed_at: "Checklist: duplicidade aprovada",
  invalid_sig_test_passed_at: "Checklist: bloqueio de fraude aprovado",
};

export function SandboxLabTab({
  configs,
  sandboxEnabledInEnv,
  onCompleted,
}: {
  configs: TenantGatewayConfig[];
  sandboxEnabledInEnv: boolean;
  onCompleted: () => void;
}) {
  const sandboxConfigs = configs.filter((c) => c.environment === "sandbox");
  const [selectedId, setSelectedId] = useState(sandboxConfigs[0]?.id ?? "");
  const [amountReais, setAmountReais] = useState<number | undefined>(10);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [activeCharge, setActiveCharge] = useState<SandboxChargeResult | null>(null);
  const [runningScenario, setRunningScenario] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, GatewaySimulateV3Result>>({});

  if (!sandboxEnabledInEnv) {
    return (
      <Alert variant="warning">
        <AlertTriangle className="size-4" />
        <AlertDescription>
          O Laboratório Sandbox está desativado neste ambiente pela política do servidor.
        </AlertDescription>
      </Alert>
    );
  }

  if (sandboxConfigs.length === 0) {
    return (
      <Card className="p-6 text-center space-y-2 border-border">
        <FlaskConical className="size-8 mx-auto text-muted-foreground" />
        <p className="text-sm font-medium text-foreground">Nenhum gateway sandbox configurado</p>
        <p className="text-xs text-muted-foreground">
          Adicione um gateway em ambiente <strong>Sandbox</strong> na aba Gateways para criar cobranças descartáveis e testar os 12 cenários.
        </p>
      </Card>
    );
  }

  const effectiveId = sandboxConfigs.some((c) => c.id === selectedId) ? selectedId : sandboxConfigs[0].id;
  const linkUrl = activeCharge?.payment_link?.url ?? activeCharge?.payment_link?.URL ?? "";
  const isHttpsHost = typeof window !== "undefined" && window.location.protocol === "https:";
  const safeCheckout = linkUrl
    ? safeExternalUrl(linkUrl, { allowRelative: false, httpsOnly: isHttpsHost }) ?? ""
    : "";

  const handleCreateCharge = async (): Promise<SandboxChargeResult | null> => {
    const cents = amountReais != null && Number.isFinite(amountReais) ? Math.round(amountReais * 100) : 0;
    if (cents < 100 || cents > 5000000) {
      setAmountError("Informe um valor entre R$ 1,00 e R$ 50.000,00.");
      return null;
    }
    setAmountError(null);
    setCreating(true);
    try {
      const created = await paymentGatewayService.createSandboxCharge(effectiveId, cents);
      setActiveCharge(created);
      toast.success("Cobrança de teste criada!");
      return created;
    } catch (err) {
      notifyApiError(err, { context: "Criar cobrança de teste" });
      return null;
    } finally {
      setCreating(false);
    }
  };

  const handleRunScenario = async (scenarioId: string, label: string, needsCharge: boolean) => {
    let targetCharge = activeCharge;
    if (needsCharge && !targetCharge?.charge_id) {
      targetCharge = await handleCreateCharge();
      if (!targetCharge?.charge_id) return;
    }
    setRunningScenario(scenarioId);
    try {
      const res = await paymentGatewayService.simulateV3({
        gateway_config_id: effectiveId,
        charge_id: needsCharge ? targetCharge?.charge_id : undefined,
        scenario: scenarioId,
        amount_cents: targetCharge?.amount_cents ?? 1000,
        payment_method_used: "PIX",
        delay_ms: scenarioId === "delayed_confirmation" ? 1500 : undefined,
      });
      setResults((prev) => ({ ...prev, [scenarioId]: res }));
      if (res.passed) {
        toast.success(`"${label}" aprovado`);
        onCompleted();
      } else {
        toast.error(`"${label}" retornou código ${res.http_status}`);
      }
    } catch (err) {
      notifyApiError(err, { context: label });
    } finally {
      setRunningScenario(null);
    }
  };

  return (
    <div className="space-y-4">
      <Alert variant="warning">
        <AlertTriangle className="size-4" />
        <AlertDescription className="text-xs text-foreground">
          <span>
            <strong>Ambiente de simulação — sem valor financeiro real.</strong> Cobranças criadas aqui ficam completamente fora da DRE, fluxo de caixa, DIMOB, repasses, comissões, inadimplência, portal do cliente e notificações.
          </span>
        </AlertDescription>
      </Alert>

      <Card className="p-4 space-y-3 border-border">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
          <div className="space-y-1.5">
            <Label htmlFor="sandbox-gateway-select" className="text-xs">
              Gateway de teste
            </Label>
            <NativeSelect
              id="sandbox-gateway-select"
              name="sandbox_gateway_id"
              value={effectiveId}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setActiveCharge(null);
                setResults({});
              }}
              className="w-full"
            >
              {sandboxConfigs.map((cfg) => (
                <option key={cfg.id} value={cfg.id}>
                  {cfg.provider} ({cfg.status})
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sandbox-amount-brl" className="text-xs">
              Valor da cobrança de teste (R$)
            </Label>
            <MoneyInput
              id="sandbox-amount-brl"
              name="sandbox_amount_brl"
              value={amountReais}
              onChange={(val) => {
                setAmountReais(val);
                if (amountError) setAmountError(null);
              }}
              aria-invalid={Boolean(amountError)}
              aria-describedby={amountError ? "sandbox-amount-error" : undefined}
              placeholder="10,00"
              className={inputClassNames}
            />
            {amountError && (
              <p id="sandbox-amount-error" role="alert" className="text-xs text-status-critical">
                {amountError}
              </p>
            )}
          </div>
          <div className="sm:pt-6">
            <Button className="w-full" onClick={() => void handleCreateCharge()} disabled={creating}>
              {creating ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : <FlaskConical className="size-4 mr-1.5" />}
              Criar cobrança de teste
            </Button>
          </div>
        </div>

        {activeCharge ? (
          <div className="flex items-center justify-between gap-3 flex-wrap p-3 rounded-lg bg-muted/40 border border-border text-xs">
            <div className="space-y-0.5 min-w-0">
              <p className="font-semibold text-foreground">{activeCharge.description}</p>
              <p className="font-mono text-muted-foreground break-all">ID: {activeCharge.charge_id}</p>
            </div>
            {safeCheckout && (
              <a
                href={safeCheckout}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-8 font-medium text-primary hover:underline shrink-0"
              >
                Abrir checkout simulado
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </a>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Você pode criar uma cobrança acima ou clicar em <strong>Criar e executar</strong> diretamente nos cenários 1–7 e 12.
          </p>
        )}
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3" role="region" aria-label="Cenários de simulação">
        {SCENARIOS.map((sc) => {
          const r = results[sc.id];
          const busy = runningScenario === sc.id;
          const willCreateAndRun = sc.needsCharge && !activeCharge?.charge_id;
          const stampLabel = r?.stamp_column ? STAMP_LABELS[r.stamp_column] : undefined;
          return (
            <Card key={sc.id} className="p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-border">
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-semibold text-foreground">{sc.label}</p>
                {r && (
                  <div className="flex flex-wrap items-center gap-1.5" role="status" aria-live="polite">
                    <Badge variant={r.passed ? "success" : "critical"}>
                      {r.passed ? <CheckCircle2 aria-hidden="true" className="size-3" /> : <XCircle aria-hidden="true" className="size-3" />}
                      {r.passed ? "Aprovado" : "Falhou"} (código {r.http_status}
                      {r.second_http_status ? ` → ${r.second_http_status}` : ""})
                    </Badge>
                    {r.passed && stampLabel && <Badge variant="info">{stampLabel}</Badge>}
                  </div>
                )}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 w-full sm:w-auto"
                loading={busy}
                loadingText="Executando…"
                disabled={busy || Boolean(runningScenario) || creating}
                onClick={() => void handleRunScenario(sc.id, sc.label, sc.needsCharge)}
              >
                <Play aria-hidden="true" className="size-3.5 mr-1" />
                {willCreateAndRun ? "Criar e executar" : "Executar"}
              </Button>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
