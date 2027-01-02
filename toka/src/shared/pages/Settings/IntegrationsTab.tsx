import { useState, useMemo, useEffect, forwardRef, useImperativeHandle } from "react";
import { AnimatePresence } from "motion/react";
import {
  Building2,
  Globe,
  RefreshCw,
  Settings2,
  Link2,
  KeyRound,
  CreditCard,
  ArrowRight,
  Zap,
  Plus,
  Copy,
  Webhook,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { useNavigate } from "react-router";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Button } from "../../ui/button";
import { SectionCard, Badge, type TabRef } from "./_shared";
import { PORTAL_DEFINITIONS, type Integration } from "./_constants";
import { PortalConfigModal } from "./PortalConfigModal";
import { notifyApiError } from "../../services/errorToast";
import { WhatsAppSessionCard } from "./WhatsAppSessionCard";
import { Badge as StatusBadge } from "../../ui/badge";
import { paymentGatewayService, type TenantGatewayConfig } from "../../services/paymentGateway.service";
import { signatureService, type SignatureConfigDTO } from "../../services/signature.service";
import { PremiumFeatureBadge } from "../../components/subscription/PremiumFeatureBadge";
import { CrossSellBanner } from "../../components/subscription/CrossSellBanner";
import { useSubscriptionAccess } from "../../context/SubscriptionAccessContext";
import { usePermissionsContext } from "../../context/PermissionsContext";

// ── Card do Gateway de Pagamento ───────────────────────────────────────────

