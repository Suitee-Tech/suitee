import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  MoreHorizontal,
  Pencil,
  PowerOff,
  RefreshCw,
  Trash2,
  XCircle,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import type {
  GatewayHealthItem,
  ProviderCapabilities,
  TenantGatewayConfig,
} from "../../services/paymentGateway.service";

const STATUS_META: Record<string, { label: string; variant: "success" | "neutral" | "warning" | "critical" }> = {
  active: { label: "Ativo (Padrão)", variant: "success" },
  draft: { label: "Rascunho", variant: "neutral" },
  webhook_only: { label: "Recebendo confirmações", variant: "warning" },
  disabled: { label: "Desativado", variant: "critical" },
};

function fmtDate(iso?: string) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface ProviderCardProps {
  config: TenantGatewayConfig;
  capabilities?: ProviderCapabilities;
  health?: GatewayHealthItem;
  canManage: boolean;
  busy?: boolean;
  onEdit: (cfg: TenantGatewayConfig) => void;
  onTest: (cfg: TenantGatewayConfig) => void;
  onActivate: (cfg: TenantGatewayConfig) => void;
  onDisable: (cfg: TenantGatewayConfig) => void;
  onRotateKey: (cfg: TenantGatewayConfig) => void;
  onDelete: (cfg: TenantGatewayConfig) => void;
}

