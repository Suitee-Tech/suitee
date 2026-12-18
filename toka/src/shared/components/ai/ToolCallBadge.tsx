import { Check, Loader2 } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip';
import { maskPiiText } from '../../utils/pii-mask';
import { toolLabel, translateFieldLabelPtBR, translateStatusTokenPtBR, translateToolMessagePtBR } from './components/chatConstants';

function formatToolPreviewObjectPtBR(obj: Record<string, unknown>): string {
  return Object.entries(obj)
    .map(([k, v]) => {
      const label = translateFieldLabelPtBR(k);
      let display: string;
      if (v === null || v === undefined) {
        display = "—";
      } else if (typeof v === "boolean") {
        display = v ? "Sim" : "Não";
      } else if (typeof v === "string") {
        const tok = translateStatusTokenPtBR(v);
        display = maskPiiText(tok !== v ? tok : translateToolMessagePtBR(v));
      } else if (Array.isArray(v)) {
        display = `${v.length} ${v.length === 1 ? "item" : "itens"}`;
      } else {
        display = maskPiiText(translateToolMessagePtBR(JSON.stringify(v)));
      }
      return `${label}: ${display}`;
    })
    .join("\n");
}

type Props = {
  toolName: string;
  status: 'loading' | 'done';
  resultPreview?: string;
};

export function ToolCallBadge({ toolName, status, resultPreview }: Props) {
  const label = toolLabel(toolName) || 'Executando';
  const loadingText = `${label}…`;

  const previewText = (() => {
    const raw = maskPiiText((resultPreview || '').trim());
    if (!raw) return '';
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && typeof (parsed as any).message === 'string') {
        return translateToolMessagePtBR(maskPiiText((parsed as any).message));
      }
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return formatToolPreviewObjectPtBR(parsed as Record<string, unknown>);
      }
      return translateToolMessagePtBR(JSON.stringify(parsed, null, 2));
    } catch {
      return translateToolMessagePtBR(raw);
    }
  })();

  const badge = (
    <div className="inline-flex items-center gap-2 text-xs rounded-full px-3 py-1 bg-primary/10 border border-primary/20 text-primary max-w-full min-w-0">
      {status === 'loading' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
      <span className="min-w-0 truncate">{status === 'loading' ? loadingText : label}</span>
    </div>
  );

  if (!previewText || status !== 'done') return badge;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent
        side="top"
        sideOffset={8}
        className="bg-popover text-popover-foreground border border-border/60 shadow-lg max-w-[min(420px,calc(100vw-2rem))]"
      >
        <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed">{previewText}</pre>
      </TooltipContent>
    </Tooltip>
  );
}

