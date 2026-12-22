import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import {
  chatStream,
  confirmAction,
  listMessages,
  type A2UISurfaceEnvelope,
  type AIMessage,
  type ChatStreamEvent,
  type ToolEvent,
} from "../../../services/ai.service";
import { decidirDesfechoDoStream, escolherRespostaRecuperada } from "../../../utils/chatStreamOutcome";
import type { SuiteeAction } from "../ActionCard";
import { nextChatMessageId, type ChatMessage, type RetryPayload } from "../types";

const WATCHDOG_SILENCIO_MS = 180_000;

interface UseAISSEStreamOptions {
  open: boolean;
  a2uiEnabled: boolean;
  screenContext: Record<string, unknown>;
  currentConversationIdRef: React.MutableRefObject<string | null>;
  setCurrentConversationId: (id: string | null) => void;
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  onConnectionChange: (connected: boolean) => void;
  onHideSuggestions: () => void;
  onShowSuggestions: () => void;
  onStandaloneA2UIEnvelope: (envelope: A2UISurfaceEnvelope) => void;
  onUserInteracted: () => void;
  onClearInput: () => void;
  onActionSucceeded?: (actionId: string) => void;
}

/**
 * Unifica o processamento de stream SSE para mensagens livres (`sendMessage`) e
 * confirmação de ações estruturadas (`executeAction`), garantindo watchdog real,
 * liberação correta de streaming pós-tool e recuperação com retry.
 */
