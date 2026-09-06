import { useState, useRef, useEffect } from "react";
import { usePortalChannels, type Channel, type Message } from "../hooks/usePortalChannels";
import { AlertCircle, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../../shared/ui/button";
import { PortalEmpty, PortalError } from "../components/PortalState";

export function PortalMessages() {
  const {
    channels,
    activeChannel,
    setActiveChannel,
    messages,
    isLoading,
    isLoadingChannels,
    isLoadingMessages,
    error,
    refreshChannels,
    refreshMessages,
    sendMessage,
    retryMessage,
    myAccountId,
    typingUsers,
    brokerInfo,
  } = usePortalChannels();
  const hasError = Boolean(error);

  const [input, setInput] = useState("");
  const [replyTo, setReplyTo] = useState<(Message & { _local_id?: string }) | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Abre o canal indicado via ?channel= (ex. "Falar com meu corretor" no onboarding).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const channelId = params.get("channel");
    if (!channelId || channels.length === 0) return;
    const target = channels.find((c) => c.id === channelId);
    if (target) {
      setActiveChannel(target);
    }
  }, [channels, setActiveChannel]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !activeChannel) return;
    const currentInput = input;
    setInput("");
    try {
      await sendMessage(activeChannel.id, currentInput, replyTo);
      setReplyTo(null);
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível enviar. Toque em reenviar.");
    }
  };

  if (hasError && channels.length === 0 && !isLoading) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] px-5 pt-6">
        <h1 className="text-section font-bold text-foreground tracking-tight mb-6">Mensagens</h1>
        <PortalError title="Não foi possível carregar as mensagens" onRetry={() => void refreshChannels()} />
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] flex flex-col overflow-x-hidden">
      <header className="px-5 pt-6 pb-4 border-b bg-card flex-shrink-0">
        <h1 className="text-section font-bold text-foreground tracking-tight">Mensagens</h1>
        <div className="flex gap-2 mt-2 overflow-x-auto">
          {isLoadingChannels && channels.length === 0 ? (
            <span className="text-xs text-muted-foreground">Carregando...</span>
          ) : channels.length === 0 ? (
            <span className="text-xs text-muted-foreground">Nenhum canal encontrado</span>
          ) : (
            channels.map((c) => (
              <button
                type="button"
                key={c.id}
                onClick={() => setActiveChannel(c)}
                className={`px-3 py-1 rounded-full text-xs font-bold border whitespace-nowrap ${
                  activeChannel?.id === c.id
                    ? "bg-status-ok text-white border-status-ok"
                    : "bg-card text-muted-foreground border-border"
                }`}
              >
                {c.name && c.name !== "Conversa" ? c.name : `Conversa (${c.participants?.length || 2} participantes)`}
              </button>
            ))
          )}
        </div>
      </header>

      <div className="flex-1 min-h-0 px-5 py-4 overflow-y-auto space-y-4">
        {isLoadingMessages && <p className="text-center text-xs text-muted-foreground py-4">Carregando mensagens...</p>}

        {hasError && activeChannel && !isLoadingMessages && (
          <PortalError
            title="Não foi possível carregar este canal"
            description="Tente atualizar as mensagens para continuar a conversa."
            onRetry={() => void refreshMessages()}
            className="py-8"
          />
        )}

        {Object.keys(typingUsers).length > 0 && (
          <p className="text-[11px] text-muted-foreground px-1">{String(Object.values(typingUsers)[0] || "")} está digitando…</p>
        )}
        {!isLoadingMessages && !hasError && !activeChannel && (
          <PortalEmpty
            icon={MessageSquare}
            title="Nenhuma conversa disponível"
            description="Quando houver uma conversa, ela aparecerá aqui."
            className="mt-4"
          />
        )}

        {!isLoadingMessages && !hasError && activeChannel && messages.length === 0 && (
          <PortalEmpty
            icon={MessageSquare}
            title="Comece uma conversa"
            description="Envie uma mensagem para falar com a equipe responsável."
            className="mt-4"
          />
        )}

        {!hasError && messages.map((m) => {
          const isMe = m.sender_id === myAccountId || m.sender_id === "me";
          const status = (m as any)._status as string | undefined;
          const rawName = m.sender_name || m.sender_id || "";
          const isEmailish = rawName.includes("@") || rawName.includes("+") || rawName === m.sender_id;
          const senderName = isMe ? "Você" : (isEmailish ? (brokerInfo?.name || "Seu corretor") : rawName);
          const senderAvatar = isMe ? undefined : ((m as any).sender_avatar_url || brokerInfo?.avatar);

          return (
            <div
              key={m.id}
              className={`flex flex-col mb-1 ${isMe ? "items-end" : "items-start"}`}
              onClick={() => setReplyTo(m as any)}
              title="Responder"
              role="button"
            >
              <div className={`flex items-end gap-1.5 max-w-[85%] ${isMe ? "flex-row-reverse" : ""}`}>
                {!isMe && (
                  senderAvatar ? (
                    <img src={senderAvatar} alt={senderName} className="w-6 h-6 rounded-full object-cover flex-shrink-0 mb-1" />
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-primary/15 text-primary text-[11px] font-bold flex items-center justify-center flex-shrink-0 mb-1">
                      {(senderName || "?").charAt(0).toUpperCase()}
                    </div>
                  )
                )}
                <div
                  className={`px-3.5 py-2 rounded-2xl text-[13.5px] leading-relaxed shadow-sm min-w-[60px] break-words ${
                    isMe
                      ? "bg-primary-600 text-white rounded-br-sm"
                      : "bg-card border border-border text-foreground rounded-bl-sm"
                  }`}
                >
                  {!isMe && <div className="text-[11px] font-bold text-primary-600 mb-0.5">{senderName}</div>}
                  {m.content}
                </div>
              </div>
              <span className={`text-[10px] mt-0.5 text-muted-foreground/70 px-1 ${isMe ? "self-end" : "self-start"}`}>
                {status === "sending"
                  ? "Enviando..."
                  : status === "failed"
                    ? "Falhou"
                    : new Date((m as any).sent_at || (m as any).created_at || Date.now()).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
              </span>
              {isMe && status === "failed" && activeChannel && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => retryMessage(m as any).catch(() => toast.error("Falha ao reenviar."))}
                  className="mt-1 h-auto self-end gap-1 px-2 py-1 text-caption font-bold text-status-ok hover:text-status-ok"
                >
                  <AlertCircle className="w-3.5 h-3.5" />
                  Reenviar
                </Button>
              )}
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      <div className="px-5 py-4 border-t border-border bg-card flex-shrink-0">
        {replyTo && (
          <div className="flex items-center justify-between gap-2 mb-2 px-3 py-2 rounded-xl bg-muted border border-border text-[11px]">
            <span className="truncate"><strong>{replyTo.sender_name || "Mensagem"}</strong> · {replyTo.content?.slice(0, 60)}</span>
            <button type="button" onClick={() => setReplyTo(null)} className="text-muted-foreground hover:text-foreground flex-shrink-0" aria-label="Cancelar resposta">✕</button>
          </div>
        )}
        <form onSubmit={handleSend} className="flex items-center gap-3">
          <input
            aria-label="Mensagem"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Digite sua mensagem..."
            className="flex-1 h-12 rounded-full border border-border px-4 text-sm outline-none bg-card"
            disabled={!activeChannel}
          />
          <Button
            type="submit"
            variant="success"
            size="icon"
            disabled={!input.trim() || !activeChannel}
            className="size-12 shrink-0 rounded-full text-base font-semibold"
          >
            →
          </Button>
        </form>
      </div>
    </div>
  );
}
