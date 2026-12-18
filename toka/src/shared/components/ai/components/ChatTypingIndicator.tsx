import { ToolCallBadge } from "../ToolCallBadge";
import { SuiteeIntelligenceMark } from "../SuiteeIntelligenceMark";
import type { ToolEvent } from "../../../services/ai.service";

interface ChatTypingIndicatorProps {
  activeTools: ToolEvent[];
}

export function ChatTypingIndicator({ activeTools }: ChatTypingIndicatorProps) {
  const hasLoadingTool = activeTools.some((t) => t.status === "loading");
  const statusLabel = hasLoadingTool ? "Consultando dados do sistema…" : "Gerando resposta…";

  return (
    <div className="flex gap-3 sm:gap-4" role="status" aria-label={statusLabel}>
      <SuiteeIntelligenceMark size="md" live pulse="always" fluid />
      <div className="pt-1.5 text-sm space-y-2 min-w-0">
        {activeTools.length > 0 && (
          <div className="flex flex-wrap gap-2 max-w-full overflow-hidden">
            {activeTools.map((t) => (
              <ToolCallBadge
                key={t.tool_call_id}
                toolName={t.tool_name}
                status={t.status}
                resultPreview={t.result_preview}
              />
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 text-caption text-muted-foreground">
          <div className="flex gap-1 items-center" aria-hidden="true">
            <span className="h-1.5 w-1.5 bg-primary/60 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
            <span className="h-1.5 w-1.5 bg-primary/60 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
            <span className="h-1.5 w-1.5 bg-primary/60 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
          </div>
          <span>{statusLabel}</span>
        </div>
      </div>
    </div>
  );
}
