import { useState, useRef, useEffect } from "react";
import { Sparkles, X, Send, User, Minimize2, Maximize2, Wand2, Plus } from "lucide-react";
import { Button } from "../ui/button";
import { toast } from "sonner";
import { chatStream, checkAIHealth, listConversations, listMessages, ToolEvent } from "../../services/ai.service";
import { MessageContent } from "./MessageContent";
import { ToolCallBadge } from "./ToolCallBadge";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
}

interface AIChatProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AIChat({ isOpen, onClose }: AIChatProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "1",
      role: "assistant",
      content: "Olá! Sou a Suitee Intelligence. Como posso ajudar com sua esteira de negócios, calendário ou clientes hoje?",
      timestamp: new Date(),
    },
  ]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [activeTools, setActiveTools] = useState<ToolEvent[]>([]);
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState<boolean | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    (async () => {
      const ok = await checkAIHealth();
      setIsConnected(ok);
    })();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    (async () => {
      try {
        const convs = await listConversations(1);
        const latest = convs?.[0];
        if (!latest) return;
        setCurrentConversationId(latest.id);
        const msgs = await listMessages(latest.id, 200);
        const ui: Message[] = [];
        for (const m of msgs) {
          if (m.role !== "user" && m.role !== "assistant") continue;
          if (m.role === "assistant" && !m.content) continue;
          ui.push({
            id: m.id,
            role: m.role,
            content: m.content,
            timestamp: new Date(m.created_at),
          });
        }
        if (ui.length > 0) setMessages(ui);
      } catch {
      }
    })();
  }, [isOpen]);

  const handleSend = async () => {
    if (!input.trim()) return;
    abortRef.current?.abort();

    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      content: input,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setActiveTools([]);
    setInput("");
    setIsTyping(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await chatStream(
        currentConversationId,
        userMessage.content,
        (evt) => {
          if (evt.type === "message_start") {
            setCurrentConversationId(evt.data.conversation_id);
            setIsConnected(evt.data.mcp_connected !== false);
          }
          if (evt.type === "tool_start") {
            setActiveTools((prev) => [
              ...prev,
              {
                tool_name: evt.data.tool_name,
                tool_call_id: evt.data.tool_call_id,
                status: "loading",
              },
            ]);
          }
          if (evt.type === "tool_end") {
            setActiveTools((prev) =>
              prev.map((t) =>
                t.tool_call_id === evt.data.tool_call_id
                  ? { ...t, status: "done", result_preview: evt.data.result_preview }
                  : t,
              ),
            );
          }
          if (evt.type === "message") {
            setIsTyping(false);
            setMessages((prev) => [
              ...prev,
              {
                id: Date.now().toString(),
                role: "assistant",
                content: evt.data.content,
                timestamp: new Date(),
              },
            ]);
          }
          if (evt.type === "done") {
            setIsTyping(false);
          }
          if (evt.type === "error") {
            setIsTyping(false);
            toast.error(evt.data.message || "Erro ao gerar resposta");
          }
        },
        controller.signal,
      );
    } catch (e: any) {
      setIsTyping(false);
      setIsConnected(false);
      if (e?.name !== "AbortError") {
        toast.error("Erro ao conectar à Suitee Intelligence");
      }
    }
  };

  // Evitar animações na primeira renderização (montagem) para que não deslize acidentalmente no refresh
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) abortRef.current?.abort();
  }, [isOpen]);

  const handleNewConversation = () => {
    abortRef.current?.abort();
    setCurrentConversationId(null);
    setActiveTools([]);
    setIsTyping(false);
    setMessages([
      {
        id: "1",
        role: "assistant",
        content: "Olá! Sou a Suitee Intelligence. Como posso ajudar com sua esteira de negócios, calendário ou clientes hoje?",
        timestamp: new Date(),
      },
    ]);
  };

  return (
    <aside
      className={`shrink-0 z-50 h-full relative ${
        isMounted ? "transition-[width] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]" : ""
      } ${
        isOpen 
          ? isExpanded ? "w-0 md:w-[600px]" : "w-0 md:w-[400px]" 
          : "w-0"
      }`}
      aria-hidden={!isOpen}
      style={{ display: isMounted ? 'block' : 'none' }}
    >
      <div 
        className={`fixed md:absolute top-0 right-0 h-full bg-card border-l border-border/50 shadow-2xl md:shadow-none flex flex-col z-50 ${
          isMounted ? "transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]" : ""
        } ${
          isExpanded ? "w-full md:w-[600px]" : "w-full md:w-[400px]"
        } ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
        style={{ 
          visibility: isOpen || isMounted === false ? 'visible' : 'hidden',
          transitionDelay: isOpen || !isMounted ? '0ms' : '700ms',
          display: isMounted ? 'flex' : 'none'
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border/50 bg-background/50 backdrop-blur-sm px-4 py-3 shrink-0 h-16">
          <div className="flex items-center gap-3">
            <div className="relative flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-primary/10 via-accent/20 to-secondary/10 text-primary overflow-visible group border border-primary/20">
                <div className="absolute inset-[-2px] rounded-full border border-primary/30 animate-ai-pulse" />
                <div className="absolute inset-0 bg-gradient-to-br from-primary/20 via-accent/30 to-secondary/20 rounded-full animate-ai-core" />
                <div className="absolute inset-0 bg-white/40 dark:bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity rounded-full z-10" />
                <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/50 to-transparent translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-1000 rounded-full z-10" />
                <Sparkles className="h-4 w-4 relative z-20 drop-shadow-[0_0_6px_rgba(var(--primary),0.5)]" />
              </div>
            <div>
              <h3 className="text-sm font-semibold tracking-tight">Suitee Intelligence</h3>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-0.5 uppercase tracking-wider font-medium">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary/70 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-primary"></span>
                </span>
                {isConnected === false ? "Desconectado" : "Conectado ao MCP"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:bg-muted"
              onClick={handleNewConversation}
              title="Nova conversa"
            >
              <Plus className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:bg-muted"
              onClick={() => setIsExpanded(!isExpanded)}
              title={isExpanded ? "Reduzir painel" : "Expandir painel"}
            >
              {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={onClose}
              title="Fechar inteligência"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-6 bg-gradient-to-b from-background to-muted/20">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex gap-4 ${msg.role === "user" ? "flex-row-reverse" : "flex-row"}`}
            >
              <div
                className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-sm ${
                  msg.role === "user"
                    ? "bg-secondary text-secondary-foreground overflow-hidden"
                    : "bg-gradient-to-br from-primary/10 via-accent/20 to-secondary/10 text-primary border border-primary/20 overflow-visible group"
                }`}
              >
                {msg.role === "user" ? (
                  <User className="h-4 w-4 relative z-10" />
                ) : (
                  <>
                    <div className="absolute inset-[-2px] rounded-full border border-primary/30 opacity-0 group-hover:opacity-100 group-hover:animate-ai-pulse transition-opacity" />
                    <div className="absolute inset-0 bg-gradient-to-br from-primary/20 via-accent/30 to-secondary/20 rounded-full" />
                    <div className="absolute inset-0 bg-white/40 dark:bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity rounded-full z-10" />
                    <Sparkles className="h-4 w-4 relative z-20 drop-shadow-[0_0_6px_rgba(var(--primary),0.5)]" />
                  </>
                )}
              </div>
              <div
                className={`max-w-[85%] text-sm leading-relaxed ${
                  msg.role === "user"
                    ? "bg-primary text-primary-foreground rounded-2xl rounded-tr-sm px-5 py-3 shadow-sm"
                    : "text-foreground pt-1"
                }`}
              >
                {msg.role === "assistant" ? <MessageContent content={msg.content} /> : msg.content}
              </div>
            </div>
          ))}
          
          {isTyping && (
            <div className="flex gap-4">
                  <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/10 via-accent/20 to-secondary/10 text-primary border border-primary/20 overflow-visible">
                    <div className="absolute inset-[-2px] rounded-full border border-primary/30 animate-ai-pulse" />
                    <div className="absolute inset-0 bg-gradient-to-br from-primary/20 via-accent/30 to-secondary/20 rounded-full animate-ai-core" />
                    <div className="absolute inset-0 bg-white/40 dark:bg-white/10 rounded-full z-10" />
                    <Sparkles className="h-4 w-4 relative z-20 drop-shadow-[0_0_6px_rgba(var(--primary),0.5)]" />
                  </div>
              <div className="pt-2 text-sm space-y-2">
                {activeTools.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {activeTools.map((t) => (
                      <ToolCallBadge key={t.tool_call_id} toolName={t.tool_name} status={t.status} resultPreview={t.result_preview} />
                    ))}
                  </div>
                )}
                <div className="flex gap-1.5 items-center">
                  <span className="h-1.5 w-1.5 bg-primary/40 rounded-full animate-bounce" style={{ animationDelay: "0ms" }}></span>
                  <span className="h-1.5 w-1.5 bg-primary/40 rounded-full animate-bounce" style={{ animationDelay: "150ms" }}></span>
                  <span className="h-1.5 w-1.5 bg-primary/40 rounded-full animate-bounce" style={{ animationDelay: "300ms" }}></span>
                </div>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Area */}
        <div className={`border-t border-border/50 p-4 bg-background shrink-0 transition-opacity duration-700 ${isOpen ? "opacity-100 delay-300" : "opacity-0 delay-0"}`}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex gap-2 relative max-w-3xl mx-auto"
          >
            <div className="relative flex-1">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Pergunte à Suitee Intelligence..."
                className="w-full rounded-full border border-border/50 bg-muted/30 pl-5 pr-12 py-3.5 text-[15px] outline-none transition-all focus:border-primary/50 focus:bg-background focus:ring-4 focus:ring-primary/10 shadow-sm placeholder:text-muted-foreground/70"
              />
              <Button
                type="submit"
                size="icon"
                className={`absolute right-1.5 top-1.5 h-9 w-9 rounded-full shrink-0 transition-all ${
                  input.trim() && !isTyping ? 'bg-primary text-primary-foreground shadow-md hover:scale-105' : 'bg-muted text-muted-foreground'
                }`}
                disabled={!input.trim() || isTyping}
              >
                <Send className="h-4 w-4 ml-0.5" />
              </Button>
            </div>
          </form>
          <div className="mt-3 text-center text-[11px] text-muted-foreground/70 flex items-center justify-center gap-1.5">
            <Wand2 className="w-3 h-3" />
            A inteligência pode cometer erros. Verifique informações importantes.
          </div>
        </div>
      </div>
    </aside>
  );
}