export function useAISSEStream({
  open,
  a2uiEnabled,
  screenContext,
  currentConversationIdRef,
  setCurrentConversationId,
  setMessages,
  onConnectionChange,
  onHideSuggestions,
  onShowSuggestions,
  onStandaloneA2UIEnvelope,
  onUserInteracted,
  onClearInput,
  onActionSucceeded,
}: UseAISSEStreamOptions) {
  const [isTyping, setIsTyping] = useState(false);
  const [activeTools, setActiveTools] = useState<ToolEvent[]>([]);
  const [executingActionId, setExecutingActionId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const screenContextRef = useRef<Record<string, unknown>>(screenContext);
  screenContextRef.current = screenContext;
  const sendingRef = useRef(false);
  const pendingToolIdsRef = useRef<Set<string>>(new Set());
  const turnToolsRef = useRef<ToolEvent[]>([]);
  const hadToolInTurnRef = useRef(false);
  const turnA2UIEnvelopesRef = useRef<A2UISurfaceEnvelope[]>([]);
  const gotAssistantMessageRef = useRef(false);
  const limiteAtingidoRef = useRef(false);
  const watchdogAbortedRef = useRef(false);
  const conclusaoRecebidaRef = useRef(false);
  const erroRecebidoRef = useRef(false);
  const automaticRetryRef = useRef(false);
  const lastEventAtRef = useRef(0);
  const ultimaBolhaRef = useRef<string | null>(null);
  const ultimoRetryRef = useRef<RetryPayload | null>(null);

  // Mantém streaming ativo ao minimizar o popover; aborta apenas na desmontagem real
  // ou via `abortStream` / `resetStreamVisuals` (ex.: troca de empresa ou logout).
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const abortStream = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const resetStreamVisuals = useCallback(() => {
    abortRef.current?.abort();
    pendingToolIdsRef.current.clear();
    turnToolsRef.current = [];
    turnA2UIEnvelopesRef.current = [];
    setActiveTools([]);
    setIsTyping(false);
    setExecutingActionId(null);
  }, []);

  const replaceOrAppendAssistant = useCallback(
    (patch: {
      content: string;
      status?: ChatMessage["status"];
      retryPayload?: RetryPayload;
      streaming?: boolean;
      toolTraces?: ToolEvent[];
      revealablePii?: ChatMessage["revealablePii"];
      a2uiEnvelopes?: ChatMessage["a2uiEnvelopes"];
    }) => {
      ultimaBolhaRef.current = patch.content;
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === "assistant" && last.streaming) {
          return [
            ...prev.slice(0, -1),
            {
              ...last,
              content: patch.content,
              status: patch.status ?? last.status ?? "ok",
              retryPayload: patch.retryPayload,
              streaming: Boolean(patch.streaming),
              toolTraces: patch.toolTraces ?? last.toolTraces,
              revealablePii: patch.revealablePii ?? last.revealablePii,
              a2uiEnvelopes: patch.a2uiEnvelopes ?? last.a2uiEnvelopes,
            },
          ];
        }
        return [
          ...prev,
          {
            id: nextChatMessageId("ast"),
            role: "assistant",
            content: patch.content,
            timestamp: new Date(),
            status: patch.status ?? "ok",
            retryPayload: patch.retryPayload,
            streaming: Boolean(patch.streaming),
            toolTraces: patch.toolTraces,
            revealablePii: patch.revealablePii,
            a2uiEnvelopes: patch.a2uiEnvelopes,
          },
        ];
      });
    },
    [setMessages],
  );

  const recuperarRespostaPersistida = useCallback(
    async (
      conversationId: string | null,
      opts?: { tentativas?: number; intervaloMs?: number },
    ): Promise<string | null> => {
      if (!conversationId) return null;
      const tentativas = opts?.tentativas ?? 4;
      const intervalo = opts?.intervaloMs ?? 1500;

      for (let i = 0; i < tentativas; i++) {
        if (i > 0) await new Promise((r) => setTimeout(r, intervalo));
        try {
          const msgs = (await listMessages(conversationId, 200)) as AIMessage[];
          const texto = escolherRespostaRecuperada(msgs);
          if (texto) return texto;
        } catch {
          // Falha de rede na recuperação segue para o próximo ciclo.
        }
      }
      return null;
    },
    [],
  );

  const executeTurnRef = useRef<
    (payload: RetryPayload, opts?: { retry?: boolean; skipUserEcho?: boolean }) => Promise<void>
  >(async () => {});

  const runStreamTurn = useCallback(
    async (retryPayload: RetryPayload, opts?: { retry?: boolean; skipUserEcho?: boolean }) => {
      if (retryPayload.kind === "prompt" && !retryPayload.text.trim()) {
        onClearInput();
        return;
      }
      if (sendingRef.current) return;
      sendingRef.current = true;
      if (!opts?.retry) automaticRetryRef.current = false;

      abortRef.current?.abort();
      gotAssistantMessageRef.current = false;
      watchdogAbortedRef.current = false;
      limiteAtingidoRef.current = false;
      conclusaoRecebidaRef.current = false;
      erroRecebidoRef.current = false;
      pendingToolIdsRef.current.clear();
      turnToolsRef.current = [];
      hadToolInTurnRef.current = false;
      turnA2UIEnvelopesRef.current = [];
      ultimaBolhaRef.current = null;
      ultimoRetryRef.current = retryPayload;
      lastEventAtRef.current = Date.now();
      onUserInteracted();

      if (retryPayload.kind === "prompt") {
        if (!opts?.skipUserEcho) {
          setMessages((prev) => [
            ...prev,
            {
              id: nextChatMessageId("usr"),
              role: "user",
              content: retryPayload.text,
              timestamp: new Date(),
              status: "ok",
            },
          ]);
        }
        onClearInput();
      } else {
        const actionId = retryPayload.action.action_id || retryPayload.action.id || "";
        setExecutingActionId(actionId || "__running__");
      }

      setActiveTools([]);
      setIsTyping(true);

      const controller = new AbortController();
      abortRef.current = controller;
      let watchdog: number | undefined;
      let turnFailed = false;
      let turnAborted = false;
      const actionId =
        retryPayload.kind === "action"
          ? (retryPayload.action.action_id || retryPayload.action.id || "").trim()
          : "";

      const handleEvent = (evt: ChatStreamEvent) => {
        lastEventAtRef.current = Date.now();

        if (evt.type === "message_start") {
          setCurrentConversationId(evt.data.conversation_id);
          currentConversationIdRef.current = evt.data.conversation_id;
          onConnectionChange(evt.data.mcp_connected !== false);
          onHideSuggestions();
          pendingToolIdsRef.current.clear();
          return;
        }

        if (evt.type === "tool_start") {
          hadToolInTurnRef.current = true;
          pendingToolIdsRef.current.add(evt.data.tool_call_id);
          const nextTool: ToolEvent = {
            tool_name: evt.data.tool_name,
            tool_call_id: evt.data.tool_call_id,
            status: "loading",
          };
          turnToolsRef.current = [...turnToolsRef.current, nextTool];
          setActiveTools(turnToolsRef.current);
          return;
        }

        if (evt.type === "tool_end") {
          pendingToolIdsRef.current.delete(evt.data.tool_call_id);
          turnToolsRef.current = turnToolsRef.current.map((t) =>
            t.tool_call_id === evt.data.tool_call_id
              ? { ...t, status: "done", result_preview: evt.data.result_preview }
              : t,
          );
          setActiveTools(turnToolsRef.current);
          return;
        }

        if (evt.type === "message_delta") {
          if (pendingToolIdsRef.current.size > 0) return;
          const delta = evt.data.content || "";
          if (!delta) return;
          gotAssistantMessageRef.current = true;
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === "assistant" && last.streaming) {
              const prefix =
                hadToolInTurnRef.current && last.content && !last.content.endsWith("\n") && !delta.startsWith("\n")
                  ? "\n\n"
                  : "";
              hadToolInTurnRef.current = false;
              const nextContent = `${last.content}${prefix}${delta}`;
              ultimaBolhaRef.current = nextContent;
              return [...prev.slice(0, -1), { ...last, content: nextContent, streaming: true }];
            }
            hadToolInTurnRef.current = false;
            ultimaBolhaRef.current = delta;
            return [
              ...prev,
              {
                id: nextChatMessageId("ast"),
                role: "assistant",
                content: delta,
                timestamp: new Date(),
                streaming: true,
                status: "ok",
              },
            ];
          });
          return;
        }

        if (evt.type === "a2ui" && a2uiEnabled) {
          if (evt.data?.deleteSurface && !evt.data.createSurface && !evt.data.updateComponents) {
            onStandaloneA2UIEnvelope(evt.data);
            return;
          }
          turnA2UIEnvelopesRef.current = [...turnA2UIEnvelopesRef.current, evt.data];
          return;
        }

        if (evt.type === "message") {
          setIsTyping(false);
          setExecutingActionId(null);
          gotAssistantMessageRef.current = true;
          pendingToolIdsRef.current.clear();

          const attachedA2UI =
            evt.data.a2ui_envelopes && evt.data.a2ui_envelopes.length > 0
              ? evt.data.a2ui_envelopes
              : turnA2UIEnvelopesRef.current.length > 0
                ? [...turnA2UIEnvelopesRef.current]
                : undefined;
          turnA2UIEnvelopesRef.current = [];

          replaceOrAppendAssistant({
            content: evt.data.content,
            status: "ok",
            streaming: false,
            toolTraces: turnToolsRef.current.length > 0 ? [...turnToolsRef.current] : undefined,
            revealablePii: evt.data.revealable_pii,
            a2uiEnvelopes: attachedA2UI,
          });
          return;
        }

        if (evt.type === "done") {
          conclusaoRecebidaRef.current = true;
          setIsTyping(false);
          setExecutingActionId(null);
          pendingToolIdsRef.current.clear();
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === "assistant" && last.streaming) {
              return [
                ...prev.slice(0, -1),
                {
                  ...last,
                  streaming: false,
                  toolTraces: turnToolsRef.current.length > 0 ? [...turnToolsRef.current] : last.toolTraces,
                },
              ];
            }
            return prev;
          });
          if (!gotAssistantMessageRef.current) {
            turnFailed = true;
            gotAssistantMessageRef.current = true;
            replaceOrAppendAssistant({
              content:
                retryPayload.kind === "action"
                  ? "A ação não retornou confirmação visual. Tente novamente."
                  : "Não recebi uma resposta renderizável desta solicitação. Tente novamente.",
              status: "error",
              retryPayload,
              streaming: false,
            });
            onShowSuggestions();
          }
          return;
        }

        if (evt.type === "error") {
          turnFailed = true;
          erroRecebidoRef.current = true;
          conclusaoRecebidaRef.current = true;
          console.error("[Suitee IA] SSE error:", JSON.stringify(evt.data || {}));
          setIsTyping(false);
          setExecutingActionId(null);
          pendingToolIdsRef.current.clear();
          gotAssistantMessageRef.current = true;
          const fallbackMsg = retryPayload.kind === "action" ? "Erro ao executar ação." : "Erro ao gerar resposta.";
          const msg = evt.data.message || fallbackMsg;
          replaceOrAppendAssistant({
            content: msg,
            status: "error",
            retryPayload,
            streaming: false,
            toolTraces: turnToolsRef.current.length > 0 ? [...turnToolsRef.current] : undefined,
          });
          onShowSuggestions();
        }
      };

      try {
        watchdog = window.setInterval(() => {
          const silencio = Date.now() - lastEventAtRef.current;
          if (silencio > WATCHDOG_SILENCIO_MS) {
            console.warn(`[Suitee IA] inatividade por ${Math.round(silencio / 1000)}s; abortando`);
            watchdogAbortedRef.current = true;
            abortRef.current?.abort();
          }
        }, 5_000);

        if (retryPayload.kind === "prompt") {
          await chatStream(
            currentConversationIdRef.current,
            retryPayload.text,
            screenContextRef.current,
            handleEvent,
            controller.signal,
          );
        } else {
          const action = retryPayload.action;
          const actionId = action.action_id || action.id || "";
          await confirmAction(
            currentConversationIdRef.current ?? "",
            actionId,
            retryPayload.inputs || {},
            screenContextRef.current,
            handleEvent,
            controller.signal,
          );
        }
      } catch (e: unknown) {
        const errObj = e as { name?: string; status?: number; message?: string } | null;
        if (errObj?.name === "AbortError" && watchdogAbortedRef.current) {
          turnAborted = true;
          gotAssistantMessageRef.current = false;
        } else if (errObj?.name === "AbortError") {
          turnAborted = true;
          gotAssistantMessageRef.current = true;
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (last && last.role === "assistant" && last.streaming && last.content) {
              return [...prev.slice(0, -1), { ...last, streaming: false, status: "interrupted" }];
            }
            if (last && last.role === "assistant" && last.streaming) {
              return [
                ...prev.slice(0, -1),
                {
                  ...last,
                  content: retryPayload.kind === "action" ? "Ação cancelada." : "Geração interrompida.",
                  streaming: false,
                  status: "interrupted",
                  retryPayload,
                },
              ];
            }
            return [
              ...prev,
              {
                id: nextChatMessageId("ast"),
                role: "assistant",
                content: retryPayload.kind === "action" ? "Ação cancelada." : "Geração interrompida.",
                timestamp: new Date(),
                streaming: false,
                status: "interrupted",
                retryPayload,
              },
            ];
          });
        } else if (errObj?.status === 429) {
          turnFailed = true;
          limiteAtingidoRef.current = true;
          gotAssistantMessageRef.current = true;
          const msg = "O assistente atingiu o limite de uso por agora. Aguarde alguns segundos e tente novamente.";
          replaceOrAppendAssistant({
            content: msg,
            status: "error",
            retryPayload,
            streaming: false,
          });
        } else {
          turnFailed = true;
          if (typeof errObj?.status === "number" && errObj.status >= 400) {
            // Erro HTTP explícito (ex.: 503/504) encerra o turno sem polling de resposta incompleta.
            erroRecebidoRef.current = true;
          }
          console.error("[Suitee IA] stream failed:", errObj?.message || "unknown error");
          onConnectionChange(false);
          gotAssistantMessageRef.current = true;
          replaceOrAppendAssistant({
            content:
              retryPayload.kind === "action"
                ? "Não consegui executar essa ação agora. Tente novamente."
                : "Não consegui concluir essa solicitação agora. Tente novamente.",
            status: "error",
            retryPayload,
            streaming: false,
          });
        }
      } finally {
        if (watchdog !== undefined) window.clearInterval(watchdog);
        sendingRef.current = false;
        setIsTyping(false);
        setExecutingActionId(null);
        setActiveTools([]);
        pendingToolIdsRef.current.clear();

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

        if (
          actionId &&
          desfecho === "concluido" &&
          !turnFailed &&
          !turnAborted &&
          !erroRecebidoRef.current &&
          !limiteAtingidoRef.current &&
          !watchdogAbortedRef.current &&
          gotAssistantMessageRef.current
        ) {
          onActionSucceeded?.(actionId);
        }

        if (desfecho === "reconectar") {
          void (async () => {
            const completa = await recuperarRespostaPersistida(currentConversationIdRef.current, {
              tentativas: 2,
              intervaloMs: 1200,
            });
            if (completa) {
              replaceOrAppendAssistant({ content: completa, status: "ok", streaming: false });
              onConnectionChange(true);
              gotAssistantMessageRef.current = true;
              return;
            }
            if (!automaticRetryRef.current && ultimoRetryRef.current) {
              automaticRetryRef.current = true;
              await executeTurnRef.current(ultimoRetryRef.current, { retry: true, skipUserEcho: true });
              return;
            }
            automaticRetryRef.current = false;
            replaceOrAppendAssistant({
              content: "A resposta não chegou — a conexão pode ter sido interrompida.",
              status: "error",
              retryPayload,
              streaming: false,
            });
            onShowSuggestions();
          })();
        } else if (desfecho === "resposta-incompleta") {
          automaticRetryRef.current = false;
          const parcial = ultimaBolhaRef.current;
          void (async () => {
            const completa = await recuperarRespostaPersistida(currentConversationIdRef.current);
            if (completa && completa !== parcial) {
              replaceOrAppendAssistant({ content: completa, status: "ok", streaming: false });
              onConnectionChange(true);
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
                    status: "interrupted",
                    retryPayload,
                  },
                ];
              }
              return prev;
            });
            onShowSuggestions();
          })();
        }
      }
    },
    [
      a2uiEnabled,
      currentConversationIdRef,
      onClearInput,
      onActionSucceeded,
      onConnectionChange,
      onHideSuggestions,
      onShowSuggestions,
      onStandaloneA2UIEnvelope,
      onUserInteracted,
      recuperarRespostaPersistida,
      replaceOrAppendAssistant,
      setCurrentConversationId,
      setMessages,
    ],
  );

  useEffect(() => {
    executeTurnRef.current = runStreamTurn;
  }, [runStreamTurn]);

  return {
    isTyping,
    activeTools,
    executingActionId,
    abortStream,
    resetStreamVisuals,
    runStreamTurn,
  };
}
