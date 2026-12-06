import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import {
  chatStream,
  confirmAction,
  clearConversations,
  deleteConversation,
  fetchA2UISpikeDemo,
  getSuggestions,
  listConversations,
  listMessages,
  listTools,
  type A2UISurfaceEnvelope,
  type Conversation,
  type AIMessage,
  type MCPTool,
  type RevealablePII,
  ToolEvent,
} from "../../services/ai.service";
import { normalizeAiPath } from "../../utils/aiPaths";
import { maskPiiText } from "../../utils/pii-mask";
import { isA2UIEnabled, isA2UISpikeEnabled, type A2UIActionDispatch } from "./a2ui/protocol";
import { useA2UISurfaces } from "./a2ui/useA2UISurfaces";

const A2UISurface = lazy(() => import("./a2ui/A2UISurface").then((m) => ({ default: m.A2UISurface })));
import { decidirDesfechoDoStream, escolherRespostaRecuperada } from "../../utils/chatStreamOutcome";
import { useOptionalAuth } from "../../context/AuthContext";
import { filterSlashCommands, type SlashCommand } from "./slashCommands";
import { type SuiteeAction } from "./ActionCard";

import { ChatHeader } from "./components/ChatHeader";
import { ChatHistorySheet } from "./components/ChatHistorySheet";
import { ChatConfirmDialog, type ConfirmState } from "./components/ChatConfirmDialog";
import { ChatMessageItem } from "./components/ChatMessageItem";
import { ChatWelcome } from "./components/ChatWelcome";
import { ChatTypingIndicator } from "./components/ChatTypingIndicator";
import { ChatInput } from "./components/ChatInput";
import { toolPrompt } from "./components/chatConstants";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  streaming?: boolean;
  revealablePii?: RevealablePII[];
  a2uiEnvelopes?: A2UISurfaceEnvelope[];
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

// WATCHDOG_SILENCIO_MS é o tempo sem NENHUM evento antes de considerar o stream
// morto. Não é o tempo máximo de uma resposta: com stream já iniciado, silêncio
// é o modelo inferindo, e abortar aí descarta a resposta (o backend cancela a
// geração e nada é persistido). O valor cobre com folga os piores casos medidos
// (10 a 36 segundos antes da correção de payload).
const WATCHDOG_SILENCIO_MS = 180_000;

