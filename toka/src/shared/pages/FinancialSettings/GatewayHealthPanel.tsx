import { useCallback, useEffect, useState } from "react";
import { Activity, AlertCircle, AlertTriangle, CheckCircle2, RefreshCw, RotateCcw, ShieldCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { FinancialActionPanel, PanelSection } from "../../components/finance/FinancialActionPanel";
import { notifyApiError } from "../../services/errorToast";
import {
  paymentGatewayService,
  type GatewayEnvironment,
  type GatewayHealthItem,
  type GatewayHealthResponse,
  type PendingGatewayActionItem,
} from "../../services/paymentGateway.service";
import { Alert, AlertDescription } from "../../ui/alert";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "../../ui/input-otp";
import { Label } from "../../ui/label";
import { LAYER } from "../../ui/layers";
import { Textarea } from "../../ui/textarea";

function healthLabel(item: GatewayHealthItem): { label: string; variant: "success" | "warning" | "critical"; icon: typeof CheckCircle2 } {
  if (item.circuit_state === "open" || item.last_test_ok === false) {
    return { label: "Indisponível", variant: "critical", icon: XCircle };
  }
  const hasWarn =
    item.circuit_state === "half_open" ||
    item.stats_24h.signature_invalid > 0 ||
    item.stats_24h.ip_blocked > 0 ||
    item.stats_24h.error > 0;
  if (hasWarn) {
    return { label: "Atenção", variant: "warning", icon: AlertTriangle };
  }
  return { label: "Saudável", variant: "success", icon: CheckCircle2 };
}

function fmtDate(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function GatewayHealthPanel({
  canManage,
  onFilterAudit,
}: {
  canManage: boolean;
  onFilterAudit: (status: string, gatewayConfigId?: string) => void;
}) {
  const [health, setHealth] = useState<GatewayHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [pinging, setPinging] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [resolveTarget, setResolveTarget] = useState<{ item: PendingGatewayActionItem; environment: GatewayEnvironment } | null>(null);
  const [retryStepUpTarget, setRetryStepUpTarget] = useState<{ item: PendingGatewayActionItem; environment: GatewayEnvironment } | null>(null);
  const [stepUpCode, setStepUpCode] = useState("");
  const [stepUpTouched, setStepUpTouched] = useState(false);
  const [resolveNote, setResolveNote] = useState("");
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelSubmitting, setPanelSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await paymentGatewayService.getHealth();
      setHealth(res);
      setUnavailable(false);
      setError(null);
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 404) {
        setUnavailable(true);
        setError(null);
      } else {
        setError("Não foi possível carregar o painel de saúde dos gateways.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePingAll = async () => {
    setPinging(true);
    try {
      const res = await paymentGatewayService.pingAllHealth();
      const total = res.results.length;
      const okCount = res.results.filter((r) => r.ok).length;
      if (total === 0) {
        toast.info("Nenhum gateway ativo para testar.");
      } else if (okCount === total) {
        toast.success(`Todos os ${total} gateways responderam normalmente.`);
      } else {
        toast.warning(`${okCount} de ${total} gateways responderam normalmente.`);
      }
      await load();
    } catch (err) {
      notifyApiError(err, { context: "Testar saúde agora" });
    } finally {
      setPinging(false);
    }
  };

  const handleRetry = async (item: PendingGatewayActionItem, environment: GatewayEnvironment) => {
    if (environment === "production") {
      setStepUpCode("");
      setStepUpTouched(false);
      setPanelError(null);
      setRetryStepUpTarget({ item, environment });
      return;
    }
    setActionBusyId(item.id);
    try {
      await paymentGatewayService.retryPendingAction(item.id);
      toast.success("Nova tentativa de cancelamento agendada.");
      await load();
    } catch (err) {
      notifyApiError(err, { context: "Reprocessar cancelamento" });
    } finally {
      setActionBusyId(null);
    }
  };

  const openResolveDialog = (item: PendingGatewayActionItem, environment: GatewayEnvironment) => {
    setStepUpCode("");
    setStepUpTouched(false);
    setResolveNote("");
    setPanelError(null);
    setResolveTarget({ item, environment });
  };

  const submitRetryStepUp = async () => {
    if (!retryStepUpTarget) return;
    setStepUpTouched(true);
    if (stepUpCode.trim().length !== 6) {
      setPanelError("Informe o código 2FA de 6 dígitos.");
      return;
    }
    setPanelSubmitting(true);
    setPanelError(null);
    try {
      await paymentGatewayService.retryPendingAction(retryStepUpTarget.item.id, stepUpCode.trim());
      toast.success("Nova tentativa de cancelamento agendada.");
      setRetryStepUpTarget(null);
      await load();
    } catch (err) {
      setPanelError("Não foi possível reprocessar a ação. Verifique o código 2FA e tente novamente.");
      notifyApiError(err, { context: "Reprocessar cancelamento" });
    } finally {
      setPanelSubmitting(false);
    }
  };

  const submitResolveProduction = async () => {
    if (!resolveTarget) return;
    setStepUpTouched(true);
    if (stepUpCode.trim().length !== 6) {
      setPanelError("Informe o código 2FA de 6 dígitos.");
      return;
    }
    setPanelSubmitting(true);
    setPanelError(null);
    try {
      await paymentGatewayService.resolvePendingActionManual(
        resolveTarget.item.id,
        resolveNote.trim() || "Resolvido manualmente pelo operador",
        stepUpCode.trim(),
      );
      toast.success("Pendência marcada como resolvida manualmente.");
      setResolveTarget(null);
      await load();
    } catch (err) {
      setPanelError("Não foi possível concluir a resolução manual. Verifique o código 2FA e tente novamente.");
      notifyApiError(err, { context: "Marcar pendência como resolvida" });
    } finally {
      setPanelSubmitting(false);
    }
  };

  if (unavailable) {
    return (
      <Alert variant="info">
        <Activity aria-hidden="true" className="size-4" />
        <AlertDescription className="text-xs text-foreground">
          O monitoramento detalhado de saúde e fila estará disponível assim que o servidor financeiro for atualizado.
        </AlertDescription>
      </Alert>
    );
  }

  if (loading && !health) {
    return (
      <div role="status" className="py-8 text-center text-sm text-muted-foreground">
        Carregando saúde e fila…
      </div>
    );
  }

  const items = health?.gateways ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="space-y-0.5">
          <h4 className="text-sm font-semibold text-foreground">Saúde das conexões e fila de cancelamentos</h4>
          <p className="text-xs text-muted-foreground">
            Conexão do provedor e pendências de cancelamento são exibidas separadamente para facilitar a operação.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="outline" size="sm" onClick={() => { setLoading(true); void load(); }} disabled={loading}>
            <RefreshCw className="size-3.5 mr-1.5" />
            Atualizar
          </Button>
          {canManage && items.length > 0 && (
            <Button size="sm" loading={pinging} loadingText="Testando…" onClick={() => void handlePingAll()}>
              <ShieldCheck className="size-3.5 mr-1.5" />
              Testar saúde agora
            </Button>
          )}
        </div>
      </div>

      {error && (
        <Alert variant="critical">
          <AlertCircle aria-hidden="true" className="size-4" />
          <AlertDescription className="flex items-center justify-between gap-3 w-full">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={() => { setLoading(true); void load(); }}>
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {items.length === 0 ? (
        <Card className="p-6 text-center text-xs text-muted-foreground border-border">
          Nenhum gateway configurado para monitorar.
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const st = healthLabel(item);
            const Icon = st.icon;
            const failedCount = item.pending_actions?.failed_permanent ?? 0;
            const pendingCount = (item.pending_actions?.pending ?? 0) + (item.pending_actions?.processing ?? 0);
            const recent = item.pending_actions?.recent ?? [];
            return (
              <Card key={item.gateway_config_id} className="p-4 space-y-3 border-border">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-foreground">{item.provider}</span>
                    <Badge variant={item.environment === "sandbox" ? "warning" : "info"}>
                      {item.environment === "sandbox" ? "TESTE" : "PRODUÇÃO"}
                    </Badge>
                    <Badge variant={st.variant}>
                      <Icon aria-hidden="true" className="size-3" /> {st.label}
                    </Badge>
                    {failedCount > 0 && (
                      <Badge variant="warning">
                        <AlertTriangle aria-hidden="true" className="size-3" /> {failedCount} {failedCount > 1 ? "ações pendentes" : "ação pendente"}
                      </Badge>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {item.open_charges_count} cobrança{item.open_charges_count === 1 ? "" : "s"} em aberto
                    {item.last_test_latency_ms != null ? ` · ${item.last_test_latency_ms} ms` : ""}
                  </span>
                </div>

                {item.circuit_state !== "closed" && (
                  <p className="text-xs text-status-critical bg-status-critical-soft rounded-lg px-3 py-2">
                    Conexão pausada temporariamente por falhas seguidas
                    {item.open_until ? ` (nova tentativa às ${fmtDate(item.open_until)})` : ""}.
                  </p>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => onFilterAudit("processed", item.gateway_config_id)}
                    className="rounded-lg border border-border bg-muted/30 p-2.5 text-left hover:bg-muted transition-colors"
                  >
                    <span className="block text-muted-foreground">Aceitas (24h)</span>
                    <span className="text-sm font-bold text-foreground tabular-nums">{item.stats_24h.processed}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onFilterAudit("signature_invalid", item.gateway_config_id)}
                    className="rounded-lg border border-border bg-muted/30 p-2.5 text-left hover:bg-muted transition-colors"
                  >
                    <span className="block text-muted-foreground">Assinatura falsa (24h)</span>
                    <span className="text-sm font-bold text-foreground tabular-nums">{item.stats_24h.signature_invalid}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onFilterAudit("ip_blocked", item.gateway_config_id)}
                    className="rounded-lg border border-border bg-muted/30 p-2.5 text-left hover:bg-muted transition-colors"
                  >
                    <span className="block text-muted-foreground">Origem bloqueada (24h)</span>
                    <span className="text-sm font-bold text-foreground tabular-nums">{item.stats_24h.ip_blocked}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onFilterAudit("error", item.gateway_config_id)}
                    className="rounded-lg border border-border bg-muted/30 p-2.5 text-left hover:bg-muted transition-colors"
                  >
                    <span className="block text-muted-foreground">Erros (24h)</span>
                    <span className="text-sm font-bold text-foreground tabular-nums">{item.stats_24h.error}</span>
                  </button>
                </div>

                {item.rotation_expires_at && (
                  <p className="text-xs text-status-warning">
                    Endereço anterior válido até {fmtDate(item.rotation_expires_at)}. Atualize no painel do provedor antes desse prazo.
                  </p>
                )}

                {recent.length > 0 && (
                  <div className="space-y-2 border-t border-border pt-3">
                    <p className="text-xs font-semibold text-foreground">
                      Fila de cancelamentos ({pendingCount} em andamento · {failedCount} não concluídos)
                    </p>
                    <div className="space-y-2">
                      {recent.map((act) => (
                        <div
                          key={act.id}
                          className="rounded-lg border border-border bg-muted/20 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <p className="font-medium text-foreground">
                              Cobrança <span className="font-mono">{act.charge_id.slice(0, 8)}</span> · {act.attempts}/{act.max_attempts} tentativas
                            </p>
                            {act.last_error && (
                              <p className="text-muted-foreground break-words">{act.last_error}</p>
                            )}
                          </div>
                          {canManage && act.status === "failed_permanent" && (
                            <div className="flex flex-wrap gap-2 shrink-0">
                              <Button
                                variant="outline"
                                size="sm"
                                loading={actionBusyId === act.id}
                                onClick={() => void handleRetry(act, item.environment)}
                              >
                                <RotateCcw className="size-3.5 mr-1" />
                                Reprocessar
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => openResolveDialog(act, item.environment)}
                              >
                                Marcar resolvido
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(resolveTarget && resolveTarget.environment !== "production")}
        variant="warning"
        title="Marcar cancelamento como resolvido manualmente?"
        description="Use esta opção apenas se você já cancelou o link antigo diretamente no painel do provedor ou confirmou que ele expirou."
        confirmLabel="Marcar como resolvido"
        onCancel={() => setResolveTarget(null)}
        onConfirm={async () => {
          if (!resolveTarget) return;
          await paymentGatewayService.resolvePendingActionManual(
            resolveTarget.item.id,
            "Resolvido manualmente pelo operador",
          );
          toast.success("Pendência marcada como resolvida manualmente.");
          setResolveTarget(null);
          await load();
        }}
      />

      <FinancialActionPanel
        open={Boolean(retryStepUpTarget)}
        onClose={() => setRetryStepUpTarget(null)}
        title="Reprocessar cancelamento em produção"
        subtitle={retryStepUpTarget ? `Cobrança ${retryStepUpTarget.item.charge_id.slice(0, 8)}` : undefined}
        icon={<RotateCcw aria-hidden="true" className="size-4" />}
        iconClassName="bg-status-warning-soft text-status-warning"
        size="md"
        zIndex={LAYER.panelAction}
        formId="gateway-retry-stepup-form"
        submitLabel="Confirmar reprocessamento"
        submitVariant="default"
        submitting={panelSubmitting}
        submittingLabel="Agendando…"
        error={panelError}
      >
        <form
          id="gateway-retry-stepup-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submitRetryStepUp();
          }}
        >
          <PanelSection
            title="Confirmação em duas etapas"
            description="Esta pendência pertence ao ambiente de produção. Digite seu código de 6 dígitos para agendar uma nova tentativa de cancelamento no provedor."
          >
            <div className="space-y-2">
              <Label htmlFor="gateway-retry-otp">Código 2FA (6 dígitos)</Label>
              <InputOTP
                id="gateway-retry-otp"
                maxLength={6}
                pattern={REGEXP_ONLY_DIGITS}
                value={stepUpCode}
                onChange={(val) => {
                  setStepUpCode(val);
                  if (panelError) setPanelError(null);
                }}
                onBlur={() => setStepUpTouched(true)}
                aria-invalid={stepUpTouched && stepUpCode.trim().length !== 6}
                aria-describedby={stepUpTouched && stepUpCode.trim().length !== 6 ? "gateway-retry-otp-error" : undefined}
              >
                <InputOTPGroup>
                  <InputOTPSlot index={0} />
                  <InputOTPSlot index={1} />
                  <InputOTPSlot index={2} />
                </InputOTPGroup>
                <InputOTPSeparator />
                <InputOTPGroup>
                  <InputOTPSlot index={3} />
                  <InputOTPSlot index={4} />
                  <InputOTPSlot index={5} />
                </InputOTPGroup>
              </InputOTP>
              {stepUpTouched && stepUpCode.trim().length !== 6 && (
                <p id="gateway-retry-otp-error" role="alert" className="text-xs text-status-critical">
                  Informe o código 2FA de 6 dígitos.
                </p>
              )}
            </div>
          </PanelSection>
        </form>
      </FinancialActionPanel>

      <FinancialActionPanel
        open={Boolean(resolveTarget && resolveTarget.environment === "production")}
        onClose={() => setResolveTarget(null)}
        title="Marcar cancelamento como resolvido"
        subtitle={resolveTarget ? `Cobrança ${resolveTarget.item.charge_id.slice(0, 8)} · produção` : undefined}
        icon={<ShieldCheck aria-hidden="true" className="size-4" />}
        iconClassName="bg-status-warning-soft text-status-warning"
        size="md"
        zIndex={LAYER.panelAction}
        formId="gateway-resolve-manual-form"
        submitLabel="Marcar como resolvido"
        submitVariant="default"
        submitting={panelSubmitting}
        submittingLabel="Salvando…"
        error={panelError}
      >
        <form
          id="gateway-resolve-manual-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submitResolveProduction();
          }}
        >
          <PanelSection
            title="Justificativa"
            description="Use esta opção apenas se você já cancelou o link antigo diretamente no painel do provedor ou confirmou que ele expirou."
          >
            <div className="space-y-2">
              <Label htmlFor="gateway-resolve-note">Observação (opcional)</Label>
              <Textarea
                id="gateway-resolve-note"
                value={resolveNote}
                onChange={(e) => setResolveNote(e.target.value)}
                placeholder="Ex.: Link cancelado manualmente no painel do provedor."
                rows={3}
              />
            </div>
          </PanelSection>
          <PanelSection title="Confirmação em duas etapas">
            <div className="space-y-2">
              <Label htmlFor="gateway-resolve-otp">Código 2FA (6 dígitos)</Label>
              <InputOTP
                id="gateway-resolve-otp"
                maxLength={6}
                pattern={REGEXP_ONLY_DIGITS}
                value={stepUpCode}
                onChange={(val) => {
                  setStepUpCode(val);
                  if (panelError) setPanelError(null);
                }}
                onBlur={() => setStepUpTouched(true)}
                aria-invalid={stepUpTouched && stepUpCode.trim().length !== 6}
                aria-describedby={stepUpTouched && stepUpCode.trim().length !== 6 ? "gateway-resolve-otp-error" : undefined}
              >
                <InputOTPGroup>
                  <InputOTPSlot index={0} />
                  <InputOTPSlot index={1} />
                  <InputOTPSlot index={2} />
                </InputOTPGroup>
                <InputOTPSeparator />
                <InputOTPGroup>
                  <InputOTPSlot index={3} />
                  <InputOTPSlot index={4} />
                  <InputOTPSlot index={5} />
                </InputOTPGroup>
              </InputOTP>
              {stepUpTouched && stepUpCode.trim().length !== 6 && (
                <p id="gateway-resolve-otp-error" role="alert" className="text-xs text-status-critical">
                  Informe o código 2FA de 6 dígitos.
                </p>
              )}
            </div>
          </PanelSection>
        </form>
      </FinancialActionPanel>
    </div>
  );
}
