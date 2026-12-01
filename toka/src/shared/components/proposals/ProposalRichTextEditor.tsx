import { useId, useRef, useState, type ClipboardEvent } from "react";
import { Bold, Eye, Heading3, Italic, List, ListOrdered, Pencil, Quote } from "lucide-react";
import { clsx } from "clsx";
import { ProposalNotesContent } from "./ProposalNotesContent";
import { htmlToProposalMarkdown } from "./proposalNotes";

export interface ProposalRichTextEditorProps {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  label?: string;
  placeholder?: string;
}

type FormatAction = "bold" | "italic" | "heading" | "bullet" | "ordered" | "quote";

export function ProposalRichTextEditor({
  value,
  onChange,
  disabled = false,
  label = "Condições e observações",
  placeholder = "Descreva valores, sinal, prazos, documentação e condições comerciais...",
}: ProposalRichTextEditorProps) {
  const inputId = useId();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mode, setMode] = useState<"edit" | "preview">("edit");

  const applyFormat = (action: FormatAction) => {
    if (disabled) return;
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const selected = value.slice(start, end);

    let replacement = selected;
    let cursorOffsetStart = 0;
    let cursorOffsetEnd = 0;

    if (action === "bold") {
      const inner = selected || "texto em destaque";
      replacement = `**${inner}**`;
      cursorOffsetStart = 2;
      cursorOffsetEnd = 2 + inner.length;
    } else if (action === "italic") {
      const inner = selected || "texto em itálico";
      replacement = `*${inner}*`;
      cursorOffsetStart = 1;
      cursorOffsetEnd = 1 + inner.length;
    } else if (action === "heading") {
      const inner = selected || "Cláusula / Condição";
      const prefix = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
      replacement = `${prefix}### ${inner}`;
      cursorOffsetStart = prefix.length + 4;
      cursorOffsetEnd = prefix.length + 4 + inner.length;
    } else if (action === "bullet") {
      const lines = (selected || "Item da condição").split("\n");
      const prefix = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
      replacement = `${prefix}${lines.map((l) => (l.startsWith("- ") ? l : `- ${l}`)).join("\n")}`;
      cursorOffsetStart = replacement.length;
      cursorOffsetEnd = replacement.length;
    } else if (action === "ordered") {
      const lines = (selected || "Primeira condição").split("\n");
      const prefix = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
      replacement = `${prefix}${lines.map((l, idx) => (/^\d+\.\s/.test(l) ? l : `${idx + 1}. ${l}`)).join("\n")}`;
      cursorOffsetStart = replacement.length;
      cursorOffsetEnd = replacement.length;
    } else if (action === "quote") {
      const lines = (selected || "Observação importante").split("\n");
      const prefix = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
      replacement = `${prefix}${lines.map((l) => (l.startsWith("> ") ? l : `> ${l}`)).join("\n")}`;
      cursorOffsetStart = replacement.length;
      cursorOffsetEnd = replacement.length;
    }

    const next = value.slice(0, start) + replacement + value.slice(end);
    onChange(next);
    setMode("edit");

    requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.focus();
      target.setSelectionRange(start + cursorOffsetStart, start + cursorOffsetEnd);
    });
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (disabled) return;
    const html = event.clipboardData?.getData("text/html");
    if (!html) return;
    const converted = htmlToProposalMarkdown(html);
    if (!converted) return;

    event.preventDefault();
    const target = event.currentTarget;
    const start = target.selectionStart ?? value.length;
    const end = target.selectionEnd ?? value.length;
    const next = value.slice(0, start) + converted + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      target.setSelectionRange(start + converted.length, start + converted.length);
    });
  };

  const toolbarButtons: Array<{ action: FormatAction; label: string; icon: typeof Bold }> = [
    { action: "bold", label: "Negrito", icon: Bold },
    { action: "italic", label: "Itálico", icon: Italic },
    { action: "heading", label: "Subtítulo", icon: Heading3 },
    { action: "bullet", label: "Lista com marcadores", icon: List },
    { action: "ordered", label: "Lista numerada", icon: ListOrdered },
    { action: "quote", label: "Destaque", icon: Quote },
  ];

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1">
        <label htmlFor={inputId} className="text-xs font-medium text-foreground">
          {label}
        </label>
        <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-micro font-semibold">
          <button
            type="button"
            onClick={() => setMode("edit")}
            className={clsx(
              "inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors cursor-pointer",
              mode === "edit" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Pencil className="w-3 h-3" aria-hidden="true" /> Escrever
          </button>
          <button
            type="button"
            onClick={() => setMode("preview")}
            className={clsx(
              "inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors cursor-pointer",
              mode === "preview" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Eye className="w-3 h-3" aria-hidden="true" /> Visualizar
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card overflow-hidden focus-within:ring-2 focus-within:ring-primary">
        <div
          className="px-2 py-1.5 border-b border-border bg-muted/50 flex flex-wrap items-center gap-1"
          role="toolbar"
          aria-label="Formatação do texto da proposta"
        >
          {toolbarButtons.map(({ action, label: btnLabel, icon: Icon }) => (
            <button
              key={action}
              type="button"
              disabled={disabled}
              aria-label={btnLabel}
              title={btnLabel}
              onClick={() => applyFormat(action)}
              className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ))}
          <span className="ml-auto hidden sm:inline text-micro text-muted-foreground pr-1">
            Cola formatação do Word / Docs automaticamente
          </span>
        </div>

        {mode === "edit" ? (
          <textarea
            id={inputId}
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onPaste={handlePaste}
            disabled={disabled}
            rows={6}
            placeholder={placeholder}
            className="w-full px-3 py-2.5 bg-card text-sm text-foreground focus:outline-none resize-y min-h-[140px] leading-relaxed"
          />
        ) : (
          <div className="p-3 min-h-[140px] max-h-72 overflow-y-auto bg-card">
            {value.trim() ? (
              <ProposalNotesContent notes={value} />
            ) : (
              <p className="text-xs text-muted-foreground italic">
                Nada escrito ainda para pré-visualizar.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
