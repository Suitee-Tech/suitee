import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  FlaskConical,
  History,
  Info,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import {
  FinancialActionNotice,
  FinancialActionPanel,
  PanelSection,
} from "../../components/finance/FinancialActionPanel";
import { useAuth } from "../../context/AuthContext";
import { usePermissionsContext } from "../../context/PermissionsContext";
import { notifyApiError } from "../../services/errorToast";
import {
  paymentGatewayService,
  type GatewayHealthItem,
  type ListGatewaysResponse,
  type TenantGatewayConfig,
} from "../../services/paymentGateway.service";
import { Alert, AlertDescription } from "../../ui/alert";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Checkbox } from "../../ui/checkbox";
import { Input } from "../../ui/input";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "../../ui/input-otp";
import { Label } from "../../ui/label";
import { LAYER } from "../../ui/layers";
import { NativeSelect } from "../../ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../ui/tabs";
import { Textarea } from "../../ui/textarea";
import { GatewayHealthPanel } from "./GatewayHealthPanel";
import { GatewayWizardModal } from "./GatewayWizardModal";
import { PaymentGatewayAuditPanel } from "./PaymentGatewayAuditPanel";
import { ProductionChecklistCard } from "./ProductionChecklistCard";
import { ProviderCard } from "./ProviderCard";
import { SandboxLabTab } from "./SandboxLabTab";

type SubTab = "gateways" | "health" | "sandbox" | "audit";

type PanelActionState = {
  kind: "activate" | "rotate" | "disable" | "delete";
  config: TenantGatewayConfig;
} | null;

type ConfirmState = {
  kind: "disable" | "delete";
  config: TenantGatewayConfig;
} | null;

const SUB_TABS: Array<{ id: SubTab; label: string; icon: typeof Wallet }> = [
  { id: "gateways", label: "Gateways", icon: Wallet },
  { id: "health", label: "Saúde e Fila", icon: Activity },
  { id: "sandbox", label: "Laboratório de Testes", icon: FlaskConical },
  { id: "audit", label: "Histórico de Notificações", icon: History },
];

