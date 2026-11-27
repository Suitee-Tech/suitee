import { Badge } from "../../../../shared/ui/badge";
import { Button } from "../../../../shared/ui/button";
import { Card, CardContent } from "../../../../shared/ui/card";
import { Input } from "../../../../shared/ui/input";
import {
  badgeVariantForTicketStatus,
  badgeVariantForTicketPriority,
  ticketCategoryLabel,
  ticketTypeLabel,
  ticketStatusLabel,
  ticketPriorityLabel,
} from "../../../../shared/lib/tickets/presentation";
import { type PortalTicket } from "../../services/portal.service";
import { formatDateBR } from "../../hooks/usePortalChamados";
import { AttachmentGrid, PreviewGrid } from "./TicketCard";

interface TicketDetailViewProps {
  ticket: PortalTicket;
  newComment: string;
  setNewComment: (v: string) => void;
  commentPreviews: string[];
  isSendingComment: boolean;
  onSendComment: () => void;
  onFileSelect: (files: File[]) => void;
}

export function TicketDetailView({
  ticket,
  newComment,
  setNewComment,
  commentPreviews,
  isSendingComment,
  onSendComment,
  onFileSelect,
}: TicketDetailViewProps) {
  return (
    <section className="px-5 mt-6">
      <Card>
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[16px] font-bold text-foreground">{ticket.subject}</div>
              <div className="text-xs text-muted-foreground mt-1">
                {ticketCategoryLabel(ticket.category)} · {ticketTypeLabel(ticket.type)}
              </div>
              <div className="text-xs text-muted-foreground mt-1">Aberto em {formatDateBR(ticket.created_at)}</div>
            </div>
            <div className="flex flex-col items-end gap-2">
              <Badge variant={badgeVariantForTicketStatus(ticket.status)}>{ticketStatusLabel(ticket.status)}</Badge>
              <Badge variant={badgeVariantForTicketPriority(ticket.priority)}>{ticketPriorityLabel(ticket.priority)}</Badge>
            </div>
          </div>

          <div className="mt-3 text-sm text-foreground whitespace-pre-wrap">{ticket.description}</div>

          <div className="mt-4 border-t pt-4">
            <div className="text-label font-bold text-foreground">Comentários</div>
            <div className="mt-3 space-y-3">
              {(ticket.comments || []).map((c) => (
                <div key={c.id} className="border rounded-xl p-3 bg-muted/30">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Badge variant={c.author_type === "client" ? "secondary" : "outline"}>
                        {c.author_type === "client" ? "Cliente" : "Operador"}
                      </Badge>
                      <div className="text-xs font-semibold text-foreground">
                        {c.author_type === "client" ? "Você" : c.author_name || "Operador"}
                      </div>
                    </div>
                    <div className="text-caption text-muted-foreground">{new Date(c.created_at).toLocaleString("pt-BR")}</div>
                  </div>
                  <div className="mt-2 text-label text-foreground whitespace-pre-wrap">{c.content}</div>
                  {c.attachments && c.attachments.length > 0 && <AttachmentGrid attachments={c.attachments} />}
                </div>
              ))}
              {(ticket.comments || []).length === 0 && (
                <div className="text-label text-muted-foreground mt-3">Nenhum comentário ainda.</div>
              )}
            </div>

            <div className="mt-4 flex gap-2">
              <Input
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Escreva um comentário..."
                className="flex-1 h-11"
                disabled={isSendingComment}
              />
              <Button
                type="button"
                onClick={onSendComment}
                disabled={!newComment.trim()}
                loading={isSendingComment}
                loadingText="Enviando..."
                className="h-11"
              >
                Enviar
              </Button>
            </div>
            <div className="mt-3">
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={isSendingComment}
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  onFileSelect(files);
                }}
                className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-xl file:border-0 file:bg-primary file:px-4 file:py-2 file:text-sm file:font-semibold file:text-primary-foreground"
              />
              {commentPreviews.length > 0 && <PreviewGrid previews={commentPreviews} />}
            </div>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
