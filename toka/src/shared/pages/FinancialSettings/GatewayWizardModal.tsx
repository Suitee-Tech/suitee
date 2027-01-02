import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ShieldAlert,
  Wallet,
  XCircle,
  Zap,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import {
  FinancialActionNotice,
  FinancialActionPanel,
  PanelSection,
} from "../../components/finance/FinancialActionPanel";
import { notifyApiError } from "../../services/errorToast";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { Input } from "../../ui/input";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "../../ui/input-otp";
import { Label } from "../../ui/label";
import { LAYER } from "../../ui/layers";
import { NativeSelect } from "../../ui/native-select";
import { Textarea } from "../../ui/textarea";
import {
  paymentGatewayService,
  type GatewayEnvironment,
  type GatewayPingResult,
  type ProviderCapabilities,
  type TenantGatewayConfig,
  type UpsertGatewayPayload,
} from "../../services/paymentGateway.service";
import {
  checkApiKeyEnvMismatch,
  findInvalidIPs,
  isValidOptionalUrl,
} from "./gatewayValidation";

interface GatewayWizardModalProps {
  open: boolean;
  catalog: ProviderCapabilities[];
  editing?: TenantGatewayConfig | null;
  initialStep?: 1 | 2 | 3;
  onClose: () => void;
  onSaved: () => void;
}

const TOS_VERSION = "2026-12";

const STEP_META: Array<{ id: 1 | 2 | 3; label: string }> = [
  { id: 1, label: "Provedor & Credenciais" },
  { id: 2, label: "Métodos & Regras" },
  { id: 3, label: "Segurança & Conformidade" },
];

const wizardSchema = z
  .object({
    provider: z.string().min(1, "Selecione um provedor."),
    environment: z.enum(["sandbox", "production"]),
    api_key: z.string(),
    webhook_secret: z.string(),
    webhook_header: z.string(),
    webhook_sig_encoding: z.enum(["hex", "base64"]),
    webhook_sig_algo: z.enum(["sha256", "sha1"]),
    allowed_ips_text: z.string(),
    enabled_methods: z.array(z.enum(["PIX", "BOLETO", "CARD"])).min(1, "Selecione ao menos um método de pagamento."),
    gateway_fee_bearer: z.enum(["agency", "owner"]),
    settlement_release_policy: z.enum(["on_received", "on_confirmed"]),
    auto_cancel_on_manual_pay: z.boolean(),
    auto_cancel_on_edit: z.boolean(),
    base_url_override: z.string(),
    success_url: z.string(),
    cancel_url: z.string(),
    lgpd_dpa_accepted: z.boolean(),
    intl_transfer_ack: z.boolean(),
    security_code: z.string(),
  })
  .superRefine((vals, ctx) => {
    if (vals.provider === "sandbox" && vals.environment === "production") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["environment"],
        message: "O simulador interno não pode ser usado em produção.",
      });
    }
    const keyMismatch = checkApiKeyEnvMismatch(vals.provider, vals.environment, vals.api_key);
    if (keyMismatch) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["api_key"], message: keyMismatch });
    }
    const invalidIPs = findInvalidIPs(vals.allowed_ips_text);
    if (invalidIPs.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["allowed_ips_text"],
        message: `IP/CIDR inválido: ${invalidIPs.slice(0, 3).join(", ")}`,
      });
    }
    const requireHttps = vals.environment === "production";
    if (!isValidOptionalUrl(vals.base_url_override, requireHttps)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["base_url_override"],
        message: requireHttps ? "Informe uma URL HTTPS válida." : "Informe uma URL válida (http:// ou https://).",
      });
    }
    if (!isValidOptionalUrl(vals.success_url, requireHttps)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["success_url"],
        message: requireHttps ? "Informe uma URL HTTPS válida." : "Informe uma URL válida (http:// ou https://).",
      });
    }
    if (!isValidOptionalUrl(vals.cancel_url, requireHttps)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cancel_url"],
        message: requireHttps ? "Informe uma URL HTTPS válida." : "Informe uma URL válida (http:// ou https://).",
      });
    }
    if (vals.webhook_sig_algo === "sha1" && vals.provider !== "pagarme") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["webhook_sig_algo"],
        message: "SHA-1 é permitido apenas para integração legada Pagar.me.",
      });
    }
    if (vals.environment === "production" && !vals.lgpd_dpa_accepted) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lgpd_dpa_accepted"],
        message: "Confirme o aceite do termo de tratamento de dados (DPA/LGPD).",
      });
    }
    if (vals.environment === "production") {
      const digits = vals.security_code.replace(/\D/g, "");
      if (digits.length !== 6) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["security_code"],
          message: "Informe o código 2FA de 6 dígitos para alterar produção.",
        });
      }
    }
  });

