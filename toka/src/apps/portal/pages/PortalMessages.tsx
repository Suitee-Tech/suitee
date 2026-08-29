import { useState, useRef, useEffect } from "react";
import { usePortalChannels } from "../hooks/usePortalChannels";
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
  } = usePortalChannels();
  const hasError = Boolean(error);

  const [input, setInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !activeChannel) return;
    const currentInput = input;
    setInput("");
    try {
      await sendMessage(activeChannel.id, currentInput);
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível enviar. Toque em reenviar.");
    }
  };

  if (hasError && channels.length === 0 && !isLoading) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8 pb-20">
        <h1 className="text-section font-bold text-foreground tracking-tight mb-6">Mensagens</h1>
        <PortalError title="Não foi possível carregar as mensagens" onRetry={() => void refreshChannels()} />
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20 flex flex-col overflow-x-hidden">
      <header className="px-5 pt-8 pb-4 border-b bg-card">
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
                {c.name || `Canal ${c.id.slice(0, 4)}`}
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

          return (
            <div key={m.id} className="flex flex-col">
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-[14px] leading-relaxed ${
                  isMe
                    ? "self-end bg-status-ok text-white rounded-tr-sm"
                    : "self-start bg-card border border-border text-foreground rounded-tl-sm"
                } break-words`}
              >
                {!isMe && <div className="font-semibold text-micro opacity-70 mb-1">{m.sender_name || m.sender_id}</div>}
                {m.content}
              </div>
              <span className={`text-micro mt-1 text-muted-foreground/70 ${isMe ? "self-end" : "self-start"}`}>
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

      <div className="px-5 pb-6">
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
