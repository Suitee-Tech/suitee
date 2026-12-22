import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  fetchA2UISpikeDemo,
  getSuggestions,
  listTools,
  type A2UISurfaceEnvelope,
  type MCPTool,
} from "../../services/ai.service";
import { useOptionalAuth } from "../../context/AuthContext";
import { useSubscriptionAccess } from "../../context/SubscriptionAccessContext";
import { isPlanDeniedError } from "../../services/planDenied";
import { useIsAtLeastMd } from "../../hooks/useMediaQuery";
import { Skeleton } from "../../ui/skeleton";
import { cn } from "../../ui/utils";
import { normalizeAiPath } from "../../utils/aiPaths";
import { maskPiiText } from "../../utils/pii-mask";
import { type SuiteeAction } from "./ActionCard";
import { isA2UIEnabled, isA2UISpikeEnabled, type A2UIActionDispatch } from "./a2ui/protocol";
import { useA2UISurfaces } from "./a2ui/useA2UISurfaces";
import { ChatConfirmDialog, type ConfirmState } from "./components/ChatConfirmDialog";
import { ChatHeader } from "./components/ChatHeader";
import { ChatHistorySheet } from "./components/ChatHistorySheet";
import { ChatInput } from "./components/ChatInput";
import { ChatMessageItem } from "./components/ChatMessageItem";
import { ChatTypingIndicator } from "./components/ChatTypingIndicator";
import { ChatWelcome } from "./components/ChatWelcome";
import { extractAvailableToolNames, useAIChatContext } from "./hooks/useAIChatContext";
import { formatConversationTime, useAIChatHistory } from "./hooks/useAIChatHistory";
import { useAISSEStream } from "./hooks/useAISSEStream";
import { filterSlashCommands, type SlashCommand } from "./slashCommands";
import type { AIChatUser, ChatMessage, RetryPayload } from "./types";

const A2UISurface = lazy(() => import("./a2ui/A2UISurface").then((m) => ({ default: m.A2UISurface })));

interface AIChatProps {
  isOpen: boolean;
  onClose: () => void;
  mode?: "panel" | "page";
  user?: AIChatUser;
}

const DEFAULT_SUGGESTIONS = (label: string) => [
  { label: "Resumir contexto", prompt: `Resuma o contexto da tela (${label}) e sugira os próximos 3 passos.` },
  { label: "Próximos passos", prompt: "Liste os 3 próximos passos mais prováveis e o porquê." },
  { label: "Checar pendências", prompt: "O que eu devo checar agora nesta tela? Seja objetivo." },
];

