import { useState, useEffect, useCallback, useRef } from "react";
import {
  Smartphone,
  Wifi,
  WifiOff,
  QrCode,
  RefreshCw,
  Trash2,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Info,
  History,
  Link2,
  Link2Off,
} from "lucide-react";
import { toast } from "sonner";
import { clsx } from "clsx";
import { Button } from "../../ui/button";
import { SectionCard } from "./_shared";
import {
  whatsAppSessionService,
  type WhatsAppSessionState,
  type WhatsAppSessionStatus,
  type WhatsAppSessionEvent,
} from "../../services/whatsapp-session.service";
import { useWsSubscription } from "../../ws/useWsSubscription";

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Formata número E.164 (sem '+', ex: "5511920897534") para exibição:
 * → "+55 (11) 92089-7534" (celular SP)
 * → "+55 (11) 2089-7534"  (fixo SP)
 * Fallback: "+{raw}" quando o padrão não casa.
 */
function formatPhoneE164(raw: string): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  // Brasil +55 11 9xxxx-xxxx (celular 9 dígitos) ou +55 11 xxxx-xxxx (fixo 8 dígitos)
  const m = digits.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  if (m) return `+55 (${m[1]}) ${m[2]}-${m[3]}`;
  return `+${digits}`;
}

/**
 * Mascara o número E.164 para privacidade:
 * "+55 (11) 92089-7534" → "+55 (11) ·····-7534"
 * Revele no hover usando o title/tooltip.
 */
function maskPhone(formatted: string): string {
  if (!formatted) return "";
  // Substitui dígitos do meio por pontos, mantendo prefixo e últimos 4
  return formatted.replace(/(\d{4,5})-(\d{4})$/, (_m, _p1, last4) => `·····-${last4}`);
}

