import { useState, useMemo, useEffect, forwardRef, useImperativeHandle } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Building2,
  Globe,
  Mail,
  Smartphone,
  AlertTriangle,
  Plus,
  Trash2,
  Copy,
  Eye,
  EyeOff,
  RefreshCw,
  Webhook,
  Zap,
  Database,
  Settings2,
  CalendarDays,
  Link2,
  KeyRound,
  CreditCard,
  ArrowRight,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { useNavigate } from "react-router";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Button } from "../../ui/button";
import { settingsService, type WebhookEndpoint } from "../../services/settings.service";
import { SectionCard, SettingsInput, Toggle, Badge, type TabRef } from "./_shared";
import { STATIC_INTEGRATIONS, PORTAL_DEFINITIONS, WEBHOOK_EVENT_OPTIONS, type Integration } from "./_constants";
import { PortalConfigModal } from "./PortalConfigModal";
import { notifyApiError } from "../../services/errorToast";
import { WhatsAppSessionCard } from "./WhatsAppSessionCard";
import { paymentGatewayService, type GatewayStatus } from "../../services/paymentGateway.service";
import { signatureService, type SignatureConfigDTO } from "../../services/signature.service";
import { PremiumFeatureBadge } from "../../components/subscription/PremiumFeatureBadge";
import { CrossSellBanner } from "../../components/subscription/CrossSellBanner";
import { useSubscriptionAccess } from "../../context/SubscriptionAccessContext";

// ── Card do Gateway de Pagamento ───────────────────────────────────────────

const PROVIDER_COLORS: Record<string, string> = {
  asaas: "bg-blue-100 text-blue-700",
  stripe: "bg-violet-100 text-violet-700",
  abacatepay: "bg-green-100 text-green-700",
  generic: "bg-orange-100 text-orange-700",
  sandbox: "bg-yellow-100 text-yellow-700",
  none: "bg-muted text-muted-foreground",
};