type WizardValues = z.infer<typeof wizardSchema>;

function stepForField(fieldName: string): 1 | 2 | 3 {
  if (["provider", "environment", "api_key", "webhook_secret"].includes(fieldName)) {
    return 1;
  }
  if (
    ["enabled_methods", "gateway_fee_bearer", "settlement_release_policy", "auto_cancel_on_manual_pay", "auto_cancel_on_edit"].includes(
      fieldName,
    )
  ) {
    return 2;
  }
  return 3;
}

export function GatewayWizardModal({
  open,
  catalog,
  editing,
  initialStep = 1,
  onClose,
  onSaved,
}: GatewayWizardModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(initialStep);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [revisionConflict, setRevisionConflict] = useState(false);
  const [pinging, setPinging] = useState(false);
  const [pingResult, setPingResult] = useState<GatewayPingResult | null>(null);
  const [otpTouched, setOtpTouched] = useState(false);
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const defaults = useMemo<WizardValues>(() => {
    const provider = editing?.provider ?? catalog[0]?.provider ?? "asaas";
    const allowed = (editing?.enabled_methods ?? ["PIX"]).filter(
      (m): m is "PIX" | "BOLETO" | "CARD" => m === "PIX" || m === "BOLETO" || m === "CARD",
    );
    return {
      provider,
      environment: editing?.environment ?? "sandbox",
      api_key: "",
      webhook_secret: "",
      webhook_header: editing?.webhook_header ?? "",
      webhook_sig_encoding: editing?.webhook_sig_encoding ?? "hex",
      webhook_sig_algo: editing?.webhook_sig_algo ?? "sha256",
      allowed_ips_text: (editing?.allowed_ips ?? []).join("\n"),
      enabled_methods: allowed.length > 0 ? allowed : ["PIX"],
      gateway_fee_bearer: editing?.gateway_fee_bearer === "owner" ? "owner" : "agency",
      settlement_release_policy: editing?.settlement_release_policy ?? "on_received",
      auto_cancel_on_manual_pay: editing?.auto_cancel_on_manual_pay ?? true,
      auto_cancel_on_edit: editing?.auto_cancel_on_edit ?? true,
      base_url_override: editing?.base_url_override ?? "",
      success_url: editing?.success_url ?? "",
      cancel_url: editing?.cancel_url ?? "",
      lgpd_dpa_accepted: Boolean(editing?.lgpd_dpa_accepted_at),
      intl_transfer_ack: Boolean(editing?.intl_transfer_ack_at),
      security_code: "",
    };
  }, [catalog, editing]);

  const form = useForm<WizardValues>({
    resolver: zodResolver(wizardSchema),
    defaultValues: defaults,
    mode: "onChange",
  });

  const resetSessionKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      resetSessionKeyRef.current = null;
      return;
    }
    const key = editing?.id ?? "__new__";
    if (resetSessionKeyRef.current === key) {
      return;
    }
    resetSessionKeyRef.current = key;
    setStep(initialStep);
    setAdvancedOpen(Boolean(editing?.base_url_override || editing?.webhook_header));
    setSubmitError(null);
    setRevisionConflict(false);
    setPingResult(null);
    setOtpTouched(false);
    form.reset(defaults);
  }, [open, defaults, editing, form, initialStep]);

  useEffect(() => {
    if (open) {
      stepHeadingRef.current?.focus();
    }
  }, [step, open]);

  const isDirty = form.formState.isDirty;

  useEffect(() => {
    if (!open || !isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [open, isDirty]);

  const provider = form.watch("provider");
  const environment = form.watch("environment");
  const enabledMethods = form.watch("enabled_methods");
  const selectedCap = useMemo(
    () => catalog.find((c) => c.provider === provider),
    [catalog, provider],
  );

  const supportedMethods = useMemo(() => {
    if (!selectedCap || provider === "generic" || provider === "sandbox") {
      return ["PIX", "BOLETO", "CARD"] as const;
    }
    const list: Array<"PIX" | "BOLETO" | "CARD"> = [];
    if (selectedCap.supports_pix) list.push("PIX");
    if (selectedCap.supports_boleto) list.push("BOLETO");
    if (selectedCap.supports_card) list.push("CARD");
    return list.length > 0 ? list : (["PIX"] as const);
  }, [provider, selectedCap]);

  const isCustomWebhookConfig = provider === "generic" || provider === "sandbox";
  const isSubmitting = form.formState.isSubmitting;
  const errors = form.formState.errors;

  const stepErrorCounts = useMemo(() => {
    const counts: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0 };
    for (const key of Object.keys(errors)) {
      counts[stepForField(key)] += 1;
    }
    return counts;
  }, [errors]);

  const toggleMethod = (method: "PIX" | "BOLETO" | "CARD") => {
    const next = enabledMethods.includes(method)
      ? enabledMethods.filter((m) => m !== method)
      : [...enabledMethods, method];
    form.setValue("enabled_methods", next, { shouldValidate: true, shouldDirty: true });
  };

  const handleTestDraft = async () => {
    setPingResult(null);
    setPinging(true);
    try {
      const vals = form.getValues();
      const res = await paymentGatewayService.testGateway({
        gateway_config_id: editing?.id,
        provider: vals.provider,
        environment: vals.environment,
        api_key: vals.api_key.trim() || undefined,
        base_url_override: vals.base_url_override.trim() || undefined,
      });
      setPingResult(res);
      if (res.ok) {
        toast.success(`Conexão aprovada (${res.latency_ms} ms)`);
      } else {
        toast.error(res.error || "Falha ao testar conexão.");
      }
    } catch (err) {
      notifyApiError(err, { context: "Testar conexão" });
    } finally {
      setPinging(false);
    }
  };

  const focusFirstError = (fieldErrors: typeof errors) => {
    const keys = Object.keys(fieldErrors);
    if (keys.length === 0) return;
    const firstKey = keys[0];
    const targetStep = stepForField(firstKey);
    setStep(targetStep);
    if (firstKey === "base_url_override" || firstKey === "webhook_header" || firstKey === "webhook_sig_encoding" || firstKey === "webhook_sig_algo") {
      setAdvancedOpen(true);
    }
    setSubmitError(`Revise os campos pendentes em "${STEP_META.find((s) => s.id === targetStep)?.label}".`);
  };

  const onSubmit = async (values: WizardValues) => {
    setSubmitError(null);
    setRevisionConflict(false);
    if (values.environment === "production" && selectedCap?.requires_intl_ack && !values.intl_transfer_ack) {
      setStep(3);
      setSubmitError("Confirme a ciência de transferência internacional de dados para este provedor em produção.");
      return;
    }
    try {
      const payload: UpsertGatewayPayload = {
        allowed_ips: values.allowed_ips_text
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean),
        enabled_methods: values.enabled_methods,
        gateway_fee_bearer: values.gateway_fee_bearer,
        settlement_release_policy: values.settlement_release_policy,
        auto_cancel_on_manual_pay: values.auto_cancel_on_manual_pay,
        auto_cancel_on_edit: values.auto_cancel_on_edit,
        base_url_override: values.base_url_override.trim(),
        success_url: values.success_url.trim(),
        cancel_url: values.cancel_url.trim(),
        lgpd_dpa_accepted: values.lgpd_dpa_accepted || undefined,
        intl_transfer_ack: values.intl_transfer_ack || undefined,
        tos_version: values.lgpd_dpa_accepted ? TOS_VERSION : undefined,
        expected_revision: editing?.revision,
        security_code: values.environment === "production" ? values.security_code.replace(/\D/g, "") : undefined,
      };
      if (isCustomWebhookConfig) {
        payload.webhook_header = values.webhook_header.trim();
        payload.webhook_sig_encoding = values.webhook_sig_encoding;
        payload.webhook_sig_algo = "sha256";
      } else if (values.provider === "pagarme") {
        payload.webhook_sig_algo = values.webhook_sig_algo;
      }
      if (values.api_key.trim()) payload.api_key = values.api_key.trim();
      if (values.webhook_secret.trim()) payload.webhook_secret = values.webhook_secret.trim();

      await paymentGatewayService.upsertGateway(values.provider, values.environment, payload);
      toast.success(editing ? "Gateway atualizado com sucesso." : "Gateway salvo como rascunho.");
      onSaved();
      onClose();
    } catch (err: unknown) {
      const anyErr = err as { response?: { status?: number; data?: { code?: string; message?: string } } };
      const code = anyErr?.response?.data?.code;
      const status = anyErr?.response?.status;
      if (status === 409 && code === "revision_conflict") {
        setRevisionConflict(true);
        setSubmitError("Esta configuração foi atualizada por outra pessoa. Recarregue a versão atual mantendo seu preenchimento para revisão.");
      } else if (code === "gateway_ssrf_blocked" || code === "gateway_key_env_mismatch") {
        setStep(1);
        setAdvancedOpen(code === "gateway_ssrf_blocked");
        setSubmitError(anyErr?.response?.data?.message ?? "Verifique os dados de conexão.");
      } else if (code === "invalid_enabled_methods") {
        setStep(2);
        setSubmitError(anyErr?.response?.data?.message ?? "Selecione ao menos um método compatível.");
      } else if (code === "step_up_required") {
        form.setValue("security_code", "");
        setOtpTouched(true);
        setStep(3);
        setSubmitError("Ative a verificação em duas etapas (2FA) no seu perfil para salvar em produção. Se usar 2FA por e-mail, configure um aplicativo autenticador.");
      } else if (code === "step_up_invalid") {
        form.setValue("security_code", "");
        setOtpTouched(true);
        setStep(3);
        setSubmitError("Código 2FA inválido ou expirado. Digite novamente para salvar.");
      } else {
        setSubmitError(anyErr?.response?.data?.message ?? "Não foi possível salvar a configuração. Tente novamente.");
      }
      notifyApiError(err, { context: "Salvar gateway", silent: true });
    }
  };

  return (
    <FinancialActionPanel
      open={open}
      dirty={isDirty}
      onClose={onClose}
      title={editing ? "Editar Gateway de Pagamento" : "Novo Gateway de Pagamento"}
      subtitle={
        editing
          ? `${selectedCap?.display_name ?? editing.provider} · Versão #${editing.revision}`
          : "Credenciais criptografadas com AES-256-GCM por empresa."
      }
      icon={<Wallet className="size-5" />}
      size="2xl"
      zIndex={LAYER.panelAction}
      formId="pg-wizard-form"
      submitLabel="Salvar configuração"
      submitVariant="default"
      submitting={isSubmitting}
      submittingLabel="Salvando…"
      error={submitError}
      secondaryAction={
        <div className="flex items-center gap-2">
          {step > 1 && (
            <Button type="button" variant="outline" onClick={() => setStep((s) => (s === 3 ? 2 : 1))} disabled={isSubmitting}>
              <ChevronLeft className="size-4 mr-1" />
              Voltar
            </Button>
          )}
          {step < 3 && (
            <Button type="button" variant="outline" onClick={() => setStep((s) => (s === 1 ? 2 : 3))} disabled={isSubmitting}>
              Próximo
              <ChevronRight className="size-4 ml-1" />
            </Button>
          )}
        </div>
      }
    >
      <nav aria-label="Etapas da configuração" className="grid grid-cols-3 gap-2">
        {STEP_META.map((s) => {
          const active = step === s.id;
          const errCount = stepErrorCounts[s.id];
          return (
            <button
              key={s.id}
              type="button"
              aria-current={active ? "step" : undefined}
              onClick={() => setStep(s.id)}
              className={clsx(
                "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors min-h-10",
                active
                  ? "border-primary bg-primary-50 text-primary-700"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              <span className="truncate">{s.id}. {s.label}</span>
              {errCount > 0 && (
                <Badge variant="critical" className="shrink-0">
                  {errCount}
                </Badge>
              )}
            </button>
          );
        })}
      </nav>

      {revisionConflict && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-status-warning/30 bg-status-warning-soft px-3 py-2 text-xs text-status-warning">
          <span>Descarte ou recarregue a lista para obter a revisão mais recente antes de salvar novamente.</span>
          <Button type="button" variant="outline" size="sm" onClick={() => { onSaved(); setRevisionConflict(false); }}>
            Atualizar lista
          </Button>
        </div>
      )}

      <form
        id="pg-wizard-form"
        onSubmit={(e) => {
          setOtpTouched(true);
          void form.handleSubmit(onSubmit, focusFirstError)(e);
        }}
        className="space-y-6"
        noValidate
      >
        <div className={step === 1 ? "space-y-5" : "hidden"}>
          <h3 ref={step === 1 ? stepHeadingRef : undefined} tabIndex={-1} className="sr-only">
            Etapa 1: Provedor e credenciais
          </h3>
          <PanelSection
            title="Provedor e ambiente"
            description="O ambiente de teste fica totalmente isolado de cobranças, DRE e repasses reais."
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pg-wizard-provider">Provedor</Label>
                <NativeSelect
                  id="pg-wizard-provider"
                  name="provider"
                  value={provider}
                  disabled={Boolean(editing)}
                  onChange={(e) => {
                    const next = e.target.value;
                    form.setValue("provider", next, { shouldValidate: true, shouldDirty: true });
                    if (next !== "pagarme") {
                      form.setValue("webhook_sig_algo", "sha256", { shouldValidate: true, shouldDirty: true });
                    }
                    const nextCap = catalog.find((c) => c.provider === next);
                    if (next === "sandbox") {
                      form.setValue("environment", "sandbox", { shouldValidate: true, shouldDirty: true });
                    }
                    if (nextCap && next !== "generic" && next !== "sandbox") {
                      const allowed: Array<"PIX" | "BOLETO" | "CARD"> = [];
                      if (nextCap.supports_pix) allowed.push("PIX");
                      if (nextCap.supports_boleto) allowed.push("BOLETO");
                      if (nextCap.supports_card) allowed.push("CARD");
                      if (allowed.length > 0) {
                        const kept = enabledMethods.filter((m) => allowed.includes(m));
                        form.setValue("enabled_methods", kept.length > 0 ? kept : [allowed[0]], {
                          shouldValidate: true,
                          shouldDirty: true,
                        });
                      }
                    }
                  }}
                  className="w-full"
                >
                  {catalog.map((item) => (
                    <option key={item.provider} value={item.provider}>
                      {item.display_name}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pg-wizard-environment">Ambiente</Label>
                <NativeSelect
                  id="pg-wizard-environment"
                  name="environment"
                  value={environment}
                  disabled={Boolean(editing) || provider === "sandbox"}
                  onChange={(e) =>
                    form.setValue("environment", e.target.value as GatewayEnvironment, { shouldValidate: true, shouldDirty: true })
                  }
                  className="w-full"
                >
                  <option value="sandbox">Teste (isolado do financeiro)</option>
                  <option value="production">Produção (cobranças reais)</option>
                </NativeSelect>
                {errors.environment && (
                  <p role="alert" className="text-xs text-status-critical">{errors.environment.message}</p>
                )}
              </div>
            </div>

            {selectedCap && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {selectedCap.supports_pix && <Badge variant="neutral">PIX</Badge>}
                {selectedCap.supports_boleto && <Badge variant="neutral">Boleto</Badge>}
                {selectedCap.supports_card && <Badge variant="neutral">Cartão</Badge>}
                {selectedCap.supports_cancel && <Badge variant="success">Cancelamento automático</Badge>}
                {selectedCap.requires_customer_doc && <Badge variant="warning">Exige CPF/CNPJ</Badge>}
                {selectedCap.requires_intl_ack && <Badge variant="warning">Transferência internacional</Badge>}
              </div>
            )}
          </PanelSection>

          <PanelSection
            title="Credenciais"
            description={editing ? "Deixe em branco para manter as chaves atuais." : "As chaves nunca voltam expostas pela API."}
          >
            {provider !== "sandbox" && provider !== "generic" && (
              <div className="space-y-1.5">
                <Label htmlFor="pg-wizard-api-key">Chave de API</Label>
                <Input
                  id="pg-wizard-api-key"
                  type="password"
                  autoComplete="off"
                  aria-invalid={Boolean(errors.api_key)}
                  placeholder={editing?.api_key_last4 ? `Atual: ••••${editing.api_key_last4}` : "Cole a chave do provedor"}
                  {...form.register("api_key")}
                />
                {errors.api_key && (
                  <p role="alert" className="text-xs text-status-critical">{errors.api_key.message}</p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="pg-wizard-webhook-secret">Chave de segurança das notificações</Label>
              <Input
                id="pg-wizard-webhook-secret"
                type="password"
                autoComplete="off"
                placeholder={
                  editing?.has_webhook_secret
                    ? "Segredo configurado (deixe vazio para manter)"
                    : provider === "sandbox"
                      ? "Gerada automaticamente se omitida"
                      : "Token de verificação"
                }
                {...form.register("webhook_secret")}
              />
            </div>

            {provider !== "generic" && (
              <div className="pt-1 space-y-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={pinging}
                  loadingText="Testando…"
                  onClick={() => void handleTestDraft()}
                >
                  <Zap aria-hidden="true" className="size-3.5 mr-1" />
                  Testar conexão agora
                </Button>
                {pingResult && (
                  <p
                    role="status"
                    aria-live="polite"
                    className={clsx(
                      "inline-flex items-center gap-1.5 text-xs ml-3",
                      pingResult.ok ? "text-status-ok" : "text-status-critical",
                    )}
                  >
                    {pingResult.ok ? (
                      <>
                        <CheckCircle2 aria-hidden="true" className="size-3.5" />
                        Conexão OK ({pingResult.latency_ms} ms)
                      </>
                    ) : (
                      <>
                        <XCircle aria-hidden="true" className="size-3.5" />
                        {pingResult.error || "Falha ao conectar"}
                      </>
                    )}
                  </p>
                )}
              </div>
            )}
          </PanelSection>
        </div>

        <div className={step === 2 ? "space-y-5" : "hidden"}>
          <h3 ref={step === 2 ? stepHeadingRef : undefined} tabIndex={-1} className="sr-only">
            Etapa 2: Métodos e regras financeiras
          </h3>
          <PanelSection title="Métodos e regras financeiras">
            <div className="space-y-2">
              <Label>Métodos habilitados</Label>
              <div className="flex flex-wrap gap-4">
                {supportedMethods.map((m) => (
                  <label
                    key={m}
                    htmlFor={`pg-wizard-method-${m.toLowerCase()}`}
                    className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer min-h-8"
                  >
                    <Checkbox
                      id={`pg-wizard-method-${m.toLowerCase()}`}
                      checked={enabledMethods.includes(m)}
                      onCheckedChange={() => toggleMethod(m)}
                    />
                    {m === "CARD" ? "Cartão" : m}
                  </label>
                ))}
              </div>
              {errors.enabled_methods && (
                <p role="alert" className="text-xs text-status-critical">{errors.enabled_methods.message}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pg-wizard-fee-bearer">Quem assume a tarifa</Label>
                <NativeSelect
                  id="pg-wizard-fee-bearer"
                  className="w-full"
                  {...form.register("gateway_fee_bearer")}
                >
                  <option value="agency">Imobiliária (padrão)</option>
                  <option value="owner">Proprietário (informativo)</option>
                </NativeSelect>
                <p className="text-xs text-muted-foreground">
                  Informativo: ainda não altera automaticamente o razão nem o desconto do repasse.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pg-wizard-settlement-policy">Liberação de repasse</Label>
                <NativeSelect
                  id="pg-wizard-settlement-policy"
                  className="w-full"
                  {...form.register("settlement_release_policy")}
                >
                  <option value="on_received">Após o dinheiro cair na conta (informativo)</option>
                  <option value="on_confirmed">Na confirmação</option>
                </NativeSelect>
                <p className="text-xs text-muted-foreground">
                  Informativo: o repasse segue as regras atuais até o bloqueio automático por compensação ser ativado.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <Controller
                control={form.control}
                name="auto_cancel_on_manual_pay"
                render={({ field }) => (
                  <label htmlFor="pg-wizard-auto-cancel-manual" className="inline-flex items-center gap-2 text-xs cursor-pointer min-h-8">
                    <Checkbox
                      id="pg-wizard-auto-cancel-manual"
                      checked={field.value}
                      onCheckedChange={(v) => field.onChange(Boolean(v))}
                    />
                    Cancelar link na baixa manual integral
                  </label>
                )}
              />
              <Controller
                control={form.control}
                name="auto_cancel_on_edit"
                render={({ field }) => (
                  <label htmlFor="pg-wizard-auto-cancel-edit" className="inline-flex items-center gap-2 text-xs cursor-pointer min-h-8">
                    <Checkbox
                      id="pg-wizard-auto-cancel-edit"
                      checked={field.value}
                      onCheckedChange={(v) => field.onChange(Boolean(v))}
                    />
                    Cancelar link ao alterar valor ou vencimento
                  </label>
                )}
              />
            </div>
          </PanelSection>
        </div>

        <div className={step === 3 ? "space-y-5" : "hidden"}>
          <h3 ref={step === 3 ? stepHeadingRef : undefined} tabIndex={-1} className="sr-only">
            Etapa 3: Segurança, conformidade e confirmação
          </h3>
          <PanelSection title="Segurança e endereços de retorno">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="pg-wizard-allowed-ips">IPs autorizados (opcional)</Label>
                {selectedCap?.suggested_allowed_ips?.length ? (
                  <button
                    type="button"
                    onClick={() =>
                      form.setValue("allowed_ips_text", selectedCap.suggested_allowed_ips!.join("\n"), {
                        shouldValidate: true,
                        shouldDirty: true,
                      })
                    }
                    className="min-h-8 px-2 text-xs text-primary hover:underline font-medium"
                  >
                    Preencher IPs oficiais
                  </button>
                ) : null}
              </div>
              <Textarea
                id="pg-wizard-allowed-ips"
                rows={2}
                aria-invalid={Boolean(errors.allowed_ips_text)}
                placeholder="Um endereço por linha (opcional — solicite ao provedor)"
                className="font-mono text-xs"
                {...form.register("allowed_ips_text")}
              />
              {errors.allowed_ips_text && (
                <p role="alert" className="text-xs text-status-critical">{errors.allowed_ips_text.message}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pg-wizard-success-url">Página de retorno (sucesso)</Label>
                <Input
                  id="pg-wizard-success-url"
                  type="url"
                  aria-invalid={Boolean(errors.success_url)}
                  placeholder="https://sua-imobiliaria.com.br/ok"
                  {...form.register("success_url")}
                />
                {errors.success_url && (
                  <p role="alert" className="text-xs text-status-critical">{errors.success_url.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pg-wizard-cancel-url">Página de retorno (cancelado)</Label>
                <Input
                  id="pg-wizard-cancel-url"
                  type="url"
                  aria-invalid={Boolean(errors.cancel_url)}
                  placeholder="https://sua-imobiliaria.com.br/cancelado"
                  {...form.register("cancel_url")}
                />
                {errors.cancel_url && (
                  <p role="alert" className="text-xs text-status-critical">{errors.cancel_url.message}</p>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-muted/20">
              <button
                type="button"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-xs font-medium text-foreground min-h-9"
              >
                <span>Opções avançadas (suporte técnico)</span>
                {advancedOpen ? <ChevronUp aria-hidden="true" className="size-4" /> : <ChevronDown aria-hidden="true" className="size-4" />}
              </button>
              {advancedOpen && (
                <div className="px-3 pb-3 pt-1 space-y-3 border-t border-border">
                  {isCustomWebhookConfig && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="pg-wizard-webhook-header">Cabeçalho da assinatura</Label>
                        <Input
                          id="pg-wizard-webhook-header"
                          placeholder={selectedCap?.default_webhook_header ?? "X-Gateway-Signature"}
                          {...form.register("webhook_header")}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="pg-wizard-sig-encoding">Formato da assinatura</Label>
                        <NativeSelect
                          id="pg-wizard-sig-encoding"
                          className="w-full"
                          {...form.register("webhook_sig_encoding")}
                        >
                          <option value="hex">hex</option>
                          <option value="base64">base64</option>
                        </NativeSelect>
                      </div>
                    </div>
                  )}

                  {provider === "pagarme" && (
                    <div className="space-y-1.5">
                      <Label htmlFor="pg-wizard-sig-algo">Método de verificação (Pagar.me)</Label>
                      <NativeSelect
                        id="pg-wizard-sig-algo"
                        className="w-full"
                        {...form.register("webhook_sig_algo")}
                      >
                        <option value="sha256">SHA-256 (recomendado)</option>
                        <option value="sha1">SHA-1 (legado Pagar.me)</option>
                      </NativeSelect>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="pg-wizard-base-url">Endereço personalizado do servidor (opcional)</Label>
                    <Input
                      id="pg-wizard-base-url"
                      type="url"
                      aria-invalid={Boolean(errors.base_url_override)}
                      placeholder="Deixe em branco para usar o endereço oficial"
                      {...form.register("base_url_override")}
                    />
                    {errors.base_url_override && (
                      <p role="alert" className="text-xs text-status-critical">{errors.base_url_override.message}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </PanelSection>

          <PanelSection title="Conformidade e LGPD">
            <Controller
              control={form.control}
              name="lgpd_dpa_accepted"
              render={({ field }) => (
                <div className="space-y-1">
                  <label htmlFor="pg-wizard-lgpd-dpa" className="flex items-start gap-2 text-xs cursor-pointer">
                    <Checkbox
                      id="pg-wizard-lgpd-dpa"
                      checked={field.value}
                      disabled={Boolean(editing?.lgpd_dpa_accepted_at)}
                      onCheckedChange={(v) => field.onChange(Boolean(v))}
                      className="mt-0.5"
                    />
                    <span>
                      Aceito o aditivo de tratamento de dados (DPA/LGPD, versão {TOS_VERSION}) para envio de dados estritamente necessários à cobrança.
                      {editing?.lgpd_dpa_accepted_at && (
                        <Badge variant="success" className="ml-2">Aceito</Badge>
                      )}
                    </span>
                  </label>
                  {errors.lgpd_dpa_accepted && (
                    <p role="alert" className="text-xs text-status-critical">{errors.lgpd_dpa_accepted.message}</p>
                  )}
                </div>
              )}
            />
            {selectedCap?.requires_intl_ack && (
              <Controller
                control={form.control}
                name="intl_transfer_ack"
                render={({ field }) => (
                  <label htmlFor="pg-wizard-intl-ack" className="flex items-start gap-2 text-xs cursor-pointer">
                    <Checkbox
                      id="pg-wizard-intl-ack"
                      checked={field.value}
                      disabled={Boolean(editing?.intl_transfer_ack_at)}
                      onCheckedChange={(v) => field.onChange(Boolean(v))}
                      className="mt-0.5"
                    />
                    <span>
                      Declaro ciência de que este provedor realiza transferência internacional de dados conforme cláusulas contratuais aplicáveis (LGPD art. 33).
                      {editing?.intl_transfer_ack_at && (
                        <Badge variant="success" className="ml-2">Confirmado</Badge>
                      )}
                    </span>
                  </label>
                )}
              />
            )}
          </PanelSection>

          {environment === "production" && (
            <FinancialActionNotice>
              <div className="space-y-3">
                <p className="flex items-center gap-1.5 font-semibold">
                  <ShieldAlert aria-hidden="true" className="size-4 shrink-0" />
                  Confirmação 2FA obrigatória para alterações em produção
                </p>
                <Controller
                  control={form.control}
                  name="security_code"
                  render={({ field }) => (
                    <div className="space-y-1.5">
                      <Label id="pg-wizard-security-code-label" htmlFor="pg-wizard-security-code" className="text-xs text-foreground">
                        Código de 6 dígitos (aplicativo autenticador)
                      </Label>
                      <InputOTP
                        id="pg-wizard-security-code"
                        name="security_code"
                        aria-labelledby="pg-wizard-security-code-label"
                        aria-describedby={otpTouched && errors.security_code ? "pg-wizard-otp-error" : undefined}
                        maxLength={6}
                        pattern={REGEXP_ONLY_DIGITS}
                        autoComplete="one-time-code"
                        value={field.value}
                        onChange={(val) => {
                          setOtpTouched(true);
                          field.onChange(val);
                        }}
                        aria-invalid={otpTouched && Boolean(errors.security_code)}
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
                      {otpTouched && errors.security_code && (
                        <p id="pg-wizard-otp-error" role="alert" className="text-xs text-status-critical">
                          {errors.security_code.message}
                        </p>
                      )}
                    </div>
                  )}
                />
              </div>
            </FinancialActionNotice>
          )}
        </div>
      </form>
    </FinancialActionPanel>
  );
}
