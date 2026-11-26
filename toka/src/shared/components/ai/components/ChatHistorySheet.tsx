import { Button } from "../../../ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "../../../ui/sheet";
import { Trash2 } from "lucide-react";
import type { Conversation } from "../../../services/ai.service";

interface ChatHistorySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  historyLoading: boolean;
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

export function ChatHistorySheet({
  open,
  onOpenChange,
  historyLoading,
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
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-[520px] p-0">
        <SheetHeader className="px-5 py-4 border-b border-border/60">
          <SheetTitle>Histórico</SheetTitle>
        </SheetHeader>
        <div className="flex items-center justify-between gap-2 px-5 pt-4">
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
              onNewConversation();
            }}
          >
            Nova conversa
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="destructive" onClick={onClearHistory} disabled={historyLoading}>
              Limpar histórico
            </Button>
            <Button type="button" variant="outline" onClick={onRefresh} disabled={historyLoading}>
              Atualizar
            </Button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto space-y-4 px-5 py-4">
          {historyLoading && <div className="text-sm text-muted-foreground">Carregando…</div>}
          {!historyLoading && conversations.length === 0 && (
            <div className="text-sm text-muted-foreground">Nenhuma conversa encontrada.</div>
          )}
          {!historyLoading && (
            <div className="space-y-4">
              {["Hoje", "Ontem", "Últimos 7 dias", "Mais antigas"].map((bucket) => {
                const now = new Date();
                const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
                const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
                const startOf7d = startOfToday - 7 * 24 * 60 * 60 * 1000;
                const group = conversations.filter((c) => {
                  const t = new Date(c.updated_at).getTime();
                  if (Number.isNaN(t)) return bucket === "Mais antigas";
                  if (bucket === "Hoje") return t >= startOfToday;
                  if (bucket === "Ontem") return t >= startOfYesterday && t < startOfToday;
                  if (bucket === "Últimos 7 dias") return t >= startOf7d && t < startOfYesterday;
                  return t < startOf7d;
                });
                if (group.length === 0) return null;
                return (
                  <div key={bucket} className="space-y-2">
                    <div className="text-caption font-semibold text-muted-foreground uppercase tracking-wide">
                      {bucket}
                    </div>
                    <div className="space-y-2">
                      {group.map((c) => {
                        const selected = c.id === currentConversationId;
                        const title = (c.title || "").trim() || `Conversa ${c.id.slice(0, 6)}`;
                        const preview = (conversationPreviews[c.id] || "").trim();
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              onOpenChange(false);
                              onLoadConversation(c.id);
                            }}
                            className={`w-full text-left rounded-2xl border px-4 py-3 transition-colors ${
                              selected
                                ? "border-primary/30 bg-primary/5"
                                : "border-border/60 bg-background hover:bg-muted/30"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="text-sm font-semibold truncate">{title}</div>
                                {preview && (
                                  <div className="text-xs text-muted-foreground mt-1 line-clamp-2">{preview}</div>
                                )}
                                <div className="text-caption text-muted-foreground mt-1.5">
                                  Atualizado: {formatConversationTime(c.updated_at)}
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-muted-foreground hover:bg-muted shrink-0"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  onDeleteConversation(c.id, title);
                                }}
                                title="Excluir"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
