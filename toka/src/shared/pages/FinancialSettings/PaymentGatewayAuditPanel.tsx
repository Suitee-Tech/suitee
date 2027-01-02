import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Copy, RefreshCw } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { shortIdentifier } from "../../documents/references";
import {
  paymentGatewayService,
  type WebhookAuditEntry,
} from "../../services/paymentGateway.service";
import { Alert, AlertDescription } from "../../ui/alert";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { NativeSelect } from "../../ui/native-select";
import { ResponsiveTable, type ResponsiveTableColumn } from "../../ui/responsive-table";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../../ui/sheet";
import { formatBRLCents } from "./gatewayValidation";

const STATUS_META: Record<
  string,
  { label: string; variant: "success" | "info" | "neutral" | "critical" | "warning" }
> = {
  processed: { label: "Processado", variant: "success" },
  duplicate: { label: "Duplicado", variant: "info" },
  ignored: { label: "Ignorado", variant: "neutral" },
  error: { label: "Erro", variant: "critical" },
  signature_invalid: { label: "Assinatura inválida", variant: "critical" },
  ip_blocked: { label: "IP bloqueado", variant: "warning" },
  tenant_mismatch: { label: "Empresa divergente", variant: "critical" },
  environment_mismatch: { label: "Ambiente divergente", variant: "warning" },
  amount_mismatch: { label: "Valor divergente", variant: "warning" },
};

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatPayload(raw: unknown): string {
  if (typeof raw === "string") {
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  }
  return JSON.stringify(raw, null, 2);
}

const FILTER_OPTIONS = [
  { value: "", label: "Todos os status" },
  ...Object.entries(STATUS_META).map(([value, meta]) => ({ value, label: meta.label })),
];

