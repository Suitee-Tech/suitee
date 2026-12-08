import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowLeft, History, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { Button } from "../../../ui/button";
import { EmptyState } from "../../../ui/EmptyState";
import { Skeleton } from "../../../ui/skeleton";
import type { Conversation } from "../../../services/ai.service";

interface ChatHistorySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  historyLoading: boolean;
  historyError?: string | null;
  conversations: Conversation[];
  conversationPreviews: Record<string, string>;
  currentConversationId: string | null;
  onNewConversation: () => void;
  onClearHistory: () => void;
  onRefresh: () => void;
  onLoadConversation: (id: string) => void;
  onDeleteConversation: (id: string, title: string) => void;
  formatConversationTime: (iso: string) => string;
}

const BUCKETS = ["Hoje", "Ontem", "Últimos 7 dias", "Mais antigas"] as const;

export function ChatHistorySheet({
  open,
  onOpenChange,
  historyLoading,
  historyError,
  conversations,
  conversationPreviews,
  currentConversationId,
  onNewConversation,
  onClearHistory,
  onRefresh,
  onLoadConversation,
  onDeleteConversation,
  formatConversationTime,
}: ChatHistorySheetProps) {
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (!open) setSearchQuery("");
  }, [open]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => {
      const title = (c.title || "").toLowerCase();
      const preview = (conversationPreviews[c.id] || "").toLowerCase();
      return title.includes(q) || preview.includes(q);
    });
  }, [conversations, conversationPreviews, searchQuery]);

  const grouped = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
    const startOf7d = startOfToday - 7 * 24 * 60 * 60 * 1000;

    const map: Record<(typeof BUCKETS)[number], Conversation[]> = {
      Hoje: [],
      Ontem: [],
      "Últimos 7 dias": [],
      "Mais antigas": [],
    };

    for (const c of filteredConversations) {
      const t = new Date(c.updated_at).getTime();
      if (Number.isNaN(t)) {
        map["Mais antigas"].push(c);
      } else if (t >= startOfToday) {
        map.Hoje.push(c);
      } else if (t >= startOfYesterday) {
        map.Ontem.push(c);
      } else if (t >= startOf7d) {
        map["Últimos 7 dias"].push(c);
      } else {
        map["Mais antigas"].push(c);
      }
    }

    return BUCKETS.map((bucket) => ({ bucket, items: map[bucket] })).filter((g) => g.items.length > 0);
  }, [filteredConversations]);

  if (!open) return null;

  return (
    <div
      role="region"
      aria-label="Histórico de conversas"
      className="absolute inset-0 z-40 isolate flex flex-col bg-card"
    >
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <div className="flex items-center gap-2 min-w-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => onOpenChange(false)}
            aria-label="Voltar para o chat"
            title="Voltar para o chat"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h4 className="truncate text-sm font-semibold tracking-tight text-foreground">Histórico</h4>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="default"
            className="h-8 gap-1.5 px-3 text-xs"
            onClick={() => {
              onOpenChange(false);
              onNewConversation();
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            Nova conversa
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/20 px-4 py-2.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 text-xs"
          onClick={onRefresh}
          disabled={historyLoading}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${historyLoading ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 gap-1.5 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={onClearHistory}
          disabled={historyLoading || conversations.length === 0}
        >
          <Trash2 className="h-3.5 w-3.5" />
          Limpar histórico
        </Button>
      </div>

      {conversations.length > 3 && (
        <div className="border-b border-border/60 bg-card px-4 py-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar conversas..."
              aria-label="Filtrar conversas no histórico"
              className="h-8 w-full rounded-lg border border-border bg-muted/30 pl-8 pr-8 text-xs text-foreground placeholder:text-muted-foreground/70 outline-none transition-colors focus:border-primary/50 focus:bg-card"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Limpar filtro"
                className="absolute right-2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {historyLoading && conversations.length === 0 && (
          <div className="space-y-2.5" aria-busy="true" aria-label="Carregando histórico">
            <Skeleton className="h-20 w-full rounded-2xl bg-muted/70" />
            <Skeleton className="h-20 w-full rounded-2xl bg-muted/70" />
            <Skeleton className="h-20 w-full rounded-2xl bg-muted/70" />
          </div>
        )}

        {!historyLoading && historyError && conversations.length === 0 && (
          <EmptyState
            icon={AlertCircle}
            title="Falha ao carregar histórico"
            message={historyError}
            className="p-6"
            action={
              <Button type="button" size="sm" variant="outline" onClick={onRefresh}>
                Tentar novamente
              </Button>
            }
          />
        )}

        {!historyLoading && !historyError && conversations.length === 0 && (
          <EmptyState
            icon={History}
            title="Nenhuma conversa salva"
            message="Suas conversas com a Suitee Intelligence aparecem aqui automaticamente."
            className="p-6"
            action={
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  onNewConversation();
                }}
              >
                Iniciar conversa
              </Button>
            }
          />
        )}

        {!historyLoading && !historyError && conversations.length > 0 && grouped.length === 0 && (
          <EmptyState
            icon={Search}
            title="Nenhuma conversa encontrada"
            message="Nenhuma conversa corresponde ao termo pesquisado."
            className="p-6"
            action={
              <Button type="button" size="sm" variant="outline" onClick={() => setSearchQuery("")}>
                Limpar filtro
              </Button>
            }
          />
        )}

        {grouped.length > 0 && (
          <div className="space-y-4">
            {grouped.map(({ bucket, items }) => (
              <div key={bucket} className="space-y-2">
                <div className="text-caption font-semibold text-muted-foreground uppercase tracking-wide">
                  {bucket}
                </div>
                <div className="space-y-2">
                  {items.map((c) => {
                    const selected = c.id === currentConversationId;
                    const title = (c.title || "").trim() || `Conversa ${c.id.slice(0, 6)}`;
                    const preview = (conversationPreviews[c.id] || "").trim();
                    return (
                      <div
                        key={c.id}
                        className={`group flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 transition-colors ${
                          selected
                            ? "border-primary/40 bg-primary/5 shadow-token-xs"
                            : "border-border bg-card hover:border-primary/25 hover:bg-muted/50"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onOpenChange(false);
                            onLoadConversation(c.id);
                          }}
                          className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sm font-semibold text-foreground truncate">{title}</span>
                            {selected && (
                              <span className="shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 text-caption font-semibold text-primary">
                                Atual
                              </span>
                            )}
                          </div>
                          {preview && (
                            <div className="text-xs text-muted-foreground mt-1 line-clamp-2">{preview}</div>
                          )}
                          <div className="text-caption text-muted-foreground mt-1.5">
                            Atualizado: {formatConversationTime(c.updated_at)}
                          </div>
                        </button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => onDeleteConversation(c.id, title)}
                          title={`Excluir conversa ${title}`}
                          aria-label={`Excluir conversa ${title}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
