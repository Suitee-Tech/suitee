import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, ChevronDown, ChevronRight } from "lucide-react";
import { clsx } from "clsx";
import { paymentGatewayService, type AuditResponse, type WebhookAuditEntry } from "../../services/paymentGateway.service";
import { NativeSelect } from "../../ui/native-select";

// ── helpers ────────────────────────────────────────────────────────────────

const STATUS_COLORS: Record<string, string> = {
  processed: "bg-status-success/15 text-status-success",
  ignored: "bg-muted text-muted-foreground",
  error: "bg-status-critical/15 text-status-critical",
  signature_invalid: "bg-status-critical/15 text-status-critical",
  ip_blocked: "bg-status-warning/15 text-status-warning",
};

const STATUS_LABELS: Record<string, string> = {
  processed: "Processado",
  ignored: "Ignorado",
  error: "Erro",
  signature_invalid: "Assinatura inválida",
  ip_blocked: "IP bloqueado",
};

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
}

function fmtBRL(cents: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
}

// ── sub-componentes ────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={clsx("inline-flex items-center px-2 py-0.5 rounded text-xs font-medium", STATUS_COLORS[status] ?? "bg-muted text-muted-foreground")}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

function AuditRow({ entry }: { entry: WebhookAuditEntry }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr
        className={clsx(
          "border-b border-border text-xs cursor-pointer hover:bg-muted/40 transition-colors",
          open && "bg-muted/30"
        )}
        onClick={() => setOpen((v) => !v)}
      >
        <td className="p-2 font-mono text-muted-foreground whitespace-nowrap">
          {fmtDate(entry.received_at)}
        </td>
        <td className="p-2">
          <span className="px-2 py-0.5 rounded bg-primary-100 text-primary-700 text-xs font-medium">
            {entry.provider}
          </span>
        </td>
        <td className="p-2 font-mono">{entry.event_type}</td>
        <td className="p-2 font-mono text-muted-foreground">{entry.charge_id ?? "—"}</td>
        <td className="p-2 text-right font-mono">
          {entry.amount_cents != null ? fmtBRL(entry.amount_cents) : "—"}
        </td>
        <td className="p-2">
          <StatusBadge status={entry.status} />
        </td>
        <td className="p-2 text-muted-foreground font-mono">{entry.source_ip}</td>
        <td className="p-2 text-right">
          {open ? (
            <ChevronDown className="size-3.5 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 text-muted-foreground" />
          )}
        </td>
      </tr>
      {open && (
        <tr className="bg-muted/20">
          <td colSpan={8} className="px-4 py-3">
            {entry.error_msg && (
              <p className="text-xs text-status-critical mb-2">
                <strong>Erro:</strong> {entry.error_msg}
              </p>
            )}
            {entry.external_id && (
              <p className="text-xs text-muted-foreground mb-1">
                <strong>ID externo:</strong>{" "}
                <span className="font-mono">{entry.external_id}</span>
              </p>
            )}
            <p className="text-xs text-muted-foreground mb-1">
              <strong>HTTP:</strong> {entry.http_status}
            </p>
            {entry.raw_payload && (
              <div className="mt-2">
                <p className="text-xs font-medium mb-1">Payload raw (truncado a 512 B):</p>
                <pre className="text-xs font-mono bg-card border border-border rounded p-2 overflow-x-auto whitespace-pre-wrap break-all max-h-48">
                  {(() => {
                    try {
                      return JSON.stringify(JSON.parse(entry.raw_payload!), null, 2);
                    } catch {
                      return entry.raw_payload;
                    }
                  })()}
                </pre>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

// ── componente principal ───────────────────────────────────────────────────

const FILTER_OPTIONS = [
  { value: "", label: "Todos" },
  { value: "processed", label: "Processados" },
  { value: "ignored", label: "Ignorados" },
  { value: "error", label: "Erros" },
  { value: "signature_invalid", label: "Assinatura inválida" },
  { value: "ip_blocked", label: "IP bloqueado" },
];

export function PaymentGatewayAuditPanel() {
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState("");
  const [fetchError, setFetchError] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await paymentGatewayService.getAudit(100, filterStatus || undefined);
      setAudit(data);
      setFetchError(null);
    } catch {
      setFetchError("Não foi possível carregar os eventos.");
    } finally {
      setLoading(false);
    }
  }, [filterStatus]);

  useEffect(() => {
    setLoading(true);
    load();
    intervalRef.current = setInterval(load, 30_000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [load]);

  const counts = audit?.counts ?? {};

  return (
    <div className="space-y-3">
      {/* Resumo */}
      <div className="flex flex-wrap gap-2">
        {Object.entries(STATUS_LABELS).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilterStatus((prev) => (prev === key ? "" : key))}
            className={clsx(
              "inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors",
              filterStatus === key
                ? "border-primary-600 bg-primary-50 text-primary-700"
                : "border-border bg-card text-muted-foreground hover:bg-muted"
            )}
          >
            <span className={clsx("inline-block w-2 h-2 rounded-full", STATUS_COLORS[key]?.split(" ")[0])} />
            {label}
            <span className="font-mono">{counts[key] ?? 0}</span>
          </button>
        ))}
      </div>

      {/* Controles */}
      <div className="flex items-center justify-between">
        <NativeSelect
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="text-xs px-2 py-1.5 bg-card border border-border rounded-lg"
        >
          {FILTER_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </NativeSelect>
        <button
          type="button"
          onClick={() => { setLoading(true); load(); }}
          disabled={loading}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          <RefreshCw className={clsx("size-3.5", loading && "animate-spin")} />
          Atualizar
        </button>
      </div>

      {/* Banner de erro */}
      {fetchError && !audit && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 p-3 bg-status-critical/10 border border-status-critical/30 rounded-xl text-sm text-status-critical"
        >
          <span>{fetchError}</span>
          <button
            type="button"
            onClick={() => { setLoading(true); load(); }}
            className="shrink-0 text-xs font-medium underline hover:no-underline"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {/* Tabela */}
      {loading && !audit ? (
        <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
          Carregando auditoria…
        </div>
      ) : !fetchError && !audit?.events.length ? (
        <div className="flex flex-col items-center justify-center py-10 text-muted-foreground gap-2">
          <span className="text-3xl">📭</span>
          <p className="text-sm">Nenhum webhook recebido ainda.</p>
          <p className="text-xs">Configure o gateway e faça um teste para ver os eventos aqui.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-muted/50 border-b border-border text-xs text-muted-foreground">
                <th className="p-2 font-medium">Data/Hora</th>
                <th className="p-2 font-medium">Provider</th>
                <th className="p-2 font-medium">Evento</th>
                <th className="p-2 font-medium">Cobrança</th>
                <th className="p-2 font-medium text-right">Valor</th>
                <th className="p-2 font-medium">Status</th>
                <th className="p-2 font-medium">IP origem</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {audit?.events.map((e) => (
                <AuditRow key={e.id} entry={e} />
              ))}
            </tbody>
          </table>
          <div className="px-3 py-2 text-xs text-muted-foreground border-t border-border">
            Exibindo {audit?.events.length ?? 0} de {audit?.total ?? 0} eventos (últimos 500 em memória)
          </div>
        </div>
      )}
    </div>
  );
}
