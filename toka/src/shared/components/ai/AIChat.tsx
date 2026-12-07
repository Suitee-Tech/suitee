import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import {
  fetchA2UISpikeDemo,
  getSuggestions,
  listTools,
  type A2UISurfaceEnvelope,
  type MCPTool,
} from "../../services/ai.service";
import { useOptionalAuth } from "../../context/AuthContext";
import { Skeleton } from "../../ui/skeleton";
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
import { toolPrompt } from "./components/chatConstants";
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
  const [showAllTools, setShowAllTools] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState>({ open: false });
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashActiveIndex, setSlashActiveIndex] = useState(0);
  const [suggestions, setSuggestions] = useState<Array<{ label: string; prompt: string }>>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [isNearBottom, setIsNearBottom] = useState(true);

  const panelRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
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
    const id = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  const availableToolNames = useMemo(() => extractAvailableToolNames(availableTools), [availableTools]);
  const { contextLabel, screenContext, screenShortcutTools } = useAIChatContext(
    location.pathname,
    location.search,
    availableToolNames,
  );

  const canSkipHydration = useCallback(
    () => hasUserInteractedRef.current || messagesLenRef.current > 0,
    [],
  );

  const history = useAIChatHistory({
    open,
    user,
    historyOpen,
    canSkipHydration,
    onHydratedMessages: useCallback((_id: string, loaded: ChatMessage[]) => {
      setMessages(loaded);
    }, []),
    onConversationLoaded: useCallback((_id: string, loaded: ChatMessage[]) => {
      setMessages(loaded);
      clearSurfaces();
      setShowSuggestions(false);
      hasUserInteractedRef.current = true;
      inputRef.current?.focus();
    }, [clearSurfaces]),
    onResetConversation: useCallback(() => {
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
  });

  const { runStreamTurn, resetStreamVisuals, abortStream, isTyping, activeTools, executingActionId } = stream;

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
      await runStreamTurn({ kind: "action", action, inputs });
    },
    [runStreamTurn],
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
      if (document.querySelector('[data-slot="dialog-content"], [role="alertdialog"]')) return;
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

  // Contenção simples de Tab dentro do painel quando aberto como drawer overlay.
  useEffect(() => {
    if (!open || isPage) return;
    const handleTabTrap = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !panelRef.current) return;
      if (document.querySelector('[data-slot="dialog-content"], [role="alertdialog"]')) return;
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
  }, [isPage, open]);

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

  useEffect(() => {
    if (!open || !showSuggestions || messages.length > 0) return;
    setIsLoadingSuggestions(true);
    getSuggestions(contextLabel, location.pathname)
      .then((s) => setSuggestions(s || []))
      .catch(() => setSuggestions(DEFAULT_SUGGESTIONS(contextLabel)))
      .finally(() => setIsLoadingSuggestions(false));
  }, [contextLabel, open, messages.length, showSuggestions, location.pathname]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    messagesEndRef.current?.scrollIntoView({ behavior });
    isNearBottomRef.current = true;
    setIsNearBottom(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    if (isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: isTyping ? "auto" : "smooth" });
    }
  }, [messages, isTyping, open]);

  const slashQuery = useMemo(() => (input.startsWith("/") ? input.slice(1) : ""), [input]);
  const slashCommands = useMemo(() => (slashOpen ? filterSlashCommands(slashQuery) : []), [slashOpen, slashQuery]);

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
      if (action.actionName === "open_path" || action.actionName === "navigate") {
        const target = ctx.openPath ?? ctx.path;
        if (typeof target === "string" && target.trim()) {
          const normalized = normalizeAiPath(target);
          if (normalized.startsWith("/")) {
            navigate(normalized);
            return;
          }
        }
      }
      if (action.actionName === "send_prompt" || action.actionName === "prompt" || action.actionName === "followup") {
        const basePrompt = typeof ctx.prompt === "string" ? ctx.prompt.trim() : "";
        const extraKeys = Object.entries(ctx).filter(
          ([k, v]) => k !== "prompt" && v !== undefined && v !== null && String(v).trim() !== "",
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
        (action.actionName === "confirm_action" || action.actionName === "execute_action") &&
        typeof ctx.action_id === "string" &&
        ctx.action_id.trim()
      ) {
        const inputs =
          ctx.inputs && typeof ctx.inputs === "object" ? (ctx.inputs as Record<string, unknown>) : ctx;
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
      if (action.actionName === "copy") {
        const text = typeof ctx.text === "string" ? maskPiiText(ctx.text) : "";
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
      toast.info("Esta ação não possui executor configurado no momento.");
    },
    [dispatchEnvelope, navigate],
  );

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
        void sendMessage(cmd.expand);
      }
    },
    [handleNewConversation, sendMessage],
  );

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

  if (!open && !isPage) return null;

  const panelBody = (
    <div
      ref={panelRef}
      role={isPage ? "main" : "dialog"}
      aria-modal={isPage ? undefined : true}
      aria-label="Suitee Intelligence"
      className={
        isPage
          ? "fixed inset-0 z-50 flex h-dvh w-full flex-col bg-card"
          : `fixed bottom-0 right-0 top-16 z-50 flex w-full flex-col border-l border-border bg-card shadow-2xl transition-[width] duration-200 ${
              isExpanded ? "md:w-[620px]" : "md:w-[420px]"
            }`
      }
    >
      <div className="relative flex h-full w-full flex-col overflow-hidden">
        <ChatHeader
          isConnected={isConnected}
          availableToolNames={availableToolNames}
          isExpanded={isExpanded}
          isPage={isPage}
          onReloadTools={() => void reloadTools()}
          onOpenHistory={() => setHistoryOpen(true)}
          onNewConversation={handleNewConversation}
          onToggleExpand={() => setIsExpanded((v) => !v)}
          onClose={onClose}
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

        <div
          ref={scrollContainerRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            if (isNearBottomRef.current !== near) {
              isNearBottomRef.current = near;
              setIsNearBottom(near);
            }
          }}
          className="relative flex-1 overflow-y-auto bg-gradient-to-b from-background to-muted/20"
        >
          <div className="mx-auto w-full max-w-3xl space-y-6 p-4">
            <div role="log" aria-label="Conversa com a Suitee Intelligence" className="space-y-6">
              {history.isHydratingInitial && messages.length === 0 && (
                <div className="space-y-4" aria-busy="true" aria-label="Carregando conversa">
                  <Skeleton className="ml-auto h-10 w-2/3 rounded-2xl" />
                  <Skeleton className="h-28 w-11/12 rounded-2xl" />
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
                  a2uiEnabled={a2uiEnabled}
                  onSendMessage={(p) => void sendMessage(p)}
                  onExecuteAction={(a, inp) => void executeAction(a, inp)}
                  onRetry={handleRetryTurn}
                  onA2UIAction={handleA2UIAction}
                  onSetInput={setInput}
                  onFocusInput={() => inputRef.current?.focus()}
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
                availableToolNames={availableToolNames}
                screenShortcutTools={screenShortcutTools}
                toolsError={toolsError}
                suggestions={suggestions}
                isLoadingSuggestions={isLoadingSuggestions}
                showAllTools={showAllTools}
                onToggleShowAllTools={() => setShowAllTools((v) => !v)}
                onSuggestionClick={(p) => void sendMessage(p)}
                onToolClick={(name) => void sendMessage(toolPrompt(name))}
              />
            )}

            {isTyping && <ChatTypingIndicator activeTools={activeTools} />}
            <div ref={messagesEndRef} />
          </div>

          {!isNearBottom && messages.length > 2 && (
            <div className="sticky bottom-3 flex justify-center pointer-events-none">
              <button
                type="button"
                onClick={() => scrollToBottom("smooth")}
                className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1.5 text-caption font-medium text-foreground shadow-md hover:bg-muted"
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
          onSlashIndexChange={setSlashActiveIndex}
          onSlashOpenChange={setSlashOpen}
        />
      </div>
    </div>
  );

  if (isPage) {
    return panelBody;
  }

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed bottom-0 left-0 right-0 top-16 z-40 bg-foreground/15 backdrop-blur-[1px] transition-opacity"
      />
      {panelBody}
    </>
  );
}
