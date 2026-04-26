import { useEffect, useMemo, useRef, useState } from "react";
import { Sparkles, X, Send, User, Minimize2, Maximize2, Wand2, Plus } from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { toast } from "sonner";
import { chatStream, listConversations, listMessages, listTools, ToolEvent } from "../../services/ai.service";
import { MessageContent } from "./MessageContent";
import { ToolCallBadge } from "./ToolCallBadge";
import { ActionCard, type SuiteeAction } from "./ActionCard";
import { ResultCards, type SuiteeCardsBlock } from "./ResultCards";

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
  const location = useLocation();
  const navigate = useNavigate();
  const [isExpanded, setIsExpanded] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [activeTools, setActiveTools] = useState<ToolEvent[]>([]);
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState<boolean | null>(null);
  const [availableToolNames, setAvailableToolNames] = useState<string[] | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const gotAssistantMessageRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [showSuggestions, setShowSuggestions] = useState(true);

  const contextLabel = useMemo(() => {
    const p = location.pathname || "";
    if (p.startsWith("/leads/")) return "Leads · Detalhes";
    if (p.startsWith("/leads")) return "Leads";
    if (p.startsWith("/imoveis") || p.startsWith("/properties")) return "Imóveis";
    if (p.startsWith("/agenda") || p.startsWith("/calendar")) return "Agenda";
    if (p.startsWith("/mensagens") || p.startsWith("/messages")) return "Mensagens";
    if (p.startsWith("/esteira")) return "Esteira";
    return "Tela atual";
  }, [location.pathname]);

  const screenContext = useMemo(
    () => ({
      path: location.pathname,
      search: location.search,
      label: contextLabel,
    }),
    [contextLabel, location.pathname, location.search],
  );

  const suggestions = useMemo(
    () => {
      const has = (name: string) => (availableToolNames || []).includes(name);
      const base: Array<{ label: string; prompt: string; requires?: string[] }> = [
        { label: "Resumir contexto", prompt: `Resuma o contexto da tela (${contextLabel}) e sugira os próximos 3 passos.` },
        { label: "Próximos eventos", prompt: "Mostre meus próximos 10 eventos na agenda, com data e título.", requires: ["get_calendar_events"] },
        { label: "Leads recentes", prompt: "Liste 5 leads mais recentes.", requires: ["search_leads"] },
        { label: "Imóveis recentes", prompt: "Liste 5 imóveis mais recentes.", requires: ["search_properties"] },
        { label: "Pipeline", prompt: "Mostre um resumo do pipeline de deals com os principais estágios.", requires: ["get_deals_pipeline"] },
      ];

      const contextual: Array<{ label: string; prompt: string; requires?: string[] }> = [];
      if (contextLabel.startsWith("Leads")) {
        contextual.push(
          { label: "Leads · Novos", prompt: "Liste 10 leads com status novo.", requires: ["search_leads"] },
          { label: "Leads · Sem corretor", prompt: "Liste 10 leads sem corretor atribuído.", requires: ["search_leads"] },
        );
      }
      if (contextLabel === "Agenda") {
        contextual.push({ label: "Agenda · Hoje", prompt: "Mostre meus compromissos de hoje, com hora e título.", requires: ["get_calendar_events"] });
      }
      if (contextLabel === "Mensagens") {
        contextual.push({ label: "Sugestões de resposta", prompt: "Sugira 3 respostas curtas e objetivas para a última mensagem, mantendo tom profissional." });
      }

      const all = [...contextual, ...base];
      return all.filter((s) => {
        if (!s.requires || s.requires.length === 0) return true;
        return s.requires.every((r) => has(r));
      });
    },
    [availableToolNames, contextLabel],
  );

  const parseSuiteeActions = (content: string): { cleaned: string; actions: SuiteeAction[] } => {
    const actions: SuiteeAction[] = [];
    const re = /```suitee_action\s*([\s\S]*?)```/g;
    const cleaned = content.replace(re, (full, jsonText) => {
      try {
        const parsed = JSON.parse(String(jsonText).trim());
        if (parsed && typeof parsed === "object" && typeof parsed.title === "string") {
          actions.push(parsed as SuiteeAction);
          return "";
        }
      } catch {
      }
      return full;
    });
    return { cleaned: cleaned.trim(), actions };
  };

  const parseSuiteeCards = (content: string): { cleaned: string; blocks: SuiteeCardsBlock[] } => {
    const blocks: SuiteeCardsBlock[] = [];
    const re = /```suitee_cards\s*([\s\S]*?)```/g;
    const cleaned = content.replace(re, (full, jsonText) => {
      try {
        const parsed = JSON.parse(String(jsonText).trim());
        if (parsed && typeof parsed === "object" && Array.isArray(parsed.items)) {
          blocks.push(parsed as SuiteeCardsBlock);
          return "";
        }
      } catch {
      }
      return full;
    });
    return { cleaned: cleaned.trim(), blocks };
  };

  const stripBoilerplate = (content: string) => {
    if (content.includes("```suitee_cards") || content.includes("```suitee_action")) {
      return content.trim();
    }
    const lines = content.split("\n");
    const out: string[] = [];
    let dropping = false;
    let started = false;

    for (const raw of lines) {
      const line = raw.trim();
      const low = line.toLowerCase();

      if (line.startsWith("```suitee_")) {
        dropping = false;
        started = true;
        out.push(raw);
        continue;
      }

      if (!started) {
        if (!line) continue;
        if (
          low.startsWith("olá") ||
          low.startsWith("oi") ||
          low.startsWith("bom dia") ||
          low.startsWith("boa tarde") ||
          low.startsWith("boa noite") ||
          low.includes("bem-vindo") ||
          low.includes("bem vindo") ||
          low.includes("sou a suitee") ||
          low.includes("sou seu assistente") ||
          low.includes("seu assistente operacional")
        ) {
          continue;
        }
        started = true;
      }

      if (
        low.includes("como posso ajudar") ||
        low.includes("o que você gostaria de fazer") ||
        low.includes("aqui estão algumas coisas que posso fazer")
      ) {
        dropping = true;
        continue;
      }

      if (dropping) {
        if (
          line.startsWith("```suitee_") ||
          line.startsWith("|") ||
          line.startsWith("{") ||
          line.startsWith("[") ||
          low.includes("aqui estão os") ||
          low.includes("resultado")
        ) {
          dropping = false;
        } else {
          if (line.startsWith("-") || line.startsWith("•") || line.startsWith("—")) continue;
          if (low.includes("consultas") || low.includes("relat") || low.includes("ações") || low.includes("operacion") || low.includes("exemplos")) continue;
          if (low.includes("pode me perguntar")) continue;
          continue;
        }
      }

      out.push(raw);
    }

    return out.join("\n").trim();
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setShowSuggestions(true);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    (async () => {
      try {
        const res = await listTools();
        setIsConnected(res.mcp_connected);
        setAvailableToolNames((res.tools || []).map((t) => t.function?.name).filter(Boolean));
      } catch {
        setIsConnected(false);
        setAvailableToolNames([]);
      }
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
        setMessages(ui);
      } catch {
      }
    })();
  }, [isOpen]);

  const sendMessage = async (text: string) => {
    if (!text.trim()) return;
    abortRef.current?.abort();
    gotAssistantMessageRef.current = false;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      content: text,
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
        text,
        screenContext,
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
            gotAssistantMessageRef.current = true;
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
            if (!gotAssistantMessageRef.current) {
              setMessages((prev) => [
                ...prev,
                {
                  id: Date.now().toString(),
                  role: "assistant",
                  content: "Não recebi uma resposta renderizável desta solicitação. Tente novamente.",
                  timestamp: new Date(),
                },
              ]);
            }
          }
          if (evt.type === "error") {
            setIsTyping(false);
            const msg = evt.data.message || "Erro ao gerar resposta";
            toast.error(msg);
            setMessages((prev) => [
              ...prev,
              {
                id: Date.now().toString(),
                role: "assistant",
                content: msg,
                timestamp: new Date(),
              },
            ]);
          }
        },
        controller.signal,
      );
    } catch (e: any) {
      setIsTyping(false);
      setIsConnected(false);
      if (e?.name !== "AbortError") {
        toast.error("Erro ao conectar à Suitee Intelligence");
        setMessages((prev) => [
          ...prev,
          {
            id: Date.now().toString(),
            role: "assistant",
            content: "Não consegui concluir essa solicitação agora. Tente novamente.",
            timestamp: new Date(),
          },
        ]);
      }
    }
  };

  const handleSend = async () => {
    return sendMessage(input);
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
    setMessages([]);
    setShowSuggestions(true);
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
          {messages.map((msg) => {
            const raw = msg.role === "assistant" ? stripBoilerplate(msg.content) : msg.content;
            const actionsParsed = msg.role === "assistant" ? parseSuiteeActions(raw) : { cleaned: raw, actions: [] as SuiteeAction[] };
            const cardsParsed = msg.role === "assistant" ? parseSuiteeCards(actionsParsed.cleaned) : { cleaned: actionsParsed.cleaned, blocks: [] as SuiteeCardsBlock[] };
            if (msg.role === "assistant" && !cardsParsed.cleaned && actionsParsed.actions.length === 0 && cardsParsed.blocks.length === 0) return null;

            return (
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
                  {msg.role === "assistant" ? (
                    <div className="space-y-3">
                      {cardsParsed.cleaned && <MessageContent content={cardsParsed.cleaned} />}
                      {cardsParsed.blocks.map((b, idx) => (
                        <ResultCards
                          key={`${msg.id}_cards_${idx}`}
                          block={b}
                          onOpen={(path) => navigate(path)}
                          onCopy={async (text) => {
                            try {
                              await navigator.clipboard.writeText(text);
                              toast.success("Copiado");
                            } catch {
                              toast.error("Não foi possível copiar");
                            }
                          }}
                          onAction={(prompt) => sendMessage(prompt)}
                        />
                      ))}
                      {actionsParsed.actions.map((a, idx) => (
                        <ActionCard
                          key={`${msg.id}_${idx}`}
                          action={a}
                          onPrimary={(action) => sendMessage(action.confirm_message || "CONFIRMAR")}
                          onSecondary={(action) => {
                            setInput(action.prefill || "");
                            inputRef.current?.focus();
                          }}
                        />
                      ))}
                    </div>
                  ) : (
                    msg.content
                  )}
                </div>
              </div>
            );
          })}

          {showSuggestions && !isTyping && suggestions.length > 0 && (
            <div className="rounded-2xl border border-border/60 bg-background/60 backdrop-blur-sm p-4 space-y-2">
              <div className="text-xs text-muted-foreground">
                Ações recomendadas · {contextLabel}
              </div>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((s) => (
                  <Button
                    key={s.label}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => sendMessage(s.prompt)}
                  >
                    {s.label}
                  </Button>
                ))}
              </div>
            </div>
          )}
          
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
              <Input
                ref={inputRef}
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
