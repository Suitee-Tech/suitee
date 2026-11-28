import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import { Button } from "../../../../shared/ui/button";
import { AgencyIdentity } from "../AgencyIdentity";
import { leadPropertyLabel, leadStatusLabel } from "../../lib/portalRelationship";
import type { PortalOverviewLead } from "../../services/portal.service";

export interface DealOtherLeadsProps {
  standaloneLeads: PortalOverviewLead[];
}

export function DealOtherLeads({ standaloneLeads }: DealOtherLeadsProps) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h2 className="text-base font-bold text-foreground">Outros atendimentos</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Conversas que ainda não viraram negócio.</p>
        </div>
        <Button asChild variant="link" className="h-auto p-0 text-xs font-semibold text-status-ok">
          <Link to="/portal/leads">Ver todos</Link>
        </Button>
      </div>
      <div className="space-y-2">
        {standaloneLeads.slice(0, 3).map((lead) => (
          <Link
            key={lead.id}
            to={"/portal/atendimentos/" + lead.id}
            className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-3.5 hover:bg-muted/70 transition-colors"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{leadPropertyLabel(lead)}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{leadStatusLabel(lead.status)}</p>
              <div className="mt-1.5"><AgencyIdentity tenantId={lead.tenant_id} compact /></div>
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        ))}
      </div>
    </div>
  );
}
