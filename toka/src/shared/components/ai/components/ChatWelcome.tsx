import { Sparkles, List, BarChart3, Filter, Plus, Wrench, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "../../../ui/button";
import { Skeleton } from "../../../ui/skeleton";
import { SuiteeIntelligenceMark } from "../SuiteeIntelligenceMark";
import { PlanActionButton } from "../../subscription/PlanActionButton";
import { toolLabel } from "./chatConstants";

interface Suggestion {
  label: string;
  prompt: string;
}

interface ChatWelcomeProps {
  greetingName: string;
  contextLabel: string;
  isPage?: boolean;
  isConnected: boolean | null;
  aiPlanLocked?: boolean;
  mcpPlanLocked?: boolean;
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
  isPage = false,
  isConnected,
  aiPlanLocked = false,
  mcpPlanLocked = false,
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
    <div className="space-y-4">
      <div className="mx-auto w-full max-w-lg rounded-2xl border border-border bg-card p-4 shadow-token-sm space-y-2.5">
        <div className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-foreground">
          <SuiteeIntelligenceMark size="md" live fluid />
          <div>Olá, {greetingName}. Como posso ajudar?</div>
        </div>
        <div className="text-sm text-muted-foreground">
          Você está em <span className="font-medium text-foreground">{contextLabel}</span>.
        </div>
        <div className="hidden text-caption text-muted-foreground/75 md:block">
          {isPage ? "/ comandos" : "Ctrl/⌘ J abrir · / comandos · Esc fechar"}
        </div>
        {(isLoadingSuggestions || suggestions.length > 0) && (
          <div
            className="flex flex-wrap gap-2 pt-1.5"
            aria-busy={isLoadingSuggestions ? "true" : undefined}
            aria-label={isLoadingSuggestions ? "Carregando sugestões" : undefined}
          >
            {isLoadingSuggestions ? (
              <>
                <Skeleton className="h-8 w-28 rounded-full bg-muted/80" />
                <Skeleton className="h-8 w-32 rounded-full bg-muted/80" />
                <Skeleton className="h-8 w-24 rounded-full bg-muted/80" />
              </>
            ) : (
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
              })
            )}
          </div>
        )}
      </div>

      {isConnected !== null && (
        <div className="rounded-2xl border border-border bg-card p-4 shadow-token-sm space-y-2.5">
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
                className="h-7 gap-0.5 px-2 text-caption text-muted-foreground"
                onClick={onToggleShowAllTools}
              >
                {showAllTools ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                {showAllTools ? "Ver menos" : "Ver todas"}
              </Button>
            )}
          </div>
          {mcpPlanLocked ? (
            <div className="space-y-2">
              <p className="text-xs font-medium text-status-warning">
                {aiPlanLocked
                  ? "A Suitee IA e as ferramentas de automação (MCP) fazem parte do plano Pro."
                  : "As ferramentas de sistema e automação (MCP) fazem parte do plano Pro. O chat consultivo segue disponível."}
              </p>
              <PlanActionButton size="sm" variant="outline">
                Conhecer plano Pro
              </PlanActionButton>
            </div>
          ) : isConnected === false ? (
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
                  <Wrench className="h-3 w-3 text-primary shrink-0" />
                  <span>{toolLabel(name)}</span>
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
