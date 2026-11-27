import { Home, Loader2, MessageSquareText, UserRound } from "lucide-react";
import { Link } from "react-router";
import { Button } from "../../../../shared/ui/button";
import type { PortalOverviewLead } from "../../services/portal.service";

interface Props {
  lead: PortalOverviewLead;
  dealId: string | undefined;
  opening: boolean;
  openContact: (args: { leadId: string }) => void;
  setActiveDealId: (id: string) => void;
}

export function LeadContactSection({ lead, dealId, opening, openContact, setActiveDealId }: Props) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <h2 className="text-sm font-bold text-foreground mb-3">Fale com a imobiliária</h2>

      {lead.broker_name ? (
        <div className="flex items-center gap-3 p-3 rounded-xl border border-border bg-muted/40 mb-3">
          {lead.broker_avatar ? (
            <img
              src={lead.broker_avatar}
              alt={lead.broker_name}
              className="w-10 h-10 rounded-full object-cover shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-primary/15 flex items-center justify-center shrink-0">
              <UserRound className="w-5 h-5 text-primary" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-caption text-muted-foreground">Seu corretor</p>
            <p className="text-sm font-semibold text-foreground truncate">{lead.broker_name}</p>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground mb-3">
          Tire dúvidas e acompanhe o atendimento pelo chat.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void openContact({ leadId: lead.id })} disabled={opening}>
          {opening ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <MessageSquareText className="size-4" aria-hidden="true" />
          )}
          Falar com meu corretor
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link to="/portal/imoveis">Imóveis do atendimento</Link>
        </Button>
        {dealId ? (
          <Button asChild variant="outline" size="sm">
            <Link to={"/portal/deals/" + dealId} onClick={() => setActiveDealId(dealId)}>
              <Home className="size-4" aria-hidden="true" />
              Ver negócio
            </Link>
          </Button>
        ) : null}
      </div>
    </section>
  );
}
