import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { UserAvatar } from "../../UserAvatar";
import { SuiteeIntelligenceMark } from "../SuiteeIntelligenceMark";
import { MessageContent } from "../MessageContent";
import { ResultCards } from "../ResultCards";
import { ActionCard, type SuiteeAction } from "../ActionCard";
import { parseSuiteeActions, parseSuiteeCards, getRenderableAssistantContent } from "./chatParsers";
import { normalizeAiPath } from "../../../utils/aiPaths";
import { maskPiiText } from "../../../utils/pii-mask";
import { Button } from "../../../ui/button";
import type { A2UISurfaceEnvelope, RevealablePII } from "../../../services/ai.service";
import {
  setByPointer,
  type A2UIActionDispatch,
  type A2UISurfaceState,
} from "../a2ui/protocol";
import {
  buildA2UISurfacesFromEnvelopes,
  parseSuiteeA2UIFences,
  suiteeCardsToA2UIEnvelopes,
} from "../a2ui/adapter";

const A2UISurface = lazy(() =>
  import("../a2ui/A2UISurface").then((m) => ({ default: m.A2UISurface })),
);

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  streaming?: boolean;
  revealablePii?: RevealablePII[];
  a2uiEnvelopes?: A2UISurfaceEnvelope[];
}

interface ChatMessageItemProps {
  msg: Message;
  conversationId?: string | null;
  userName: string;
  avatarUrl?: string;
  executingActionId: string | null;
  a2uiEnabled?: boolean;
  onSendMessage: (prompt: string) => void;
  onExecuteAction: (action: SuiteeAction, inputs: Record<string, unknown>) => void;
  onA2UIAction?: (action: A2UIActionDispatch) => void;
  onSetInput: (value: string) => void;
  onFocusInput: () => void;
}

export function ChatMessageItem({
  msg,
  conversationId,
  userName,
  avatarUrl,
  executingActionId,
  a2uiEnabled = true,
  onSendMessage,
  onExecuteAction,
  onA2UIAction,
  onSetInput,
  onFocusInput,
}: ChatMessageItemProps) {
  const navigate = useNavigate();
  const [copiedReply, setCopiedReply] = useState(false);
  const [surfaceDataOverrides, setSurfaceDataOverrides] = useState<
    Record<string, Record<string, unknown>>
  >({});
  const [dismissedSurfaces, setDismissedSurfaces] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setSurfaceDataOverrides({});
    setDismissedSurfaces({});
  }, [msg.id]);

  const raw =
    msg.role === "assistant"
      ? getRenderableAssistantContent(msg.content, msg.streaming)
      : (msg.content ?? "");

  const actionsParsed =
    msg.role === "assistant" && !msg.streaming
      ? parseSuiteeActions(raw)
      : { cleaned: raw, actions: [] as SuiteeAction[] };

  const a2uiFencesParsed =
    msg.role === "assistant" && !msg.streaming
      ? parseSuiteeA2UIFences(actionsParsed.cleaned, `msg-${msg.id}`)
      : { cleaned: actionsParsed.cleaned, envelopes: [] as A2UISurfaceEnvelope[] };

  const cardsParsed =
    msg.role === "assistant" && !msg.streaming
      ? parseSuiteeCards(a2uiFencesParsed.cleaned)
      : {
          cleaned: a2uiFencesParsed.cleaned,
          blocks: [] as ReturnType<typeof parseSuiteeCards>["blocks"],
        };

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

  const visibleInlineSurfaces = inlineA2UISurfaces.filter((s) => !dismissedSurfaces[s.surfaceId]);
  const showFallbackCards = !a2uiEnabled || inlineA2UISurfaces.length === 0;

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
    cardsParsed.blocks.length === 0 &&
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
        <SuiteeIntelligenceMark size="md" pulse="hover" overlay className="shadow-sm" />
      )}
      <div
        className={`max-w-[92%] sm:max-w-[85%] text-sm leading-relaxed ${
          msg.role === "user"
            ? "bg-primary text-primary-foreground rounded-2xl rounded-tr-sm px-5 py-3 shadow-sm"
            : "text-foreground pt-1 flex-1 min-w-0"
        }`}
      >
        {msg.role === "assistant" ? (
          <div className="space-y-3">
            {cardsParsed.cleaned && (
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
                  fallback={<div className="text-xs text-muted-foreground">Carregando painel…</div>}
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

            {showFallbackCards &&
              cardsParsed.blocks.map((b, idx) => (
                <ResultCards
                  key={`${msg.id}_cards_${idx}`}
                  block={b}
                  revealablePii={msg.revealablePii}
                  conversationId={conversationId}
                  onOpen={(path) => navigate(normalizeAiPath(path))}
                  onCopy={async (text) => {
                    try {
                      await navigator.clipboard.writeText(maskPiiText(text));
                      toast.success("Copiado");
                    } catch {
                      toast.error("Não foi possível copiar");
                    }
                  }}
                  onAction={(prompt) => onSendMessage(prompt)}
                />
              ))}

            {actionsParsed.actions.map((a, idx) => (
              <ActionCard
                key={`${msg.id}_${idx}`}
                action={a}
                isLoading={executingActionId === (a.action_id || a.id || "")}
                onPrimary={(action, inputs) => onExecuteAction(action, inputs)}
                onSecondary={(action) => {
                  onSetInput(action.prefill || "");
                  onFocusInput();
                }}
              />
            ))}

            {!msg.streaming && (cardsParsed.cleaned || timeLabel) && (
              <div className="flex items-center gap-2 pt-0.5 opacity-80 transition-opacity group-hover:opacity-100">
                {timeLabel && <span className="text-caption text-muted-foreground">{timeLabel}</span>}
                {cardsParsed.cleaned && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleCopyAssistant()}
                    className="h-6 gap-1 px-1.5 text-caption text-muted-foreground hover:text-foreground"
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
          maskPiiText(raw)
        )}
      </div>
    </div>
  );
}