export function ProviderCard({
  config,
  capabilities,
  health,
  canManage,
  busy,
  onEdit,
  onTest,
  onActivate,
  onDisable,
  onRotateKey,
  onDelete,
}: ProviderCardProps) {
  const [copied, setCopied] = useState(false);
  const statusInfo = STATUS_META[config.status] ?? STATUS_META.draft;
  const displayName = capabilities?.display_name ?? config.provider;
  const openCharges = health?.open_charges_count ?? config.open_charges_count;
  const failedQueue = health?.pending_actions?.failed_permanent ?? 0;
  const circuitOpen = health?.circuit_state === "open";
  const circuitHalfOpen = health?.circuit_state === "half_open";

  const handleCopy = () => {
    navigator.clipboard?.writeText(config.webhook_url).then(
      () => {
        setCopied(true);
        toast.success("Endereço de notificações copiado!");
        window.setTimeout(() => setCopied(false), 2000);
      },
      () => toast.error("Não foi possível copiar o endereço."),
    );
  };

  const autoCancelSummary = [
    config.auto_cancel_on_manual_pay ? "baixa manual" : null,
    config.auto_cancel_on_edit ? "edição" : null,
  ]
    .filter(Boolean)
    .join(" e ");

  return (
    <Card className="p-4 space-y-3 border-border">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="text-sm font-semibold text-foreground">{displayName}</h4>
            <Badge variant={config.environment === "sandbox" ? "warning" : "info"}>
              {config.environment === "sandbox" ? "TESTE" : "PRODUÇÃO"}
            </Badge>
            <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
            {config.lgpd_dpa_accepted_at && <Badge variant="success">DPA/LGPD</Badge>}
            {circuitOpen && (
              <Badge variant="critical">
                <XCircle aria-hidden="true" className="size-3" /> Conexão pausada
              </Badge>
            )}
            {circuitHalfOpen && (
              <Badge variant="warning">
                <AlertTriangle aria-hidden="true" className="size-3" /> Verificando conexão
              </Badge>
            )}
            {failedQueue > 0 && (
              <Badge variant="warning">
                <AlertTriangle aria-hidden="true" className="size-3" /> {failedQueue} cancelamento{failedQueue > 1 ? "s" : ""} pendente{failedQueue > 1 ? "s" : ""}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Versão #{config.revision}
            {config.api_key_last4 ? ` · Chave terminando em ••••${config.api_key_last4}` : ""}
            {config.has_webhook_secret ? " · Chave de segurança salva" : " · Sem chave de segurança"}
            {openCharges != null ? ` · ${openCharges} cobrança${openCharges === 1 ? "" : "s"} em aberto` : ""}
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-xs shrink-0" role="status" aria-live="polite">
          {config.last_test_ok === true && (
            <span className="inline-flex items-center gap-1 text-status-ok font-medium">
              <CheckCircle2 aria-hidden="true" className="size-3.5" /> Conexão OK
            </span>
          )}
          {config.last_test_ok === false && (
            <span className="inline-flex items-center gap-1 text-status-critical font-medium">
              <XCircle aria-hidden="true" className="size-3.5" /> Falha na conexão
            </span>
          )}
        </div>
      </div>

      {config.webhook_url && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            Endereço de notificações (webhook)
          </p>
          <div className="flex items-center gap-2 bg-muted/40 border border-border rounded-lg px-3 py-2">
            <span className="text-xs font-mono text-foreground truncate flex-1" title={config.webhook_url}>
              {config.webhook_url.length > 48
                ? `…${config.webhook_url.slice(-26)}`
                : config.webhook_url}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              aria-label={`Copiar endereço de notificações de ${displayName}`}
              className="inline-flex items-center gap-1 min-h-8 px-2 text-xs font-medium text-primary hover:underline shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {copied ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
              {copied ? "Copiado" : "Copiar"}
            </button>
            <span className="sr-only" aria-live="polite">
              {copied ? "Endereço de notificações copiado." : ""}
            </span>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>Métodos: {config.enabled_methods?.length ? config.enabled_methods.join(", ") : "Padrão"}</span>
        <span>
          Tarifa: {config.gateway_fee_bearer === "owner" ? "Proprietário (informativo)" : "Imobiliária"}
        </span>
        <span>
          Repasse: {config.settlement_release_policy === "on_confirmed" ? "Na confirmação" : "Após cair na conta (informativo)"}
        </span>
        {autoCancelSummary && <span>Auto-cancelar: {autoCancelSummary}</span>}
        <span>Última notificação: {fmtDate(config.last_webhook_at)}</span>
        {config.previous_webhook_key_expires_at && (
          <span className="text-status-warning font-medium">
            Endereço anterior válido até {fmtDate(config.previous_webhook_key_expires_at)}
          </span>
        )}
      </div>

      {config.last_test_error && (
        <p role="alert" className="text-xs text-status-critical bg-status-critical-soft rounded-lg px-3 py-2">
          Último erro de teste: {config.last_test_error}
        </p>
      )}

      {canManage && (
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border flex-wrap">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={busy} onClick={() => onEdit(config)}>
              <Pencil className="size-3.5 mr-1" />
              Editar
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={busy}
              loadingText="Testando…"
              disabled={busy}
              onClick={() => onTest(config)}
            >
              <Zap className="size-3.5 mr-1" />
              Testar
            </Button>
            {config.status !== "active" && (
              <Button size="sm" disabled={busy} onClick={() => onActivate(config)}>
                <RefreshCw className="size-3.5 mr-1" />
                Ativar como padrão
              </Button>
            )}
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="min-h-8 min-w-8 px-2"
                aria-label={`Mais ações para ${displayName}`}
                disabled={busy}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => onRotateKey(config)}>
                <KeyRound className="size-3.5 mr-2" />
                Trocar endereço de notificações
              </DropdownMenuItem>
              {(config.status === "active" || config.status === "webhook_only") && (
                <DropdownMenuItem onClick={() => onDisable(config)}>
                  <PowerOff className="size-3.5 mr-2" />
                  Desativar
                </DropdownMenuItem>
              )}
              {(config.status === "draft" || config.status === "disabled") && (
                <DropdownMenuItem
                  onClick={() => onDelete(config)}
                  className="text-status-critical focus:text-status-critical"
                >
                  <Trash2 className="size-3.5 mr-2" />
                  Excluir
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </Card>
  );
}