export function PaymentGatewayAuditPanel({
  initialStatus = "",
  initialGatewayConfigId = "",
}: {
  initialStatus?: string;
  initialGatewayConfigId?: string;
} = {}) {
  const [events, setEvents] = useState<WebhookAuditEntry[]>([]);
  const [nextCursor, setNextCursor] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filterStatus, setFilterStatus] = useState(initialStatus);
  const [filterEnv, setFilterEnv] = useState("");
  const [filterGatewayId, setFilterGatewayId] = useState(initialGatewayConfigId);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [selected, setSelected] = useState<WebhookAuditEntry | null>(null);

  useEffect(() => {
    setFilterStatus(initialStatus);
  }, [initialStatus]);

  useEffect(() => {
    setFilterGatewayId(initialGatewayConfigId);
  }, [initialGatewayConfigId]);

  const load = useCallback(
    async (cursor?: string) => {
      try {
        const res = await paymentGatewayService.listAuditCursor({
          limit: 50,
          status: filterStatus || undefined,
          environment: filterEnv || undefined,
          gateway_config_id: filterGatewayId || undefined,
          cursor,
        });
        const list = Array.isArray(res?.events) ? res.events : [];
        setEvents((prev) => (cursor ? [...prev, ...list] : list));
        setNextCursor(res?.next_cursor ?? "");
        setFetchError(null);
      } catch {
        if (!cursor) {
          setFetchError("Não foi possível carregar as notificações recebidas.");
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [filterStatus, filterEnv, filterGatewayId],
  );

  useEffect(() => {
    setLoading(true);
    setSelected(null);
    load();
  }, [load]);

  const columns = useMemo<ResponsiveTableColumn<WebhookAuditEntry>[]>(
    () => [
      {
        key: "received_at",
        header: "Data/Hora",
        cell: (entry) => (
          <span className="font-mono text-xs text-muted-foreground whitespace-nowrap">
            {fmtDate(entry.received_at)}
          </span>
        ),
      },
      {
        key: "provider",
        header: "Provedor",
        cell: (entry) => (
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge variant="info">{entry.provider}</Badge>
            {entry.is_simulated && <Badge variant="warning">TESTE</Badge>}
          </div>
        ),
      },
      {
        key: "event_type",
        header: "Evento",
        primary: true,
        cell: (entry) => (
          <span className="font-mono text-xs block max-w-[160px] truncate" title={entry.event_type}>
            {entry.event_type}
          </span>
        ),
      },
      {
        key: "charge_id",
        header: "Cobrança",
        hideOnMobile: true,
        className: "hidden lg:table-cell",
        cell: (entry) =>
          entry.charge_id ? (
            <button
              type="button"
              title={entry.charge_id}
              aria-label={`Copiar ID da cobrança ${entry.charge_id}`}
              onClick={(e) => {
                e.stopPropagation();
                navigator.clipboard
                  ?.writeText(entry.charge_id!)
                  .then(() => toast.success("ID da cobrança copiado."))
                  .catch(() => toast.error("Não foi possível copiar o ID."));
              }}
              className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground hover:text-foreground transition-colors group"
            >
              <span>#{shortIdentifier(entry.charge_id)}</span>
              <Copy className="w-3 h-3 shrink-0 opacity-50 group-hover:opacity-100" aria-hidden="true" />
            </button>
          ) : (
            <span className="font-mono text-xs text-muted-foreground">—</span>
          ),
      },
      {
        key: "amount_cents",
        header: "Valor",
        className: "text-right",
        cell: (entry) => (
          <span className="font-mono text-xs whitespace-nowrap">
            {entry.amount_cents != null ? formatBRLCents(entry.amount_cents) : "—"}
          </span>
        ),
      },
      {
        key: "status",
        header: "Status",
        cell: (entry) => {
          const meta = STATUS_META[entry.status] ?? { label: entry.status, variant: "neutral" as const };
          return <Badge variant={meta.variant}>{meta.label}</Badge>;
        },
      },
    ],
    [],
  );

  const selectedPayload = selected ? selected.payload_sanitized ?? null : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-row flex-wrap items-center gap-2">
          <NativeSelect
            id="pg-audit-status-filter"
            name="audit_status"
            aria-label="Filtrar por status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-auto min-w-[160px] text-xs px-2 py-1.5 bg-card border border-border rounded-lg"
          >
            {FILTER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            id="pg-audit-env-filter"
            name="audit_environment"
            aria-label="Filtrar por ambiente"
            value={filterEnv}
            onChange={(e) => setFilterEnv(e.target.value)}
            className="w-auto min-w-[160px] text-xs px-2 py-1.5 bg-card border border-border rounded-lg"
          >
            <option value="">Todos os ambientes</option>
            <option value="production">Produção</option>
            <option value="sandbox">Teste</option>
          </NativeSelect>
        </div>

        <Button
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            load();
          }}
        >
          <RefreshCw className={clsx("size-3.5 mr-1.5", loading && "animate-spin")} />
          Atualizar
        </Button>
      </div>

      {fetchError && (
        <Alert variant="critical">
          <AlertCircle className="size-4" />
          <AlertDescription className="flex items-center justify-between gap-3 w-full">
            <span>{fetchError}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setLoading(true);
                load();
              }}
            >
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <Sheet open={Boolean(selected)} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <SheetContent side="right" className="w-full sm:max-w-lg p-6 overflow-y-auto space-y-4">
          {selected && (
            <>
              <div className="space-y-1 pr-6">
                <div className="flex items-center gap-2 flex-wrap">
                  <SheetTitle className="font-mono text-base">{selected.event_type}</SheetTitle>
                  <Badge variant={(STATUS_META[selected.status] ?? { variant: "neutral" }).variant}>
                    {(STATUS_META[selected.status] ?? { label: selected.status }).label}
                  </Badge>
                </div>
                <SheetDescription className="text-xs">
                  Resultado: {selected.http_status >= 200 && selected.http_status < 300 ? "Aceito" : "Bloqueado / Erro"} (código {selected.http_status}) · {selected.provider}
                  {selected.is_simulated ? " (TESTE)" : ""}
                </SheetDescription>
              </div>
              {selected.error_msg && (
                <p role="alert" className="text-xs text-status-critical bg-status-critical-soft rounded-lg p-3">
                  <strong>Erro:</strong> {selected.error_msg}
                </p>
              )}
              <dl className="grid grid-cols-1 gap-2 text-xs text-muted-foreground border-t border-border pt-3">
                <div><dt className="font-medium text-foreground">Recebido</dt><dd>{fmtDate(selected.received_at)}</dd></div>
                {selected.charge_id && <div><dt className="font-medium text-foreground">Cobrança</dt><dd className="font-mono break-all">{selected.charge_id}</dd></div>}
                {selected.external_id && <div><dt className="font-medium text-foreground">ID externo</dt><dd className="font-mono break-all">{selected.external_id}</dd></div>}
                {selected.payment_method_used && <div><dt className="font-medium text-foreground">Método</dt><dd>{selected.payment_method_used}</dd></div>}
                {selected.source_ip && <div><dt className="font-medium text-foreground">IP origem</dt><dd className="font-mono">{selected.source_ip}</dd></div>}
                {selected.gateway_fee_cents != null && selected.gateway_fee_cents > 0 && (
                  <div><dt className="font-medium text-foreground">Tarifa</dt><dd>{formatBRLCents(selected.gateway_fee_cents)}</dd></div>
                )}
              </dl>
              {selectedPayload != null && (
                <div className="space-y-1.5 text-xs border-t border-border pt-3">
                  <p className="font-medium text-foreground">Dados recebidos (informações pessoais ocultadas):</p>
                  <pre className="font-mono bg-muted/40 border border-border rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all max-h-80">
                    {formatPayload(selectedPayload)}
                  </pre>
                </div>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>

      {loading && events.length === 0 ? (
        <div className="py-8 text-center text-sm text-muted-foreground">Carregando auditoria…</div>
      ) : (
        <div className="space-y-2">
          <ResponsiveTable
            data={events}
            columns={columns}
            getRowKey={(e) => e.id}
            onRowClick={(e) => setSelected((cur) => (cur?.id === e.id ? null : e))}
            getRowLabel={(e) => `Ver detalhes do evento ${e.event_type}`}
            ariaLabel="Auditoria de webhooks de pagamento"
            empty={
              <div className="py-10 text-center text-sm text-muted-foreground">
                Nenhum webhook registrado ainda para os filtros selecionados.
              </div>
            }
            mobileCard={(entry) => {
              const meta = STATUS_META[entry.status] ?? { label: entry.status, variant: "neutral" as const };
              return (
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-foreground truncate">{entry.event_type}</span>
                    <Badge variant={meta.variant}>{meta.label}</Badge>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-muted-foreground">
                    <span>{entry.provider}{entry.is_simulated ? " · TESTE" : ""}</span>
                    <span className="font-mono">{entry.amount_cents != null ? formatBRLCents(entry.amount_cents) : "—"}</span>
                  </div>
                  <p className="font-mono text-muted-foreground">{fmtDate(entry.received_at)}</p>
                </div>
              );
            }}
          />
          {events.length > 0 && (
            <div className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground border border-border rounded-xl bg-card">
              <span>Exibindo {events.length} eventos persistidos</span>
              {nextCursor && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={loadingMore}
                  onClick={() => {
                    setLoadingMore(true);
                    load(nextCursor);
                  }}
                >
                  {loadingMore ? "Carregando…" : "Carregar mais"}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
