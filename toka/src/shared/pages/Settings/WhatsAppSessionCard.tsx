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
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { SectionCard } from "./_shared";
import {
  whatsAppSessionService,
  type WhatsAppSessionState,
  type WhatsAppSessionStatus,
  type WhatsAppSessionEvent,
} from "../../services/whatsapp-session.service";
import { useWsSubscription } from "../../ws/useWsSubscription";
import { safeQrCodeSrc } from "../../utils/sanitizeHtmlUrl";
import { useSubscriptionAccess } from "../../context/SubscriptionAccessContext";
import { PremiumFeatureBadge } from "../../components/subscription/PremiumFeatureBadge";
import { CrossSellBanner } from "../../components/subscription/CrossSellBanner";

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Formata número E.164 (sem '+', ex: "5511999990000") para exibição:
 * → "+55 (11) 99999-0000" (celular SP)
 * → "+55 (11) 3333-0000"  (fixo SP)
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
 * "+55 (11) 99999-0000" → "+55 (11) ·····-0000"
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
    case "UNAVAILABLE":
      return "Temporariamente indisponível";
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
    case "UNAVAILABLE":
      return (
        <span className={clsx(base, "bg-status-warning/10 text-status-warning")}>
          <AlertTriangle className="w-3.5 h-3.5" />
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
  const { access, hasFeature } = useSubscriptionAccess();
  const whatsappLocked = Boolean(access?.access_control_enabled) && !hasFeature("whatsapp");
  const [session, setSession] = useState<WhatsAppSessionState | null>(null);
  const sessionRef = useRef<WhatsAppSessionState | null>(null);
  sessionRef.current = session;
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);
  // Poll while QR is being shown or session is loading
  const [polling, setPolling] = useState(false);
  // P2-1: revelar número completo no hover
  const [phoneRevealed, setPhoneRevealed] = useState(false);
  // P2-4: countdown do QR (1º QR no Baileys dura 60s; rotações seguintes 20s)
  const [qrSecondsLeft, setQrSecondsLeft] = useState<number | null>(null);
  const [qrDurationSeconds, setQrDurationSeconds] = useState<number>(60);
  const qrGeneratedAt = useRef<number | null>(null);
  const qrSequenceRef = useRef(0);
  const lastCountedQrRef = useRef<string | null>(null);
  const hadQrInAttemptRef = useRef(false);
  // P3-3: aba ativa (session | history)
  const [activeTab, setActiveTab] = useState<"session" | "history">("session");
  const [events, setEvents] = useState<WhatsAppSessionEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);

  const applySessionUpdate = useCallback((next: WhatsAppSessionState) => {
    setSession((prev) => {
      // Preservar QR visível se uma resposta transitória vier sem qr_code
      const resolvedNext =
        prev &&
        next.status === "QR_REQUIRED" &&
        !next.qr_code &&
        prev.status === "QR_REQUIRED" &&
        prev.qr_code
          ? { ...next, qr_code: prev.qr_code }
          : next;

      if (resolvedNext.status === "QR_REQUIRED" && resolvedNext.qr_code) {
        hadQrInAttemptRef.current = true;
      } else if (
        resolvedNext.status === "CONNECTED" ||
        resolvedNext.status === "DISCONNECTED" ||
        resolvedNext.status === "NOT_CONNECTED" ||
        resolvedNext.status === "NOT_CONFIGURED"
      ) {
        hadQrInAttemptRef.current = false;
      }

      if (
        prev &&
        prev.status === resolvedNext.status &&
        prev.qr_code === resolvedNext.qr_code &&
        prev.phone === resolvedNext.phone &&
        prev.push_name === resolvedNext.push_name &&
        prev.updated_at === resolvedNext.updated_at
      ) {
        return prev;
      }
      return resolvedNext;
    });
  }, []);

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
    if (whatsappLocked) {
      setLoading(false);
      return undefined;
    }
    if (!silent) setLoading(true);
    try {
      const data = await whatsAppSessionService.getSession();
      applySessionUpdate(data);
      return data;
    } catch (err: any) {
      const httpStatus = err?.response?.status;
      const serverData = err?.response?.data?.data;
      if (httpStatus === 503) {
        if (serverData?.status === "NOT_CONFIGURED") {
          applySessionUpdate({ status: "NOT_CONFIGURED", message: serverData?.message });
        } else if (!silent || !sessionRef.current) {
          applySessionUpdate({
            status: "UNAVAILABLE",
            message:
              serverData?.message ||
              "O serviço WhatsApp está inicializando ou temporariamente indisponível.",
          });
        }
      } else if (httpStatus === 404) {
        applySessionUpdate({ status: "NOT_CONFIGURED" });
      } else if (!silent || !sessionRef.current) {
        applySessionUpdate({
          status: "UNAVAILABLE",
          message:
            "Não foi possível consultar o status do WhatsApp agora (o serviço pode estar reiniciando).",
        });
      }
      // Em polling silencioso com estado já carregado (QR ou Conectado), preserva a tela atual
    } finally {
      if (!silent) setLoading(false);
    }
  }, [whatsappLocked, applySessionUpdate]);

  // Initial load
  useEffect(() => {
    if (whatsappLocked) {
      setLoading(false);
      return;
    }
    fetchSession();
  }, [fetchSession, whatsappLocked]);

  // Atualização em tempo real via WebSocket (evento session.status do OpenWA)
  useWsSubscription("whatsapp_session_changed", useCallback((_event: any) => {
    if (whatsappLocked) return;
    // Re-busca o estado real da sessão quando o backend emite mudança de status
    fetchSession(true);
  }, [fetchSession, whatsappLocked]));

  // Polling adaptativo durante estados transitórios
  // LOADING → 1.5s (aguardando geração do QR ou confirmação após leitura)
  // QR_REQUIRED → 3s (acompanha rotação automática do Baileys e leitura)
  // Outros estados: sem poll
  useEffect(() => {
    const needsPoll =
      session?.status === "QR_REQUIRED" || session?.status === "LOADING";
    if (!needsPoll) {
      setPolling(false);
      return;
    }
    setPolling(true);
    const intervalMs = session?.status === "LOADING" ? 1500 : 3000;
    const interval = setInterval(() => fetchSession(true), intervalMs);
    return () => clearInterval(interval);
  }, [session?.status, fetchSession]);

  // Countdown do QR (60s para o 1º QR do Baileys; 20s nas atualizações seguintes)
  useEffect(() => {
    if (session?.status !== "QR_REQUIRED" || !session.qr_code) {
      setQrSecondsLeft(null);
      qrGeneratedAt.current = null;
      if (session?.status !== "QR_REQUIRED") {
        qrSequenceRef.current = 0;
        lastCountedQrRef.current = null;
        setQrDurationSeconds(60);
      }
      return;
    }
    if (lastCountedQrRef.current !== session.qr_code) {
      lastCountedQrRef.current = session.qr_code;
      qrSequenceRef.current += 1;
    }
    const ttlSeconds = qrSequenceRef.current <= 1 ? 60 : 20;
    setQrDurationSeconds(ttlSeconds);
    const generatedAt = Date.now();
    qrGeneratedAt.current = generatedAt;
    const tick = () => {
      const elapsed = Math.floor((Date.now() - generatedAt) / 1000);
      setQrSecondsLeft(Math.max(0, ttlSeconds - elapsed));
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [session?.status, session?.qr_code]);

  const handleConnect = async () => {
    setConnecting(true);
    qrSequenceRef.current = 0;
    lastCountedQrRef.current = null;
    hadQrInAttemptRef.current = false;
    try {
      const data = await whatsAppSessionService.createSession();
      applySessionUpdate(data);
      if (data.status === "QR_REQUIRED") {
        toast.info("Escaneie o QR Code com seu WhatsApp exclusivo para conectar.");
      } else if (data.status === "CONNECTED") {
        toast.success("Sessão WhatsApp conectada!");
      } else {
        toast.info("Iniciando conexão do WhatsApp…");
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || "Erro ao iniciar sessão WhatsApp."
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleRestartQr = async () => {
    setConnecting(true);
    qrSequenceRef.current = 0;
    lastCountedQrRef.current = null;
    hadQrInAttemptRef.current = false;
    try {
      // Remove sessão anterior não pareada para abrir uma janela nova de 60s
      await whatsAppSessionService.deleteSession().catch(() => undefined);
      const data = await whatsAppSessionService.createSession();
      applySessionUpdate(data);
      if (data.status === "QR_REQUIRED") {
        toast.info("Novo QR Code gerado — aponte a câmera do WhatsApp.");
      } else {
        toast.info("Gerando novo QR Code…");
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || "Erro ao gerar novo QR Code."
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    qrSequenceRef.current = 0;
    lastCountedQrRef.current = null;
    hadQrInAttemptRef.current = false;
    try {
      await whatsAppSessionService.deleteSession();
      setConfirmDisconnectOpen(false);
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

  const isCheckingInitial = loading && !session;
  const status: WhatsAppSessionStatus = session?.status ?? "LOADING";
  const isConnected = status === "CONNECTED";
  const isQrPending = status === "QR_REQUIRED";
  const isLoading = status === "LOADING";
  const isUnavailable = !isCheckingInitial && status === "UNAVAILABLE";
  const isNotConfigured = !isCheckingInitial && status === "NOT_CONFIGURED";

  return (
    <SectionCard
      title="WhatsApp (OpenWA)"
      subtitle="Conecte o número de WhatsApp da sua empresa para enviar e receber mensagens"
      actions={
        <div className="flex items-center gap-2">
          <PremiumFeatureBadge feature="whatsapp" compact />
          {!whatsappLocked && (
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
          )}
        </div>
      }
    >
      {whatsappLocked ? (
        <CrossSellBanner
          feature="whatsapp"
          title="WhatsApp integrado (OpenWA)"
          description="Conecte o WhatsApp da sua imobiliária via QR Code, crie leads automáticos no CRM e centralize conversas em Mensagens no plano Pro."
        />
      ) : (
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
                  title="Passe o mouse para revelar o número"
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
              {isCheckingInitial
                ? "Verificando conexão do WhatsApp…"
                : isConnected
                ? `Sessão ativa${formatRelativeDate(session?.updated_at) ? ` · atualizado ${formatRelativeDate(session?.updated_at)}` : ""} — mensagens recebidas criam conversas automaticamente em Mensagens`
                : isQrPending
                ? "Escaneie o QR Code abaixo com o WhatsApp do número exclusivo da imobiliária"
                : isLoading
                ? hadQrInAttemptRef.current
                  ? "QR Code lido! Sincronizando sua conta com o WhatsApp…"
                  : "Inicializando sessão e preparando o QR Code…"
                : isUnavailable
                ? session?.message || "Serviço WhatsApp temporariamente indisponível — tente atualizar"
                : isNotConfigured
                ? "O canal WhatsApp ainda não está habilitado neste ambiente"
                : "Clique em Conectar para vincular um número exclusivo de WhatsApp"}
            </p>
          </div>
        </div>

        {/* Recomendação de número exclusivo (visível antes e durante pareamento) */}
        {!isConnected && !isNotConfigured && (
          <div className="flex items-start gap-2.5 bg-status-warning/5 p-3.5 rounded-xl border border-status-warning/25">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-status-warning" />
            <div className="space-y-1 text-xs">
              <p className="font-semibold text-foreground">
                Recomendamos usar um número exclusivo para a imobiliária
              </p>
              <p className="text-muted-foreground leading-relaxed">
                Evite conectar seu WhatsApp pessoal: todas as mensagens de contatos
                desconhecidos criam leads no CRM e conversas em Mensagens automaticamente, e um chip
                dedicado reduz riscos de desconexão ou restrição pelo WhatsApp.
              </p>
            </div>
          </div>
        )}

        {/* QR Code */}
        {isQrPending && session?.qr_code && (() => {
          const qrSrc = safeQrCodeSrc(session.qr_code);
          if (!qrSrc) return null;
          const progressPct =
            qrSecondsLeft !== null && qrDurationSeconds > 0
              ? Math.max(0, Math.min(100, (qrSecondsLeft / qrDurationSeconds) * 100))
              : 100;
          return (
            <div className="flex flex-col items-center gap-3 py-4">
              <div className="p-3 bg-white rounded-2xl border border-border shadow-sm">
                <img src={qrSrc} alt="QR Code WhatsApp" className="w-52 h-52 object-contain" />
              </div>
              <div className="w-52 h-1.5 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-1000 ease-linear"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground text-center max-w-sm">
                No celular com o <strong>número exclusivo</strong>, abra{" "}
                <strong>WhatsApp → Aparelhos conectados → Conectar aparelho</strong> e
                aponte a câmera para o código acima.
              </p>
              <p className="text-caption text-muted-foreground">
                {qrSecondsLeft !== null
                  ? qrSecondsLeft > 0
                    ? `Válido por ${qrSecondsLeft}s · renova automaticamente ao expirar`
                    : "Atualizando código automaticamente…"
                  : "Aguardando leitura do QR Code…"}
              </p>
            </div>
          );
        })()}

        {/* QR pending or loading without image yet */}
        {((isQrPending && !session?.qr_code) || (isLoading && !isCheckingInitial)) && (
          <div className="flex flex-col items-center justify-center py-8 gap-2 text-muted-foreground text-sm">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
            <span>
              {hadQrInAttemptRef.current
                ? "QR Code lido! Finalizando conexão no WhatsApp…"
                : "Preparando QR Code de conexão…"}
            </span>
            <span className="text-caption text-muted-foreground">
              Isso leva apenas alguns segundos.
            </span>
          </div>
        )}

        {/* Unavailable / restarting notice */}
        {isUnavailable && (
          <div className="flex items-start justify-between gap-3 bg-status-warning/5 p-3.5 rounded-xl border border-status-warning/25">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-status-warning" />
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-foreground">
                  Serviço WhatsApp temporariamente indisponível
                </p>
                <p className="text-muted-foreground">
                  {session?.message ||
                    "Não foi possível responder no momento (o serviço pode estar reiniciando ou sincronizando). Tente atualizar em alguns segundos."}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              loading={loading}
              className="shrink-0 gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Tentar novamente
            </Button>
          </div>
        )}

        {/* Not configured notice */}
        {isNotConfigured && (
          <div className="flex items-start gap-2 bg-muted/60 p-3 rounded-xl border border-border">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-status-warning" />
            <p className="text-xs text-muted-foreground">
              A integração com WhatsApp ainda não está habilitada neste ambiente. Entre em
              contato com o administrador ou suporte da plataforma para ativá-la.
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
                automaticamente no CRM e abrem uma nova conversa em Mensagens.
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
        {!isNotConfigured && !isCheckingInitial && !isUnavailable && (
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

            {isQrPending && (
              <Button
                variant="outline"
                onClick={handleRestartQr}
                loading={connecting}
                disabled={connecting || disconnecting}
                className="gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                Gerar novo QR
              </Button>
            )}

            {(isConnected || isQrPending || isLoading) && (
              <Button
                variant="outline"
                onClick={() => setConfirmDisconnectOpen(true)}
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
      )}

      <ConfirmDialog
        open={confirmDisconnectOpen}
        title="Desconectar WhatsApp"
        description="Tem certeza que deseja desconectar a sessão de WhatsApp da imobiliária? Novas mensagens deixarão de criar leads e conversas até reconectar."
        confirmLabel="Desconectar"
        variant="warning"
        onConfirm={handleDisconnect}
        onCancel={() => setConfirmDisconnectOpen(false)}
      />
    </SectionCard>
  );
}
