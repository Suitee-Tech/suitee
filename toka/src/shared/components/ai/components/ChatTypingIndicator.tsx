import { ToolCallBadge } from "../ToolCallBadge";
import { SuiteeIntelligenceMark } from "../SuiteeIntelligenceMark";
import type { ToolEvent } from "../../../services/ai.service";

interface ChatTypingIndicatorProps {
  activeTools: ToolEvent[];
}

export function ChatTypingIndicator({ activeTools }: ChatTypingIndicatorProps) {
  return (
    <div className="flex gap-4">
      <SuiteeIntelligenceMark size="md" live pulse="always" />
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
  );
}