export function AIChat({ isOpen, onClose, mode = "panel", user: userProp }: AIChatProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const auth = useOptionalAuth();
  const isDesktop = useIsAtLeastMd();
  const prefersReducedMotion = useReducedMotion();
  const user = (userProp ?? auth?.user ?? null) as AIChatUser;
  const isPage = mode === "page";
  const open = isPage ? true : isOpen;

  const a2uiEnabled = useMemo(() => isA2UIEnabled(), []);
  const a2uiSpikeEnabled = useMemo(() => isA2UISpikeEnabled(), []);
  const { surfaces, dispatchEnvelope, dispatchEnvelopes, updateDataValue, clearSurfaces } =
    useA2UISurfaces();

  const [isExpanded, setIsExpanded] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isConnected, setIsConnected] = useState<boolean | null>(null);
  const [availableTools, setAvailableTools] = useState<MCPTool[] | null>(null);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState>({ open: false });
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashActiveIndex, setSlashActiveIndex] = useState(0);
  const [suggestions, setSuggestions] = useState<Array<{ label: string; prompt: string }>>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [executedActionIds, setExecutedActionIds] = useState<Set<string>>(() => new Set());

  const panelRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const hasUserInteractedRef = useRef(false);
  const messagesLenRef = useRef(0);
  const isNearBottomRef = useRef(true);

  useEffect(() => {
    messagesLenRef.current = messages.length;
  }, [messages.length]);

  useEffect(() => {
    if (!open) return;
    setShowSuggestions(true);
    const id = window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  const availableToolNames = useMemo(() => extractAvailableToolNames(availableTools), [availableTools]);
  const { contextLabel, screenContext } = useAIChatContext(
    location.pathname,
    location.search,
    availableToolNames,
  );

  const canSkipHydration = useCallback(
    () => hasUserInteractedRef.current || messagesLenRef.current > 0,
    [],
  );

  const abortStreamRef = useRef<() => void>(() => {});
  const resetStreamVisualsRef = useRef<() => void>(() => {});

  const history = useAIChatHistory({
    open,
    user,
    historyOpen,
    canSkipHydration,
    onHydratedMessages: useCallback((_id: string, loaded: ChatMessage[]) => {
      setMessages(loaded);
    }, []),
    onConversationLoaded: useCallback((_id: string, loaded: ChatMessage[]) => {
      abortStreamRef.current();
      resetStreamVisualsRef.current();
      setMessages(loaded);
      clearSurfaces();
      setShowSuggestions(false);
      hasUserInteractedRef.current = true;
      inputRef.current?.focus();
    }, [clearSurfaces]),
    onResetConversation: useCallback(() => {
      abortStreamRef.current();
      resetStreamVisualsRef.current();
      setMessages([]);
      clearSurfaces();
      setShowSuggestions(true);
      setInput("");
      setSlashOpen(false);
      setSlashActiveIndex(0);
      hasUserInteractedRef.current = false;
    }, [clearSurfaces]),
  });

  const handleClearInput = useCallback(() => {
    setInput("");
    setSlashOpen(false);
    setSlashActiveIndex(0);
  }, []);

  const handleActionSucceeded = useCallback((actionId: string) => {
    const trimmed = actionId.trim();
    if (!trimmed) return;
    setExecutedActionIds((prev) => {
      if (prev.has(trimmed)) return prev;
      const next = new Set(prev);
      next.add(trimmed);
      return next;
    });
  }, []);

  const stream = useAISSEStream({
    open,
    a2uiEnabled,
    screenContext,
    currentConversationIdRef: history.currentConversationIdRef,
    setCurrentConversationId: history.setCurrentConversationId,
    setMessages,
    onConnectionChange: useCallback((connected: boolean) => setIsConnected(connected), []),
    onHideSuggestions: useCallback(() => setShowSuggestions(false), []),
    onShowSuggestions: useCallback(() => setShowSuggestions(true), []),
    onStandaloneA2UIEnvelope: useCallback((env: A2UISurfaceEnvelope) => dispatchEnvelope(env), [dispatchEnvelope]),
    onUserInteracted: useCallback(() => {
      hasUserInteractedRef.current = true;
    }, []),
    onClearInput: handleClearInput,
    onActionSucceeded: handleActionSucceeded,
  });

  const { runStreamTurn, resetStreamVisuals, abortStream, isTyping, activeTools, executingActionId } = stream;
  abortStreamRef.current = abortStream;
  resetStreamVisualsRef.current = resetStreamVisuals;

  const sendMessage = useCallback(
    async (text: string, opts?: { retry?: boolean }) => {
      isNearBottomRef.current = true;
      setIsNearBottom(true);
      await runStreamTurn({ kind: "prompt", text }, opts);
    },
    [runStreamTurn],
  );

  const executeAction = useCallback(
    async (action: SuiteeAction, inputs: Record<string, unknown>) => {
      isNearBottomRef.current = true;
      setIsNearBottom(true);
      const aid = (action.action_id || action.id || "").trim();
      const hasActionId = Boolean(aid);
      if (!hasActionId || !history.currentConversationIdRef.current) {
        const promptFallback =
          (action.confirm_message || action.prefill || "").trim() ||
          `Execute a ação "${action.title || "solicitada"}" com estes parâmetros: ${JSON.stringify(inputs)}`;
        await runStreamTurn({ kind: "prompt", text: promptFallback });
        return;
      }
      await runStreamTurn({ kind: "action", action, inputs });
    },
    [history.currentConversationIdRef, runStreamTurn],
  );

  const handleRetryTurn = useCallback(
    (messageId: string, payload: RetryPayload) => {
      if (payload.kind === "prompt") {
        setMessages((prev) => prev.filter((m) => !(m.id === messageId && m.role === "assistant")));
        void runStreamTurn(payload, { retry: true, skipUserEcho: true });
        return;
      }
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      void runStreamTurn(payload, { retry: true, skipUserEcho: true });
    },
    [runStreamTurn],
  );

  const handleNewConversation = useCallback(() => {
    resetStreamVisuals();
    history.setCurrentConversationId(null);
    history.currentConversationIdRef.current = null;
    setMessages([]);
    setExecutedActionIds(new Set());
    clearSurfaces();
    setShowSuggestions(true);
    setInput("");
    setSlashOpen(false);
    setSlashActiveIndex(0);
    hasUserInteractedRef.current = false;
  }, [clearSurfaces, history, resetStreamVisuals]);

  // Escape em camadas: slash menu -> confirm dialog -> histórico -> sub-modal A2UI -> fechar drawer.
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (slashOpen) {
        setSlashOpen(false);
        return;
      }
      if (confirmState.open) return;
      if (document.querySelector('[data-slot="dialog-content"], [data-slot="popover-content"], [data-slot="select-content"], [role="alertdialog"]')) return;
      if (historyOpen) {
        setHistoryOpen(false);
        return;
      }
      if (!isPage) {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [confirmState.open, historyOpen, isPage, onClose, open, slashOpen]);

  // Contenção de Tab no sheet modal em telas estreitas (mobile).
  // No desktop, o popover flutuante permanece não-bloqueante para o usuário consultar a tela ao lado.
  useEffect(() => {
    if (!open || isPage || isDesktop) return;
    const handleTabTrap = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !panelRef.current) return;
      if (document.querySelector('[data-slot="dialog-content"], [data-slot="popover-content"], [data-slot="select-content"], [role="alertdialog"]')) return;
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!panelRef.current.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
        return;
      }
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleTabTrap);
    return () => document.removeEventListener("keydown", handleTabTrap);
  }, [isDesktop, isPage, open]);

  // Foca o campo de entrada suavemente ao abrir a janela flutuante.
  useEffect(() => {
    if (!open || isPage) return;
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isPage, open]);

  const { access: planAccess, hasFeature: hasPlanFeature } = useSubscriptionAccess();
  const [mcpPlanLocked, setMcpPlanLocked] = useState(false);
  const aiLockedByPlan = Boolean(planAccess?.access_control_enabled) && !hasPlanFeature("intelligence");
  const mcpLockedByPlan =
    mcpPlanLocked || (Boolean(planAccess?.access_control_enabled) && !hasPlanFeature("mcp"));

  const reloadTools = useCallback(async () => {
    if (Boolean(planAccess?.access_control_enabled) && !hasPlanFeature("mcp")) {
      setIsConnected(false);
      setAvailableTools([]);
      setMcpPlanLocked(true);
      setToolsError("Ferramentas de automação (MCP) disponíveis no plano Pro.");
      return;
    }
    try {
      const res = await listTools();
      setIsConnected(res.mcp_connected);
      setAvailableTools(res.tools ?? []);
      setToolsError(res.error ?? null);
      setMcpPlanLocked(false);
    } catch (err) {
      if (isPlanDeniedError(err)) {
        setIsConnected(false);
        setAvailableTools([]);
        setMcpPlanLocked(true);
        setToolsError("Ferramentas de automação (MCP) disponíveis no plano Pro.");
        return;
      }
      setMcpPlanLocked(false);
      setIsConnected(false);
      setAvailableTools([]);
      setToolsError("Não foi possível consultar as ferramentas do sistema.");
    }
  }, [hasPlanFeature, planAccess?.access_control_enabled]);

  useEffect(() => {
    if (!open) return;
    void reloadTools();
  }, [open, reloadTools]);

  useEffect(() => {
    if (!open || !showSuggestions || messages.length > 0 || history.isHydratingInitial) return;
    if (aiLockedByPlan) {
      setSuggestions(DEFAULT_SUGGESTIONS(contextLabel));
      setIsLoadingSuggestions(false);
      return;
    }
    let cancelled = false;
    setIsLoadingSuggestions(true);
    getSuggestions(
      contextLabel,
      location.pathname,
      screenContext.entity || undefined,
      screenContext.entity_id || undefined,
    )
      .then((s) => {
        if (!cancelled) setSuggestions(s || []);
      })
      .catch(() => {
        if (!cancelled) setSuggestions(DEFAULT_SUGGESTIONS(contextLabel));
      })
      .finally(() => {
        if (!cancelled) setIsLoadingSuggestions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    aiLockedByPlan,
    contextLabel,
    open,
    messages.length,
    showSuggestions,
    location.pathname,
    screenContext.entity,
    screenContext.entity_id,
    history.isHydratingInitial,
  ]);

  const scrollContainerToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (typeof el.scrollTo === "function") {
      el.scrollTo({ top: el.scrollHeight, behavior });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = "smooth") => {
      scrollContainerToBottom(behavior);
      isNearBottomRef.current = true;
      setIsNearBottom(true);
    },
    [scrollContainerToBottom],
  );

  useEffect(() => {
    if (!open) return;
    if (isNearBottomRef.current) {
      scrollContainerToBottom(isTyping ? "auto" : "smooth");
    }
  }, [messages, isTyping, open, scrollContainerToBottom]);

  const slashQuery = useMemo(() => (input.startsWith("/") ? input.slice(1) : ""), [input]);
  const slashCommands = useMemo(
    () =>
      slashOpen
        ? filterSlashCommands(slashQuery, {
            availableToolNames,
            entity: screenContext.entity,
            screenPath: screenContext.path,
          })
        : [],
    [slashOpen, slashQuery, availableToolNames, screenContext.entity, screenContext.path],
  );

  useEffect(() => {
    if (!slashOpen) return;
    setSlashActiveIndex((i) => {
      if (slashCommands.length <= 0) return 0;
      if (i < 0) return 0;
      if (i > slashCommands.length - 1) return slashCommands.length - 1;
      return i;
    });
  }, [slashOpen, slashCommands.length]);

  const sendMessageRef = useRef(sendMessage);
  sendMessageRef.current = sendMessage;
  const executeActionRef = useRef(executeAction);
  executeActionRef.current = executeAction;

  const handleA2UIAction = useCallback(
    (action: A2UIActionDispatch) => {
      const ctx = action.context ?? {};
      const actionKey = action.actionName.trim().toLowerCase();
      const routeTarget =
        ctx.openPath ?? ctx.open_path ?? ctx.path ?? ctx.route ?? ctx.url ?? ctx.href ?? ctx.contextPath;

      if (
        actionKey === "open_path" ||
        actionKey === "navigate" ||
        actionKey === "open" ||
        actionKey === "open_url" ||
        actionKey === "go_to" ||
        actionKey === "view" ||
        actionKey === "view_details" ||
        actionKey === "ver_detalhes"
      ) {
        if (typeof routeTarget === "string" && routeTarget.trim()) {
          const normalized = normalizeAiPath(routeTarget);
          if (normalized.startsWith("/")) {
            navigate(normalized);
            return;
          }
        }
      }

      const rawPrompt = ctx.prompt ?? ctx.message ?? ctx.query ?? ctx.text;
      if (
        actionKey === "send_prompt" ||
        actionKey === "prompt" ||
        actionKey === "followup" ||
        actionKey === "ask" ||
        actionKey === "analyze" ||
        actionKey === "analisar" ||
        actionKey === "search" ||
        actionKey === "filter" ||
        actionKey === "chat" ||
        actionKey === "query"
      ) {
        const basePrompt =
          typeof rawPrompt === "string" && rawPrompt.trim()
            ? rawPrompt.trim()
            : typeof ctx.label === "string" && ctx.label.trim()
              ? ctx.label.trim()
              : "";
        const extraKeys = Object.entries(ctx).filter(
          ([k, v]) =>
            k !== "prompt" &&
            k !== "label" &&
            k !== "contextPath" &&
            v !== undefined &&
            v !== null &&
            String(v).trim() !== "",
        );
        if (basePrompt) {
          const contextSuffix =
            extraKeys.length > 0
              ? `\n\nParâmetros informados no painel: ${extraKeys
                  .map(([k, v]) => `${k}: ${maskPiiText(String(v))}`)
                  .join(" · ")}`
              : "";
          void sendMessageRef.current(`${basePrompt}${contextSuffix}`);
          return;
        }
      }
      if (
        (actionKey === "confirm_action" ||
          actionKey === "execute_action" ||
          actionKey === "run_tool" ||
          actionKey === "call_tool" ||
          actionKey === "confirm" ||
          actionKey === "submit" ||
          actionKey === "save" ||
          actionKey === "create") &&
        typeof ctx.action_id === "string" &&
        ctx.action_id.trim()
      ) {
        const metaKeys = new Set([
          "action_id",
          "tool_name",
          "title",
          "contextPath",
          "openPath",
          "open_path",
          "path",
          "route",
          "url",
          "href",
          "label",
          "prompt",
          "query",
          "text",
          "inlineFeedback",
          "dry_run",
        ]);
        const inputs =
          ctx.inputs && typeof ctx.inputs === "object" && !Array.isArray(ctx.inputs)
            ? Object.fromEntries(
                Object.entries(ctx.inputs as Record<string, unknown>).filter(([k]) => k !== "dry_run"),
              )
            : Object.fromEntries(Object.entries(ctx).filter(([k]) => !metaKeys.has(k)));
        void executeActionRef.current(
          {
            id: String(ctx.action_id),
            action_id: String(ctx.action_id),
            tool_name: typeof ctx.tool_name === "string" ? ctx.tool_name : undefined,
            title: typeof ctx.title === "string" ? ctx.title : "Confirmar ação",
          },
          inputs,
        );
        return;
      }
      if (actionKey === "copy" || actionKey === "copy_text") {
        const text = typeof (ctx.text ?? ctx.value ?? ctx.copy) === "string"
          ? maskPiiText(String(ctx.text ?? ctx.value ?? ctx.copy))
          : "";
        if (text && typeof navigator !== "undefined" && navigator.clipboard) {
          void navigator.clipboard
            .writeText(text)
            .then(() => {
              if (ctx.inlineFeedback !== true) {
                toast.success("Copiado");
              }
            })
            .catch(() => toast.error("Não foi possível copiar"));
          return;
        }
      }
      if (actionKey === "dismiss" || actionKey === "close") {
        dispatchEnvelope({
          version: "1.0",
          catalogId: "suitee.imob.v1",
          surfaceId: action.surfaceId,
          deleteSurface: { surfaceId: action.surfaceId },
        });
        return;
      }
      if (actionKey === "spike.simulate_proposal") {
        const titulo = typeof ctx.titulo === "string" && ctx.titulo.trim() ? ctx.titulo.trim() : "Proposta";
        const sinal = typeof ctx.sinalPercent === "number" ? ` · sinal de ${ctx.sinalPercent}%` : "";
        toast.success(`Parâmetros registrados: ${titulo}${sinal}.`);
        return;
      }

      // Fallbacks inteligentes: nunca frustrar um botão clicável quando há rota, prompt ou ferramenta.
      if (typeof routeTarget === "string" && routeTarget.trim()) {
        const normalized = normalizeAiPath(routeTarget);
        if (normalized.startsWith("/")) {
          navigate(normalized);
          return;
        }
      }
      if (typeof rawPrompt === "string" && rawPrompt.trim()) {
        void sendMessageRef.current(rawPrompt.trim());
        return;
      }
      if (typeof ctx.tool_name === "string" && ctx.tool_name.trim()) {
        void sendMessageRef.current(`Prossiga com a operação "${ctx.tool_name.replace(/_/g, " ")}" conforme o contexto atual.`);
        return;
      }
      if (typeof ctx.label === "string" && ctx.label.trim()) {
        void sendMessageRef.current(ctx.label.trim());
        return;
      }
      toast.info("Não há parâmetros suficientes para executar esta ação.");
    },
    [dispatchEnvelope, navigate],
  );

  const handleSlashSelect = useCallback(
    (cmd: SlashCommand) => {
      setSlashOpen(false);
      setSlashActiveIndex(0);
      if (cmd.kind === "action" && cmd.action === "clear") {
        setInput("");
        handleNewConversation();
        inputRef.current?.focus({ preventScroll: true });
        return;
      }
      if (cmd.submitOnSelect === false && cmd.template) {
        setInput(cmd.template);
        inputRef.current?.focus({ preventScroll: true });
        return;
      }
      setInput("");
      if (cmd.expand) {
        void sendMessage(cmd.expand);
      }
    },
    [handleNewConversation, sendMessage],
  );

  const handleSlashTabComplete = useCallback((cmd: SlashCommand) => {
    setSlashOpen(false);
    setSlashActiveIndex(0);
    setInput(cmd.template ?? cmd.expand ?? `${cmd.label} `);
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const userName = useMemo(() => {
    const full = (user?.fullname || `${user?.firstname ?? ""} ${user?.lastname ?? ""}`).trim();
    return full || user?.email || "Você";
  }, [user?.email, user?.firstname, user?.fullname, user?.lastname]);

  const greetingName = useMemo(() => {
    const first = (userName || "").trim().split(/\s+/)[0];
    return first || userName;
  }, [userName]);

  const handleConfirm = async () => {
    if (!confirmState.open) return;
    try {
      if (confirmState.mode === "clear") {
        await history.wipeAllConversations();
      } else {
        await history.removeConversation(confirmState.conversationId);
      }
    } catch {
      toast.error("Não foi possível concluir a ação");
    } finally {
      setConfirmState({ open: false });
    }
  };

  const handleLoadA2UISpikeDemo = useCallback(async () => {
    try {
      const envelopes = await fetchA2UISpikeDemo("overview");
      dispatchEnvelopes(envelopes);
    } catch {
      toast.error("Demonstração interativa desativada no servidor");
    }
  }, [dispatchEnvelopes]);

  const lastMessage = messages[messages.length - 1];
  const lastRevealablePii = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i]?.revealablePii?.length) return messages[i].revealablePii;
    }
    return undefined;
  }, [messages]);

  const panelInner = (
      <div className="relative flex h-full min-h-0 w-full flex-col overflow-clip">
        <ChatHeader
          isConnected={isConnected}
          mcpPlanLocked={mcpLockedByPlan}
          availableToolNames={availableToolNames}
          isExpanded={isExpanded}
          isPage={isPage}
          onReloadTools={() => void reloadTools()}
          onOpenHistory={() => {
            setSlashOpen(false);
            setHistoryOpen(true);
          }}
          onNewConversation={handleNewConversation}
          onToggleExpand={() => setIsExpanded((v) => !v)}
          onClose={onClose}
        />

        <div className="relative z-0 flex flex-1 min-h-0 flex-col">
          <div
            ref={scrollContainerRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
              const near = isNearBottomRef.current ? distFromBottom < 140 : distFromBottom < 48;
              if (isNearBottomRef.current !== near) {
                isNearBottomRef.current = near;
                setIsNearBottom(near);
              }
            }}
            className="flex-1 overflow-y-auto bg-gradient-to-b from-background to-muted/20"
          >
          <div className="mx-auto w-full max-w-3xl space-y-6 px-4 pt-5 pb-6">
            <div role="log" aria-label="Conversa com a Suitee IA" className="space-y-6">
              {history.isHydratingInitial && messages.length === 0 && (
                <div className="space-y-5" aria-busy="true" aria-label="Carregando conversa">
                  <div className="flex justify-end gap-3">
                    <Skeleton className="h-10 w-3/5 rounded-2xl bg-muted/70" />
                    <Skeleton className="h-8 w-8 shrink-0 rounded-full bg-muted/70" />
                  </div>
                  <div className="flex items-start gap-3">
                    <Skeleton className="h-8 w-8 shrink-0 rounded-full bg-muted/70" />
                    <div className="flex-1 space-y-2 pt-1">
                      <Skeleton className="h-4 w-5/6 rounded-md bg-muted/70" />
                      <Skeleton className="h-4 w-3/4 rounded-md bg-muted/70" />
                      <Skeleton className="h-4 w-1/2 rounded-md bg-muted/70" />
                    </div>
                  </div>
                </div>
              )}

              {messages.map((msg) => (
                <ChatMessageItem
                  key={msg.id}
                  msg={msg}
                  isOrphanedLastUserMessage={
                    !isTyping && msg.id === lastMessage?.id && msg.role === "user"
                  }
                  conversationId={history.currentConversationId}
                  userName={userName}
                  avatarUrl={user?.avatar_url}
                  executingActionId={executingActionId}
                  executedActionIds={executedActionIds}
                  a2uiEnabled={a2uiEnabled}
                  onSendMessage={(p) => void sendMessage(p)}
                  onExecuteAction={(a, inp) => void executeAction(a, inp)}
                  onRetry={handleRetryTurn}
                  onA2UIAction={handleA2UIAction}
                  onSetInput={setInput}
                  onFocusInput={() => inputRef.current?.focus({ preventScroll: true })}
                />
              ))}

              {a2uiEnabled &&
                Object.values(surfaces).map((surface) => (
                  <Suspense
                    key={surface.surfaceId}
                    fallback={<Skeleton className="h-28 w-full rounded-2xl" />}
                  >
                    <A2UISurface
                      surface={surface}
                      conversationId={history.currentConversationId}
                      revealablePii={lastRevealablePii}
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
            </div>

            {a2uiSpikeEnabled && Object.keys(surfaces).length === 0 && messages.length === 0 && !history.isHydratingInitial && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => void handleLoadA2UISpikeDemo()}
                  className="rounded-full border border-border bg-card px-3.5 py-1.5 text-caption font-medium text-foreground shadow-token-xs hover:bg-muted"
                >
                  Abrir painel interativo (dados sintéticos)
                </button>
              </div>
            )}

            {messages.length === 0 && showSuggestions && !isTyping && !history.isHydratingInitial && (
              <ChatWelcome
                greetingName={greetingName}
                contextLabel={contextLabel}
                isPage={isPage}
                isConnected={isConnected}
                aiPlanLocked={aiLockedByPlan}
                mcpPlanLocked={mcpLockedByPlan}
                toolsError={toolsError}
                suggestions={suggestions}
                isLoadingSuggestions={isLoadingSuggestions}
                onSuggestionClick={(p) => void sendMessage(p)}
              />
            )}

              {isTyping && <ChatTypingIndicator activeTools={activeTools} />}
            </div>
          </div>

          {!isNearBottom && messages.length > 2 && (
            <div className="flex shrink-0 justify-center border-t border-border/50 bg-muted/25 px-4 py-1.5">
              <button
                type="button"
                onClick={() => scrollToBottom("smooth")}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1 text-caption font-medium text-foreground shadow-token-xs transition-colors hover:bg-muted cursor-pointer"
                aria-label="Ir para o fim da conversa"
              >
                <ChevronDown className="h-3.5 w-3.5" />
                Ir para o fim
              </button>
            </div>
          )}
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
          onSend={() => void sendMessage(input)}
          onAbort={abortStream}
          onSlashSelect={handleSlashSelect}
          onSlashTabComplete={handleSlashTabComplete}
          onSlashIndexChange={setSlashActiveIndex}
          onSlashOpenChange={setSlashOpen}
        />

        <ChatHistorySheet
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          historyLoading={history.historyLoading}
          historyError={history.historyError}
          conversations={history.conversations}
          conversationPreviews={history.conversationPreviews}
          currentConversationId={history.currentConversationId}
          onNewConversation={handleNewConversation}
          onClearHistory={() => setConfirmState({ open: true, mode: "clear" })}
          onRefresh={() => void history.refreshConversations()}
          onLoadConversation={(id) => void history.loadConversation(id)}
          onDeleteConversation={(id, title) =>
            setConfirmState({ open: true, mode: "delete", conversationId: id, title })
          }
          formatConversationTime={formatConversationTime}
        />

        <ChatConfirmDialog
          confirmState={confirmState}
          onOpenChange={(o) => {
            if (!o) setConfirmState({ open: false });
          }}
          onConfirm={handleConfirm}
        />
      </div>
  );

  if (isPage) {
    return (
      <div
        ref={panelRef}
        role="main"
        aria-label="Suitee IA"
        className="fixed inset-0 z-50 flex h-dvh w-full flex-col bg-card"
      >
        {panelInner}
      </div>
    );
  }

  const desktopSizeCls = isExpanded
    ? "md:w-[min(740px,calc(100vw-2.5rem))] md:h-[min(820px,calc(100dvh-3.5rem))]"
    : "md:w-[min(460px,calc(100vw-2.5rem))] md:h-[min(680px,calc(100dvh-5.5rem))]";

  const motionInitial = prefersReducedMotion
    ? { opacity: 0 }
    : isDesktop
      ? { opacity: 0, scale: 0.92, y: 18 }
      : { opacity: 0, y: 40 };

  const motionExit = prefersReducedMotion
    ? { opacity: 0 }
    : isDesktop
      ? { opacity: 0, scale: 0.94, y: 14 }
      : { opacity: 0, y: 32 };

  return (
    <AnimatePresence>
      {open && (
        <>
          {!isDesktop && (
            <motion.div
              key="suitee-ai-mobile-backdrop"
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.08 : 0.18 }}
              onClick={onClose}
              className="fixed inset-0 z-40 bg-foreground/25 backdrop-blur-[1px]"
            />
          )}
          <motion.div
            key="suitee-ai-floating-panel"
            id="suitee-ai-panel"
            ref={panelRef}
            role="dialog"
            aria-modal={!isDesktop}
            aria-label="Suitee IA"
            initial={motionInitial}
            animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={motionExit}
            transition={{
              duration: prefersReducedMotion ? 0.08 : 0.24,
              ease: [0.16, 1, 0.3, 1],
            }}
            className={cn(
              "fixed z-50 flex flex-col bg-card overflow-hidden origin-bottom-right transition-[width,height] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none inset-x-0 bottom-0 h-[88dvh] max-h-[88dvh] rounded-t-2xl border-t border-border shadow-2xl pb-[env(safe-area-inset-bottom)] md:inset-x-auto md:bottom-6 md:right-6 md:max-h-none md:rounded-2xl md:border md:border-border/80 md:pb-0 md:shadow-[0_24px_64px_-16px_hsl(var(--foreground)/0.22),0_4px_16px_-4px_hsl(var(--foreground)/0.08)]",
              desktopSizeCls,
            )}
          >
            {panelInner}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
