import { MapPin } from "lucide-react";
import { AgencyIdentity } from "../AgencyIdentity";
import {
  effectiveLeadStatus,
  leadLocationLabel,
  leadPropertyLabel,
  leadStatusLabel,
  leadStatusTone,
  roleLabelForLead,
  nextLeadAction,
} from "../../lib/portalRelationship";
import type { PortalOverviewLead } from "../../services/portal.service";

/** Monta as classes do badge de status conforme o tom semântico */
function statusBadgeClasses(tone: "positive" | "warning" | "neutral"): string {
  switch (tone) {
    case "positive":
      return "border-status-ok/30 bg-status-ok-soft text-status-ok";
    case "warning":
      return "border-status-warning/30 bg-status-warning-soft text-status-warning";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

interface Props {
  lead: PortalOverviewLead;
}

export function LeadIdentitySection({ lead }: Props) {
  const status = effectiveLeadStatus(lead);
  const statusTone = leadStatusTone(status) as "positive" | "warning" | "neutral";
  const action = nextLeadAction(lead);
  const location = leadLocationLabel(lead);

  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      {/* Cabeçalho: imobiliária + badge de status */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <AgencyIdentity tenantId={lead.tenant_id} showSiteLink />
        <span
          className={"rounded-full border px-2.5 py-1 text-caption font-bold shrink-0 " + statusBadgeClasses(statusTone)}
        >
          {leadStatusLabel(status)}
        </span>
      </div>

      {/* H1: imóvel/título */}
      <h1 className="text-xl font-bold tracking-tight text-foreground leading-snug">
        {leadPropertyLabel(lead)}
      </h1>
      {location ? (
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
          <MapPin className="w-3.5 h-3.5 shrink-0" />
          {location} · {roleLabelForLead(lead)}
        </p>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">
          Atendimento com a imobiliária · {roleLabelForLead(lead)}
        </p>
      )}

      {/* Card de próxima ação em destaque */}
      <div className="mt-4 rounded-xl border border-primary/25 bg-primary/5 p-4">
        <p className="text-caption font-bold uppercase tracking-wide text-primary mb-1.5">
          Próxima ação
        </p>
        <p className="text-sm font-bold text-foreground leading-snug">{action.title}</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{action.description}</p>
      </div>
    </section>
  );
}
