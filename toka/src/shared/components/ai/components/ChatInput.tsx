import { Send, Square } from "lucide-react";
import { Wand2 } from "lucide-react";
import { Button } from "../../../ui/button";
import { Textarea } from "../../../ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../ui/tooltip";
import { SlashMenu } from "../SlashMenu";
import type { SlashCommand } from "../slashCommands";
import type { RefObject } from "react";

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
  onSlashIndexChange,
  onSlashOpenChange,
}: ChatInputProps) {
  return (
    <div
      className={`border-t border-border/50 p-4 bg-background shrink-0 ${isPage ? "" : "transition-opacity duration-700"} ${
        open ? "opacity-100 delay-300" : "opacity-0 delay-0"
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
          <Textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => {
              const v = e.target.value;
              onInputChange(v);
              const openNow = v.startsWith("/");
              onSlashOpenChange(openNow);
              if (openNow) onSlashIndexChange(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !slashOpen) {
                e.preventDefault();
                onSend();
                return;
              }
              if (!slashOpen) return;
              if (e.key === "Escape") {
                e.stopPropagation();
                onSlashOpenChange(false);
                return;
              }
              if (slashCommands.length === 0) return;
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
              if (e.key === "Enter") {
                e.preventDefault();
                const cmd = slashCommands[slashActiveIndex] ?? slashCommands[0];
                if (cmd) onSlashSelect(cmd);
              }
            }}
            placeholder="Pergunte à Suitee Intelligence..."
            className="w-full rounded-3xl border border-border/50 bg-muted/30 pl-5 pr-12 py-3.5 text-sm outline-none transition-all focus:border-primary/50 focus:bg-background focus:ring-4 focus:ring-primary/10 shadow-sm placeholder:text-muted-foreground/70 max-h-[160px] overflow-y-auto"
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type={isTyping ? "button" : "submit"}
                size="icon"
                className={`absolute right-1.5 top-1.5 h-9 w-9 rounded-full shrink-0 transition-all ${
                  isTyping
                    ? "bg-destructive text-destructive-foreground shadow-md hover:scale-105"
                    : input.trim() && !slashOpen
                      ? "bg-primary text-primary-foreground shadow-md hover:scale-105"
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
      </form>
      <div className="mt-2 text-center text-caption text-muted-foreground/60 dark:text-muted-foreground/80">
        Enter para enviar · Shift+Enter para nova linha
      </div>
      <div className="mt-3 text-center text-caption text-muted-foreground/70 flex items-center justify-center gap-1.5">
        <Wand2 className="w-3 h-3" />
        A inteligência pode cometer erros. Verifique informações importantes.
      </div>
    </div>
  );
}
