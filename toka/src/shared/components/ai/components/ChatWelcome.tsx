import { Sparkles, List, BarChart3, Filter, Plus, AlertCircle } from "lucide-react";
import { Button } from "../../../ui/button";
import { Skeleton } from "../../../ui/skeleton";
import { SuiteeIntelligenceMark } from "../SuiteeIntelligenceMark";
import { PlanActionButton } from "../../subscription/PlanActionButton";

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
  toolsError: string | null;
  suggestions: Suggestion[];
  isLoadingSuggestions: boolean;
  onSuggestionClick: (prompt: string) => void;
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
  toolsError,
  suggestions,
  isLoadingSuggestions,
  onSuggestionClick,
}: ChatWelcomeProps) {
  const showUnavailableNotice = mcpPlanLocked || isConnected === false;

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

      {showUnavailableNotice && (
        <div className="mx-auto w-full max-w-lg rounded-2xl border border-status-warning/30 bg-status-warning-soft/40 p-3.5 space-y-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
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
            ) : (
              <div className="space-y-1">
                <p className="text-xs font-medium text-status-warning">
                  O servidor de ferramentas (MCP) não está acessível agora. O chat funciona, mas ações com dados do
                  sistema estão indisponíveis.
                </p>
                {toolsError && <p className="text-caption text-muted-foreground break-words">{toolsError}</p>}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