export function AIChat({ isOpen, onClose, mode = "panel", user: userProp }: AIChatProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const auth = useOptionalAuth();
  const user = userProp ?? (auth?.user as any) ?? null;
  const a2uiEnabled = useMemo(() => isA2UIEnabled(), []);
  const a2uiSpikeEnabled = useMemo(() => isA2UISpikeEnabled(), []);
  const { surfaces, dispatchEnvelope, dispatchEnvelopes, updateDataValue, clearSurfaces } =
    useA2UISurfaces();
  const turnA2UIEnvelopesRef = useRef<A2UISurfaceEnvelope[]>([]);
  const [isExpanded, setIsExpanded] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [activeTools, setActiveTools] = useState<ToolEvent[]>([]);
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState<boolean | null>(null);
  const [availableTools, setAvailableTools] = useState<MCPTool[] | null>(null);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const [showAllTools, setShowAllTools] = useState(false);
  const isPage = mode === "page";
  const open = isPage ? true : isOpen;
  const abortRef = useRef<AbortController | null>(null);

  // Fecha o drawer de IA ao pressionar Escape (o <aside> não é um componente Radix,
  // então o comportamento nativo não está disponível — precisamos de handler manual)
  useEffect(() => {
    if (isPage) return; // modo página não tem drawer para fechar
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && open) {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose, isPage]);
  const gotAssistantMessageRef = useRef(false);
  const limiteAtingidoRef = useRef(false);
  const isToolingRef = useRef(false);
  const hasUserInteractedRef = useRef(false);
  const hydrationSeqRef = useRef(0);
  const messagesLenRef = useRef(0);
  const currentConversationIdRef = useRef<string | null>(null);
  // Resiliência de streaming: reconexão única em falha silenciosa + watchdog
  // (se nenhum evento chegar por 45s, aborta e tenta de novo uma vez).
  const automaticRetryRef = useRef(false);
  const lastEventAtRef = useRef(0);
  const watchdogAbortedRef = useRef(false);
  // Qualquer evento SSE conta como sinal de vida — inclusive `tool_start`, que
  // chega antes do texto.
  const recebeuEventoRef = useRef(false);
  // O stream pode fechar sem `done` nem `error` — o backend perde a conexão no
  // meio (ferramenta MCP falhando, por exemplo) e o `chatStream` resolve como se
  // tivesse acabado. Sem esta marca, o `finally` não distingue "terminou" de
  // "morreu no meio": o usuário fica com a resposta truncada, ou com a bolha
  // "Analisando..." quando o preâmbulo já tinha chegado.
  const conclusaoRecebidaRef = useRef(false);
  // `error` é uma conclusão declarada pelo backend: a mensagem já foi mostrada,
  // então o finally não deve tratar como queda de conexão.
  const erroRecebidoRef = useRef(false);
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
  const [confirmState, setConfirmState] = useState<ConfirmState>({ open: false });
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
      const safeConvs = conversations.map((c) => ({ ...c, title: maskPiiText(c.title) }));
      const safePreviews: Record<string, string> = {};
      for (const [id, text] of Object.entries(conversationPreviews)) {
        safePreviews[id] = maskPiiText(text);
      }
      localStorage.setItem(
        historyCacheStorageKey,
        JSON.stringify({
          conversations: safeConvs,
          previews: safePreviews,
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
      const stripped = maskPiiText(
        s
          .replace(/```suitee_(cards|action)[\s\S]*?```/g, "")
          .replace(/\s+/g, " ")
          .trim(),
      );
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
            revealablePii: m.revealable_pii,
            a2uiEnvelopes: m.a2ui_envelopes,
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
    if (p.startsWith("/roleta")) return "Roleta de leads";
    if (p.startsWith("/imoveis") || p.startsWith("/properties")) return "Imóveis";
    if (p.startsWith("/captacoes")) return "Captação de imóveis";
    if (p.startsWith("/contratos")) return "Contratos";
    if (p.startsWith("/modelos-contrato")) return "Modelos de contrato";
    if (p.startsWith("/documentos")) return "Documentos";
    if (p.startsWith("/agenda") || p.startsWith("/calendar")) return "Agenda";
    if (p.startsWith("/mensagens") || p.startsWith("/messages")) return "Mensagens";
    if (p.startsWith("/esteira")) return "Esteira";
    if (p.startsWith("/financeiro") || p.startsWith("/finance")) return "Financeiro";
    if (p.startsWith("/fiscal")) return "Fiscal";
    if (p.startsWith("/inadimplencia")) return "Inadimplência";
    if (p.startsWith("/relatorios") || p.startsWith("/reports")) return "Relatórios";
    if (p.startsWith("/locacao")) return "Locação";
    if (p.startsWith("/manutencao")) return "Manutenção";
    if (p.startsWith("/chamados")) return "Chamados";
    if (p.startsWith("/parceiros")) return "Parceiros";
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

  const reloadTools = useCallback(async () => {
    try {
      const res = await listTools();
      setIsConnected(res.mcp_connected);
      setAvailableTools(res.tools ?? []);
      setToolsError(res.error ?? null);
    } catch {
      setIsConnected(false);
      setAvailableTools([]);
      setToolsError("Não foi possível consultar as ferramentas do sistema.");
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void reloadTools();
  }, [open, reloadTools]);

  const availableToolNames = useMemo(
    () => ((availableTools ?? []) as MCPTool[]).map((t) => t.function?.name).filter((n): n is string => Boolean(n)),
    [availableTools],
  );

  // Atalhos de ferramentas para a tela atual — consistente com o roteamento
  // do backend (chat_tool_routing.go): listagens setam o label da tela,
  // detalhes usam entity do contexto.
  const screenShortcutTools = useMemo(() => {
    const has = (...names: string[]) => names.filter((n) => availableToolNames.includes(n));
    const label = contextLabel.toLowerCase();
    const ent = screenContext.entity;
    if (ent === "lead")
      return has("get_lead_by_id", "add_lead_note_from_screen", "add_lead_note", "update_lead", "get_calendar_events");
    if (ent === "property")
      return has("get_property_by_id", "set_property_active_deal", "get_calendar_events", "create_appointment", "search_leads");
    if (ent === "deal")
      return has("get_deal_by_id", "get_deals_pipeline", "add_deal_checklist_item", "update_deal_status", "get_documents");
    if (label.includes("lead"))
      return has("search_leads", "create_lead", "search_properties", "get_calendar_events", "get_deals_pipeline");
    if (label.includes("imóve") || label.includes("imove") || label.includes("propriedad"))
      return has("search_properties", "create_property", "search_leads", "get_calendar_events");
    if (label.includes("esteira") || label.includes("negóci") || label.includes("negocia") || label.includes("deal"))
      return has("get_deals_pipeline", "search_deals", "create_deal", "search_leads", "get_documents");
    if (label.includes("financ"))
      return has("get_financial_dashboard", "search_charges", "search_transactions", "search_transfers", "get_financial_invoices");
    if (label.includes("agenda") || label.includes("calend") || label.includes("compromiss"))
      return has("get_calendar_events", "create_appointment", "search_appointments");
    if (label.includes("document")) return has("get_documents", "search_leads", "get_contracts");
    if (label.includes("contrato")) return has("get_contracts", "create_contract", "get_documents", "search_leads");
    if (label.includes("fiscal")) return has("get_fiscal_reports", "get_documents");
    if (label.includes("inadimpl")) return has("get_delinquency_aging", "search_charges");
    return has("search_leads", "search_properties", "get_calendar_events", "get_deals_pipeline", "get_financial_dashboard", "get_documents");
  }, [availableToolNames, contextLabel, screenContext.entity]);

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
            revealablePii: m.revealable_pii,
            a2uiEnvelopes: m.a2ui_envelopes,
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

  // Substitui a última bolha do assistente em vez de empilhar outra: evita a
  // bolha órfã ("Analisando...") ficar acima da mensagem de erro.
  // Guarda o texto que está na tela quando o stream cai, para comparar com a
  // resposta persistida e não substituir por igual.
  const ultimaBolhaRef = useRef<string | null>(null);
  // Texto do último envio, para a reconexão poder repetir sem depender do
  // closure do `finally`.
  const ultimoTextoEnviadoRef = useRef<string | null>(null);

  const substituirUltimaBolha = (content: string) => {
    ultimaBolhaRef.current = content;
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === "assistant") {
        return [...prev.slice(0, -1), { ...last, content, streaming: false }];
      }
      return [...prev, { id: Date.now().toString(), role: "assistant", content, timestamp: new Date(), streaming: false }];
    });
  };

  // Busca a resposta que ficou no servidor quando o stream caiu.
  const recuperarRespostaPersistida = async (
    conversationId: string | null,
    opts?: { tentativas?: number; intervaloMs?: number },
  ): Promise<string | null> => {
    if (!conversationId) return null;
    const tentativas = opts?.tentativas ?? 4;
    const intervalo = opts?.intervaloMs ?? 1500;

    for (let i = 0; i < tentativas; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, intervalo));
      try {
        const msgs = (await listMessages(conversationId, 20)) as AIMessage[];
        const texto = escolherRespostaRecuperada(msgs);
        if (texto) return texto;
      } catch {
        // Falha de rede na recuperação não é fatal: tenta de novo no próximo ciclo.
      }
    }
    return null;
  };

  const continuarSemRespostaPersistida = async () => {
    if (!automaticRetryRef.current) {
      automaticRetryRef.current = true;
      console.warn("[Suitee Intelligence] stream caiu sem conclusão; reconectando uma vez");
      void sendMessage(ultimoTextoEnviadoRef.current ?? "", { retry: true });
      return;
    }
    automaticRetryRef.current = false;
    substituirUltimaBolha("A resposta não chegou — a conexão pode ter sido interrompida. Tente novamente.");
    setShowSuggestions(true);
  };

  const sendMessage = async (text: string, opts?: { retry?: boolean }) => {
    if (!text.trim()) return;
    if (sendingRef.current) return;
    sendingRef.current = true;
    if (!opts?.retry) automaticRetryRef.current = false;
    abortRef.current?.abort();
    gotAssistantMessageRef.current = false;
    watchdogAbortedRef.current = false;
    recebeuEventoRef.current = false;
    limiteAtingidoRef.current = false;
    conclusaoRecebidaRef.current = false;
    erroRecebidoRef.current = false;
    ultimaBolhaRef.current = null;
    ultimoTextoEnviadoRef.current = text;
    lastEventAtRef.current = Date.now();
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
    turnA2UIEnvelopesRef.current = [];
    setInput("");
    setIsTyping(true);

    const controller = new AbortController();
    abortRef.current = controller;

    let watchdog: number | undefined;
    try {
      watchdog = window.setInterval(() => {
        const silencio = Date.now() - lastEventAtRef.current;
        const recebeuAlgo = gotAssistantMessageRef.current || recebeuEventoRef.current;
        if (silencio > WATCHDOG_SILENCIO_MS && !recebeuAlgo) {
          console.warn(`[Suitee Intelligence] nenhum evento em ${Math.round(silencio / 1000)}s; abortando`);
          watchdogAbortedRef.current = true;
          abortRef.current?.abort();
        }
      }, 5_000);
      await chatStream(
        currentConversationId,
        text,
        screenContext,
        (evt) => {
          lastEventAtRef.current = Date.now();
          recebeuEventoRef.current = true;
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
            ultimaBolhaRef.current = (ultimaBolhaRef.current ?? "") + delta;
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
          if (evt.type === "a2ui" && a2uiEnabled) {
            if (evt.data?.surfaceId?.startsWith("msg-")) {
              turnA2UIEnvelopesRef.current = [...turnA2UIEnvelopesRef.current, evt.data];
            } else {
              dispatchEnvelope(evt.data);
            }
          }
          if (evt.type === "message") {
            setIsTyping(false);
            gotAssistantMessageRef.current = true;
            isToolingRef.current = false;
            setExecutingActionId(null);
            const attachedA2UI =
              evt.data.a2ui_envelopes && evt.data.a2ui_envelopes.length > 0
                ? evt.data.a2ui_envelopes
                : turnA2UIEnvelopesRef.current.length > 0
                  ? [...turnA2UIEnvelopesRef.current]
                  : undefined;
            turnA2UIEnvelopesRef.current = [];
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === "assistant" && last.streaming) {
                const updated: Message = {
                  ...last,
                  content: evt.data.content,
                  streaming: false,
                  revealablePii: evt.data.revealable_pii,
                  a2uiEnvelopes: attachedA2UI,
                };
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
                  revealablePii: evt.data.revealable_pii,
                  a2uiEnvelopes: attachedA2UI,
                },
              ];
            });
          }
          if (evt.type === "done") {
            conclusaoRecebidaRef.current = true;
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
            erroRecebidoRef.current = true;
            conclusaoRecebidaRef.current = true;
            console.error("[Suitee Intelligence] SSE error", evt.data, JSON.stringify(evt.data || {}));
            setIsTyping(false);
            setExecutingActionId(null);
            isToolingRef.current = false;
            gotAssistantMessageRef.current = true;
            const msg = evt.data.message || "Erro ao gerar resposta";
            toast.error(msg === "Erro ao gerar resposta" ? msg : `Não foi possível processar: ${msg}`);
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === "assistant" && (last.streaming || !last.content || last.content === "Analisando...")) {
                return [...prev.slice(0, -1), { ...last, content: msg, streaming: false }];
              }
              return [
                ...prev,
                {
                  id: Date.now().toString(),
                  role: "assistant",
                  content: msg,
                  timestamp: new Date(),
                  streaming: false,
                },
              ];
            });
            setShowSuggestions(true);
          }
        },
        controller.signal,
      );
    } catch (e: any) {
      if (e?.name === "AbortError" && watchdogAbortedRef.current) {
        gotAssistantMessageRef.current = false;
      } else if (e?.name === "AbortError") {
        gotAssistantMessageRef.current = true;
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.role === "assistant" && (!last.content || last.content === "Analisando...")) {
            return [
              ...prev.slice(0, -1),
              {
                id: Date.now().toString(),
                role: "assistant",
                content: "Geração interrompida.",
                timestamp: new Date(),
                streaming: false,
              },
            ];
          }
          return prev.map((m, i) => (i === prev.length - 1 ? { ...m, streaming: false } : m));
        });
      } else if (e?.status === 429) {
        console.warn("[Suitee Intelligence] teto de uso do assistente atingido", e);
        limiteAtingidoRef.current = true;
        gotAssistantMessageRef.current = true;
        toast.error("O assistente atingiu o limite de uso por agora. Aguarde alguns segundos e envie novamente.");
        setMessages((prev) => [
          ...prev,
          {
            id: Date.now().toString(),
            role: "assistant",
            content:
              "O assistente atingiu o limite de uso por agora. Aguarde alguns segundos e envie a mensagem novamente.",
            timestamp: new Date(),
          },
        ]);
      } else if (e?.status === 429) {
        toast.error("Limite de uso do assistente atingido. Aguarde antes de tentar novamente.");
      } else {
        const detail = typeof e?.message === "string" && e.message ? String(e.message).slice(0, 160) : "";
        console.error("[Suitee Intelligence] chat stream failed", e);
        toast.error("Erro ao conectar à Suitee Intelligence" + (detail ? `: ${detail}` : ""));
        gotAssistantMessageRef.current = true;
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
      if (watchdog !== undefined) window.clearInterval(watchdog);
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
      const desfecho = limiteAtingidoRef.current
        ? "concluido"
        : decidirDesfechoDoStream({
            conclusaoRecebida: conclusaoRecebidaRef.current,
            erroRecebido: erroRecebidoRef.current,
            abortadoPorWatchdog: watchdogAbortedRef.current,
            temConteudo: gotAssistantMessageRef.current,
          });

      if (desfecho === "reconectar") {
        void (async () => {
          const completa = await recuperarRespostaPersistida(currentConversationIdRef.current, {
            tentativas: 2,
            intervaloMs: 1200,
          });
          if (completa) {
            substituirUltimaBolha(completa);
            setIsConnected(true);
            gotAssistantMessageRef.current = true;
            return;
          }
          await continuarSemRespostaPersistida();
        })();
      } else if (desfecho === "resposta-incompleta") {
        automaticRetryRef.current = false;
        console.warn("[Suitee Intelligence] stream encerrado sem conclusão, com conteúdo parcial");

        const parcial = ultimaBolhaRef.current;
        void (async () => {
          const completa = await recuperarRespostaPersistida(currentConversationIdRef.current);
          if (completa && completa !== parcial) {
            substituirUltimaBolha(completa);
            setIsConnected(true);
            return;
          }

          toast.error("A resposta foi interrompida no meio.");
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === "assistant") {
              return [
                ...prev.slice(0, -1),
                {
                  ...last,
                  streaming: false,
                  content: `${last.content ?? ""}\n\n_(resposta interrompida — a conexão caiu no meio; envie de novo para completar)_`,
                },
              ];
            }
            return prev;
          });
          setShowSuggestions(true);
        })();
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
    conclusaoRecebidaRef.current = false;
    erroRecebidoRef.current = false;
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
          if (evt.type === "a2ui" && a2uiEnabled) {
            if (evt.data?.surfaceId?.startsWith("msg-")) {
              turnA2UIEnvelopesRef.current = [...turnA2UIEnvelopesRef.current, evt.data];
            } else {
              dispatchEnvelope(evt.data);
            }
          }
          if (evt.type === "message") {
            setIsTyping(false);
            gotAssistantMessageRef.current = true;
            isToolingRef.current = false;
            setExecutingActionId(null);
            const attachedA2UI =
              evt.data.a2ui_envelopes && evt.data.a2ui_envelopes.length > 0
                ? evt.data.a2ui_envelopes
                : turnA2UIEnvelopesRef.current.length > 0
                  ? [...turnA2UIEnvelopesRef.current]
                  : undefined;
            turnA2UIEnvelopesRef.current = [];
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === "assistant" && last.streaming) {
                return [
                  ...prev.slice(0, -1),
                  {
                    ...last,
                    content: evt.data.content,
                    streaming: false,
                    revealablePii: evt.data.revealable_pii,
                    a2uiEnvelopes: attachedA2UI,
                  },
                ];
              }
              return [
                ...prev,
                {
                  id: Date.now().toString(),
                  role: "assistant",
                  content: evt.data.content,
                  timestamp: new Date(),
                  streaming: false,
                  revealablePii: evt.data.revealable_pii,
                  a2uiEnvelopes: attachedA2UI,
                },
              ];
            });
          }
          if (evt.type === "done") {
            conclusaoRecebidaRef.current = true;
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
            erroRecebidoRef.current = true;
            conclusaoRecebidaRef.current = true;
            console.error("[Suitee Intelligence] SSE error (action)", evt.data, JSON.stringify(evt.data || {}));
            setIsTyping(false);
            setExecutingActionId(null);
            isToolingRef.current = false;
            gotAssistantMessageRef.current = true;
            const msg = evt.data.message || "Erro ao executar ação";
            toast.error(msg);
            setMessages((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === "assistant" && (last.streaming || !last.content || last.content === "Analisando...")) {
                return [...prev.slice(0, -1), { ...last, content: msg, streaming: false }];
              }
              return [
                ...prev,
                { id: Date.now().toString(), role: "assistant", content: msg, timestamp: new Date(), streaming: false },
              ];
            });
          }
        },
        controller.signal,
      );
    } catch (e: any) {
      if (e?.name === "AbortError") {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.role === "assistant" && (!last.content || last.content === "Analisando...")) {
            return [
              ...prev.slice(0, -1),
              {
                id: Date.now().toString(),
                role: "assistant",
                content: "Ação cancelada.",
                timestamp: new Date(),
                streaming: false,
              },
            ];
          }
          return prev.map((m, i) => (i === prev.length - 1 ? { ...m, streaming: false } : m));
        });
      } else if (e?.status === 429) {
        toast.error("Limite de uso do assistente atingido. Aguarde antes de tentar novamente.");
      } else {
        const detail = typeof e?.message === "string" && e.message ? String(e.message).slice(0, 160) : "";
        console.error("[Suitee Intelligence] action confirm failed", e);
        toast.error("Erro ao executar ação" + (detail ? `: ${detail}` : ""));
        setMessages((prev) => [
          ...prev,
          { id: Date.now().toString(), role: "assistant", content: "Não consegui executar essa ação agora. Tente novamente.", timestamp: new Date() },
        ]);
      }
      gotAssistantMessageRef.current = true;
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
      if (!gotAssistantMessageRef.current) {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.role === "assistant") {
            return [
              ...prev.slice(0, -1),
              {
                id: Date.now().toString(),
                role: "assistant",
                content: "A ação não foi processada — a conexão pode ter sido interrompida. Tente novamente.",
                timestamp: new Date(),
              },
            ];
          }
          return prev;
        });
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
    turnA2UIEnvelopesRef.current = [];
    clearSurfaces();
    setShowSuggestions(true);
    setInput("");
    setSlashOpen(false);
    setSlashActiveIndex(0);
    hasUserInteractedRef.current = false;
  }, [clearSurfaces]);

  const handleLoadA2UISpikeDemo = useCallback(async () => {
    try {
      const envelopes = await fetchA2UISpikeDemo("overview");
      dispatchEnvelopes(envelopes);
    } catch {
      toast.error("Demonstração interativa desativada no servidor");
    }
  }, [dispatchEnvelopes]);

  const sendMessageRef = useRef<(text: string, opts?: { retry?: boolean }) => Promise<void>>(async () => {});
  const handleA2UIAction = useCallback(
    (action: A2UIActionDispatch) => {
      const ctx = action.context ?? {};
      if (action.actionName === "open_path" || action.actionName === "navigate") {
        const target = ctx.openPath ?? ctx.path;
        if (typeof target === "string" && target.trim()) {
          navigate(normalizeAiPath(target));
          return;
        }
      }
      if (action.actionName === "send_prompt" || action.actionName === "prompt" || action.actionName === "followup") {
        const prompt = ctx.prompt;
        if (typeof prompt === "string" && prompt.trim()) {
          void sendMessageRef.current(prompt);
          return;
        }
      }
      if (action.actionName === "copy") {
        const text = typeof ctx.text === "string" ? maskPiiText(ctx.text) : "";
        if (text && typeof navigator !== "undefined" && navigator.clipboard) {
          void navigator.clipboard
            .writeText(text)
            .then(() => toast.success("Copiado"))
            .catch(() => toast.error("Não foi possível copiar"));
          return;
        }
      }
      if (action.actionName === "dismiss" || action.actionName === "close") {
        dispatchEnvelope({
          version: "1.0",
          catalogId: "suitee.imob.v1",
          surfaceId: action.surfaceId,
          deleteSurface: { surfaceId: action.surfaceId },
        });
        return;
      }
      if (action.actionName === "spike.simulate_proposal") {
        const titulo = typeof ctx.titulo === "string" && ctx.titulo.trim() ? ctx.titulo.trim() : "Proposta";
        const sinal = typeof ctx.sinalPercent === "number" ? ` · sinal de ${ctx.sinalPercent}%` : "";
        toast.success(`Parâmetros registrados: ${titulo}${sinal}.`);
        return;
      }
      toast.success("Ação aplicada no painel.");
    },
    [dispatchEnvelope, navigate],
  );
  sendMessageRef.current = sendMessage;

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

  const handleConfirm = async () => {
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
  };

  return (
    <aside
      className={
        isPage
          ? "fixed inset-0 z-50"
          : `fixed bottom-0 right-0 top-16 z-50 flex w-full flex-col transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] md:w-[400px] ${
              isExpanded ? "md:w-[600px]" : ""
            } ${open ? "translate-x-0" : "translate-x-full"}`
      }
      role="complementary"
      aria-label="Suitee Intelligence"
      aria-hidden={!open}
      inert={!open}
      style={{ display: isMounted ? "block" : "none" }}
    >
      <div
        className={
          isPage
            ? "h-full w-full bg-card flex flex-col"
            : "flex h-full w-full flex-col border-l border-border/50 bg-card shadow-2xl md:shadow-none"
        }
        style={{
          visibility: open || isMounted === false ? "visible" : "hidden",
          transitionDelay: open || !isMounted ? "0ms" : "300ms",
          display: isMounted ? "flex" : "none",
        }}
      >
        <ChatHeader
          isConnected={isConnected}
          availableToolNames={availableToolNames}
          isExpanded={isExpanded}
          isPage={isPage}
          onReloadTools={() => void reloadTools()}
          onOpenHistory={() => {
            setHistoryOpen(true);
            refreshConversations();
          }}
          onNewConversation={handleNewConversation}
          onToggleExpand={() => setIsExpanded(!isExpanded)}
          onClose={onClose}
        />

        <ChatHistorySheet
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          historyLoading={historyLoading}
          conversations={conversations}
          conversationPreviews={conversationPreviews}
          currentConversationId={currentConversationId}
          onNewConversation={handleNewConversation}
          onClearHistory={() => setConfirmState({ open: true, mode: "clear" })}
          onRefresh={refreshConversations}
          onLoadConversation={loadConversation}
          onDeleteConversation={(id, title) => setConfirmState({ open: true, mode: "delete", conversationId: id, title })}
          formatConversationTime={formatConversationTime}
        />

        <ChatConfirmDialog
          confirmState={confirmState}
          onOpenChange={(o) => { if (!o) setConfirmState({ open: false }); }}
          onConfirm={handleConfirm}
        />

        <div className="flex-1 overflow-y-auto bg-gradient-to-b from-background to-muted/20">
          <div
            className="mx-auto w-full max-w-3xl space-y-6 p-4"
            role="log"
            aria-label="Conversa com a Suitee Intelligence"
            aria-live="polite"
            aria-busy={isTyping}
          >
            {messages.map((msg) => (
              <ChatMessageItem
                key={msg.id}
                msg={msg}
                conversationId={currentConversationId}
                userName={userName}
                avatarUrl={user?.avatar_url}
                executingActionId={executingActionId}
                a2uiEnabled={a2uiEnabled}
                onSendMessage={sendMessage}
                onExecuteAction={executeAction}
                onA2UIAction={handleA2UIAction}
                onSetInput={setInput}
                onFocusInput={() => inputRef.current?.focus()}
              />
            ))}

            {a2uiEnabled &&
              Object.values(surfaces).map((surface) => (
                <Suspense
                  key={surface.surfaceId}
                  fallback={<div className="text-xs text-muted-foreground">Carregando painel…</div>}
                >
                  <A2UISurface
                    surface={surface}
                    conversationId={currentConversationId}
                    onUpdateData={updateDataValue}
                    onDismiss={(sid) =>
                      dispatchEnvelope({
                        version: "1.0",
                        catalogId: "suitee.imob.v1",
                        surfaceId: sid,
                        deleteSurface: { surfaceId: sid },
                      })
                    }
                    onAction={handleA2UIAction}
                    onOpenPath={(p) => navigate(normalizeAiPath(p))}
                  />
                </Suspense>
              ))}

            {a2uiSpikeEnabled && Object.keys(surfaces).length === 0 && messages.length === 0 && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => void handleLoadA2UISpikeDemo()}
                  className="rounded-full border border-border/60 bg-muted/40 px-3 py-1.5 text-caption font-medium text-foreground hover:bg-muted"
                >
                  Abrir painel interativo (dados sintéticos)
                </button>
              </div>
            )}

            {messages.length === 0 && showSuggestions && !isTyping && (
              <ChatWelcome
                greetingName={greetingName}
                contextLabel={contextLabel}
                isConnected={isConnected}
                availableToolNames={availableToolNames}
                screenShortcutTools={screenShortcutTools}
                toolsError={toolsError}
                suggestions={suggestions}
                isLoadingSuggestions={isLoadingSuggestions}
                showAllTools={showAllTools}
                onToggleShowAllTools={() => setShowAllTools((v) => !v)}
                onSuggestionClick={sendMessage}
                onToolClick={(name) => sendMessage(toolPrompt(name))}
              />
            )}

            {isTyping && <ChatTypingIndicator activeTools={activeTools} />}
            <div ref={messagesEndRef} />
          </div>
        </div>

        <ChatInput
          input={input}
          isTyping={isTyping}
          isPage={isPage}
          open={open}
          slashOpen={slashOpen}
          slashQuery={slashQuery}
          slashCommands={slashCommands}
          slashActiveIndex={slashActiveIndex}
          inputRef={inputRef}
          onInputChange={setInput}
          onSend={handleSend}
          onAbort={() => abortRef.current?.abort()}
          onSlashSelect={handleSlashSelect}
          onSlashIndexChange={setSlashActiveIndex}
          onSlashOpenChange={setSlashOpen}
        />
      </div>
    </aside>
  );
}
