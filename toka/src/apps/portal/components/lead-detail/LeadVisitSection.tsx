import { CalendarDays } from "lucide-react";
import { Button } from "../../../../shared/ui/button";
import { PortalVisitActions } from "../PortalVisitActions";
import { portalService } from "../../services/portal.service";
import type { PortalOverviewLead } from "../../services/portal.service";

interface Props {
  lead: PortalOverviewLead;
  dealId: string | undefined;
  visitOpen: boolean;
  setVisitOpen: (open: boolean) => void;
  cancelLoading: boolean;
  cancelVisit: () => Promise<void>;
  visitEmptyBody: string;
  visitCta: string | null;
}

export function LeadVisitSection({
  lead,
  dealId,
  setVisitOpen,
  cancelLoading,
  cancelVisit,
  visitEmptyBody,
  visitCta,
}: Props) {
  const visit = lead.visit_request;

  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center gap-2 mb-3">
        <CalendarDays className="size-4 text-primary" aria-hidden="true" />
        <h2 className="text-sm font-bold text-foreground">Sua visita</h2>
      </div>

      {visit?.status ? (
        <PortalVisitActions
          lead={lead}
          dealId={dealId}
          loadCalendar={() => portalService.downloadLeadVisitCalendar(lead.id)}
          cancelLoading={cancelLoading}
          onReschedule={() => setVisitOpen(true)}
          onCancel={cancelVisit}
        />
      ) : (
        <div>
          <p className="text-sm text-muted-foreground leading-relaxed mb-3">{visitEmptyBody}</p>
          {visitCta ? (
            <Button size="sm" onClick={() => setVisitOpen(true)}>
              <CalendarDays className="size-4" aria-hidden="true" />
              {visitCta}
            </Button>
          ) : null}
        </div>
      )}
    </section>
  );
}
