import { ArrowLeft, RefreshCw, Clock, Plus, Minimize2, Maximize2, X } from "lucide-react";
import { Button } from "../../../ui/button";
import { SuiteeIntelligenceMark } from "../SuiteeIntelligenceMark";
import { PremiumFeatureBadge } from "../../subscription/PremiumFeatureBadge";

interface ChatHeaderProps {
  isConnected: boolean | null;
  mcpPlanLocked?: boolean;
  availableToolNames: string[];
  isExpanded: boolean;
  isPage: boolean;
  onReloadTools: () => void;
  onOpenHistory: () => void;
  onNewConversation: () => void;
  onToggleExpand: () => void;
  onClose: () => void;
}

export function ChatHeader({
  isConnected,
  mcpPlanLocked = false,
  availableToolNames,
  isExpanded,
  isPage,
  onReloadTools,
  onOpenHistory,
  onNewConversation,
  onToggleExpand,
  onClose,
}: ChatHeaderProps) {
  const dotBg =
    isConnected === false
      ? "bg-status-critical"
      : isConnected === true
        ? "bg-status-ok"
        : "bg-status-warning";

  const dotPulse =
    isConnected === false
      ? "bg-status-critical/50"
      : isConnected === true
        ? "bg-status-ok/50"
        : "bg-status-warning/50";

  return (
    <header className={`flex ${isPage ? "min-h-16" : "min-h-14"} shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3.5 py-2.5 sm:px-4`}>
      <div className="flex min-w-0 items-center gap-3">
        <SuiteeIntelligenceMark size="md" live pulse="hover" overlay fluid />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="truncate text-sm font-semibold tracking-tight text-foreground">Suitee IA</h3>
            <PremiumFeatureBadge feature="intelligence" compact />
          </div>
          <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption font-medium text-muted-foreground">
            <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
              <span className={`motion-safe:animate-pulse absolute inline-flex h-full w-full rounded-full ${dotPulse}`} />
              <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${dotBg}`} />
            </span>
            <span aria-live="polite" className="truncate">
              {mcpPlanLocked
                ? "Plano Pro · MCP bloqueado"
                : isConnected === false
                  ? "Desconectada"
                  : isConnected === true
                    ? "Conectada"
                    : "Conectando…"}
            </span>
            {!mcpPlanLocked && isConnected === true && availableToolNames.length > 0 && (
              <span className="hidden whitespace-nowrap text-muted-foreground/70 sm:inline">
                · {availableToolNames.length} ferramentas
              </span>
            )}
            {!mcpPlanLocked && isConnected === false && (
              <button
                type="button"
                onClick={onReloadTools}
                title="Tentar conectar novamente"
                aria-label="Tentar conectar novamente"
                className="inline-flex items-center gap-1 rounded-full border border-status-warning/30 bg-status-warning-soft px-1.5 py-0.5 text-caption font-semibold text-status-warning hover:bg-status-warning-soft/70"
              >
                <RefreshCw className="h-2.5 w-2.5" />
                Reconectar
              </button>
            )}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={onOpenHistory}
          title="Histórico"
          aria-label="Histórico"
        >
          <Clock className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={onNewConversation}
          title="Nova conversa"
          aria-label="Nova conversa"
        >
          <Plus className="h-4 w-4" />
        </Button>
        {!isPage && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="hidden h-8 w-8 text-muted-foreground hover:bg-muted hover:text-foreground md:inline-flex"
            onClick={onToggleExpand}
            title={isExpanded ? "Reduzir painel" : "Expandir painel"}
            aria-label={isExpanded ? "Reduzir painel" : "Expandir painel"}
            aria-pressed={isExpanded}
          >
            {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </Button>
        )}
        {isPage ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 px-2.5 text-xs"
            onClick={onClose}
            title="Voltar ao painel"
            aria-label="Voltar ao painel"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Voltar ao painel</span>
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={onClose}
            title="Minimizar (Esc)"
            aria-label="Fechar painel"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>
    </header>
  );
}
