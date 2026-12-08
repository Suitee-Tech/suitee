import { Suspense, lazy, memo, useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, ChevronDown, ChevronUp, Copy, RotateCcw, Wrench } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import type { A2UISurfaceEnvelope } from "../../../services/ai.service";
import { Button } from "../../../ui/button";
import { Skeleton } from "../../../ui/skeleton";
import { normalizeAiPath } from "../../../utils/aiPaths";
import { maskPiiText } from "../../../utils/pii-mask";
import { UserAvatar } from "../../UserAvatar";
import { ActionCard, type SuiteeAction } from "../ActionCard";
import { MessageContent } from "../MessageContent";
import { ResultCards, type SuiteeCardItem, type SuiteeCardsBlock } from "../ResultCards";
import { SuiteeIntelligenceMark } from "../SuiteeIntelligenceMark";
import { ToolCallBadge } from "../ToolCallBadge";
import {
  buildA2UISurfacesFromEnvelopes,
  parseSuiteeA2UIFences,
  suiteeCardsToA2UIEnvelopes,
} from "../a2ui/adapter";
import {
  setByPointer,
  type A2UIActionDispatch,
  type A2UISurfaceState,
} from "../a2ui/protocol";
import type { ChatMessage, RetryPayload } from "../types";
import { getRenderableAssistantContent, parseSuiteeActions, parseSuiteeCards } from "./chatParsers";

const A2UISurface = lazy(() =>
  import("../a2ui/A2UISurface").then((m) => ({ default: m.A2UISurface })),
);

function extractFallbackCardsFromA2UIEnvelopes(envelopes?: A2UISurfaceEnvelope[]): SuiteeCardsBlock[] {
  if (!Array.isArray(envelopes) || envelopes.length === 0) return [];
  const surfaces = buildA2UISurfacesFromEnvelopes(envelopes);
  const blocks: SuiteeCardsBlock[] = [];
  for (const surf of surfaces) {
    const items: SuiteeCardItem[] = [];
    for (const def of Object.values(surf.components)) {
      if (def.component === "SuiteePropertyCard") {
        items.push({
          key: def.id,
          title: typeof def.title === "string" ? def.title : "Registro",
          subtitle: typeof def.subtitle === "string" ? def.subtitle : undefined,
          badges: Array.isArray(def.badges) ? def.badges.map(String) : undefined,
          open_path: typeof def.openPath === "string" ? def.openPath : undefined,
          copy: typeof def.copy === "string" ? def.copy : undefined,
          action_prompt: typeof def.actionPrompt === "string" ? def.actionPrompt : undefined,
        });
      }
    }
    if (items.length > 0) {
      blocks.push({ title: surf.title, items });
    }
  }
  return blocks;
}

interface ChatMessageItemProps {
  msg: ChatMessage;
  isOrphanedLastUserMessage?: boolean;
  conversationId?: string | null;
  userName: string;
  avatarUrl?: string;
  executingActionId: string | null;
  executedActionIds?: Set<string>;
  a2uiEnabled?: boolean;
  onSendMessage: (prompt: string) => void;
  onExecuteAction: (action: SuiteeAction, inputs: Record<string, unknown>) => void;
  onRetry?: (messageId: string, payload: RetryPayload) => void;
  onA2UIAction?: (action: A2UIActionDispatch) => void;
  onSetInput: (value: string) => void;
  onFocusInput: () => void;
}

