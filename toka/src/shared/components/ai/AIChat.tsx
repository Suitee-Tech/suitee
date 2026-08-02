import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles,
  X,
  Send,
  Square,
  Minimize2,
  Maximize2,
  Wand2,
  Plus,
  Clock,
  Trash2,
  List,
  BarChart3,
  Filter,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { Button } from "../../ui/button";
import { Textarea } from "../../ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../ui/tooltip";
import { toast } from "sonner";
import {
  chatStream,
  confirmAction,
  clearConversations,
  deleteConversation,
  getSuggestions,
  listConversations,
  listMessages,
  listTools,
  type Conversation,
  type AIMessage,
  ToolEvent,
} from "../../services/ai.service";
import { MessageContent } from "./MessageContent";
import { ToolCallBadge } from "./ToolCallBadge";
import { ActionCard, type SuiteeAction } from "./ActionCard";
import { ResultCards, type SuiteeCardsBlock } from "./ResultCards";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "../../ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../ui/alert-dialog";
import { useOptionalAuth } from "../../context/AuthContext";
import { UserAvatar } from "../UserAvatar";
import { SlashMenu } from "./SlashMenu";
import { filterSlashCommands, type SlashCommand } from "./slashCommands";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  streaming?: boolean;
}

type AIChatUser =
  | {
      email?: string;
      firstname?: string;
      lastname?: string;
      fullname?: string;
      avatar_url?: string;
    }
  | null
  | undefined;

interface AIChatProps {
  isOpen: boolean;
  onClose: () => void;
  mode?: "panel" | "page";
  user?: AIChatUser;
}

