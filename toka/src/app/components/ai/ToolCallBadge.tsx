import { Check, Loader2 } from 'lucide-react';

type Props = {
  toolName: string;
  status: 'loading' | 'done';
  resultPreview?: string;
};

const labelForTool = (toolName: string) => {
  const base = toolName.replace(/_/g, ' ');
  return base.length ? base : 'Executando';
};

export function ToolCallBadge({ toolName, status, resultPreview }: Props) {
  const label = labelForTool(toolName);
  const doneText = resultPreview ? `✅ ${resultPreview}` : '✅ Concluído';
  const loadingText = `🔍 ${label}…`;

  return (
    <div className="inline-flex items-center gap-2 text-xs rounded-full px-3 py-1 bg-primary/10 border border-primary/20 text-primary">
      {status === 'loading' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
      <span className="whitespace-nowrap">{status === 'loading' ? loadingText : doneText}</span>
    </div>
  );
}