function PaymentGatewayCard() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<GatewayStatus | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    paymentGatewayService.getStatus()
      .then(setStatus)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const provider = status?.provider ?? "none";
  const isConfigured = status?.configured ?? false;

  return (
    <SectionCard
      title="Gateway de Pagamento"
      subtitle="Recebimento automático integrado ao fluxo financeiro da plataforma"
    >
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3">
          <div className={clsx(
            "w-10 h-10 rounded-xl flex items-center justify-center shrink-0",
            isConfigured ? "bg-primary-50 text-primary-600" : "bg-muted text-muted-foreground"
          )}>
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            {loading ? (
              <p className="text-sm text-muted-foreground">Carregando…</p>
            ) : (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={clsx(
                    "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold",
                    PROVIDER_COLORS[provider] ?? PROVIDER_COLORS.none
                  )}>
                    {isConfigured ? provider.charAt(0).toUpperCase() + provider.slice(1) : "Não configurado"}
                  </span>
                  {status?.sandbox_mode && (
                    <span className="px-2 py-0.5 rounded bg-yellow-100 text-yellow-800 text-xs font-medium">
                      SANDBOX
                    </span>
                  )}
                  {status?.signature_verification && (
                    <span className="px-2 py-0.5 rounded bg-green-100 text-green-800 text-xs font-medium">
                      HMAC ✓
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {isConfigured
                    ? `Webhooks: ${status?.webhook_url ?? "—"}`
                    : "Configure um gateway para habilitar pagamentos automáticos."
                  }
                </p>
                {status?.last_webhook_at && (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Último webhook: {new Date(status.last_webhook_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                    {" · "}
                    <span className={clsx(
                      "font-medium",
                      status.last_webhook_status === "processed" ? "text-status-success" : "text-status-critical"
                    )}>
                      {status.last_webhook_status}
                    </span>
                  </p>
                )}
              </>
            )}
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate("/configuracoes/financeiro?tab=payment-gateway")}
        >
          {isConfigured ? "Gerenciar" : "Configurar"}
          <ArrowRight className="size-4 ml-1" />
        </Button>
      </div>
    </SectionCard>
  );
}

function ElectronicSignatureCard() {
  const { access, hasFeature } = useSubscriptionAccess();
  const signatureLocked = Boolean(access?.access_control_enabled) && !hasFeature("electronic_signature");
  const [config, setConfig] = useState<SignatureConfigDTO | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (signatureLocked) {
      setConfig(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    signatureService
      .getConfig()
      .then(setConfig)
      .catch(() => setConfig(null))
      .finally(() => setLoading(false));
  }, [signatureLocked]);

  const provider = (config?.provider || "clicksign").toLowerCase();
  const providerLabel = provider === "documenso" ? "Documenso" : "Clicksign";
  const ready = Boolean(config?.has_token);

  const handleCopyWebhook = () => {
    if (!config?.webhook_url) return;
    navigator.clipboard.writeText(config.webhook_url);
    toast.success("URL do webhook de assinatura copiada!");
  };

  return (
    <SectionCard
      title="Assinatura Eletrônica"
      subtitle="Provedor ativo para envio de contratos, aditivos e coleta de assinaturas"
      actions={<PremiumFeatureBadge feature="electronic_signature" compact />}
    >
      {!signatureLocked && (
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-3">
            <div className={clsx(
              "w-10 h-10 rounded-xl flex items-center justify-center shrink-0",
              ready ? "bg-primary-50 text-primary-600" : "bg-status-warning-soft text-status-warning",
            )}>
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              {loading ? (
                <p className="text-sm text-muted-foreground">Carregando configuração...</p>
              ) : !config ? (
                <p className="text-sm text-muted-foreground">Não foi possível consultar o serviço de assinatura.</p>
              ) : (
                <>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-primary/10 text-primary">
                      {providerLabel}
                    </span>
                    {config.environment && (
                      <span className="px-2 py-0.5 rounded bg-muted text-muted-foreground text-xs font-medium uppercase">
                        {config.environment}
                      </span>
                    )}
                    <Badge
                      text={ready ? "Token configurado" : "Token pendente"}
                      variant={ready ? "success" : "warning"}
                    />
                    <Badge
                      text={config.has_secret ? "Webhook autenticado" : "Webhook sem segredo"}
                      variant={config.has_secret ? "info" : "default"}
                    />
                  </div>
                  {config.base_url && (
                    <p className="text-xs text-muted-foreground">Endpoint: {config.base_url}</p>
                  )}
                  {config.webhook_url && (
                    <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
                      <span>Webhook: <code className="font-mono text-foreground">{config.webhook_url}</code></span>
                      <button
                        type="button"
                        onClick={handleCopyWebhook}
                        className="text-primary font-semibold hover:underline"
                      >
                        Copiar
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
      <CrossSellBanner
        className={signatureLocked ? undefined : "mt-4"}
        feature="electronic_signature"
        title="Assinatura Eletrônica"
        description="Envie contratos para assinatura eletrônica integrada direto da esteira digital no plano Pro."
        trialDescription="O envio automático para assinatura eletrônica é um recurso do plano Pro liberado no seu teste grátis."
      />
    </SectionCard>
  );
}

export const IntegrationsTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange }, ref) => {
  const navigate = useNavigate();
  const { access, hasFeature } = useSubscriptionAccess();
  const portalsLocked = Boolean(access?.access_control_enabled) && !hasFeature("portals");
  const [integrations, setIntegrations] = useState<Integration[]>(STATIC_INTEGRATIONS);
  const [portalIntegrations, setPortalIntegrations] = useState<any[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookEndpoint[]>([]);
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [showNewWebhook, setShowNewWebhook] = useState(false);
  const [newWebhookUrl, setNewWebhookUrl] = useState("");
  const [newWebhookEvents, setNewWebhookEvents] = useState<string[]>([]);
  const [deleteWebhook, setDeleteWebhook] = useState<WebhookEndpoint | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [configPortal, setConfigPortal] = useState<{
    portalDef: typeof PORTAL_DEFINITIONS[0];
    backendData: any | null;
  } | null>(null);

  useEffect(() => {
    if (portalsLocked) {
      setPortalIntegrations([]);
      return;
    }
    const loadPortalIntegrations = async () => {
      try {
        const { portalIntegrationService: portalService } = await import("../../services/portal-integration.service");
        const backendIntegrations = await portalService.listIntegrations();
        setPortalIntegrations(Array.isArray(backendIntegrations) ? backendIntegrations : []);
      } catch {
        setPortalIntegrations([]);
      }
    };
    void loadPortalIntegrations();
  }, [portalsLocked]);

  useEffect(() => {
    settingsService.listWebhooks().then(setWebhooks).catch(console.error);
    settingsService.listAPIKeys().then(setApiKeys).catch(console.error);
  }, []);

  useImperativeHandle(ref, () => ({
    save: async () => {
    },
  }));

  const allIntegrations = useMemo(() => {
    const safePortalIntegrations = Array.isArray(portalIntegrations) ? portalIntegrations : [];
    const portalItems: Integration[] = PORTAL_DEFINITIONS.map((def) => {
      const backendInteg = safePortalIntegrations.find((bi: any) => bi.portal === def.portal);
      if (backendInteg) {
        return {
          id: backendInteg.id,
          name: def.name,
          description: def.description,
          status:
            backendInteg.status === "active"
              ? ("connected" as const)
              : backendInteg.status === "pending_homologation"
                 ? ("pending" as const)
                 : backendInteg.status === "error"
                   ? ("error" as const)
                   : ("disconnected" as const),
          icon: def.icon,
          category: "Portais",
          lastSync: backendInteg.last_sync_at ? new Date(backendInteg.last_sync_at).toLocaleString("pt-BR") : null,
          syncFrequency: backendInteg.sync_frequency || "12h",
        };
      }
      return {
        id: `portal-${def.portal}`,
        name: def.name,
        description: def.description,
        status: "disconnected" as const,
        icon: def.icon,
        category: "Portais",
        lastSync: null,
        syncFrequency: "12h",
      };
    });
    return [...portalItems, ...integrations];
  }, [portalIntegrations, integrations]);

  const handleToggleIntegration = async (id: string) => {
    const safePortalIntegrations = Array.isArray(portalIntegrations) ? portalIntegrations : [];

    const portalDef = PORTAL_DEFINITIONS.find((def) => id === `portal-${def.portal}`);
    const existingPortal = safePortalIntegrations.find((bi: any) => bi.id === id);

    if ((portalDef || existingPortal) && portalsLocked) {
      navigate("/assinatura");
      return;
    }

    if (portalDef && !existingPortal) {
      setConfigPortal({ portalDef, backendData: null });
      return;
    }

    if (existingPortal?.status === "pending_homologation") {
      const existingDef = PORTAL_DEFINITIONS.find((def) => def.portal === existingPortal.portal);
      if (existingDef) {
        setConfigPortal({ portalDef: existingDef, backendData: existingPortal });
      }
      return;
    }

    setConnectingId(id);

    try {
      const { portalIntegrationService: portalService } = await import("../../services/portal-integration.service");

      if (existingPortal) {
        await portalService.deleteIntegration(existingPortal.id);
        setPortalIntegrations((prev) =>
          Array.isArray(prev) ? prev.filter((p: any) => p.id !== existingPortal.id) : [],
        );
        toast.success(
          `${PORTAL_DEFINITIONS.find((d) => d.portal === existingPortal.portal)?.name || "Portal"} desconectado.`,
        );
      } else {
        setIntegrations((prev) =>
          prev.map((int) =>
            int.id === id
              ? {
                  ...int,
                  status: int.status === "connected" ? "disconnected" : "connected",
                  lastSync: int.status === "disconnected" ? new Date().toLocaleString("pt-BR") : null,
                }
              : int,
          ),
        );
        const integration = integrations.find((i) => i.id === id);
        if (integration) {
          toast.success(integration.status === "connected" ? `${integration.name} desconectado.` : `${integration.name} conectado com sucesso!`);
        }
      }
      onChange();
    } catch (err: any) {
      notifyApiError(err, { context: "Alterar integração" });
    } finally {
      setConnectingId(null);
    }
  };

  const handleTriggerSync = async (id: string) => {
    setSyncingId(id);
    try {
      const { portalIntegrationService: portalService } = await import("../../services/portal-integration.service");
      await portalService.triggerSync(id);
      toast.success("Sincronização iniciada!");
      const updated = await portalService.listIntegrations();
      setPortalIntegrations(Array.isArray(updated) ? updated : []);
    } catch {
      toast.error("Erro ao iniciar sincronização.");
    } finally {
      setSyncingId(null);
    }
  };

  const handleOpenPortalConfig = (integrationId: string) => {
    const safePortalIntegrations = Array.isArray(portalIntegrations) ? portalIntegrations : [];
    const backendData = safePortalIntegrations.find((bi: any) => bi.id === integrationId);
    if (!backendData) return;
    const portalDef = PORTAL_DEFINITIONS.find((d) => d.portal === backendData.portal);
    if (!portalDef) return;
    setConfigPortal({ portalDef, backendData });
  };

  const handleCopyApiKey = () => {
    navigator.clipboard.writeText(apiKeys[0]?.keyPrefix || "").catch(() => {});
    toast.success("Chave API copiada!");
  };

  const handleRegenerateKey = async () => {
    try {
      if (apiKeys.length > 0 && apiKeys[0].id) {
        await settingsService.revokeAPIKey(apiKeys[0].id);
      }
      const newKey = await settingsService.createAPIKey({ name: "Default Key", scopes: ["all"] } as any);
      const updatedKeys = await settingsService.listAPIKeys();
      setApiKeys(updatedKeys);
      toast.success("Nova chave API gerada: " + newKey.raw_key);
      onChange();
    } catch (e: any) {
      notifyApiError(e, { context: "Gerar chave de API" });
    }
  };

  const handleAddWebhook = async () => {
    if (!newWebhookUrl.trim() || newWebhookEvents.length === 0) return;
    try {
      const wh = await settingsService.createWebhook({
        url: newWebhookUrl.trim(),
        events: newWebhookEvents,
        active: true,
      });
      setWebhooks((prev) => [...prev, wh]);
      setNewWebhookUrl("");
      setNewWebhookEvents([]);
      setShowNewWebhook(false);
      onChange();
      toast.success("Webhook adicionado!");
    } catch (e: any) {
      notifyApiError(e, { context: "Criar webhook" });
    }
  };

  const handleDeleteWebhook = async () => {
    if (!deleteWebhook || !deleteWebhook.id) return;
    try {
      await settingsService.deleteWebhook(deleteWebhook.id);
      setWebhooks((prev) => prev.filter((w) => w.id !== deleteWebhook.id));
      setDeleteWebhook(null);
      onChange();
      toast.success("Webhook removido.");
    } catch (e: any) {
      notifyApiError(e, { context: "Remover webhook" });
    }
  };

  const toggleWebhookActive = async (id: string) => {
    const wh = webhooks.find((w) => w.id === id);
    if (!wh) return;
    try {
      await settingsService.updateWebhook(id, { active: !wh.active });
      setWebhooks((prev) => prev.map((w) => (w.id === id ? { ...w, active: !w.active } : w)));
      onChange();
    } catch (e: any) {
      notifyApiError(e, { context: "Atualizar webhook" });
    }
  };

  const toggleWebhookEvent = (event: string) => {
    setNewWebhookEvents((prev) => (prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event]));
  };

  const integrationsByCategory = useMemo(() => {
    const map: Record<string, Integration[]> = {};
    allIntegrations.forEach((int) => {
      if (!map[int.category]) map[int.category] = [];
      map[int.category].push(int);
    });
    return map;
  }, [allIntegrations]);

  const getIntIcon = (icon: string) => {
    switch (icon) {
      case "zap":
        return Zap;
      case "globe":
        return Globe;
      case "home":
      case "building":
        return Building2;
      case "mail":
        return Mail;
      case "calendar":
        return CalendarDays;
      case "phone":
        return Smartphone;
      case "database":
        return Database;
      case "key":
        return KeyRound;
      default:
        return Link2;
    }
  };

  return (
    <div className="space-y-6">
      <SectionCard title="Chave de API do suitee" subtitle="Use esta chave para autenticar integrações externas">
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex-1 relative">
              <input
                type={showApiKey ? "text" : "password"}
                value={apiKeys.length > 0 ? apiKeys[0]?.keyPrefix + "********************" : "Nenhuma chave ativa"}
                readOnly
                className="w-full px-3 py-2.5 bg-muted border border-border rounded-xl text-sm font-mono text-foreground pr-20"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setShowApiKey(!showApiKey)}
                aria-label={showApiKey ? "Ocultar chave da API" : "Mostrar chave da API"}
                className="absolute right-2 top-1/2 -translate-y-1/2 size-8 text-muted-foreground"
              >
                {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </Button>
            </div>
            <Button variant="outline" size="icon" onClick={handleCopyApiKey} className="text-muted-foreground hover:text-primary-600" aria-label="Copiar chave da API" title="Copiar">
              <Copy className="w-4 h-4" />
            </Button>
            <Button variant="outline" size="icon" onClick={handleRegenerateKey} className="text-muted-foreground hover:text-status-warning" aria-label="Regenerar chave da API" title="Regenerar chave">
              <RefreshCw className="w-4 h-4" />
            </Button>
          </div>
          <div className="flex items-start gap-2 bg-status-warning-soft text-status-warning p-3 rounded-xl border border-status-warning/30">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="text-xs">Nunca compartilhe sua chave API publicamente. Ao regenerar, todas as integrações existentes precisarão ser atualizadas.</p>
          </div>
        </div>
      </SectionCard>

      {Object.entries(integrationsByCategory).map(([category, ints], catIdx) => (
        <SectionCard
          key={category}
          title={category}
          subtitle={`${ints.length} ${ints.length === 1 ? "integração disponível" : "integrações disponíveis"}`}
          delay={0.05 * (catIdx + 1)}
          actions={category === "Portais" ? <PremiumFeatureBadge feature="portals" compact /> : undefined}
        >
          {category === "Portais" && (
            <CrossSellBanner
              className="mb-4"
              feature="portals"
              title="Portais imobiliários externos (ZAP, VivaReal, OLX)"
              description="Publique sua carteira automaticamente nos principais portais e receba leads direto no CRM no plano Pro."
              trialDescription="A integração com portais externos é um recurso do plano Pro liberado no seu teste grátis."
            />
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ints.map((int) => {
              const Icon = getIntIcon(int.icon);
              const connecting = connectingId === int.id;
              const portalCardLocked = int.category === "Portais" && portalsLocked;
              return (
                <div key={int.id} className={clsx("border rounded-2xl p-5 flex flex-col gap-3 transition-colors", int.status === "connected" ? "border-border bg-card" : "border-border bg-muted")}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className={clsx("w-10 h-10 rounded-xl flex items-center justify-center", int.status === "connected" ? "bg-primary-50 text-primary-600" : "bg-muted text-muted-foreground")}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-foreground">{int.name}</h4>
                        <p className="text-caption text-muted-foreground">{int.category}</p>
                      </div>
                    </div>
                    <Badge text={int.status === "connected" ? "Ativo" : int.status === "pending" ? "Aguardando homologação" : int.status === "error" ? "Erro" : "Inativo"} variant={int.status === "connected" ? "success" : int.status === "pending" ? "warning" : int.status === "error" ? "danger" : "default"} />
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2">{int.description}</p>
                  {int.lastSync && (
                    <p className="text-caption text-muted-foreground flex items-center gap-1">
                      <RefreshCw className="w-3 h-3" />
                      Sincronizado: {int.lastSync}
                    </p>
                  )}
                  <div className="mt-auto pt-2 flex gap-2">
                    <Button onClick={() => handleToggleIntegration(int.id)} loading={connecting} variant={portalCardLocked || int.status === "connected" || int.status === "pending" ? "outline" : "default"} className="flex-1">
                      {portalCardLocked ? "Disponível no Pro" : int.status === "pending" ? "Configurar" : int.status === "connected" ? "Desconectar" : "Conectar"}
                    </Button>
                    {(int.status === "connected" || int.status === "pending") && int.category === "Portais" && (
                      <>
                        <Button variant="outline" size="icon" onClick={() => handleTriggerSync(int.id)} loading={syncingId === int.id} disabled={int.status === "pending"} className="text-muted-foreground" aria-label={int.status === "pending" ? "Aguardando homologação" : "Sincronizar agora"} title={int.status === "pending" ? "Aguardando homologação" : "Sincronizar agora"}>
                          <RefreshCw className="w-4 h-4" />
                        </Button>
                        <Button variant="outline" size="icon" onClick={() => handleOpenPortalConfig(int.id)} className="text-muted-foreground" aria-label="Configurar portal" title="Configurar portal">
                          <Settings2 className="w-4 h-4" />
                        </Button>
                      </>
                    )}
                    {int.status === "connected" && int.category !== "Portais" && (
                      <Button variant="outline" size="icon" className="text-muted-foreground" aria-label="Mais ações de integração">
                        <Settings2 className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>
      ))}

      <WhatsAppSessionCard />

      {/* ── Gateway de Pagamento ───────────────────────────────── */}
      <PaymentGatewayCard />

      {/* ── Assinatura Eletrônica ───────────────────────────────── */}
      <ElectronicSignatureCard />

      <SectionCard
        title="Webhooks Personalizados"
        subtitle="Dispare eventos em tempo real para URLs externas"
        delay={0.2}
        actions={
          <Button onClick={() => setShowNewWebhook(true)} variant="outline" size="sm" className="border-primary/30 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary">
            <Plus className="w-3.5 h-3.5" />
            Endpoint
          </Button>
        }
      >
        <div className="space-y-3">
          {webhooks.map((wh) => (
            <div key={wh.id} className="flex flex-col gap-3 p-4 bg-muted rounded-xl border border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <Webhook className={clsx("w-4 h-4 shrink-0", wh.active ? "text-primary-600" : "text-muted-foreground")} />
                  <code className="text-xs font-mono text-foreground truncate">{wh.url}</code>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Toggle checked={wh.active} onChange={() => wh.id && toggleWebhookActive(wh.id)} size="sm" />
                  <Button variant="ghost" size="icon" onClick={() => setDeleteWebhook(wh)} className="size-8 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft" aria-label="Excluir webhook">
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {wh.events.map((e) => (
                  <Badge key={e} text={e} variant="info" />
                ))}
              </div>
              {wh.lastTriggered && <p className="text-caption text-muted-foreground">Último disparo: {wh.lastTriggered}</p>}
            </div>
          ))}
          {webhooks.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">Nenhum webhook configurado.</p>}
        </div>

        <AnimatePresence>
          {showNewWebhook && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <div className="mt-4 p-5 bg-primary-50 rounded-xl border border-primary-200 space-y-4">
                <p className="text-sm font-bold text-primary-900">Novo Webhook Endpoint</p>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-primary-800">URL de Destino</label>
                  <SettingsInput value={newWebhookUrl} onChange={setNewWebhookUrl} placeholder="https://api.seusite.com/webhook" icon={<Globe className="w-4 h-4" />} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold text-primary-800">Eventos (selecione ao menos 1)</label>
                  <div className="flex flex-wrap gap-2">
                    {WEBHOOK_EVENT_OPTIONS.map((event) => (
                      <button
                        key={event}
                        onClick={() => toggleWebhookEvent(event)}
                        className={clsx(
                          "px-2.5 py-1.5 rounded-lg text-caption font-bold border transition-colors",
                          newWebhookEvents.includes(event) ? "bg-primary text-primary-foreground border-primary" : "bg-card text-muted-foreground border-border hover:border-border",
                        )}
                      >
                        {event}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button onClick={handleAddWebhook} disabled={!newWebhookUrl.trim() || newWebhookEvents.length === 0}>
                    Criar Webhook
                  </Button>
                  <Button variant="outline" onClick={() => { setShowNewWebhook(false); setNewWebhookUrl(""); setNewWebhookEvents([]); }}>
                    Cancelar
                  </Button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </SectionCard>

      <ConfirmDialog
        open={!!deleteWebhook}
        title="Remover webhook"
        description={`Tem certeza que deseja remover o endpoint "${deleteWebhook?.url}"? Eventos nao serao mais enviados para esta URL.`}
        confirmLabel="Remover Webhook"
        variant="warning"
        onConfirm={handleDeleteWebhook}
        onCancel={() => setDeleteWebhook(null)}
      />

      <AnimatePresence>
        {configPortal && (
          <PortalConfigModal
            portalDef={configPortal.portalDef}
            backendData={configPortal.backendData}
            onClose={() => setConfigPortal(null)}
            onSaved={(integration) => {
              setPortalIntegrations((prev) => {
                const arr = Array.isArray(prev) ? prev : [];
                const idx = arr.findIndex((p: any) => p.id === integration.id);
                if (idx >= 0) {
                  const updated = [...arr];
                  updated[idx] = integration;
                  return updated;
                }
                return [...arr, integration];
              });
              setConfigPortal(null);
              onChange();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
});
