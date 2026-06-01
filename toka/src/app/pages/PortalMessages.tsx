export { PortalMessages } from "../../apps/portal/pages/PortalMessages";

import { useState, useRef, useEffect } from "react";
import { usePortalChannels } from "../hooks/usePortalChannels";
import { AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../components/ui/button";

function PortalMessagesApp() {
  const {
    channels,
    activeChannel,
    setActiveChannel,
    messages,
    isLoading,
    sendMessage,
    retryMessage,
    myAccountId
  } = usePortalChannels();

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

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20 flex flex-col">
      <header className="px-5 pt-8 pb-4 border-b bg-card">
        <h1 className="text-section font-bold text-foreground tracking-tight">Mensagens</h1>
        <div className="flex gap-2 mt-2 overflow-x-auto">
          {isLoading && channels.length === 0 ? (
            <span className="text-xs text-muted-foreground">Carregando...</span>
          ) : channels.length === 0 ? (
            <span className="text-xs text-muted-foreground">Nenhum canal encontrado</span>
          ) : (
            channels.map((c) => (
              <button 
                key={c.id} 
                onClick={() => setActiveChannel(c)}
                className={`px-3 py-1 rounded-full text-xs font-bold border whitespace-nowrap ${activeChannel?.id === c.id ? 'bg-status-ok text-white border-status-ok' : 'bg-card text-muted-foreground border-border'}`}
              >
                {c.name || `Canal ${c.id.slice(0, 4)}`}
              </button>
            ))
          )}
        </div>
      </header>

      <div className="flex-1 px-5 py-4 overflow-y-auto space-y-4">
        {messages.map((m) => {
          // Identify if message is from the user (cliente) or from someone else
          // A simple heuristic for now: check if sender_id matches 'system' or we can check the logged-in user id
          // For now, if we assume the portal user is not a system user, or if sender_name is not "Sistema"
          // We can also just rely on checking if sender_id is the current user ID, but we need it from context.
          // Let's assume the backend will return our messages or we can guess by some role.
          // Actually, we can decode JWT to get our own ID or get it from auth state.
          // For simplicity, let's assume we have it or we can check sender_name !== "Sistema".
          // If we look at the original code it had m.sender_id === 'me'.
          // Let's get our account ID from localStorage token or similar if possible.
          
          // Let's assume any message without sender_name == "Corretor" etc is ours, or better, we parse JWT.
          // For now, we'll just check if sender_id is not 'system' and we'll render differently.
          const isMe = m.sender_id === myAccountId || m.sender_id === "me";
          const status = (m as any)._status as string | undefined;
          
          return (
            <div key={m.id} className="flex flex-col">
              <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-[14px] leading-relaxed ${isMe ? 'self-end bg-status-ok text-white rounded-tr-sm' : 'self-start bg-card border border-border text-foreground rounded-tl-sm'}`}>
                {!isMe && <div className="font-semibold text-micro opacity-70 mb-1">{m.sender_name || m.sender_id}</div>}
                {m.content}
              </div>
              <span className={`text-micro mt-1 text-muted-foreground/70 ${isMe ? 'self-end' : 'self-start'}`}>
                {status === "sending"
                  ? "Enviando..."
                  : status === "failed"
                  ? "Falhou"
                  : new Date((m as any).sent_at || (m as any).created_at || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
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

void PortalMessagesApp;
