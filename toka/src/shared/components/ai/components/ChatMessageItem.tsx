import { UserAvatar } from "../../UserAvatar";
import { SuiteeIntelligenceMark } from "../SuiteeIntelligenceMark";
import { MessageContent } from "../MessageContent";
import { ResultCards } from "../ResultCards";
import { ActionCard } from "../ActionCard";
import { parseSuiteeActions, parseSuiteeCards, getRenderableAssistantContent } from "./chatParsers";
import { normalizeAiPath } from "../../../utils/aiPaths";
import { toast } from "sonner";
import { useNavigate } from "react-router";
import type { SuiteeAction } from "../ActionCard";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  streaming?: boolean;
}

interface ChatMessageItemProps {
  msg: Message;
  userName: string;
  avatarUrl?: string;
  executingActionId: string | null;
  onSendMessage: (prompt: string) => void;
  onExecuteAction: (action: SuiteeAction, inputs: Record<string, unknown>) => void;
  onSetInput: (value: string) => void;
  onFocusInput: () => void;
}

export function ChatMessageItem({
  msg,
  userName,
  avatarUrl,
  executingActionId,
  onSendMessage,
  onExecuteAction,
  onSetInput,
  onFocusInput,
}: ChatMessageItemProps) {
  const navigate = useNavigate();

  const raw =
    msg.role === "assistant"
      ? getRenderableAssistantContent(msg.content, msg.streaming)
      : (msg.content ?? "");

  const actionsParsed =
    msg.role === "assistant" && !msg.streaming
      ? parseSuiteeActions(raw)
      : { cleaned: raw, actions: [] as SuiteeAction[] };

  const cardsParsed =
    msg.role === "assistant" && !msg.streaming
      ? parseSuiteeCards(actionsParsed.cleaned)
      : { cleaned: actionsParsed.cleaned, blocks: [] as ReturnType<typeof parseSuiteeCards>["blocks"] };

  if (
    msg.role === "assistant" &&
    !msg.streaming &&
    !cardsParsed.cleaned &&
    actionsParsed.actions.length === 0 &&
    cardsParsed.blocks.length === 0
  ) {
    return null;
  }

  return (
    <div className={`flex gap-3 sm:gap-4 ${msg.role === "user" ? "flex-row-reverse" : "flex-row"}`}>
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
            : "text-foreground pt-1"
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
                onOpen={(path) => navigate(normalizeAiPath(path))}
                onCopy={async (text) => {
                  try {
                    await navigator.clipboard.writeText(text);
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
          </div>
        ) : (
          msg.content
        )}
      </div>
    </div>
  );
}
