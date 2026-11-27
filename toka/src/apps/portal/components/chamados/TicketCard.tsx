import { Badge } from "../../../../shared/ui/badge";
import { Card, CardContent } from "../../../../shared/ui/card";
import { MediaImage } from "../../../../shared/components/MediaImage";
import { getMediaUrl } from "../../../../shared/media";
import {
  badgeVariantForTicketStatus,
  ticketCategoryLabel,
  ticketTypeLabel,
  ticketStatusLabel,
} from "../../../../shared/lib/tickets/presentation";
import { type PortalTicket } from "../../services/portal.service";
import { formatDateBR } from "../../hooks/usePortalChamados";

interface TicketCardProps {
  ticket: PortalTicket;
  selected: boolean;
  isSendingComment: boolean;
  onClick: (id: string) => void;
}

export function TicketCard({ ticket, selected, isSendingComment, onClick }: TicketCardProps) {
  const baseClass = isSendingComment ? "cursor-wait opacity-70" : "cursor-pointer";
  const ringClass = selected ? "ring-2 ring-ring" : "";

  return (
    <Card
      onClick={() => {
        if (!isSendingComment) onClick(ticket.id);
      }}
      aria-disabled={isSendingComment}
      className={baseClass + " " + ringClass}
    >
      <CardContent className="p-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-foreground">{ticket.subject}</p>
          <p className="text-xs text-muted-foreground mt-1">
            {ticketCategoryLabel(ticket.category)} · {ticketTypeLabel(ticket.type)} · Aberto em{" "}
            {formatDateBR(ticket.created_at)}
          </p>
        </div>
        <Badge variant={badgeVariantForTicketStatus(ticket.status)}>{ticketStatusLabel(ticket.status)}</Badge>
      </CardContent>
    </Card>
  );
}

interface MaintenanceCardProps {
  ticket: {
    id: string;
    category?: string;
    type?: string;
    priority?: string;
    created_at: string;
    description?: string;
    status?: string;
    attachments?: string[];
  };
  selected: boolean;
  statusLabel: (status?: string) => string;
  onClick: (id: string) => void;
}

export function MaintenanceCard({ ticket, selected, statusLabel, onClick }: MaintenanceCardProps) {
  const ringClass = selected ? "ring-2 ring-ring" : "";

  return (
    <Card onClick={() => onClick(ticket.id)} className={"cursor-pointer " + ringClass}>
      <CardContent className="p-4 flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-foreground">{ticket.category || "Manutenção"}</p>
          <p className="text-xs text-muted-foreground mt-1">
            {ticket.type} · {ticket.priority} · Aberto em {formatDateBR(ticket.created_at)}
          </p>
          <p className="text-label text-foreground mt-2 whitespace-pre-wrap">{ticket.description}</p>
          {ticket.attachments && ticket.attachments.length > 0 && (
            <p className="text-xs text-muted-foreground mt-2">{ticket.attachments.length} foto(s)</p>
          )}
        </div>
        <Badge variant="outline">{statusLabel(ticket.status)}</Badge>
      </CardContent>
    </Card>
  );
}

interface AttachmentGridProps {
  attachments: string[];
  heightClass?: string;
}

export function AttachmentGrid({ attachments, heightClass = "h-20" }: AttachmentGridProps) {
  return (
    <div className="mt-3 grid grid-cols-3 gap-2">
      {attachments.map((u) => (
        <a key={u} href={getMediaUrl(u)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border bg-card">
          <MediaImage src={u} alt="" className={"w-full object-cover " + heightClass} />
        </a>
      ))}
    </div>
  );
}

interface PreviewGridProps {
  previews: string[];
}

export function PreviewGrid({ previews }: PreviewGridProps) {
  return (
    <div className="mt-3 grid grid-cols-3 gap-2">
      {previews.map((u) => (
        <div key={u} className="overflow-hidden rounded-xl border bg-card">
          <MediaImage src={u} alt="" className="w-full h-20 object-cover" />
        </div>
      ))}
    </div>
  );
}
