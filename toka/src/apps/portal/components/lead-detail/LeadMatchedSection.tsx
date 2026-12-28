import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import type { PortalOverviewLead } from "../../services/portal.service";
import { portalCopy, resolvePortalPersona } from "../../lib/portalPersona";

interface Props {
  lead: PortalOverviewLead;
}

export function LeadMatchedSection({ lead }: Props) {
  const persona = resolvePortalPersona({ role: lead.role });
  const copy = portalCopy(persona);
  const matches = lead.matched_properties.slice(0, 4);

  if (!copy.recommendationsTitle || matches.length === 0) return null;

  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <h2 className="text-sm font-bold text-foreground mb-3">Também combinam com você</h2>
      <div className="space-y-2">
        {matches.map(({ property, score }) => (
          <Link
            key={property.id}
            to={"/portal/imoveis/" + property.id}
            state={{ property, tenantId: lead.tenant_id, leadId: lead.id }}
            className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-3 hover:bg-muted/70 transition-colors"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{property.title}</p>
              <p className="truncate text-xs text-muted-foreground">
                {[property.neighborhood, property.city].filter(Boolean).join(", ")}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {typeof score === "number" ? (
                <span className="text-xs font-bold text-status-ok">{Math.round(score)}%</span>
              ) : null}
              <ArrowRight className="w-3.5 h-3.5 text-muted-foreground/50" />
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