export const ChatMessageItem = memo(function ChatMessageItem({
  msg,
  isOrphanedLastUserMessage = false,
  conversationId,
  userName,
  avatarUrl,
  executingActionId,
  executedActionIds,
  a2uiEnabled = true,
  onSendMessage,
  onExecuteAction,
  onRetry,
  onA2UIAction,
  onSetInput,
  onFocusInput,
}: ChatMessageItemProps) {
  const navigate = useNavigate();
  const [copiedReply, setCopiedReply] = useState(false);
  const [toolsExpanded, setToolsExpanded] = useState(false);
  const [surfaceDataOverrides, setSurfaceDataOverrides] = useState<
    Record<string, Record<string, unknown>>
  >({});
  const [dismissedSurfaces, setDismissedSurfaces] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setSurfaceDataOverrides({});
    setDismissedSurfaces({});
    setToolsExpanded(false);
  }, [msg.id]);

  const raw = useMemo(
    () =>
      msg.role === "assistant"
        ? getRenderableAssistantContent(msg.content, msg.streaming)
        : (msg.content ?? ""),
    [msg.content, msg.role, msg.streaming],
  );

  const actionsParsed = useMemo(
    () =>
      msg.role === "assistant" && !msg.streaming
        ? parseSuiteeActions(raw)
        : { cleaned: raw, actions: [] as SuiteeAction[] },
    [msg.role, msg.streaming, raw],
  );

  const a2uiFencesParsed = useMemo(
    () =>
      msg.role === "assistant" && !msg.streaming
        ? parseSuiteeA2UIFences(actionsParsed.cleaned, `msg-${msg.id}`)
        : { cleaned: actionsParsed.cleaned, envelopes: [] as A2UISurfaceEnvelope[] },
    [actionsParsed.cleaned, msg.id, msg.role, msg.streaming],
  );

  const cardsParsed = useMemo(
    () =>
      msg.role === "assistant" && !msg.streaming
        ? parseSuiteeCards(a2uiFencesParsed.cleaned)
        : {
            cleaned: a2uiFencesParsed.cleaned,
            blocks: [] as ReturnType<typeof parseSuiteeCards>["blocks"],
          },
    [a2uiFencesParsed.cleaned, msg.role, msg.streaming],
  );

  const inlineA2UISurfaces = useMemo<A2UISurfaceState[]>(() => {
    if (!a2uiEnabled || msg.role !== "assistant" || msg.streaming) {
      return [];
    }
    const envelopes: A2UISurfaceEnvelope[] = [];
    if (Array.isArray(msg.a2uiEnvelopes) && msg.a2uiEnvelopes.length > 0) {
      envelopes.push(...msg.a2uiEnvelopes);
    } else if (a2uiFencesParsed.envelopes.length > 0) {
      envelopes.push(...a2uiFencesParsed.envelopes);
    } else if (cardsParsed.blocks.length > 0) {
      cardsParsed.blocks.forEach((b, idx) => {
        envelopes.push(...suiteeCardsToA2UIEnvelopes(`msg-${msg.id}-cards-${idx}`, b));
      });
    }
    return buildA2UISurfacesFromEnvelopes(envelopes);
  }, [a2uiEnabled, a2uiFencesParsed.envelopes, cardsParsed.blocks, msg.a2uiEnvelopes, msg.id, msg.role, msg.streaming]);

  const fallbackA2UICards = useMemo(
    () =>
      !a2uiEnabled && cardsParsed.blocks.length === 0
        ? extractFallbackCardsFromA2UIEnvelopes(msg.a2uiEnvelopes)
        : [],
    [a2uiEnabled, cardsParsed.blocks.length, msg.a2uiEnvelopes],
  );

  const visibleInlineSurfaces = inlineA2UISurfaces.filter((s) => !dismissedSurfaces[s.surfaceId]);
  const fallbackBlocksToRender =
    !a2uiEnabled || inlineA2UISurfaces.length === 0
      ? cardsParsed.blocks.length > 0
        ? cardsParsed.blocks
        : fallbackA2UICards
      : [];

  const timeLabel = useMemo(() => {
    const d = msg.timestamp;
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }, [msg.timestamp]);

  if (
    msg.role === "assistant" &&
    !msg.streaming &&
    !cardsParsed.cleaned &&
    actionsParsed.actions.length === 0 &&
    fallbackBlocksToRender.length === 0 &&
    inlineA2UISurfaces.length === 0
  ) {
    return null;
  }

  const handleCopyAssistant = async () => {
    const safe = maskPiiText(cardsParsed.cleaned || raw);
    if (!safe.trim()) return;
    try {
      await navigator.clipboard.writeText(safe);
      setCopiedReply(true);
      window.setTimeout(() => setCopiedReply(false), 1800);
    } catch {
      toast.error("Não foi possível copiar a resposta");
    }
  };

  const isError = msg.status === "error";
  const isInterrupted = msg.status === "interrupted";

  return (
    <div className={`group flex gap-3 sm:gap-4 ${msg.role === "user" ? "flex-row-reverse" : "flex-row"}`}>
      {msg.role === "user" ? (
        <div className="shrink-0">
          <UserAvatar
            name={userName}
            avatarUrl={avatarUrl}
            className="h-8 w-8 shadow-sm"
            fallbackClassName="bg-secondary text-secondary-foreground"
          />
        </div>
      ) : (
        <div className="shrink-0 pt-0.5">
          <SuiteeIntelligenceMark size="md" className="shadow-sm" />
        </div>
      )}
      <div
        className={`max-w-[92%] sm:max-w-[85%] text-sm leading-relaxed ${
          msg.role === "user"
            ? "flex flex-col items-end gap-1.5"
            : "text-foreground pt-1 flex-1 min-w-0"
        }`}
      >
        {msg.role === "assistant" ? (
          <div className="space-y-3">
            {msg.toolTraces && msg.toolTraces.length > 0 && !msg.streaming && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setToolsExpanded((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-caption font-medium text-muted-foreground hover:text-foreground transition-colors"
                >
                  <Wrench className="h-3 w-3 text-primary" />
                  <span>
                    {msg.toolTraces.length === 1
                      ? "1 consulta ao sistema"
                      : `${msg.toolTraces.length} consultas ao sistema`}
                  </span>
                  {toolsExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                </button>
                {toolsExpanded && (
                  <div className="flex flex-wrap gap-1.5">
                    {msg.toolTraces.map((t) => (
                      <ToolCallBadge
                        key={t.tool_call_id}
                        toolName={t.tool_name}
                        status={t.status}
                        resultPreview={t.result_preview}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {(isError || isInterrupted) && (
              <div
                role="alert"
                className={`rounded-2xl border p-3.5 space-y-2.5 ${
                  isError
                    ? "border-status-critical/30 bg-status-critical-soft/50 text-foreground"
                    : "border-status-warning/30 bg-status-warning-soft/50 text-foreground"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle
                    className={`h-4 w-4 shrink-0 mt-0.5 ${
                      isError ? "text-status-critical" : "text-status-warning"
                    }`}
                  />
                  <div className="min-w-0 flex-1 text-sm">{maskPiiText(cardsParsed.cleaned || raw)}</div>
                </div>
                {msg.retryPayload && onRetry && (
                  <div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 bg-card text-xs"
                      onClick={() => onRetry(msg.id, msg.retryPayload!)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Tentar novamente
                    </Button>
                  </div>
                )}
              </div>
            )}

            {!isError && !isInterrupted && cardsParsed.cleaned && (
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <MessageContent
                    content={cardsParsed.cleaned}
                    revealablePii={msg.revealablePii}
                    conversationId={conversationId}
                  />
                </div>
                {msg.streaming && <span className="inline-block h-4 w-2 rounded-sm bg-primary/60 animate-pulse" />}
              </div>
            )}

            {visibleInlineSurfaces.map((surface) => {
              const mergedSurface: A2UISurfaceState = surfaceDataOverrides[surface.surfaceId]
                ? { ...surface, dataModel: surfaceDataOverrides[surface.surfaceId] }
                : surface;
              return (
                <Suspense
                  key={surface.surfaceId}
                  fallback={<Skeleton className="h-28 w-full rounded-2xl" />}
                >
                  <A2UISurface
                    surface={mergedSurface}
                    conversationId={conversationId}
                    revealablePii={msg.revealablePii}
                    onUpdateData={(sid, path, value) =>
                      setSurfaceDataOverrides((prev) => ({
                        ...prev,
                        [sid]: setByPointer(prev[sid] ?? surface.dataModel, path, value),
                      }))
                    }
                    onDismiss={(sid) =>
                      setDismissedSurfaces((prev) => ({ ...prev, [sid]: true }))
                    }
                    onAction={(act) => {
                      if (act.actionName === "dismiss" || act.actionName === "close") {
                        setDismissedSurfaces((prev) => ({ ...prev, [act.surfaceId]: true }));
                        return;
                      }
                      if (onA2UIAction) {
                        onA2UIAction(act);
                      } else if (act.actionName === "open_path" && act.context?.openPath) {
                        navigate(normalizeAiPath(String(act.context.openPath)));
                      } else if (act.actionName === "send_prompt" && act.context?.prompt) {
                        onSendMessage(String(act.context.prompt));
                      }
                    }}
                    onOpenPath={(p) => navigate(normalizeAiPath(p))}
                  />
                </Suspense>
              );
            })}

            {fallbackBlocksToRender.map((b, idx) => (
              <ResultCards
                key={`${msg.id}_cards_${idx}`}
                block={b}
                revealablePii={msg.revealablePii}
                conversationId={conversationId}
                onOpen={(path) => navigate(normalizeAiPath(path))}
                onCopy={async (text) => {
                  try {
                    await navigator.clipboard.writeText(maskPiiText(text));
                    return true;
                  } catch {
                    toast.error("Não foi possível copiar");
                    return false;
                  }
                }}
                onAction={(prompt) => onSendMessage(prompt)}
              />
            ))}

            {actionsParsed.actions.map((a, idx) => {
              const aid = (a.action_id || a.id || "").trim();
              return (
                <ActionCard
                  key={`${msg.id}_${idx}`}
                  action={a}
                  revealablePii={msg.revealablePii}
                  wasExecuted={Boolean(aid && executedActionIds?.has(aid))}
                  isLoading={executingActionId === aid && aid !== ""}
                  onPrimary={(action, inputs) => onExecuteAction(action, inputs)}
                  onSecondary={(action) => {
                    onSetInput(action.prefill || "");
                    onFocusInput();
                  }}
                />
              );
            })}

            {!msg.streaming && !isError && !isInterrupted && (cardsParsed.cleaned || timeLabel) && (
              <div className="flex items-center gap-2 pt-0.5 opacity-80 transition-opacity group-hover:opacity-100">
                {timeLabel && <span className="text-caption text-muted-foreground">{timeLabel}</span>}
                {cardsParsed.cleaned && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleCopyAssistant()}
                    className="h-7 gap-1 px-2 text-caption text-muted-foreground hover:text-foreground"
                    title="Copiar resposta mascarada"
                    aria-label="Copiar resposta"
                  >
                    {copiedReply ? <Check className="h-3 w-3 text-status-ok" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedReply ? "Copiado" : "Copiar"}</span>
                  </Button>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="bg-primary text-primary-foreground rounded-2xl rounded-tr-sm px-4 py-2.5 shadow-sm">
              {maskPiiText(raw)}
            </div>
            {isOrphanedLastUserMessage && onRetry && raw.trim() && (
              <div className="flex items-center gap-2 text-caption text-muted-foreground">
                <span>Resposta anterior não concluída.</span>
                <button
                  type="button"
                  onClick={() => onRetry(msg.id, { kind: "prompt", text: raw })}
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reenviar
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
});
