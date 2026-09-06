import { useState, useRef, useEffect } from "react";
import { usePortalChannels, type Channel, type Message } from "../hooks/usePortalChannels";
import { getPortalAccessToken } from "../services/portal-api";
import { withGatewayToken } from "../../../shared/services/api";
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
    uploadAttachment,
    addReaction,
    removeReaction,
    myAccountId,
    typingUsers,
    brokerInfo,
  } = usePortalChannels();
  const hasError = Boolean(error);

  const [input, setInput] = useState("");
  const [replyTo, setReplyTo] = useState<(Message & { _local_id?: string }) | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pendingFile, setPendingFile] = useState<{ name: string; url: string; type?: string; size?: number } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [reactTarget, setReactTarget] = useState<Message | null>(null);
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);
  const resolveAttUrl = (a: any): string => {
    let raw = a?.url || "";
    if (activeChannel && /toca-message-attachments/i.test(raw)) {
      const clean = raw.split("#")[0]?.split("?")[0] || raw;
      const filename = clean.split("/").pop();
      if (filename) raw = `/api/v1/channels/${activeChannel.id}/messages/attachments/${encodeURIComponent(filename)}/download`;
    }
    return withGatewayToken(raw, getPortalAccessToken());
  };
  const EMOJIS = ["👍", "❤️", "😂", "🔥", "👏", "😮"];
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
      await sendMessage(activeChannel.id, currentInput, replyTo, pendingFile ? [{ name: pendingFile.name, url: pendingFile.url, type: pendingFile.type, size: pendingFile.size }] : undefined);
      setPendingFile(null);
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
                  {(m as any).reply_to && (
                    <div className={`mb-1 px-2 py-1 rounded-lg text-[11px] border-l-2 ${isMe ? "bg-primary-700/50 border-l-primary-300" : "bg-muted border-l-primary-400"}`}>
                      <strong>{(m as any).reply_to.sender_name || "Respondendo"}</strong>
                      <p className="truncate">{(m as any).reply_to.content}</p>
                    </div>
                  )}
                  {!isMe && <div className="text-[11px] font-bold text-primary-600 mb-0.5">{senderName}</div>}
                  {m.content && <div>{m.content}</div>}
                  {(m as any).attachments?.length > 0 && (
                    <div className="mt-1.5 space-y-1">
                      {(m as any).attachments.map((a: any, i: number) => {
                        const isImg = (a.type && a.type.startsWith("image/")) || /\.(png|jpe?g|gif|webp|avif)$/i.test(a.url || "");
                        return isImg ? (
                          <button key={i} type="button" onClick={(e) => { e.stopPropagation(); setViewerUrl(resolveAttUrl(a)); }} className="block rounded-xl overflow-hidden border border-border">
                            <img src={resolveAttUrl(a)} alt={a.name || "Imagem"} className="w-full max-w-[220px] h-36 object-cover" />
                          </button>
                        ) : (
                          <a key={i} href={resolveAttUrl(a)} target="_blank" rel="noreferrer" className={`block px-2 py-1.5 rounded-lg text-[11px] font-semibold underline ${isMe ? "bg-primary-700/50" : "bg-muted"}`}>
                            📎 {a.name || "Arquivo"}
                          </a>
                        );
                      })}
                    </div>
                  )}
                  {(m as any).reactions?.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {(m as any).reactions.map((r: any, i: number) => (
                        <span key={i} className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold ${isMe ? "bg-primary-700/60" : "bg-muted"}`}>{r.emoji} {r.user_ids?.length || 1}</span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className={`flex items-center gap-1 ${isMe ? "self-end" : "self-start"}`}>
                <button type="button" onClick={(e) => { e.stopPropagation(); setReactTarget(m as any); }} className="text-[10px] text-muted-foreground/60 hover:text-primary px-1 py-0.5" title="Reagir">😀</button>
                <span className="text-[10px] mt-0.5 text-muted-foreground/70 px-1">
                {status === "sending"
                  ? "Enviando..."
                  : status === "failed"
                    ? "Falhou"
                    : new Date((m as any).sent_at || (m as any).created_at || Date.now()).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                </span>
              </div>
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
        {pendingFile && (
          <div className="flex items-center justify-between gap-2 mb-2 px-3 py-2 rounded-xl bg-muted border border-border text-[11px]">
            <span className="truncate">📎 {pendingFile.name} {uploading ? "…enviando" : ""}</span>
            <button type="button" onClick={() => setPendingFile(null)} className="text-muted-foreground hover:text-foreground flex-shrink-0">✕</button>
          </div>
        )}
        <form onSubmit={handleSend} className="flex items-center gap-2">
          <input
            aria-label="Mensagem"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Digite sua mensagem..."
            className="flex-1 h-12 rounded-full border border-border px-4 text-sm outline-none bg-card"
            disabled={!activeChannel}
          />
          <div className="relative flex-shrink-0">
            <button type="button" onClick={() => setEmojiOpen((v) => !v)} className="size-10 rounded-full border border-border bg-card hover:bg-muted flex items-center justify-center text-lg" aria-label="Emoji">😀</button>
            {emojiOpen && (
              <div className="absolute bottom-12 right-0 z-30 bg-card border border-border rounded-2xl shadow-lg p-2 flex gap-1">
                {EMOJIS.map((e) => (
                  <button key={e} type="button" onClick={() => { setInput((v) => v + e); setEmojiOpen(false); }} className="text-lg hover:bg-muted rounded-lg p-1.5" aria-label={`Emoji ${e}`}>{e}</button>
                ))}
              </div>
            )}
          </div>
          <input ref={fileRef} type="file" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f || !activeChannel) return;
            setUploading(true);
            try {
              const up: any = await uploadAttachment(activeChannel.id, f);
              const url = up?.url || up?.data?.url || up?.data?.attachment?.url || (up as any)?.url || "";
              setPendingFile({ name: f.name, url, type: f.type, size: f.size });
            } catch (err: any) { toast.error(err?.response?.data?.message || "Falha ao enviar arquivo."); }
            finally { setUploading(false); e.target.value = ""; }
          }} />
          <button type="button" onClick={() => fileRef.current?.click()} className="size-10 rounded-full border border-border bg-card hover:bg-muted flex items-center justify-center text-muted-foreground" aria-label="Anexar arquivo">📎</button>
          <Button
            type="submit"
            variant="success"
            size="icon"
            disabled={(!input.trim() && !pendingFile) || !activeChannel}
            className="size-12 shrink-0 rounded-full text-base font-semibold"
          >
            →
          </Button>
        </form>
        {viewerUrl && (
          <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4" onClick={() => setViewerUrl(null)}>
            <img src={viewerUrl} alt="Anexo" className="max-w-full max-h-full rounded-xl object-contain" />
            <button type="button" onClick={() => setViewerUrl(null)} className="absolute top-4 right-4 bg-white/10 text-white rounded-full p-2 text-xl" aria-label="Fechar">✕</button>
          </div>
        )}
        {reactTarget && (
          <div className="absolute bottom-32 left-1/2 -translate-x-1/2 z-40 bg-card border border-border rounded-2xl shadow-lg px-2 py-1.5 flex gap-1">
            {EMOJIS.map((e) => (
              <button key={e} type="button" onClick={async () => {
                try { if (activeChannel) await addReaction(activeChannel.id, reactTarget.id, e, myAccountId || undefined); } catch { toast.error("Falha ao reagir."); }
                setReactTarget(null);
              }} className="text-lg hover:scale-110 transition-transform" aria-label={`Reagir ${e}`}>{e}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
