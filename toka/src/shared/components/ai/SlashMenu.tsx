import { useEffect, useRef } from "react";
import type { SlashCommand, SlashCommandCategory } from "./slashCommands";

export const SLASH_MENU_ID = "suitee-ai-slash-menu";

export function slashOptionId(idx: number): string {
  return `suitee-ai-slash-opt-${idx}`;
}

const CATEGORY_BADGE_CLASSES: Record<SlashCommandCategory, string> = {
  Contexto: "bg-primary/10 text-primary",
  Consultas: "bg-muted text-muted-foreground",
  Ações: "bg-status-info/15 text-foreground",
  Ajuda: "bg-muted text-muted-foreground",
};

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
      <div className="flex items-center justify-between px-3 py-1.5 text-caption font-medium text-muted-foreground border-b border-border/50">
        <span>Comandos</span>
        <span className="hidden sm:inline text-caption font-normal text-muted-foreground/80">
          {commands.length} {commands.length === 1 ? "opção" : "opções"}
        </span>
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
            const category = c.category;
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
                className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-accent text-accent-foreground"
                    : "hover:bg-accent/60 hover:text-accent-foreground"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2 shrink-0">
                  <span className="font-mono text-label shrink-0">{c.label}</span>
                  {category && (
                    <span
                      className={`hidden sm:inline-flex items-center rounded-md px-1.5 py-0.5 text-caption font-medium leading-none ${CATEGORY_BADGE_CLASSES[category]}`}
                    >
                      {category}
                    </span>
                  )}
                </div>
                <span className="text-xs text-muted-foreground truncate">{c.description}</span>
              </button>
            );
          })
        )}
      </div>
      <div className="hidden sm:flex items-center justify-between border-t border-border/50 bg-muted/25 px-3 py-1 text-caption text-muted-foreground/80">
        <span>↑↓ navegar · Tab preencher · Enter executar</span>
        <span>Esc fechar</span>
      </div>
    </div>
  );
}
