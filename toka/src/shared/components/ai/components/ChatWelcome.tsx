import { Sparkles, List, BarChart3, Filter, Plus, Wrench, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "../../../ui/button";
import { SuiteeIntelligenceMark } from "../SuiteeIntelligenceMark";
import { toolLabel } from "./chatConstants";

interface Suggestion {
  label: string;
  prompt: string;
}

interface ChatWelcomeProps {
  greetingName: string;
  contextLabel: string;
  isConnected: boolean | null;
  availableToolNames: string[];
  screenShortcutTools: string[];
  toolsError: string | null;
  suggestions: Suggestion[];
  isLoadingSuggestions: boolean;
  showAllTools: boolean;
  onToggleShowAllTools: () => void;
  onSuggestionClick: (prompt: string) => void;
  onToolClick: (toolName: string) => void;
}

function getSuggestionIcon(label: string) {
  const l = (label || "").toLowerCase();
  if (l.includes("listar") || l.includes("mostrar")) return List;
  if (l.includes("resumir") || l.includes("analisar")) return BarChart3;
  if (l.includes("filtrar")) return Filter;
  if (l.includes("criar") || l.includes("novo")) return Plus;
  return Sparkles;
}

export function ChatWelcome({
  greetingName,
  contextLabel,
  isConnected,
  availableToolNames,
  screenShortcutTools,
  toolsError,
  suggestions,
  isLoadingSuggestions,
  showAllTools,
  onToggleShowAllTools,
  onSuggestionClick,
  onToolClick,
}: ChatWelcomeProps) {
  return (
    <>
      {(isLoadingSuggestions || suggestions.length > 0) && (
        <div className="mx-auto w-full max-w-lg rounded-2xl border border-border/60 bg-background/60 p-4 space-y-2 backdrop-blur-sm">
          <div className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <SuiteeIntelligenceMark size="md" live />
            <div>Olá, {greetingName}. Como posso ajudar?</div>
          </div>
          <div className="text-sm text-muted-foreground">
            Você está em <span className="font-medium text-foreground">{contextLabel}</span>.
          </div>
          <div className="text-caption text-muted-foreground/70">Ctrl/⌘ J abrir · / comandos · Esc fechar</div>
          <div className="flex flex-wrap gap-2 pt-2">
            {isLoadingSuggestions && <div className="text-xs text-muted-foreground">Carregando…</div>}
            {!isLoadingSuggestions &&
              suggestions.map((s) => {
                const Icon = getSuggestionIcon(s.label);
                return (
                  <Button
                    key={s.label}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-full gap-1.5"
                    onClick={() => onSuggestionClick(s.prompt)}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{s.label}</span>
                  </Button>
                );
              })}
          </div>
        </div>
      )}

      {isConnected !== null && (
        <div className="rounded-2xl border border-border/60 bg-background/60 backdrop-blur-sm p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Wrench className="h-4 w-4 text-primary shrink-0" />
              <span className="text-xs font-bold text-foreground uppercase tracking-wide">Ferramentas do sistema</span>
              {availableToolNames.length > 0 && (
                <span className="text-caption text-muted-foreground tabular-nums">{availableToolNames.length}</span>
              )}
            </div>
            {screenShortcutTools.length > 6 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 gap-0.5 text-caption text-muted-foreground"
                onClick={onToggleShowAllTools}
              >
                {showAllTools ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                {showAllTools ? "Ver menos" : "Ver todas"}
              </Button>
            )}
          </div>
          {isConnected === false ? (
            <div className="space-y-1">
              <p className="text-xs text-status-warning font-medium">
                O servidor de ferramentas (MCP) não está acessível agora. O chat funciona, mas ações com dados do
                sistema estão indisponíveis.
              </p>
              {toolsError && <p className="text-caption text-muted-foreground break-words">{toolsError}</p>}
            </div>
          ) : screenShortcutTools.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nenhuma ferramenta para esta tela — peça em linguagem natural que o assistente resolve.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {(showAllTools ? screenShortcutTools : screenShortcutTools.slice(0, 6)).map((name) => (
                <Button
                  key={name}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-full gap-1.5 h-7 px-2.5 text-xs"
                  onClick={() => onToolClick(name)}
                  title={`Usar ferramenta ${name}`}
                >
                  <Wrench className="h-3 w-3 text-primary" />
                  <span>{toolLabel(name)}</span>
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