export function PaymentGatewayTab() {
  const { user } = useAuth();
  const activeCompanyId = user?.current_company_id ?? "";
  const { can } = usePermissionsContext();
  const canManage = can("finance:manage_gateway");

  const [subTab, setSubTab] = useState<SubTab>("gateways");
  const [auditFilter, setAuditFilter] = useState<{ status: string; gatewayId: string }>({
    status: "",
    gatewayId: "",
  });
  const [data, setData] = useState<ListGatewaysResponse | null>(null);
  const [healthMap, setHealthMap] = useState<Map<string, GatewayHealthItem>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardInitialStep, setWizardInitialStep] = useState<1 | 2 | 3>(1);
  const [editing, setEditing] = useState<TenantGatewayConfig | null>(null);

  const [panelAction, setPanelAction] = useState<PanelActionState>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const [securityCode, setSecurityCode] = useState("");
  const [otpTouched, setOtpTouched] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideAck, setOverrideAck] = useState(false);
  const [graceHours, setGraceHours] = useState("24");
  const [actionError, setActionError] = useState<string | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);
  const [rotatedNotice, setRotatedNotice] = useState<{ provider: string; expiresAt?: string } | null>(null);

  const loadSeqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const res = await paymentGatewayService.listGateways();
      if (seq !== loadSeqRef.current) return;
      setData(res);
      setError(null);
      try {
        const h = await paymentGatewayService.getHealth();
        if (seq !== loadSeqRef.current) return;
        const nextMap = new Map<string, GatewayHealthItem>();
        for (const item of h.gateways ?? []) {
          nextMap.set(item.gateway_config_id, item);
        }
        setHealthMap(nextMap);
      } catch {
        if (seq === loadSeqRef.current) setHealthMap(new Map());
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError("Não foi possível carregar os gateways de pagamento da empresa.");
      notifyApiError(err, { context: "Gateways de pagamento", silent: true });
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, []);

  // Reset all modal/draft state and reload immediately whenever the user switches company
  // so credentials from Company A can NEVER be saved into Company B.
  useEffect(() => {
    loadSeqRef.current += 1;
    setData(null);
    setHealthMap(new Map());
    setWizardOpen(false);
    setEditing(null);
    setPanelAction(null);
    setConfirmState(null);
    setRotatedNotice(null);
    setSecurityCode("");
    setOverrideReason("");
    setOverrideAck(false);
    setLoading(true);
    void load();
  }, [activeCompanyId, load]);

  useEffect(() => {
    if (!canManage && subTab === "audit") {
      setSubTab("gateways");
    }
  }, [canManage, subTab]);

  // Keep editing snapshot fresh after reloading list (so revisionConflict recovery succeeds).
  useEffect(() => {
    if (!editing || !data?.configs) return;
    const latest = data.configs.find((c) => c.id === editing.id);
    if (latest && latest.revision !== editing.revision) {
      setEditing(latest);
    }
  }, [data, editing]);

  const capMap = useMemo(() => {
    const m = new Map<string, NonNullable<ListGatewaysResponse["catalog"]>[number]>();
    for (const item of data?.catalog ?? []) {
      m.set(item.provider, item);
    }
    return m;
  }, [data]);

  const prodFocus = useMemo(() => {
    const configs = data?.configs ?? [];
    return (
      configs.find((c) => c.environment === "production" && c.is_default) ??
      configs.find((c) => c.environment === "production") ??
      null
    );
  }, [data]);

  const currentProdDefault = useMemo(() => {
    if (!panelAction || panelAction.kind !== "activate") return null;
    return (
      (data?.configs ?? []).find(
        (c) =>
          c.environment === panelAction.config.environment &&
          c.is_default &&
          c.id !== panelAction.config.id,
      ) ?? null
    );
  }, [data, panelAction]);

  const handleTest = async (cfg: TenantGatewayConfig) => {
    setBusyId(cfg.id);
    try {
      const res = await paymentGatewayService.testGateway({ gateway_config_id: cfg.id });
      if (res.ok) {
        toast.success(`Conexão aprovada (${res.latency_ms} ms)`);
      } else {
        toast.error(res.error || "Falha ao testar conexão com o provedor.");
      }
      await load();
    } catch (err) {
      notifyApiError(err, { context: "Testar gateway" });
    } finally {
      setBusyId(null);
    }
  };

  const executeDisable = async (cfg: TenantGatewayConfig, code?: string) => {
    setBusyId(cfg.id);
    try {
      const updated = await paymentGatewayService.disableGateway(cfg.id, code);
      toast.success(
        updated.status === "webhook_only"
          ? "Alterado para Recebendo confirmações (há cobranças em aberto)."
          : "Gateway desativado.",
      );
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const executeDelete = async (cfg: TenantGatewayConfig, code?: string) => {
    setBusyId(cfg.id);
    try {
      await paymentGatewayService.deleteGateway(cfg.id, code);
      toast.success("Gateway removido.");
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const openPanelAction = (kind: NonNullable<PanelActionState>["kind"], config: TenantGatewayConfig) => {
    setSecurityCode("");
    setOtpTouched(false);
    setOverrideReason("");
    setOverrideAck(false);
    setGraceHours("24");
    setActionError(null);
    setPanelAction({ kind, config });
  };

  const requestDisable = (cfg: TenantGatewayConfig) => {
    if (cfg.environment === "production") {
      openPanelAction("disable", cfg);
      return;
    }
    setConfirmState({ kind: "disable", config: cfg });
  };

  const requestDelete = (cfg: TenantGatewayConfig) => {
    if (cfg.environment === "production") {
      openPanelAction("delete", cfg);
      return;
    }
    setConfirmState({ kind: "delete", config: cfg });
  };

  const trimmedOverride = overrideReason.trim();
  const parsedGrace = graceHours === "" ? NaN : Number(graceHours);
  const graceInvalid =
    panelAction?.kind === "rotate" &&
    (!Number.isInteger(parsedGrace) || parsedGrace < 0 || parsedGrace > 72);
  const needsOverride =
    panelAction?.kind === "activate" &&
    panelAction.config.environment === "production" &&
    !panelAction.config.readiness.ready;
  const overrideInvalid = Boolean(needsOverride) && (trimmedOverride.length < 15 || !overrideAck);
  const cleanOTP = securityCode.replace(/\D/g, "").slice(0, 6);
  const needsStepUp = panelAction?.config.environment === "production";
  const otpInvalid = Boolean(needsStepUp) && cleanOTP.length !== 6;
  const panelOpenCharges = panelAction
    ? healthMap.get(panelAction.config.id)?.open_charges_count ?? panelAction.config.open_charges_count
    : undefined;

  const submitPanelAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!panelAction) return;
    setOtpTouched(true);
    setActionError(null);
    if (graceInvalid) {
      setActionError("Informe uma janela de convivência inteira entre 0 e 72 horas.");
      return;
    }
    if (needsOverride && trimmedOverride.length < 15) {
      setActionError("A justificativa auditada precisa ter ao menos 15 caracteres.");
      return;
    }
    if (needsOverride && !overrideAck) {
      setActionError("Confirme que você entende os riscos de ativar com o checklist incompleto.");
      return;
    }
    if (otpInvalid) {
      setActionError("Informe o código 2FA de 6 dígitos para confirmar a operação em produção.");
      return;
    }

    const { kind, config } = panelAction;
    setSubmittingAction(true);
    setBusyId(config.id);
    try {
      if (kind === "activate") {
        await paymentGatewayService.activateGateway(config.id, {
          expected_revision: config.revision,
          override_reason: trimmedOverride || undefined,
          security_code: needsStepUp ? cleanOTP : undefined,
        });
        toast.success("Gateway promovido a padrão!");
      } else if (kind === "rotate") {
        const updated = await paymentGatewayService.rotateWebhookKey(config.id, {
          expected_revision: config.revision,
          grace_hours: parsedGrace,
          security_code: needsStepUp ? cleanOTP : undefined,
        });
        setRotatedNotice({
          provider: capMap.get(config.provider)?.display_name ?? config.provider,
          expiresAt: updated.previous_webhook_key_expires_at,
        });
        toast.success("Endereço de notificações atualizado!");
      } else if (kind === "disable") {
        await executeDisable(config, needsStepUp ? cleanOTP : undefined);
      } else if (kind === "delete") {
        await executeDelete(config, needsStepUp ? cleanOTP : undefined);
      }
      setPanelAction(null);
      if (kind === "activate" || kind === "rotate") await load();
    } catch (err: unknown) {
      const anyErr = err as { response?: { data?: { code?: string; message?: string } } };
      const code = anyErr?.response?.data?.code;
      if (code === "step_up_required") {
        setSecurityCode("");
        setActionError("Ative a verificação em duas etapas (2FA) no seu perfil para confirmar alterações em produção. Caso utilize 2FA por e-mail, configure um aplicativo autenticador nas Configurações da conta.");
      } else if (code === "step_up_invalid") {
        setSecurityCode("");
        setActionError("Código 2FA inválido ou expirado. Digite novamente.");
      } else {
        setActionError(anyErr?.response?.data?.message ?? "Não foi possível concluir a operação.");
      }
      notifyApiError(err, { context: "Operação de gateway", silent: true });
    } finally {
      setSubmittingAction(false);
      setBusyId(null);
    }
  };

  const configs = data?.configs ?? [];
  const catalog = data?.catalog ?? [];
  const prodCap = prodFocus ? capMap.get(prodFocus.provider) : undefined;
  const visibleTabs = canManage ? SUB_TABS : SUB_TABS.filter((t) => t.id !== "audit");

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-foreground">Gateways de Pagamento da Empresa</h3>
          <p className="text-xs text-muted-foreground">
            Cada empresa configura suas próprias credenciais (criptografadas com AES-256-GCM) e valida em ambiente de teste antes de ativar produção.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            className="whitespace-nowrap"
            onClick={() => {
              setLoading(true);
              void load();
            }}
            disabled={loading}
          >
            <RefreshCw className={clsx("size-3.5 mr-1.5", loading && "animate-spin")} />
            Atualizar
          </Button>
          {canManage && catalog.length > 0 && (
            <Button
              size="sm"
              className="whitespace-nowrap"
              onClick={() => {
                setEditing(null);
                setWizardInitialStep(1);
                setWizardOpen(true);
              }}
            >
              <Plus className="size-4 mr-1" />
              Adicionar gateway
            </Button>
          )}
        </div>
      </div>

      {error && (
        <Alert variant="critical">
          <AlertCircle aria-hidden="true" className="size-4" />
          <AlertDescription className="flex items-center justify-between gap-3 w-full">
            <span>{error}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setLoading(true);
                void load();
              }}
            >
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {rotatedNotice && (
        <Alert variant="info">
          <Info aria-hidden="true" className="size-4" />
          <AlertDescription className="text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full">
            <span>
              Novo endereço de notificações gerado para <strong>{capMap.get(rotatedNotice.provider)?.display_name ?? rotatedNotice.provider}</strong>. Atualize no painel do provedor
              {rotatedNotice.expiresAt
                ? ` antes de ${new Date(rotatedNotice.expiresAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`
                : "."}
            </span>
            <Button variant="outline" size="sm" onClick={() => setRotatedNotice(null)}>
              Entendi
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <Tabs value={subTab} onValueChange={(v) => setSubTab(v as SubTab)} className="space-y-4">
        {/* Mobile selector avoids double horizontal scrolling bars under FinancialSettings tabs */}
        <div className="sm:hidden">
          <Label htmlFor="pg-subtab-select" className="sr-only">
            Seção do gateway de pagamento
          </Label>
          <NativeSelect
            id="pg-subtab-select"
            value={subTab}
            onChange={(e) => setSubTab(e.target.value as SubTab)}
            className="w-full"
          >
            {visibleTabs.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </div>

        <TabsList className="hidden sm:inline-flex h-auto bg-transparent p-0 border-b border-border rounded-none w-full justify-start gap-1">
          {visibleTabs.map(({ id, label, icon: Icon }) => (
            <TabsTrigger
              key={id}
              value={id}
              className="flex-none rounded-none border-b-2 border-transparent px-3 py-2 text-xs font-medium text-muted-foreground data-[state=active]:bg-transparent data-[state=active]:border-primary data-[state=active]:text-primary data-[state=active]:shadow-none"
            >
              <Icon aria-hidden="true" className="size-3.5" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>

        {loading && !data ? (
          <div role="status" className="py-10 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Carregando gateways…
          </div>
        ) : (
          <>
            <TabsContent value="gateways" className="space-y-4 mt-0">
              {canManage && data && data.trusted_proxies_configured === false && (
                <Alert variant="warning">
                  <AlertTriangle aria-hidden="true" className="size-4" />
                  <AlertDescription className="text-xs text-foreground">
                    <span>
                      A restrição por IP está indisponível até o suporte técnico concluir a configuração do servidor.
                    </span>
                  </AlertDescription>
                </Alert>
              )}

              {canManage && data?.env_fallback_active && (
                <Alert variant="warning">
                  <AlertTriangle aria-hidden="true" className="size-4" />
                  <AlertDescription className="text-xs text-foreground">
                    <span>
                      Este servidor ainda mantém compatibilidade temporária com credenciais globais legadas. Configure um gateway próprio acima para maior segurança.
                    </span>
                  </AlertDescription>
                </Alert>
              )}

              {configs.length === 0 ? (
                <Card className="p-6 text-center space-y-2 border-border">
                  <Wallet aria-hidden="true" className="size-8 mx-auto text-muted-foreground" />
                  <p className="text-sm font-medium text-foreground">Nenhum gateway configurado</p>
                  <p className="text-xs text-muted-foreground">
                    Enquanto não houver gateway ativo, baixas manuais continuam funcionando normalmente e a emissão de links online fica desativada.
                  </p>
                </Card>
              ) : (
                <div className="space-y-3">
                  {configs.map((cfg) => (
                    <ProviderCard
                      key={cfg.id}
                      config={cfg}
                      capabilities={capMap.get(cfg.provider)}
                      health={healthMap.get(cfg.id)}
                      canManage={canManage}
                      busy={busyId === cfg.id}
                      onEdit={(item) => {
                        setEditing(item);
                        setWizardInitialStep(1);
                        setWizardOpen(true);
                      }}
                      onTest={(item) => void handleTest(item)}
                      onActivate={(item) => openPanelAction("activate", item)}
                      onDisable={requestDisable}
                      onRotateKey={(item) => openPanelAction("rotate", item)}
                      onDelete={requestDelete}
                    />
                  ))}
                </div>
              )}

              {prodFocus && (
                <ProductionChecklistCard
                  readiness={prodFocus.readiness}
                  lgpdAccepted={Boolean(prodFocus.lgpd_dpa_accepted_at)}
                  requiresIntlAck={prodCap?.requires_intl_ack}
                  intlAckAccepted={Boolean(prodFocus.intl_transfer_ack_at)}
                  onTestConnection={canManage ? () => void handleTest(prodFocus) : undefined}
                  onOpenSandbox={() => setSubTab("sandbox")}
                  onOpenCompliance={
                    canManage
                      ? () => {
                          setEditing(prodFocus);
                          setWizardInitialStep(3);
                          setWizardOpen(true);
                        }
                      : undefined
                  }
                />
              )}
            </TabsContent>

            <TabsContent value="health" className="mt-0">
              <GatewayHealthPanel
                key={activeCompanyId}
                canManage={canManage}
                onFilterAudit={(status, gatewayId) => {
                  setAuditFilter({ status, gatewayId: gatewayId ?? "" });
                  setSubTab(canManage ? "audit" : "health");
                }}
              />
            </TabsContent>

            <TabsContent value="sandbox" className="mt-0">
              <SandboxLabTab
                key={activeCompanyId}
                configs={configs}
                sandboxEnabledInEnv={Boolean(data?.sandbox_enabled_in_env ?? true)}
                onCompleted={() => void load()}
              />
            </TabsContent>

            {canManage && (
              <TabsContent value="audit" className="mt-0">
                <PaymentGatewayAuditPanel
                  key={activeCompanyId}
                  initialStatus={auditFilter.status}
                  initialGatewayConfigId={auditFilter.gatewayId}
                />
              </TabsContent>
            )}
          </>
        )}
      </Tabs>

      <GatewayWizardModal
        open={wizardOpen}
        catalog={catalog}
        editing={editing}
        initialStep={wizardInitialStep}
        onClose={() => setWizardOpen(false)}
        onSaved={() => void load()}
      />

      <ConfirmDialog
        open={Boolean(confirmState)}
        variant={confirmState?.kind === "delete" ? "danger" : "warning"}
        title={
          confirmState?.kind === "delete"
            ? `Excluir configuração de teste (${confirmState.config.provider})?`
            : `Desativar configuração de teste (${confirmState?.config.provider ?? ""})?`
        }
        description={
          confirmState?.kind === "delete"
            ? "Esta configuração de teste será removida da lista. As simulações anteriores permanecem registradas para consulta."
            : "Se houver cobranças de teste em aberto vinculadas, ela mudará para Recebendo confirmações."
        }
        confirmLabel={confirmState?.kind === "delete" ? "Excluir" : "Desativar"}
        onCancel={() => setConfirmState(null)}
        onConfirm={async () => {
          if (!confirmState) return;
          if (confirmState.kind === "delete") {
            await executeDelete(confirmState.config);
          } else {
            await executeDisable(confirmState.config);
          }
          setConfirmState(null);
        }}
      />

      <FinancialActionPanel
        open={Boolean(panelAction)}
        onClose={() => setPanelAction(null)}
        title={
          panelAction
            ? panelAction.kind === "activate"
              ? `Ativar ${panelAction.config.provider} (${panelAction.config.environment === "production" ? "Produção" : "Teste"})`
              : panelAction.kind === "rotate"
                ? "Trocar endereço de notificações"
                : panelAction.kind === "disable"
                  ? `Desativar ${panelAction.config.provider}`
                  : `Excluir ${panelAction.config.provider}`
            : ""
        }
        subtitle={panelAction ? `Versão #${panelAction.config.revision}` : undefined}
        icon={panelAction?.kind === "rotate" ? <KeyRound className="size-5" /> : <ShieldAlert className="size-5" />}
        iconClassName={
          panelAction?.kind === "delete"
            ? "bg-status-critical-soft text-status-critical"
            : "bg-status-warning-soft text-status-warning"
        }
        size="md"
        zIndex={LAYER.panelAction}
        formId="pg-stepup-action-form"
        submitLabel={
          panelAction?.kind === "activate"
            ? "Ativar como padrão"
            : panelAction?.kind === "rotate"
              ? "Atualizar endereço"
              : panelAction?.kind === "disable"
                ? "Desativar"
                : "Excluir"
        }
        submitVariant={
          panelAction?.kind === "disable" || panelAction?.kind === "delete"
            ? "destructive"
            : "default"
        }
        submitting={submittingAction}
        disableSubmit={graceInvalid || overrideInvalid || otpInvalid}
        error={actionError}
      >
        {panelAction && (
          <form id="pg-stepup-action-form" onSubmit={(e) => void submitPanelAction(e)} className="space-y-4" noValidate>
            {panelAction.kind === "activate" && (
              <PanelSection
                title="Resumo do impacto"
                description="Revise o que muda ao promover este gateway como padrão."
              >
                <ul className="space-y-1.5 text-xs text-muted-foreground list-disc pl-4">
                  {currentProdDefault && (
                    <li>
                      O padrão atual (<strong>{capMap.get(currentProdDefault.provider)?.display_name ?? currentProdDefault.provider}</strong>) passará para <strong>Recebendo confirmações</strong>.
                    </li>
                  )}
                  <li>
                    Métodos ativos: <strong>{panelAction.config.enabled_methods?.length ? panelAction.config.enabled_methods.map((m) => (m === "CARD" ? "Cartão" : m === "BOLETO" ? "Boleto" : m)).join(", ") : "Padrão"}</strong>.
                  </li>
                  <li>
                    Tarifa: <strong>{panelAction.config.gateway_fee_bearer === "owner" ? "Proprietário (informativo)" : "Imobiliária"}</strong> · Liberação: <strong>{panelAction.config.settlement_release_policy === "on_confirmed" ? "Na confirmação" : "Após cair na conta (informativo)"}</strong>.
                  </li>
                </ul>
              </PanelSection>
            )}

            {panelAction.kind === "disable" && (
              <FinancialActionNotice>
                {panelOpenCharges != null && panelOpenCharges > 0 ? (
                  <>
                    Novos links de pagamento online deixarão de ser emitidos imediatamente. Existem <strong>{panelOpenCharges} cobranças em aberto</strong> vinculadas a este gateway; ele será alterado para{" "}
                    <strong>Recebendo confirmações</strong> para continuar conciliando os pagamentos já emitidos.
                  </>
                ) : (
                  <>
                    Novos links de pagamento online deixarão de ser emitidos imediatamente. Se houver cobranças em aberto vinculadas a este gateway de produção, ele será alterado para{" "}
                    <strong>Recebendo confirmações</strong> para continuar recebendo pagamentos.
                  </>
                )}
              </FinancialActionNotice>
            )}

            {panelAction.kind === "delete" && (
              <FinancialActionNotice>
                Apenas gateways em rascunho ou desativados podem ser excluídos. O histórico de cobranças e auditoria permanece preservado.
              </FinancialActionNotice>
            )}

            {panelAction.kind === "rotate" && (
              <PanelSection
                title="Janela de convivência"
                description="Durante este período, tanto o endereço antigo quanto o novo continuam aceitando notificações."
              >
                <div className="space-y-1.5">
                  <Label htmlFor="pg-stepup-grace-hours">Horas de convivência (0–72)</Label>
                  <Input
                    id="pg-stepup-grace-hours"
                    name="grace_hours"
                    type="text"
                    inputMode="numeric"
                    maxLength={2}
                    aria-invalid={graceInvalid}
                    value={graceHours}
                    onChange={(e) => setGraceHours(e.target.value.replace(/\D/g, ""))}
                    onBlur={() => {
                      if (graceHours === "") return;
                      const n = Math.min(72, Math.max(0, Number(graceHours)));
                      setGraceHours(String(n));
                    }}
                  />
                  {graceInvalid && (
                    <p role="alert" className="text-xs text-status-critical">
                      Informe um número inteiro entre 0 e 72.
                    </p>
                  )}
                  {!graceInvalid && graceHours === "0" && (
                    <p role="alert" className="text-xs text-status-warning font-medium">
                      Atenção: com 0 horas, o endereço antigo deixa de aceitar notificações imediatamente.
                    </p>
                  )}
                </div>
              </PanelSection>
            )}

            {needsOverride && (
              <FinancialActionNotice>
                <div className="space-y-2">
                  <p className="font-semibold">
                    Checklist de produção incompleto ({panelAction.config.readiness.missing.length} pendência{panelAction.config.readiness.missing.length > 1 ? "s" : ""})
                  </p>
                  {panelAction.config.readiness.missing.length > 0 && (
                    <ul className="list-disc pl-4 text-xs text-foreground/90 space-y-0.5">
                      {panelAction.config.readiness.missing.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  )}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="pg-stepup-override-reason" className="text-foreground">
                        Justificativa auditada (mín. 15 caracteres)
                      </Label>
                      <span
                        className={clsx(
                          "text-xs font-mono",
                          trimmedOverride.length >= 15 ? "text-status-ok" : "text-muted-foreground",
                        )}
                      >
                        {trimmedOverride.length}/15
                      </span>
                    </div>
                    <Textarea
                      id="pg-stepup-override-reason"
                      name="override_reason"
                      rows={3}
                      aria-invalid={trimmedOverride.length > 0 && trimmedOverride.length < 15}
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Descreva o motivo para ativar antes de concluir todo o checklist"
                    />
                  </div>
                  <label htmlFor="pg-stepup-override-ack" className="flex items-start gap-2 text-foreground cursor-pointer pt-1">
                    <Checkbox
                      id="pg-stepup-override-ack"
                      checked={overrideAck}
                      onCheckedChange={(v) => setOverrideAck(Boolean(v))}
                      className="mt-0.5"
                    />
                    <span>Entendo os riscos de ativar em produção com pendências no checklist.</span>
                  </label>
                </div>
              </FinancialActionNotice>
            )}

            {needsStepUp && (
              <PanelSection
                title="Confirmação 2FA obrigatória"
                description="Digite o código de 6 dígitos do seu aplicativo autenticador."
              >
                <div className="space-y-1.5">
                  <Label id="pg-stepup-security-code-label" htmlFor="pg-stepup-security-code">Código de segurança</Label>
                  <InputOTP
                    id="pg-stepup-security-code"
                    name="security_code"
                    aria-labelledby="pg-stepup-security-code-label"
                    aria-describedby={otpTouched && otpInvalid ? "pg-stepup-otp-error" : undefined}
                    maxLength={6}
                    pattern={REGEXP_ONLY_DIGITS}
                    autoComplete="one-time-code"
                    value={securityCode}
                    onChange={(val) => {
                      setOtpTouched(true);
                      setSecurityCode(val);
                    }}
                    aria-invalid={otpTouched && otpInvalid}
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
                  {otpTouched && otpInvalid && (
                    <p id="pg-stepup-otp-error" role="alert" className="text-xs text-status-critical">
                      Digite os 6 dígitos do código de segurança.
                    </p>
                  )}
                </div>
              </PanelSection>
            )}
          </form>
        )}
      </FinancialActionPanel>
    </div>
  );
}
