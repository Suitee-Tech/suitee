import { useEffect, useRef } from "react";
import type { SlashCommand } from "./slashCommands";

export const SLASH_MENU_ID = "suitee-ai-slash-menu";

export function slashOptionId(idx: number): string {
  return `suitee-ai-slash-opt-${idx}`;
}

interface SlashMenuProps {
  open: boolean;
  query: string;
  commands: SlashCommand[];
  activeIndex: number;
  onSelect: (cmd: SlashCommand) => void;
}

export function SlashMenu({ open, query, commands, activeIndex, onSelect }: SlashMenuProps) {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    const el = itemRefs.current[activeIndex];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [open, activeIndex]);

  if (!open) return null;

  return (
    <div className="absolute bottom-full left-0 right-0 mb-2 z-50 rounded-xl border border-border bg-popover text-popover-foreground shadow-lg overflow-hidden">
      <div className="px-3 py-1.5 text-caption font-medium text-muted-foreground border-b border-border/50">
        Comandos
      </div>
      <div
        id={SLASH_MENU_ID}
        role="listbox"
        aria-label="Comandos rápidos"
        className="max-h-60 sm:max-h-72 overflow-y-auto p-1"
      >
        {commands.length === 0 ? (
          <div className="py-5 text-center text-sm text-muted-foreground">
            Nenhum comando para “{query}”.
          </div>
        ) : (
          commands.map((c, idx) => {
            const isSelected = idx === activeIndex;
            return (
              <button
                key={c.command}
                ref={(node) => {
                  itemRefs.current[idx] = node;
                }}
                type="button"
                id={slashOptionId(idx)}
                role="option"
                aria-selected={isSelected}
                tabIndex={-1}
                onMouseDown={(e) => {
                  // Mantém o foco no textarea até selecionar a opção.
                  e.preventDefault();
                }}
                onClick={() => onSelect(c)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                  isSelected
                    ? "bg-accent text-accent-foreground"
                    : "hover:bg-accent/60 hover:text-accent-foreground"
                }`}
              >
                <span className="font-mono text-label shrink-0">{c.label}</span>
                <span className="text-xs text-muted-foreground truncate">{c.description}</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