function PaymentGatewayCard() {
  const navigate = useNavigate();
  const { can } = usePermissionsContext();
  const canReadGateway = can("finance:read") || can("finance:manage_gateway");
  const [configs, setConfigs] = useState<TenantGatewayConfig[]>([]);
  const [catalogNames, setCatalogNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(canReadGateway);

  useEffect(() => {
    if (!canReadGateway) {
      setConfigs([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    paymentGatewayService
      .listGateways()
      .then((res) => {
        setConfigs(res?.configs ?? []);
        const names: Record<string, string> = {};
        for (const item of res?.catalog ?? []) {
          names[item.provider] = item.display_name;
        }
        setCatalogNames(names);
      })
      .catch(() => setConfigs([]))
      .finally(() => setLoading(false));
  }, [canReadGateway]);

  // Oculta o card quando não há permissão financeira ou enquanto não há gateway configurado.
  if (!canReadGateway || loading || configs.length === 0) {
    return null;
  }

  const activeProd = configs.find((c) => c.environment === "production" && c.is_default);
  const activeSandbox = configs.find((c) => c.environment === "sandbox" && c.is_default);
  const primary = activeProd ?? activeSandbox ?? configs[0];
  const displayName = catalogNames[primary.provider] ?? primary.provider;

  return (
    <SectionCard
      title="Gateway de Pagamento"
      subtitle="Recebimento automático configurado por imobiliária"
    >
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-primary-50 text-primary-600">
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <StatusBadge variant="info">{displayName}</StatusBadge>
              <StatusBadge variant={primary.environment === "production" ? "success" : "warning"}>
                {primary.environment === "production" ? "PRODUÇÃO" : "SANDBOX"}
              </StatusBadge>
              {primary.has_webhook_secret && (
                <StatusBadge variant="success">HMAC configurado</StatusBadge>
              )}
              {configs.length > 1 && (
                <StatusBadge variant="neutral">+{configs.length - 1} config.</StatusBadge>
              )}
            </div>
            {primary.webhook_url && (
              <p className="text-xs text-muted-foreground mt-1 font-mono break-all">
                Webhooks: {primary.webhook_url}
              </p>
            )}
            {primary.last_webhook_at && (
              <p className="text-xs text-muted-foreground mt-0.5">
                Último webhook:{" "}
                {new Date(primary.last_webhook_at).toLocaleString("pt-BR", {
                  day: "2-digit",
                  month: "2-digit",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {" · "}
                <span
                  className={clsx(
                    "font-medium",
                    primary.last_webhook_status === "processed"
                      ? "text-status-ok"
                      : "text-status-critical",
                  )}
                >
                  {primary.last_webhook_status}
                </span>
              </p>
            )}
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate("/configuracoes/financeiro?tab=payment-gateway")}
        >
          Gerenciar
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
    navigator.clipboard.writeText(config.webhook_url).catch(() => {});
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
            <div
              className={clsx(
                "w-10 h-10 rounded-xl flex items-center justify-center shrink-0",
                ready ? "bg-primary-50 text-primary-600" : "bg-status-warning-soft text-status-warning",
              )}
            >
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              {loading ? (
                <p className="text-sm text-muted-foreground">Carregando configuração...</p>
              ) : !config ? (
                <p className="text-sm text-muted-foreground">
                  Não foi possível consultar o serviço de assinatura.
                </p>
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
                  {config.webhook_url ? (
                    <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
                      <span>
                        Webhook: <code className="font-mono text-foreground">{config.webhook_url}</code>
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyWebhook}
                        className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
                      >
                        <Copy className="w-3 h-3" />
                        Copiar
                      </button>
                    </div>
                  ) : (
                    config.webhook_managed_internally && (
                      <p className="text-xs text-muted-foreground">
                        Webhook: gerenciado internamente pela plataforma.
                      </p>
                    )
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

type PortalItem = Integration & {
  portalKey: typeof PORTAL_DEFINITIONS[number]["portal"];
  requiresHomologation: boolean;
};

export const IntegrationsTab = forwardRef<TabRef, { onChange: () => void }>(({ onChange: _onChange }, ref) => {
  const navigate = useNavigate();
  const { access, hasFeature } = useSubscriptionAccess();
  const portalsLocked = Boolean(access?.access_control_enabled) && !hasFeature("portals");
  const [portalIntegrations, setPortalIntegrations] = useState<any[]>([]);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [portalToDisconnect, setPortalToDisconnect] = useState<PortalItem | null>(null);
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
        const { portalIntegrationService: portalService } = await import(
          "../../services/portal-integration.service"
        );
        const backendIntegrations = await portalService.listIntegrations();
        setPortalIntegrations(Array.isArray(backendIntegrations) ? backendIntegrations : []);
      } catch {
        setPortalIntegrations([]);
      }
    };
    void loadPortalIntegrations();
  }, [portalsLocked]);

  // Todas as ações desta aba são persistidas imediatamente nos seus respectivos serviços.
  useImperativeHandle(ref, () => ({
    save: async () => {},
  }));

  const portalItems = useMemo<PortalItem[]>(() => {
    const safePortalIntegrations = Array.isArray(portalIntegrations) ? portalIntegrations : [];
    return PORTAL_DEFINITIONS.map((def) => {
      const backendInteg = safePortalIntegrations.find((bi: any) => bi.portal === def.portal);
      if (backendInteg) {
        return {
          id: backendInteg.id,
          portalKey: def.portal,
          requiresHomologation: Boolean(def.requiresHomologation),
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
          lastSync: backendInteg.last_sync_at
            ? new Date(backendInteg.last_sync_at).toLocaleString("pt-BR")
            : null,
          syncFrequency: backendInteg.sync_frequency || "12h",
        };
      }
      return {
        id: `portal-${def.portal}`,
        portalKey: def.portal,
        requiresHomologation: Boolean(def.requiresHomologation),
        name: def.name,
        description: def.description,
        status: "disconnected" as const,
        icon: def.icon,
        category: "Portais",
        lastSync: null,
        syncFrequency: "12h",
      };
    });
  }, [portalIntegrations]);

  const handlePortalPrimaryAction = (item: PortalItem) => {
    if (portalsLocked) {
      navigate("/assinatura");
      return;
    }

    const safePortalIntegrations = Array.isArray(portalIntegrations) ? portalIntegrations : [];
    const existingPortal = safePortalIntegrations.find((bi: any) => bi.id === item.id);
    const portalDef = PORTAL_DEFINITIONS.find((def) => def.portal === item.portalKey);

    if (item.status === "connected" && existingPortal) {
      setPortalToDisconnect(item);
      return;
    }

    if (portalDef) {
      setConfigPortal({ portalDef, backendData: existingPortal ?? null });
    }
  };

  const handleConfirmDisconnectPortal = async () => {
    if (!portalToDisconnect) return;
    setDisconnectingId(portalToDisconnect.id);
    try {
      const { portalIntegrationService: portalService } = await import(
        "../../services/portal-integration.service"
      );
      await portalService.deleteIntegration(portalToDisconnect.id);
      setPortalIntegrations((prev) =>
        Array.isArray(prev) ? prev.filter((p: any) => p.id !== portalToDisconnect.id) : [],
      );
      toast.success(`${portalToDisconnect.name} desconectado.`);
      setPortalToDisconnect(null);
    } catch (err: any) {
      notifyApiError(err, { context: "Desconectar portal" });
    } finally {
      setDisconnectingId(null);
    }
  };

  const handleTriggerSync = async (id: string) => {
    setSyncingId(id);
    try {
      const { portalIntegrationService: portalService } = await import(
        "../../services/portal-integration.service"
      );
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

  const getIntIcon = (icon: string) => {
    switch (icon) {
      case "zap":
        return Zap;
      case "globe":
        return Globe;
      case "home":
      case "building":
        return Building2;
      case "key":
        return KeyRound;
      default:
        return Link2;
    }
  };

  return (
    <div className="space-y-6">
      <SectionCard
        title="Portais"
        subtitle={`${portalItems.length} ${portalItems.length === 1 ? "integração disponível" : "integrações disponíveis"}`}
        actions={<PremiumFeatureBadge feature="portals" compact />}
      >
        <CrossSellBanner
          className="mb-4"
          feature="portals"
          title="Portais imobiliários externos (ZAP, VivaReal, OLX)"
          description="Publique sua carteira automaticamente nos principais portais e receba leads direto no CRM no plano Pro."
          trialDescription="A integração com portais externos é um recurso do plano Pro liberado no seu teste grátis."
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {portalItems.map((int) => {
            const Icon = getIntIcon(int.icon);
            const isDisconnecting = disconnectingId === int.id;
            const showHomologationBadge =
              int.status === "pending" || (int.status === "disconnected" && int.requiresHomologation);
            const badgeText =
              int.status === "connected"
                ? "Ativo"
                : showHomologationBadge
                  ? "Requer homologação"
                  : int.status === "error"
                    ? "Erro"
                    : "Inativo";
            const badgeVariant =
              int.status === "connected"
                ? "success"
                : showHomologationBadge
                  ? "warning"
                  : int.status === "error"
                    ? "danger"
                    : "default";
            const primaryLabel = portalsLocked
              ? "Disponível no Pro"
              : int.status === "connected"
                ? "Desconectar"
                : int.status === "error"
                  ? "Reconfigurar"
                  : int.status === "pending"
                    ? "Configurar"
                    : "Conectar";

            return (
              <div
                key={int.id}
                className={clsx(
                  "border rounded-2xl p-5 flex flex-col gap-3 transition-colors",
                  int.status === "connected" ? "border-border bg-card" : "border-border bg-muted",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={clsx(
                        "w-10 h-10 rounded-xl flex items-center justify-center shrink-0",
                        int.status === "connected"
                          ? "bg-primary-50 text-primary-600"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-foreground truncate">{int.name}</h4>
                      <p className="text-caption text-muted-foreground">{int.category}</p>
                    </div>
                  </div>
                  <Badge text={badgeText} variant={badgeVariant} />
                </div>
                <p className="text-xs text-muted-foreground line-clamp-2">{int.description}</p>
                {int.lastSync && (
                  <p className="text-caption text-muted-foreground flex items-center gap-1">
                    <RefreshCw className="w-3 h-3" />
                    Sincronizado: {int.lastSync}
                  </p>
                )}
                <div className="mt-auto pt-2 flex gap-2">
                  <Button
                    onClick={() => handlePortalPrimaryAction(int)}
                    loading={isDisconnecting}
                    variant={
                      portalsLocked || int.status === "connected" || int.status === "pending"
                        ? "outline"
                        : "default"
                    }
                    className="flex-1"
                  >
                    {primaryLabel}
                  </Button>
                  {(int.status === "connected" || int.status === "pending" || int.status === "error") && (
                    <>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => handleTriggerSync(int.id)}
                        loading={syncingId === int.id}
                        disabled={int.status === "pending"}
                        className="text-muted-foreground"
                        aria-label={
                          int.status === "pending" ? "Requer homologação" : "Sincronizar agora"
                        }
                        title={
                          int.status === "pending" ? "Requer homologação" : "Sincronizar agora"
                        }
                      >
                        <RefreshCw className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => handleOpenPortalConfig(int.id)}
                        className="text-muted-foreground"
                        aria-label="Configurar portal"
                        title="Configurar portal"
                      >
                        <Settings2 className="w-4 h-4" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </SectionCard>

      <WhatsAppSessionCard />

      <PaymentGatewayCard />

      <ElectronicSignatureCard />

      <SectionCard
        title="Chave de API do suitee"
        subtitle="Autenticação de integrações externas"
        actions={<Badge text="Em breve" variant="info" />}
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-muted text-muted-foreground">
            <KeyRound className="w-5 h-5" />
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed pt-1">
            A autenticação de integrações externas por chave de API está em desenvolvimento e
            ainda não está habilitada neste ambiente.
          </p>
        </div>
      </SectionCard>

      <SectionCard
        title="Webhooks Personalizados"
        subtitle="Disparo automático de eventos para URLs externas"
        actions={
          <div className="flex items-center gap-2">
            <Badge text="Em breve" variant="info" />
            <Button variant="outline" size="sm" disabled>
              <Plus className="w-3.5 h-3.5" />
              Endpoint
            </Button>
          </div>
        }
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-muted text-muted-foreground">
            <Webhook className="w-5 h-5" />
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed pt-1">
            O envio automático de eventos em tempo real para endpoints externos está em
            desenvolvimento e ainda não está disponível.
          </p>
        </div>
      </SectionCard>

      <ConfirmDialog
        open={!!portalToDisconnect}
        title="Desconectar portal"
        description={`Tem certeza que deseja desconectar "${portalToDisconnect?.name}"? A sincronização de anúncios e a captura de leads serão interrompidas.`}
        confirmLabel="Desconectar"
        variant="warning"
        onConfirm={handleConfirmDisconnectPortal}
        onCancel={() => setPortalToDisconnect(null)}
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
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
});