function formatRelativeDate(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const diff = Date.now() - d.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "agora mesmo";
  if (mins < 60) return `há ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `há ${hrs}h`;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
}

// ─── Status helpers ─────────────────────────────────────────────────────────

function statusLabel(s: WhatsAppSessionStatus): string {
  switch (s) {
    case "CONNECTED":
      return "Conectado";
    case "QR_REQUIRED":
      return "Aguardando QR Code";
    case "LOADING":
      return "Carregando…";
    case "DISCONNECTED":
      return "Desconectado";
    case "NOT_CONNECTED":
      return "Não conectado";
    case "NOT_CONFIGURED":
    default:
      return "Não configurado";
  }
}

function StatusBadge({ status }: { status: WhatsAppSessionStatus }) {
  const base = "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold";
  switch (status) {
    case "CONNECTED":
      return (
        <span className={clsx(base, "bg-status-success/10 text-status-success")}>
          <CheckCircle2 className="w-3.5 h-3.5" />
          {statusLabel(status)}
        </span>
      );
    case "QR_REQUIRED":
    case "LOADING":
      return (
        <span className={clsx(base, "bg-status-warning/10 text-status-warning")}>
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          {statusLabel(status)}
        </span>
      );
    case "DISCONNECTED":
    case "NOT_CONNECTED":
      return (
        <span className={clsx(base, "bg-status-danger/10 text-status-danger")}>
          <WifiOff className="w-3.5 h-3.5" />
          {statusLabel(status)}
        </span>
      );
    default:
      return (
        <span className={clsx(base, "bg-muted text-muted-foreground")}>
          <Info className="w-3.5 h-3.5" />
          {statusLabel(status)}
        </span>
      );
  }
}

// ─── SessionEventHistory — sub-componente do histórico de eventos ─────────────

const EVENT_ICONS: Record<string, React.ReactNode> = {
  connected:    <Link2 className="w-3.5 h-3.5 text-status-success" />,
  disconnected: <Link2Off className="w-3.5 h-3.5 text-status-danger" />,
  deleted:      <Trash2 className="w-3.5 h-3.5 text-status-danger" />,
  qr_generated: <QrCode className="w-3.5 h-3.5 text-status-warning" />,
  failed:       <AlertTriangle className="w-3.5 h-3.5 text-status-danger" />,
  starting:     <Loader2 className="w-3.5 h-3.5 text-status-warning animate-spin" />,
};

const EVENT_LABEL: Record<string, string> = {
  connected:    "Conectado",
  disconnected: "Desconectado",
  deleted:      "Sessão removida",
  qr_generated: "QR gerado",
  failed:       "Falha na conexão",
  starting:     "Iniciando",
};

function SessionEventHistory({
  events,
  loading,
  onRefresh,
}: {
  events: WhatsAppSessionEvent[];
  loading: boolean;
  onRefresh: () => void;
}) {
  if (loading) {
    return (
      <div className="flex items-center justify-center py-8 gap-2 text-muted-foreground text-sm">
        <Loader2 className="w-4 h-4 animate-spin" />
        Carregando histórico…
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground text-sm space-y-2">
        <History className="w-8 h-8 mx-auto opacity-30" />
        <p>Nenhum evento registrado ainda.</p>
        <button
          type="button"
          onClick={onRefresh}
          className="text-xs text-primary hover:underline"
        >
          Atualizar
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs text-muted-foreground">
          {events.length} evento{events.length !== 1 ? "s" : ""} recentes
        </span>
        <button
          type="button"
          onClick={onRefresh}
          className="text-xs text-primary hover:underline"
        >
          Atualizar
        </button>
      </div>
      {events.map((ev) => (
        <div
          key={ev.id}
          className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-muted/50 transition-colors"
        >
          <span className="shrink-0">
            {EVENT_ICONS[ev.event_type] ?? <Info className="w-3.5 h-3.5 text-muted-foreground" />}
          </span>
          <div className="flex-1 min-w-0">
            <span className="text-xs font-medium text-foreground">
              {EVENT_LABEL[ev.event_type] ?? ev.event_type}
            </span>
            {ev.phone && (
              <span className="text-caption text-muted-foreground ml-1.5">
                · {formatPhoneE164(ev.phone)}
              </span>
            )}
          </div>
          <span
            className="text-caption text-muted-foreground shrink-0"
            title={new Date(ev.occurred_at).toLocaleString("pt-BR")}
          >
            {formatRelativeDate(ev.occurred_at)}
          </span>
        </div>
      ))}
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export function WhatsAppSessionCard() {
  const [session, setSession] = useState<WhatsAppSessionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  // Poll while QR is being shown or session is loading
  const [polling, setPolling] = useState(false);
  // P2-1: revelar número completo no hover
  const [phoneRevealed, setPhoneRevealed] = useState(false);
  // P2-4: countdown do QR (60s a partir da geração)
  const [qrSecondsLeft, setQrSecondsLeft] = useState<number | null>(null);
  const qrGeneratedAt = useRef<number | null>(null);
  // P3-3: aba ativa (session | history)
  const [activeTab, setActiveTab] = useState<"session" | "history">("session");
  const [events, setEvents] = useState<WhatsAppSessionEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);

  const fetchEvents = useCallback(async () => {
    setEventsLoading(true);
    try {
      const data = await whatsAppSessionService.getSessionEvents(50, 0);
      setEvents(data);
    } catch {
      // silencioso — histórico é secundário
    } finally {
      setEventsLoading(false);
    }
  }, []);

  const fetchSession = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await whatsAppSessionService.getSession();
      setSession(data);
      return data;
    } catch (err: any) {
      // 503 → OpenWA não configurado no servidor (data.status = NOT_CONFIGURED)
      if (err?.response?.status === 503) {
        const serverData = err?.response?.data?.data;
        setSession({ status: "NOT_CONFIGURED", message: serverData?.message });
      } else if (err?.response?.status === 404) {
        setSession({ status: "NOT_CONFIGURED" });
      }
      // outros erros: mantém estado anterior silenciosamente
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    fetchSession();
  }, [fetchSession]);

  // Atualização em tempo real via WebSocket (evento session.status do OpenWA)
  useWsSubscription("whatsapp_session_changed", useCallback((_event: any) => {
    // Re-busca o estado real da sessão quando o backend emite mudança de status
    fetchSession(true);
  }, [fetchSession]));

  // P2-2: Polling com backoff adaptativo
  // QR_REQUIRED → 3s (QR expira em 60s, precisa resposta rápida)
  // LOADING → 5s
  // Outros estados: sem poll
  useEffect(() => {
    const needsPoll =
      session?.status === "QR_REQUIRED" || session?.status === "LOADING";
    if (!needsPoll) {
      setPolling(false);
      return;
    }
    setPolling(true);
    const intervalMs = session?.status === "QR_REQUIRED" ? 3000 : 5000;
    const interval = setInterval(() => fetchSession(true), intervalMs);
    return () => clearInterval(interval);
  }, [session?.status, fetchSession]);

  // P2-4: countdown do QR (60s a partir da geração)
  useEffect(() => {
    if (session?.status !== "QR_REQUIRED" || !session.qr_code) {
      setQrSecondsLeft(null);
      qrGeneratedAt.current = null;
      return;
    }
    if (qrGeneratedAt.current === null) {
      qrGeneratedAt.current = Date.now();
    }
    const tick = () => {
      const elapsed = Math.floor((Date.now() - (qrGeneratedAt.current ?? Date.now())) / 1000);
      setQrSecondsLeft(Math.max(0, 60 - elapsed));
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [session?.status, session?.qr_code]);

  const handleConnect = async () => {
    setConnecting(true);
    try {
      const data = await whatsAppSessionService.createSession();
      setSession(data);
      if (data.status === "QR_REQUIRED") {
        toast.info("Escaneie o QR Code com seu WhatsApp para conectar.");
      } else {
        toast.success("Sessão WhatsApp iniciada!");
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || "Erro ao iniciar sessão WhatsApp."
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await whatsAppSessionService.deleteSession();
      setSession({ status: "DISCONNECTED" });
      toast.success("WhatsApp desconectado.");
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || "Erro ao desconectar WhatsApp."
      );
    } finally {
      setDisconnecting(false);
    }
  };

  const handleRefresh = () => fetchSession();

  // P3-3: buscar eventos ao mudar para aba Histórico
  useEffect(() => {
    if (activeTab === "history") {
      fetchEvents();
    }
  }, [activeTab, fetchEvents]);

  // ── Render ───────────────────────────────────────────────────────────────

  const status = session?.status ?? "NOT_CONFIGURED";
  const isConnected = status === "CONNECTED";
  const isQrPending = status === "QR_REQUIRED";
  const isLoading = status === "LOADING";
  const isNotConfigured = status === "NOT_CONFIGURED";

  return (
    <SectionCard
      title="WhatsApp (OpenWA)"
      subtitle="Conecte o número de WhatsApp da sua empresa para enviar e receber mensagens"
      actions={
        <Button
          variant="ghost"
          size="icon"
          onClick={handleRefresh}
          disabled={loading || connecting}
          aria-label="Atualizar status do WhatsApp"
          title="Atualizar status"
        >
          <RefreshCw className={clsx("w-4 h-4", (loading || polling) && "animate-spin")} />
        </Button>
      }
    >
      <div className="space-y-5">
        {/* Header row */}
        <div className="flex items-center gap-4">
          <div
            className={clsx(
              "w-12 h-12 rounded-2xl flex items-center justify-center shrink-0",
              isConnected
                ? "bg-[#25D366]/10 text-[#25D366]"
                : isQrPending || isLoading
                ? "bg-status-warning/10 text-status-warning"
                : "bg-muted text-muted-foreground"
            )}
          >
            {isQrPending ? (
              <QrCode className="w-6 h-6" />
            ) : isConnected ? (
              <Wifi className="w-6 h-6" />
            ) : (
              <Smartphone className="w-6 h-6" />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {/* P2-1: número mascarado por padrão, revela no hover */}
              {isConnected && session?.phone ? (
                <span
                  className="text-sm font-bold text-foreground cursor-pointer select-none"
                  title={`Clique para revelar: ${formatPhoneE164(session.phone)}`}
                  onMouseEnter={() => setPhoneRevealed(true)}
                  onMouseLeave={() => setPhoneRevealed(false)}
                >
                  {phoneRevealed
                    ? formatPhoneE164(session.phone)
                    : maskPhone(formatPhoneE164(session.phone))}
                </span>
              ) : (
                <span className="text-sm font-bold text-foreground">
                  WhatsApp Business
                </span>
              )}
              {isConnected && session?.push_name && (
                <span className="text-xs text-muted-foreground">· {session.push_name}</span>
              )}
              {!loading && <StatusBadge status={status} />}
              {loading && (
                <span className="text-xs text-muted-foreground">verificando…</span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {isConnected
                ? `Sessão ativa${formatRelativeDate(session?.updated_at) ? ` · atualizado ${formatRelativeDate(session?.updated_at)}` : ""} — mensagens recebidas criam canais automaticamente`
                : isQrPending
                ? "Escaneie o QR Code abaixo com o WhatsApp do seu número"
                : isLoading
                ? "Aguarde enquanto a sessão é estabelecida…"
                : isNotConfigured
                ? "O serviço OpenWA não está configurado neste ambiente"
                : "Clique em Conectar para vincular seu número de WhatsApp"}
            </p>
          </div>
        </div>

        {/* QR Code */}
        {isQrPending && session?.qr_code && (
          <div className="flex flex-col items-center gap-3 py-4">
            <div className="p-3 bg-white rounded-2xl border border-border shadow-sm">
              {session.qr_code.startsWith("data:") ? (
                /* já vem com prefixo data URI */
                <img src={session.qr_code} alt="QR Code WhatsApp" className="w-48 h-48 object-contain" />
              ) : session.qr_code.startsWith("<svg") || session.qr_code.startsWith("<?xml") ? (
                /* SVG em texto bruto */
                <div
                  className="w-48 h-48"
                  dangerouslySetInnerHTML={{ __html: session.qr_code }}
                />
              ) : (
                /* base64 PNG (formato mais comum do OpenWA) */
                <img
                  src={`data:image/png;base64,${session.qr_code}`}
                  alt="QR Code WhatsApp"
                  className="w-48 h-48 object-contain"
                  onError={(e) => {
                    // Fallback: tentar como SVG se PNG falhar
                    const img = e.currentTarget;
                    img.onerror = null;
                    img.src = `data:image/svg+xml;base64,${session.qr_code}`;
                  }}
                />
              )}
            </div>
            <p className="text-xs text-muted-foreground text-center max-w-xs">
              Abra o WhatsApp → Configurações → Aparelhos conectados → Conectar
              um aparelho → escaneie o código acima.
            </p>
            <p className="text-caption text-muted-foreground">
              {qrSecondsLeft !== null
                ? qrSecondsLeft > 0
                  ? `QR expira em ${qrSecondsLeft}s — atualizando automaticamente`
                  : "QR expirado — gerando novo código…"
                : "Atualizando automaticamente a cada 3 segundos…"}
            </p>
          </div>
        )}

        {/* QR pending but no image yet */}
        {isQrPending && !session?.qr_code && (
          <div className="flex items-center justify-center py-8 gap-2 text-muted-foreground text-sm">
            <Loader2 className="w-5 h-5 animate-spin" />
            Gerando QR Code…
          </div>
        )}

        {/* Not configured notice */}
        {isNotConfigured && (
          <div className="flex items-start gap-2 bg-muted/60 p-3 rounded-xl border border-border">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-status-warning" />
            <p className="text-xs text-muted-foreground">
              O serviço OpenWA não está habilitado neste servidor. Verifique se o
              container <strong>openwa</strong> está em execução e se as variáveis{" "}
              <code className="font-mono bg-muted px-1 rounded">OPENWA_API_KEY</code>{" "}
              e{" "}
              <code className="font-mono bg-muted px-1 rounded">OPENWA_WEBHOOK_SECRET</code>{" "}
              estão configuradas no ambiente do <strong>toca-comm</strong>.
            </p>
          </div>
        )}

        {/* Info box when connected */}
        {isConnected && (
          <div className="flex items-start gap-2 bg-status-success/5 p-3 rounded-xl border border-status-success/20">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-status-success" />
            <div className="space-y-0.5">
              <p className="text-xs text-status-success">
                Mensagens recebidas de números desconhecidos criam leads
                automaticamente no CRM e abrem um novo canal de suporte.
              </p>
              {(session?.connected_at || session?.updated_at) && (
                <p className="text-caption text-status-success/70">
                  Conectado {formatRelativeDate(session.connected_at ?? session.updated_at)}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Actions */}
        {!isNotConfigured && (
          <div className="flex gap-2 pt-1">
            {!isConnected && !isQrPending && !isLoading && (
              <Button
                onClick={handleConnect}
                loading={connecting}
                disabled={connecting || loading}
                className="gap-2"
              >
                <Smartphone className="w-4 h-4" />
                Conectar WhatsApp
              </Button>
            )}

            {(isQrPending || isLoading) && !connecting && (
              <Button
                variant="outline"
                onClick={handleConnect}
                loading={connecting}
                disabled={connecting}
                className="gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                Gerar novo QR
              </Button>
            )}

            {(isConnected || isQrPending || isLoading) && (
              <Button
                variant="outline"
                onClick={handleDisconnect}
                loading={disconnecting}
                disabled={disconnecting || connecting}
                className="gap-2 text-status-danger hover:text-status-danger border-status-danger/30 hover:bg-status-danger/5"
              >
                <Trash2 className="w-4 h-4" />
                Desconectar
              </Button>
            )}
          </div>
        )}

        {/* P3-3: Tabs de navegação — Sessão | Histórico */}
        {!isNotConfigured && (
          <div className="border-t border-border pt-4 mt-2">
            <div className="flex gap-1 mb-4">
              <button
                type="button"
                onClick={() => setActiveTab("session")}
                className={clsx(
                  "text-xs px-3 py-1.5 rounded-lg font-medium transition-colors",
                  activeTab === "session"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted"
                )}
              >
                Sessão
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("history")}
                className={clsx(
                  "text-xs px-3 py-1.5 rounded-lg font-medium transition-colors",
                  activeTab === "history"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted"
                )}
              >
                Histórico
              </button>
            </div>

            {/* Painel Histórico */}
            {activeTab === "history" && (
              <SessionEventHistory
                events={events}
                loading={eventsLoading}
                onRefresh={fetchEvents}
              />
            )}
          </div>
        )}
      </div>
    </SectionCard>
  );
}
