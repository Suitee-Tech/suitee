import { Send, Square, Wand2 } from "lucide-react";
import type { RefObject } from "react";
import { Button } from "../../../ui/button";
import { Textarea } from "../../../ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../ui/tooltip";
import { SLASH_MENU_ID, slashOptionId, SlashMenu } from "../SlashMenu";
import type { SlashCommand } from "../slashCommands";

interface ChatInputProps {
  input: string;
  isTyping: boolean;
  isPage: boolean;
  open: boolean;
  slashOpen: boolean;
  slashQuery: string;
  slashCommands: SlashCommand[];
  slashActiveIndex: number;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onAbort: () => void;
  onSlashSelect: (cmd: SlashCommand) => void;
  onSlashTabComplete?: (cmd: SlashCommand) => void;
  onSlashIndexChange: (index: number | ((prev: number) => number)) => void;
  onSlashOpenChange: (open: boolean) => void;
}

export function ChatInput({
  input,
  isTyping,
  isPage,
  open,
  slashOpen,
  slashQuery,
  slashCommands,
  slashActiveIndex,
  inputRef,
  onInputChange,
  onSend,
  onAbort,
  onSlashSelect,
  onSlashTabComplete,
  onSlashIndexChange,
  onSlashOpenChange,
}: ChatInputProps) {
  const activeDescendant =
    slashOpen && slashCommands.length > 0 ? slashOptionId(Math.min(slashActiveIndex, slashCommands.length - 1)) : undefined;

  return (
    <div
      className={`border-t border-border bg-card p-3 sm:p-4 shrink-0 ${isPage ? "" : "transition-opacity duration-300"} ${
        open ? "opacity-100" : "opacity-0"
      }`}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (slashOpen) return;
          onSend();
        }}
        className="flex gap-2 relative max-w-3xl mx-auto"
      >
        <div className="relative flex-1">
          <SlashMenu
            open={slashOpen}
            query={slashQuery}
            commands={slashCommands}
            activeIndex={slashActiveIndex}
            onSelect={onSlashSelect}
          />
          <div className="flex items-end gap-1.5 rounded-2xl border border-border bg-muted/30 p-1.5 pl-2 transition-colors focus-within:border-primary/50 focus-within:bg-card focus-within:ring-2 focus-within:ring-primary/15">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={isTyping}
                  aria-label="Abrir comandos rápidos"
                  aria-expanded={slashOpen}
                  aria-controls={SLASH_MENU_ID}
                  onMouseDown={(e) => {
                    e.preventDefault();
                  }}
                  onClick={() => {
                    if (slashOpen) {
                      onSlashOpenChange(false);
                      if (input.trim() === "/") onInputChange("");
                    } else {
                      if (!input.startsWith("/")) {
                        onInputChange("/");
                      }
                      onSlashIndexChange(0);
                      onSlashOpenChange(true);
                    }
                    inputRef.current?.focus({ preventScroll: true });
                  }}
                  className={`h-8 w-8 rounded-full shrink-0 font-mono text-xs font-semibold transition-colors ${
                    slashOpen
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  /
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={6}>
                Comandos rápidos (/)
              </TooltipContent>
            </Tooltip>
            <Textarea
              ref={inputRef}
              rows={1}
              value={input}
              role="combobox"
              aria-label="Pergunte à Suitee Intelligence"
              aria-autocomplete="list"
              aria-expanded={slashOpen}
              aria-controls={slashOpen ? SLASH_MENU_ID : undefined}
              aria-activedescendant={activeDescendant}
              onChange={(e) => {
                const v = e.target.value;
                onInputChange(v);
                const openNow = v.startsWith("/");
                onSlashOpenChange(openNow);
                if (openNow) onSlashIndexChange(0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter" && !e.shiftKey && !slashOpen) {
                  e.preventDefault();
                  if (!input.trim()) {
                    onInputChange("");
                    return;
                  }
                  onSend();
                  return;
                }
                if (!slashOpen) return;
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  onSlashOpenChange(false);
                  return;
                }
                if (slashCommands.length === 0) {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    onSlashOpenChange(false);
                  }
                  return;
                }
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  onSlashIndexChange((i) => (i + 1) % slashCommands.length);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  onSlashIndexChange((i) => (i - 1 + slashCommands.length) % slashCommands.length);
                  return;
                }
                if (e.key === "Tab") {
                  e.preventDefault();
                  const cmd = slashCommands[slashActiveIndex] ?? slashCommands[0];
                  if (cmd) {
                    if (onSlashTabComplete) {
                      onSlashTabComplete(cmd);
                    } else {
                      onInputChange(cmd.template ?? `${cmd.label} `);
                      onSlashOpenChange(false);
                    }
                  }
                  return;
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  const cmd = slashCommands[slashActiveIndex] ?? slashCommands[0];
                  if (cmd) onSlashSelect(cmd);
                }
              }}
              placeholder="Pergunte ou digite / para comandos..."
              className="min-h-[36px] max-h-[160px] flex-1 resize-none border-0 bg-transparent px-0 py-1.5 text-sm shadow-none outline-none focus-visible:ring-0 placeholder:text-muted-foreground/70 overflow-y-auto"
            />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type={isTyping ? "button" : "submit"}
                  size="icon"
                  className={`h-9 w-9 rounded-full shrink-0 transition-all ${
                    isTyping
                      ? "bg-destructive text-destructive-foreground shadow-sm hover:scale-105"
                      : input.trim() && !slashOpen
                        ? "bg-primary text-primary-foreground shadow-sm hover:scale-105"
                        : "bg-muted text-muted-foreground"
                  }`}
                  disabled={isTyping ? false : !input.trim() || slashOpen}
                  onClick={() => {
                    if (!isTyping) return;
                    onAbort();
                  }}
                  title={isTyping ? "Parar geração" : "Enviar"}
                  aria-label={isTyping ? "Parar geração" : "Enviar"}
                >
                  {isTyping ? <Square className="h-4 w-4" /> : <Send className="h-4 w-4 ml-0.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={6}>
                {isTyping ? "Parar geração" : "Enviar"}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
      </form>
      <div className="mt-2 hidden text-center text-caption text-muted-foreground/70 md:block">
        Enter para enviar · Shift+Enter para nova linha
      </div>
      <div className="mt-2.5 flex items-center justify-center gap-1.5 text-center text-caption text-muted-foreground/75">
        <Wand2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>A inteligência pode cometer erros. Verifique informações importantes.</span>
      </div>
    </div>
  );
}
