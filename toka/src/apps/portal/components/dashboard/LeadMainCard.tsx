/**
 * LeadMainCard — Card principal do atendimento: header agência, badge de status,
 * próxima ação, stepper, meta corretor e CTA.
 */
import { Link } from "react-router";
import { clsx } from "clsx";
import { ChevronRight, ArrowRight } from "lucide-react";
import { type PortalOverviewLead } from "../../services/portal.service";
import { AgencyIdentity } from "../AgencyIdentity";
import { Button } from "../../../../shared/ui/button";
import {
  effectiveLeadStatus,
  leadRelationDate,
  leadStatusLabel,
  nextLeadAction,
  relationshipDateLabel,
  roleLabelForLead,
} from "../../lib/portalRelationship";
import { LeadJourneyProgress } from "./LeadJourneyProgress";

export function LeadMainCard({ lead }: { lead: PortalOverviewLead }) {
  return (
    <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
      {/* Header do card: agência + badge colorido */}
      <div className="flex items-center justify-between gap-2 px-5 pt-5 pb-4 border-b border-border">
        <AgencyIdentity tenantId={lead.tenant_id} showSiteLink />
        <span className={clsx(
          "rounded-full px-2.5 py-1 text-caption font-bold shrink-0",
          ["Visita", "Atendimento", "Visita agendada"].some((s) => effectiveLeadStatus(lead).includes(s))
            ? "bg-status-ok-soft text-status-ok border border-status-ok/20"
            : effectiveLeadStatus(lead).toLowerCase().includes("contato")
              ? "bg-status-warning-soft text-status-warning border border-status-warning/20"
              : "bg-primary/10 text-primary",
        )}>
          {leadStatusLabel(effectiveLeadStatus(lead))}
        </span>
      </div>

      <div className="p-5 space-y-4">
        {/* PRÓXIMA AÇÃO — callout visual */}
        <div className="flex items-start gap-3 rounded-xl bg-primary/[0.08] border border-primary/15 p-4">
          <div className="mt-0.5 shrink-0 w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center">
            <ArrowRight className="w-4 h-4 text-primary" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-primary mb-0.5">Próxima ação</p>
            <p className="text-sm font-bold text-foreground leading-snug">{nextLeadAction(lead).title}</p>
            <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">{nextLeadAction(lead).description}</p>
          </div>
        </div>

        {/* STEPPER VISUAL de etapas */}
        <LeadJourneyProgress lead={lead} />

        {/* Meta: corretor + data */}
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{roleLabelForLead(lead)}</span>
          {leadRelationDate(lead) && (
            <span>Atualizado em {relationshipDateLabel(leadRelationDate(lead))}</span>
          )}
        </div>

        {/* CTA: Button outline w-full */}
        <Button variant="outline" className="w-full" asChild>
          <Link to={"/portal/atendimentos/" + lead.id}>
            Ver atendimento completo
            <ChevronRight className="ml-1 size-4" />
          </Link>
        </Button>
      </div>
    </div>
  );
}