export function AIChat({ isOpen, onClose, mode = "panel", user: userProp }: AIChatProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const auth = useOptionalAuth();
  const user = userProp ?? (auth?.user as any) ?? null;
  const [isExpanded, setIsExpanded] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [activeTools, setActiveTools] = useState<ToolEvent[]>([]);
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState<boolean | null>(null);
  const [availableToolNames, setAvailableToolNames] = useState<string[] | null>(null);
  const isPage = mode === "page";
  const open = isPage ? true : isOpen;
  const abortRef = useRef<AbortController | null>(null);
  const gotAssistantMessageRef = useRef(false);
  const isToolingRef = useRef(false);
  const hasUserInteractedRef = useRef(false);
  const hydrationSeqRef = useRef(0);
  const messagesLenRef = useRef(0);
  const currentConversationIdRef = useRef<string | null>(null);
  const isTypingRef = useRef(false);
  const sendingRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [executingActionId, setExecutingActionId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationPreviews, setConversationPreviews] = useState<Record<string, string>>({});
  const conversationPreviewsRef = useRef<Record<string, string>>({});
  const previewSeqRef = useRef(0);
  const [confirmState, setConfirmState] = useState<
    | { open: false }
    | { open: true; mode: "clear" }
    | { open: true; mode: "delete"; conversationId: string; title: string }
  >({ open: false });
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashActiveIndex, setSlashActiveIndex] = useState(0);

  const lastConversationStorageKey = useMemo(() => `suitee.ai.lastConversationId:${user?.email || "anon"}`, [user?.email]);

  const historyCacheStorageKey = useMemo(() => {
    let tenant = "no_tenant";
    try {
      tenant = localStorage.getItem("current_company_id") || "no_tenant";
    } catch {
      tenant = "no_tenant";
    }
    return `suitee.ai.historyCache:${tenant}:${user?.email || "anon"}`;
  }, [user?.email]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(historyCacheStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        conversations?: Conversation[];
        previews?: Record<string, string>;
      };
      if (Array.isArray(parsed.conversations)) setConversations(parsed.conversations);
      if (parsed.previews && typeof parsed.previews === "object") setConversationPreviews(parsed.previews);
    } catch {
    }
  }, [historyCacheStorageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(
        historyCacheStorageKey,
        JSON.stringify({
          conversations,
          previews: conversationPreviews,
        }),
      );
    } catch {
    }
  }, [conversations, conversationPreviews, historyCacheStorageKey]);

  const slashQuery = useMemo(() => {
    if (!input.startsWith("/")) return "";
    return input.slice(1);
  }, [input]);

  const slashCommands = useMemo(() => (slashOpen ? filterSlashCommands(slashQuery) : []), [slashOpen, slashQuery]);

  const userName = useMemo(() => {
    const full = (user?.fullname || `${user?.firstname ?? ""} ${user?.lastname ?? ""}`).trim();
    return full || user?.email || "Você";
  }, [user?.email, user?.firstname, user?.fullname, user?.lastname]);

  const formatConversationTime = useCallback((iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }, []);

  const refreshConversations = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const list = await listConversations(30);
      setConversations(list || []);
    } catch {
      toast.error("Não foi possível atualizar o histórico");
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!historyOpen) return;
    refreshConversations();
  }, [historyOpen, refreshConversations]);

  useEffect(() => {
    conversationPreviewsRef.current = conversationPreviews;
  }, [conversationPreviews]);

  useEffect(() => {
    if (!historyOpen) return;
    if (conversations.length === 0) return;
    const seq = ++previewSeqRef.current;
    const targets = conversations
      .slice(0, 15)
      .map((c) => c.id)
      .filter((id) => !conversationPreviewsRef.current[id]);
    if (targets.length === 0) return;

    const sanitize = (s: string) => {
      const stripped = s
        .replace(/```suitee_(cards|action)[\s\S]*?```/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (stripped.length <= 140) return stripped;
      return stripped.slice(0, 140).trim() + "…";
    };

    Promise.all(
      targets.map(async (id) => {
        try {
          const msgs = (await listMessages(id, 200)) as AIMessage[];
          const last = [...msgs].reverse().find((m) => m.role === "assistant" || m.role === "user");
          const preview = sanitize(last?.content || "");
          return { id, preview };
        } catch {
          return { id, preview: "" };
        }
      }),
    ).then((rows) => {
      if (seq !== previewSeqRef.current) return;
      setConversationPreviews((prev) => {
        const next = { ...prev };
        for (const r of rows) next[r.id] = r.preview;
        return next;
      });
    });
  }, [historyOpen, conversations]);

  const loadConversation = useCallback(
    async (id: string) => {
      if (!id) return;
      abortRef.current?.abort();
      gotAssistantMessageRef.current = false;
      hasUserInteractedRef.current = true;
      setActiveTools([]);
      setIsTyping(false);
      setExecutingActionId(null);
      setShowSuggestions(false);
      setCurrentConversationId(id);
      try {
        const msgs = await listMessages(id, 200);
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
        inputRef.current?.focus();
      } catch {
        toast.error("Não foi possível carregar a conversa");
      }
    },
    [],
  );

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
    () => {
      const path = location.pathname || "";
      let entity = "";
      let entity_id = "";
      const leadMatch = path.match(/^\/leads\/([^/]+)/);
      if (leadMatch?.[1]) {
        entity = "lead";
        entity_id = leadMatch[1];
      }
      const propMatch = path.match(/^\/(imoveis|properties)\/([^/]+)/);
      if (propMatch?.[2]) {
        entity = "property";
        entity_id = propMatch[2];
      }
      const dealMatch = path.match(/^\/esteira\/deals\/([^/]+)/);
      if (dealMatch?.[1]) {
        entity = "deal";
        entity_id = dealMatch[1];
      }
      return {
        path,
        search: location.search,
        label: contextLabel,
        entity,
        entity_id,
      };
    },
    [contextLabel, location.pathname, location.search],
  );

  const [suggestions, setSuggestions] = useState<Array<{ label: string; prompt: string }>>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (!showSuggestions) return;
    if (messages.length > 0) return;
    setIsLoadingSuggestions(true);
    getSuggestions(contextLabel, location.pathname)
      .then((s) => setSuggestions(s || []))
      .catch(() =>
        setSuggestions([
          { label: "Resumir contexto", prompt: `Resuma o contexto da tela (${contextLabel}) e sugira os próximos 3 passos.` },
          { label: "Próximos passos", prompt: "Liste os 3 próximos passos mais prováveis e o porquê." },
          { label: "Checar pendências", prompt: "O que eu devo checar agora nesta tela? Seja objetivo." },
        ]),
      )
      .finally(() => setIsLoadingSuggestions(false));
  }, [contextLabel, open, messages.length, showSuggestions, location.pathname]);

  const parseSuiteeActions = (content: string | undefined | null): { cleaned: string; actions: SuiteeAction[] } => {
    const actions: SuiteeAction[] = [];
    const safe = typeof content === "string" ? content : "";
    const re = /```suitee_action\s*([\s\S]*?)```/g;
    const cleaned = safe.replace(re, (full, jsonText) => {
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

  const parseSuiteeCards = (content: string | undefined | null): { cleaned: string; blocks: SuiteeCardsBlock[] } => {
    const blocks: SuiteeCardsBlock[] = [];
    const safe = typeof content === "string" ? content : "";
    const re = /```suitee_cards\s*([\s\S]*?)```/g;
    const cleaned = safe.replace(re, (full, jsonText) => {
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

  const getRenderableAssistantContent = (content: string | undefined | null, streaming?: boolean) => {
    const safe = typeof content === "string" ? content : "";
    if (!streaming) return safe;
    const start = safe.indexOf("```suitee_");
    if (start < 0) return safe;
    const end = safe.indexOf("```", start + 3);
    if (end < 0) return safe.slice(0, start).trim();
    return safe;
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping, open]);

  useEffect(() => {
    if (!slashOpen) return;
    setSlashActiveIndex((i) => {
      if (slashCommands.length <= 0) return 0;
      if (i < 0) return 0;
      if (i > slashCommands.length - 1) return slashCommands.length - 1;
      return i;
    });
  }, [slashOpen, slashCommands.length]);

  useEffect(() => {
    messagesLenRef.current = messages.length;
  }, [messages.length]);

  useEffect(() => {
    currentConversationIdRef.current = currentConversationId;
  }, [currentConversationId]);

  useEffect(() => {
    try {
      if (currentConversationId) {
        localStorage.setItem(lastConversationStorageKey, currentConversationId);
      } else {
        localStorage.removeItem(lastConversationStorageKey);
      }
    } catch {
    }
  }, [currentConversationId, lastConversationStorageKey]);

  useEffect(() => {
    isTypingRef.current = isTyping;
  }, [isTyping]);

  useEffect(() => {
    if (!open) return;
    setShowSuggestions(true);
  }, [open]);

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  useEffect(() => {
    if (!open) return;
    (async () => {
      const seq = ++hydrationSeqRef.current;
      try {
        let preferredId = "";
        try {
          preferredId = localStorage.getItem(lastConversationStorageKey) || "";
        } catch {
          preferredId = "";
        }

        let conversationId = preferredId;
        if (!conversationId) {
          const convs = await listConversations(1);
          const latest = convs?.[0];
          if (!latest) return;
          conversationId = latest.id;
        }

        const msgs = await listMessages(conversationId, 200);
        if (seq !== hydrationSeqRef.current) return;
        if (hasUserInteractedRef.current) return;
        if (isTypingRef.current) return;
        if (messagesLenRef.current > 0) return;
        if (currentConversationIdRef.current) return;

        setCurrentConversationId(conversationId);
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
        try {
          localStorage.removeItem(lastConversationStorageKey);
        } catch {
        }
      }
    })();
  }, [open, lastConversationStorageKey]);

  const sendMessage = async (text: string) => {
    if (!text.trim()) return;
    if (sendingRef.current) return;
    sendingRef.current = true;
    abortRef.current?.abort();
    gotAssistantMessageRef.current = false;
    hasUserInteractedRef.current = true;
    setSlashOpen(false);
    setSlashActiveIndex(0);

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
          // Debug: loga eventos SSE para diagnosticar falhas silenciosas
          if (import.meta.env.DEV) {
            const preview = evt.type === "message_delta"
              ? `[delta:${(evt.data.content || "").length}c]`
              : evt.type === "message" || evt.type === "error"
                ? `[content:${String((evt.data as any).content || (evt.data as any).message || "").slice(0, 80)}]`
                : evt.type === "tool_start"
                  ? `[tool:${evt.data.tool_name}]`
                  : evt.type === "tool_end"
                    ? `[tool_end:${evt.data.tool_call_id}]`
                    : "";
            console.debug(`[Suitee SSE] ${evt.type} ${preview}`);
          }
          if (evt.type === "message_start") {
            setCurrentConversationId(evt.data.conversation_id);
            setIsConnected(evt.data.mcp_connected !== false);
            setShowSuggestions(false);
            isToolingRef.current = false;
          }
          if (evt.type === "message_delta") {
            if (isToolingRef.current) return;
            const delta = evt.data.content || "";
            if (!delta) return;
            gotAssistantMessageRef.current = true;
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === "assistant" && last.streaming) {
                const updated: Message = { ...last, content: (last.content || "") + delta, streaming: true };
                return [...prev.slice(0, -1), updated];
              }
              return [
                ...prev,
                {
                  id: Date.now().toString(),
                  role: "assistant",
                  content: delta,
                  timestamp: new Date(),
                  streaming: true,
                },
              ];
            });
          }
          if (evt.type === "tool_start") {
            isToolingRef.current = true;
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === "assistant") {
                return [...prev.slice(0, -1), { ...last, content: "Analisando...", streaming: true }];
              }
              return [
                ...prev,
                {
                  id: Date.now().toString(),
                  role: "assistant",
                  content: "Analisando...",
                  timestamp: new Date(),
                  streaming: true,
                },
              ];
            });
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
                t.tool_call_id === evt.data.tool_call_id ? { ...t, status: "done", result_preview: evt.data.result_preview } : t,
              ),
            );
          }
          if (evt.type === "message") {
            setIsTyping(false);
            gotAssistantMessageRef.current = true;
            isToolingRef.current = false;
            setExecutingActionId(null);
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === "assistant" && last.streaming) {
                const updated: Message = { ...last, content: evt.data.content, streaming: false };
                return [...prev.slice(0, -1), updated];
              }
              return [
                ...prev,
                {
                  id: Date.now().toString(),
                  role: "assistant",
                  content: evt.data.content,
                  timestamp: new Date(),
                  streaming: false,
                },
              ];
            });
          }
          if (evt.type === "done") {
            setIsTyping(false);
            setExecutingActionId(null);
            isToolingRef.current = false;
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === "assistant" && last.streaming) {
                return [...prev.slice(0, -1), { ...last, streaming: false }];
              }
              return prev;
            });
            if (!gotAssistantMessageRef.current) {
              console.warn("[Suitee Intelligence] stream done sem mensagem renderizável", evt.data);
              gotAssistantMessageRef.current = true;
              setMessages((prev) => [
                ...prev,
                {
                  id: Date.now().toString(),
                  role: "assistant",
                  content: "Não recebi uma resposta renderizável desta solicitação. Tente novamente.",
                  timestamp: new Date(),
                },
              ]);
              setShowSuggestions(true);
            }
          }
          if (evt.type === "error") {
            console.error("[Suitee Intelligence] SSE error", evt.data, JSON.stringify(evt.data || {}));
            setIsTyping(false);
            setExecutingActionId(null);
            isToolingRef.current = false;
            gotAssistantMessageRef.current = true;
            const msg = evt.data.message || "Erro ao gerar resposta";
            toast.error(msg);
            setMessages((prev) => [
              ...prev,
              {
                id: Date.now().toString(),
                role: "assistant",
                content: msg,
                timestamp: new Date(),
                streaming: false,
              },
            ]);
            setShowSuggestions(true);
          }
        },
        controller.signal,
      );
    } catch (e: any) {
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
      setIsConnected(false);
    } finally {
      sendingRef.current = false;
      if (import.meta.env.DEV) {
        console.debug(`[Suitee SSE] stream ended — gotMessage=${gotAssistantMessageRef.current} typing=${isTyping}`);
      }
      setIsTyping(false);
      setExecutingActionId(null);
      setActiveTools([]);
      isToolingRef.current = false;
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === "assistant" && last.streaming) {
          return [...prev.slice(0, -1), { ...last, streaming: false }];
        }
        return prev;
      });
      // Garante que sempre há conteúdo renderizável após o stream fechar
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        const isEmpty = last && last.role === "assistant" && !(last.content || "").trim();
        const isPlaceholder = last && last.role === "assistant" && (last.content === "Analisando..." || !last.content);
        if (isEmpty || isPlaceholder || !gotAssistantMessageRef.current) {
          if (last && last.role === "assistant") {
            return [
              ...prev.slice(0, -1),
              {
                id: Date.now().toString(),
                role: "assistant",
                content: "As ferramentas do sistema não estão disponíveis no momento. Tente novamente em alguns instantes.",
                timestamp: new Date(),
              },
            ];
          }
        }
        return prev;
      });
      if (!gotAssistantMessageRef.current) {
        setShowSuggestions(true);
      }
    }
  };

  const executeAction = async (action: SuiteeAction, inputs: Record<string, any>) => {
    const actionId = action.action_id || action.id || "";
    if (!currentConversationId || !actionId) {
      hasUserInteractedRef.current = true;
      return sendMessage(action.confirm_message || "CONFIRMAR");
    }
    if (!action.inputs_schema) {
      hasUserInteractedRef.current = true;
      return sendMessage(action.confirm_message || "CONFIRMAR");
    }

    abortRef.current?.abort();
    gotAssistantMessageRef.current = false;
    hasUserInteractedRef.current = true;
    sendingRef.current = true;
    setExecutingActionId(actionId);
    setIsTyping(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await confirmAction(
        currentConversationId,
        actionId,
        inputs || {},
        screenContext,
        (evt) => {
          if (evt.type === "message_start") {
            setCurrentConversationId(evt.data.conversation_id);
            setIsConnected(evt.data.mcp_connected !== false);
            isToolingRef.current = false;
          }
          if (evt.type === "message_delta") {
            if (isToolingRef.current) return;
            const delta = evt.data.content || "";
            if (!delta) return;
            gotAssistantMessageRef.current = true;
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === "assistant" && last.streaming) {
                return [...prev.slice(0, -1), { ...last, content: (last.content || "") + delta, streaming: true }];
              }
              return [
                ...prev,
                { id: Date.now().toString(), role: "assistant", content: delta, timestamp: new Date(), streaming: true },
              ];
            });
          }
          if (evt.type === "tool_start") {
            isToolingRef.current = true;
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === "assistant") {
                return [...prev.slice(0, -1), { ...last, content: "Analisando...", streaming: true }];
              }
              return [
                ...prev,
                { id: Date.now().toString(), role: "assistant", content: "Analisando...", timestamp: new Date(), streaming: true },
              ];
            });
            setActiveTools((prev) => [
              ...prev,
              { tool_name: evt.data.tool_name, tool_call_id: evt.data.tool_call_id, status: "loading" },
            ]);
          }
          if (evt.type === "tool_end") {
            setActiveTools((prev) =>
              prev.map((t) =>
                t.tool_call_id === evt.data.tool_call_id ? { ...t, status: "done", result_preview: evt.data.result_preview } : t,
              ),
            );
          }
          if (evt.type === "message") {
            setIsTyping(false);
            gotAssistantMessageRef.current = true;
            isToolingRef.current = false;
            setExecutingActionId(null);
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === "assistant" && last.streaming) {
                return [...prev.slice(0, -1), { ...last, content: evt.data.content, streaming: false }];
              }
              return [
                ...prev,
                { id: Date.now().toString(), role: "assistant", content: evt.data.content, timestamp: new Date(), streaming: false },
              ];
            });
          }
          if (evt.type === "done") {
            setIsTyping(false);
            setExecutingActionId(null);
            isToolingRef.current = false;
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === "assistant" && last.streaming) {
                return [...prev.slice(0, -1), { ...last, streaming: false }];
              }
              return prev;
            });
          }
          if (evt.type === "error") {
            console.error("[Suitee Intelligence] SSE error (action)", evt.data, JSON.stringify(evt.data || {}));
            setIsTyping(false);
            setExecutingActionId(null);
            isToolingRef.current = false;
            gotAssistantMessageRef.current = true;
            const msg = evt.data.message || "Erro ao executar ação";
            toast.error(msg);
            setMessages((prev) => [
              ...prev,
              { id: Date.now().toString(), role: "assistant", content: msg, timestamp: new Date(), streaming: false },
            ]);
          }
        },
        controller.signal,
      );
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        toast.error("Erro ao executar ação");
        setMessages((prev) => [
          ...prev,
          { id: Date.now().toString(), role: "assistant", content: "Não consegui executar essa ação agora. Tente novamente.", timestamp: new Date() },
        ]);
      }
    } finally {
      sendingRef.current = false;
      setIsTyping(false);
      setExecutingActionId(null);
      setActiveTools([]);
      isToolingRef.current = false;
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === "assistant" && last.streaming) {
          return [...prev.slice(0, -1), { ...last, streaming: false }];
        }
        return prev;
      });
      // Garante que sempre há conteúdo renderizável após o stream fechar
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        const isEmpty = last && last.role === "assistant" && !(last.content || "").trim();
        const isPlaceholder = last && last.role === "assistant" && (last.content === "Analisando..." || !last.content);
        if (isEmpty || isPlaceholder || !gotAssistantMessageRef.current) {
          if (last && last.role === "assistant") {
            return [
              ...prev.slice(0, -1),
              {
                id: Date.now().toString(),
                role: "assistant",
                content: "Não foi possível executar esta ação. As ferramentas do sistema podem estar indisponíveis.",
                timestamp: new Date(),
              },
            ];
          }
        }
        return prev;
      });
      if (!gotAssistantMessageRef.current) {
        setShowSuggestions(true);
      }
    }
  };

  const handleSend = async () => {
    return sendMessage(input);
  };

  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!open) abortRef.current?.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
  }, [open]);

  const handleNewConversation = useCallback(() => {
    abortRef.current?.abort();
    setCurrentConversationId(null);
    currentConversationIdRef.current = null;
    setActiveTools([]);
    setIsTyping(false);
    setMessages([]);
    setShowSuggestions(true);
    setInput("");
    setSlashOpen(false);
    setSlashActiveIndex(0);
    hasUserInteractedRef.current = false;
  }, []);

  const handleSlashSelect = useCallback(
    (cmd: SlashCommand) => {
      setSlashOpen(false);
      setSlashActiveIndex(0);
      setInput("");
      if (cmd.kind === "action" && cmd.action === "clear") {
        handleNewConversation();
        inputRef.current?.focus();
        return;
      }
      if (cmd.expand) {
        sendMessage(cmd.expand);
      }
    },
    [handleNewConversation, sendMessage],
  );

  const greetingName = useMemo(() => {
    const first = (userName || "").trim().split(/\s+/)[0];
    return first || userName;
  }, [userName]);

  return (
    <aside
      className={
        isPage
          ? "fixed inset-0 z-50"
          : `shrink-0 z-50 h-full relative ${isMounted ? "transition-[width] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]" : ""} ${
              open ? (isExpanded ? "w-0 md:w-[600px]" : "w-0 md:w-[400px]") : "w-0"
            }`
      }
      role="complementary"
      aria-label="Suitee Intelligence"
      aria-hidden={!open}
      style={{ display: isMounted ? "block" : "none" }}
    >
      <div
        className={
          isPage
            ? "h-full w-full bg-card flex flex-col"
            : `fixed md:absolute top-0 right-0 h-full bg-card border-l border-border/50 shadow-2xl md:shadow-none flex flex-col z-50 ${
                isMounted ? "transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]" : ""
              } ${isExpanded ? "w-full md:w-[600px]" : "w-full md:w-[400px]"} ${open ? "translate-x-0" : "translate-x-full"}`
        }
        style={{
          visibility: open || isMounted === false ? "visible" : "hidden",
          transitionDelay: open || !isMounted ? "0ms" : "700ms",
          display: isMounted ? "flex" : "none",
        }}
      >
        <div className="flex items-center justify-between border-b border-border/50 bg-background/50 backdrop-blur-sm px-4 py-3 shrink-0 h-16">
          <div className="flex items-center gap-3">
            <div className="relative flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-primary/10 via-accent/20 to-secondary/10 text-primary overflow-visible group border border-primary/20">
              <div className="absolute inset-[-2px] rounded-full border border-primary/30 motion-safe:animate-ai-pulse" />
              <div className="absolute inset-0 bg-gradient-to-br from-primary/20 via-accent/30 to-secondary/20 rounded-full motion-safe:animate-ai-core" />
              <div className="absolute inset-0 bg-white/40 dark:bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity rounded-full z-10" />
              <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/50 to-transparent translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-1000 rounded-full z-10" />
              <Sparkles className="h-4 w-4 relative z-20 drop-shadow-[0_0_6px_rgba(var(--primary),0.5)]" />
            </div>
            <div>
              <h3 className="text-sm font-semibold tracking-tight">Suitee Intelligence</h3>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-0.5 uppercase tracking-wider font-medium">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-primary/70 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-primary"></span>
                </span>
                <span aria-live="polite">{isConnected === false ? "Desconectado" : "Conectado ao MCP"}</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:bg-muted"
              onClick={() => {
                setHistoryOpen(true);
                refreshConversations();
              }}
              title="Histórico"
              aria-label="Histórico"
            >
              <Clock className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:bg-muted"
              onClick={handleNewConversation}
              title="Nova conversa"
              aria-label="Nova conversa"
            >
              <Plus className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:bg-muted"
              onClick={() => setIsExpanded(!isExpanded)}
              title={isExpanded ? "Reduzir painel" : "Expandir painel"}
              aria-label={isExpanded ? "Reduzir painel" : "Expandir painel"}
            >
              {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={onClose}
              title="Fechar inteligência"
              aria-label="Fechar inteligência"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
          <SheetContent side="right" className="w-full sm:max-w-[520px] p-0">
            <SheetHeader className="px-5 py-4 border-b border-border/60">
              <SheetTitle>Histórico</SheetTitle>
            </SheetHeader>
            <div className="flex items-center justify-between gap-2 px-5 pt-4">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setHistoryOpen(false);
                  handleNewConversation();
                }}
              >
                Nova conversa
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="destructive"
                  onClick={async () => {
                    setConfirmState({ open: true, mode: "clear" });
                  }}
                  disabled={historyLoading}
                >
                  Limpar histórico
                </Button>
                <Button type="button" variant="outline" onClick={refreshConversations} disabled={historyLoading}>
                  Atualizar
                </Button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto space-y-4 px-5 py-4">
              {historyLoading && <div className="text-sm text-muted-foreground">Carregando…</div>}
              {!historyLoading && conversations.length === 0 && <div className="text-sm text-muted-foreground">Nenhuma conversa encontrada.</div>}
              {!historyLoading && (
                <div className="space-y-4">
                  {["Hoje", "Ontem", "Últimos 7 dias", "Mais antigas"].map((bucket) => {
                    const now = new Date();
                    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
                    const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
                    const startOf7d = startOfToday - 7 * 24 * 60 * 60 * 1000;
                    const group = conversations.filter((c) => {
                      const t = new Date(c.updated_at).getTime();
                      if (Number.isNaN(t)) return bucket === "Mais antigas";
                      if (bucket === "Hoje") return t >= startOfToday;
                      if (bucket === "Ontem") return t >= startOfYesterday && t < startOfToday;
                      if (bucket === "Últimos 7 dias") return t >= startOf7d && t < startOfYesterday;
                      return t < startOf7d;
                    });
                    if (group.length === 0) return null;
                    return (
                      <div key={bucket} className="space-y-2">
                        <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">{bucket}</div>
                        <div className="space-y-2">
                          {group.map((c) => {
                            const selected = c.id === currentConversationId;
                            const title = (c.title || "").trim() || `Conversa ${c.id.slice(0, 6)}`;
                            const preview = (conversationPreviews[c.id] || "").trim();
                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  setHistoryOpen(false);
                                  loadConversation(c.id);
                                }}
                                className={`w-full text-left rounded-2xl border px-4 py-3 transition-colors ${
                                  selected ? "border-primary/30 bg-primary/5" : "border-border/60 bg-background hover:bg-muted/30"
                                }`}
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                    <div className="text-sm font-semibold truncate">{title}</div>
                                    {preview && <div className="text-xs text-muted-foreground mt-1 line-clamp-2">{preview}</div>}
                                    <div className="text-[11px] text-muted-foreground mt-1.5">Atualizado: {formatConversationTime(c.updated_at)}</div>
                                  </div>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-8 w-8 text-muted-foreground hover:bg-muted shrink-0"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setConfirmState({ open: true, mode: "delete", conversationId: c.id, title });
                                    }}
                                    title="Excluir"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </SheetContent>
        </Sheet>

        <AlertDialog
          open={confirmState.open}
          onOpenChange={(o) => {
            if (!o) setConfirmState({ open: false });
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{confirmState.open && confirmState.mode === "clear" ? "Limpar histórico?" : "Excluir conversa?"}</AlertDialogTitle>
              <AlertDialogDescription>
                {confirmState.open && confirmState.mode === "clear"
                  ? "Isso remove todas as conversas do histórico desta conta. Você pode iniciar novas conversas depois."
                  : "Essa ação não pode ser desfeita."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={async () => {
                  if (!confirmState.open) return;
                  try {
                    if (confirmState.mode === "clear") {
                      await clearConversations();
                      setConversations([]);
                      setConversationPreviews({});
                      try {
                        localStorage.removeItem(historyCacheStorageKey);
                      } catch {
                      }
                      toast.success("Histórico limpo");
                      handleNewConversation();
                      await refreshConversations();
                    } else {
                      await deleteConversation(confirmState.conversationId);
                      setConversations((prev) => prev.filter((c) => c.id !== confirmState.conversationId));
                      setConversationPreviews((prev) => {
                        const next = { ...prev };
                        delete next[confirmState.conversationId];
                        return next;
                      });
                      toast.success("Conversa excluída");
                      if (currentConversationIdRef.current === confirmState.conversationId) {
                        handleNewConversation();
                      }
                      await refreshConversations();
                    }
                  } catch {
                    toast.error("Não foi possível concluir a ação");
                  } finally {
                    setConfirmState({ open: false });
                  }
                }}
              >
                Confirmar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <div className="flex-1 overflow-y-auto p-4 space-y-6 bg-gradient-to-b from-background to-muted/20">
          {messages.map((msg) => {
            const raw = msg.role === "assistant" ? getRenderableAssistantContent(msg.content, msg.streaming) : (msg.content ?? "");
            const actionsParsed = msg.role === "assistant" && !msg.streaming ? parseSuiteeActions(raw) : { cleaned: raw, actions: [] as SuiteeAction[] };
            const cardsParsed =
              msg.role === "assistant" && !msg.streaming
                ? parseSuiteeCards(actionsParsed.cleaned)
                : { cleaned: actionsParsed.cleaned, blocks: [] as SuiteeCardsBlock[] };
            if (msg.role === "assistant" && !msg.streaming && !cardsParsed.cleaned && actionsParsed.actions.length === 0 && cardsParsed.blocks.length === 0) return null;

            return (
              <div key={msg.id} className={`flex gap-3 sm:gap-4 ${msg.role === "user" ? "flex-row-reverse" : "flex-row"}`}>
                {msg.role === "user" ? (
                  <div className="shrink-0">
                    <UserAvatar
                      name={userName}
                      avatarUrl={user?.avatar_url}
                      className="h-8 w-8 shadow-sm"
                      fallbackClassName="bg-secondary text-secondary-foreground"
                    />
                  </div>
                ) : (
                  <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-sm bg-gradient-to-br from-primary/10 via-accent/20 to-secondary/10 text-primary border border-primary/20 overflow-visible group">
                    <div className="absolute inset-[-2px] rounded-full border border-primary/30 opacity-0 group-hover:opacity-100 motion-safe:group-hover:animate-ai-pulse transition-opacity" />
                    <div className="absolute inset-0 bg-gradient-to-br from-primary/20 via-accent/30 to-secondary/20 rounded-full" />
                    <div className="absolute inset-0 bg-white/40 dark:bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity rounded-full z-10" />
                    <Sparkles className="h-4 w-4 relative z-20 drop-shadow-[0_0_6px_rgba(var(--primary),0.5)]" />
                  </div>
                )}
                <div
                  className={`max-w-[92%] sm:max-w-[85%] text-sm leading-relaxed ${
                    msg.role === "user" ? "bg-primary text-primary-foreground rounded-2xl rounded-tr-sm px-5 py-3 shadow-sm" : "text-foreground pt-1"
                  }`}
                >
                  {msg.role === "assistant" ? (
                    <div className="space-y-3">
                      {cardsParsed.cleaned && (
                        <div className="flex items-end gap-2">
                          <div className="min-w-0 flex-1">
                            <MessageContent content={cardsParsed.cleaned} />
                          </div>
                          {msg.streaming && <span className="inline-block h-4 w-2 rounded-sm bg-primary/60 animate-pulse" />}
                        </div>
                      )}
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
                          isLoading={executingActionId === (a.action_id || a.id || "")}
                          onPrimary={(action, inputs) => executeAction(action, inputs)}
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

          {showSuggestions && !isTyping && (isLoadingSuggestions || suggestions.length > 0) && (
            <div className="rounded-2xl border border-border/60 bg-background/60 backdrop-blur-sm p-4 space-y-2">
              <div className="flex items-center gap-2 text-lg font-semibold tracking-tight">
                <Sparkles className="h-5 w-5 text-primary" />
                <div>Olá, {greetingName}. Como posso ajudar?</div>
              </div>
              <div className="text-sm text-muted-foreground">
                Vejo que você está em <span className="font-medium text-foreground">{contextLabel}</span>
              </div>
              <div className="text-[11px] text-muted-foreground/70">Cmd/Ctrl+K abrir · / comandos · Esc fechar</div>
              <div className="flex flex-wrap gap-2 pt-2">
                {isLoadingSuggestions && <div className="text-xs text-muted-foreground">Carregando…</div>}
                {!isLoadingSuggestions &&
                  suggestions.map((s) => (
                    <Button
                      key={s.label}
                      type="button"
                      size="sm"
                      variant="outline"
                      className="rounded-full gap-1.5"
                      onClick={() => sendMessage(s.prompt)}
                    >
                      {(() => {
                        const l = (s.label || "").toLowerCase();
                        const Icon =
                          l.includes("listar") || l.includes("mostrar")
                            ? List
                            : l.includes("resumir") || l.includes("analisar")
                              ? BarChart3
                              : l.includes("filtrar")
                                ? Filter
                                : l.includes("criar") || l.includes("novo")
                                  ? Plus
                                  : Sparkles;
                        return (
                          <>
                            <Icon className="h-3.5 w-3.5" />
                            <span>{s.label}</span>
                          </>
                        );
                      })()}
                    </Button>
                  ))}
              </div>
            </div>
          )}

          {isTyping && (
            <div className="flex gap-4">
              <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/10 via-accent/20 to-secondary/10 text-primary border border-primary/20 overflow-visible">
                <div className="absolute inset-[-2px] rounded-full border border-primary/30 motion-safe:animate-ai-pulse" />
                <div className="absolute inset-0 bg-gradient-to-br from-primary/20 via-accent/30 to-secondary/20 rounded-full motion-safe:animate-ai-core" />
                <div className="absolute inset-0 bg-white/40 dark:bg-white/10 rounded-full z-10" />
                <Sparkles className="h-4 w-4 relative z-20 drop-shadow-[0_0_6px_rgba(var(--primary),0.5)]" />
              </div>
              <div className="pt-2 text-sm space-y-2">
                {activeTools.length > 0 && (
                  <div className="flex flex-wrap gap-2 max-w-full overflow-hidden">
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

        <div
          className={`border-t border-border/50 p-4 bg-background shrink-0 ${isPage ? "" : "transition-opacity duration-700"} ${
            open ? "opacity-100 delay-300" : "opacity-0 delay-0"
          }`}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (slashOpen) return;
              handleSend();
            }}
            className="flex gap-2 relative max-w-3xl mx-auto"
          >
            <div className="relative flex-1">
              <SlashMenu open={slashOpen} query={slashQuery} commands={slashCommands} activeIndex={slashActiveIndex} onSelect={handleSlashSelect} />
              <Textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  const v = e.target.value;
                  setInput(v);
                  const openNow = v.startsWith("/");
                  setSlashOpen(openNow);
                  if (openNow) setSlashActiveIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !slashOpen) {
                    e.preventDefault();
                    handleSend();
                    return;
                  }
                  if (!slashOpen) return;
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setSlashOpen(false);
                    return;
                  }
                  if (slashCommands.length === 0) return;
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSlashActiveIndex((i) => (i + 1) % slashCommands.length);
                    return;
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSlashActiveIndex((i) => (i - 1 + slashCommands.length) % slashCommands.length);
                    return;
                  }
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const cmd = slashCommands[slashActiveIndex] ?? slashCommands[0];
                    if (cmd) handleSlashSelect(cmd);
                  }
                }}
                placeholder="Pergunte à Suitee Intelligence..."
                className="w-full rounded-3xl border border-border/50 bg-muted/30 pl-5 pr-12 py-3.5 text-[15px] outline-none transition-all focus:border-primary/50 focus:bg-background focus:ring-4 focus:ring-primary/10 shadow-sm placeholder:text-muted-foreground/70 max-h-[160px] overflow-y-auto"
              />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type={isTyping ? "button" : "submit"}
                    size="icon"
                    className={`absolute right-1.5 top-1.5 h-9 w-9 rounded-full shrink-0 transition-all ${
                      isTyping
                        ? "bg-destructive text-destructive-foreground shadow-md hover:scale-105"
                        : input.trim() && !slashOpen
                          ? "bg-primary text-primary-foreground shadow-md hover:scale-105"
                          : "bg-muted text-muted-foreground"
                    }`}
                    disabled={isTyping ? false : !input.trim() || slashOpen}
                    onClick={() => {
                      if (!isTyping) return;
                      abortRef.current?.abort();
                    }}
                    title={isTyping ? "Parar geração" : "Enviar"}
                    aria-label={isTyping ? "Parar geração" : "Enviar"}
                  >
                    {isTyping ? <Square className="h-4 w-4" /> : <Send className="h-4 w-4 ml-0.5" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>
                  {isTyping ? "Parar geração" : "Enviar"}
                </TooltipContent>
              </Tooltip>
            </div>
          </form>
          <div className="mt-2 text-center text-[11px] text-muted-foreground/60">Enter para enviar · Shift+Enter para nova linha</div>
          <div className="mt-3 text-center text-[11px] text-muted-foreground/70 flex items-center justify-center gap-1.5">
            <Wand2 className="w-3 h-3" />
            A inteligência pode cometer erros. Verifique informações importantes.
          </div>
        </div>
      </div>
    </aside>
  );
}

