import { clsx } from "clsx";
import { Check } from "lucide-react";
import type { DealDTO } from "../../../shared/services/deal.service";
import { Badge } from "../../../shared/ui/badge";
import { usePortalDealProperty } from "../hooks/useDealResources";
import type { PortalOverviewLead } from "../services/portal.service";
import {
  effectiveLeadStatus,
  leadJourney,
  leadLocationLabel,
  leadPropertyLabel,
  leadStatusLabel,
  leadStatusTone,
} from "../lib/portalRelationship";
import { AgencyIdentity } from "./AgencyIdentity";
import { portalRoleLabel } from "../lib/portalPersona";
import { DEAL_STAGE_LABELS } from "../lib/portalLabels";

function toneClass(tone: ReturnType<typeof leadStatusTone>): string {
  if (tone === "positive") return "border-status-ok/30 bg-status-ok-soft text-status-ok";
  if (tone === "warning") return "border-status-warning/30 bg-status-warning-soft text-status-warning";
  if (tone === "critical") return "border-status-critical/30 bg-status-critical-soft text-status-critical";
  return "border-border bg-muted text-muted-foreground";
}

export function DealRow({
  deal,
  selected,
  onSelect,
}: {
  deal: DealDTO;
  selected: boolean;
  onSelect: () => void;
}) {
  const property = usePortalDealProperty(deal.id);
  const title = property.data?.title || "Negócio #" + (deal.display_id || deal.id.slice(0, 6));
  const location = property.data
    ? [property.data.neighborhood, property.data.city].filter(Boolean).join(", ")
    : "";
  const stage = DEAL_STAGE_LABELS[deal.status] || deal.status;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={clsx(
        "w-full rounded-2xl border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        selected ? "border-primary/40 bg-primary-50/50" : "border-border bg-card hover:bg-muted/50",
      )}
      aria-pressed={selected}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-foreground">{title}</p>
          {location ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{location}</p> : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <AgencyIdentity tenantId={deal.tenant_id} compact />
            <Badge variant="outline" className="text-caption">{stage}</Badge>
            <span className="text-caption text-muted-foreground">{portalRoleLabel(deal.my_role)}</span>
          </div>
        </div>
        {selected ? <Check className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" /> : null}
      </div>
    </button>
  );
}

export function LeadRow({
  lead,
  selected,
  onSelect,
}: {
  lead: PortalOverviewLead;
  selected: boolean;
  onSelect: () => void;
}) {
  const journey = leadJourney(effectiveLeadStatus(lead));
  const current = journey.find((step) => step.state === "current");
  return (
    <button
      type="button"
      onClick={onSelect}
      className={clsx(
        "w-full rounded-2xl border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        selected ? "border-primary/40 bg-primary-50/50" : "border-border bg-card hover:bg-muted/50",
      )}
      aria-pressed={selected}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-foreground">{leadPropertyLabel(lead)}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {leadLocationLabel(lead) || "Atendimento com a imobiliária"}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <AgencyIdentity tenantId={lead.tenant_id} compact />
            <span className={clsx("rounded-full border px-2 py-0.5 text-caption font-bold", toneClass(leadStatusTone(effectiveLeadStatus(lead))))}>
              {leadStatusLabel(effectiveLeadStatus(lead))}
            </span>
            {current ? (
              <span className="text-caption text-muted-foreground">{current.label}</span>
            ) : null}
          </div>
        </div>
        {selected ? <Check className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" /> : null}
      </div>
    </button>
  );
}
