import { RefreshCw, Clock, Plus, Minimize2, Maximize2, X } from "lucide-react";
import { Button } from "../../../ui/button";
import { SuiteeIntelligenceMark } from "../SuiteeIntelligenceMark";

interface ChatHeaderProps {
  isConnected: boolean | null;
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
  availableToolNames,
  isExpanded,
  isPage,
  onReloadTools,
  onOpenHistory,
  onNewConversation,
  onToggleExpand,
  onClose,
}: ChatHeaderProps) {
  return (
    <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border/50 bg-background/50 px-3 py-2 backdrop-blur-sm sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <SuiteeIntelligenceMark size="md" live pulse="hover" overlay />
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold tracking-tight">Suitee Intelligence</h3>
          <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption font-medium text-muted-foreground">
            <span className="relative flex h-1.5 w-1.5 shrink-0">
              <span className="motion-safe:animate-pulse absolute inline-flex h-full w-full rounded-full bg-primary/60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-primary" />
            </span>
            <span aria-live="polite" className="truncate">
              {isConnected === false
                ? "Desconectada"
                : isConnected === true
                  ? "Conectada"
                  : "Conectando…"}
            </span>
            {isConnected === true && availableToolNames.length > 0 && (
              <span className="hidden whitespace-nowrap text-muted-foreground/70 sm:inline">
                · {availableToolNames.length} ferramentas
              </span>
            )}
            {isConnected === false && (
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
      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:bg-muted"
          onClick={onOpenHistory}
          title="Histórico"
          aria-label="Histórico"
        >
          <Clock className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:bg-muted"
          onClick={onNewConversation}
          title="Nova conversa"
          aria-label="Nova conversa"
        >
          <Plus className="h-4 w-4" />
        </Button>
        {!isPage && (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:bg-muted"
            onClick={onToggleExpand}
            title={isExpanded ? "Reduzir painel" : "Expandir painel"}
            aria-label={isExpanded ? "Reduzir painel" : "Expandir painel"}
          >
            {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={onClose}
          title="Fechar inteligência"
          aria-label="Fechar inteligência"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
