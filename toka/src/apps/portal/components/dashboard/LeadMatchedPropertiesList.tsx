/**
 * LeadMatchedPropertiesList — Lista os imóveis que combinam com o lead.
 */
import { Link } from "react-router";
import { Heart } from "lucide-react";
import type { PortalOverviewLead } from "../../services/portal.service";
import { portalCopy, resolvePortalPersona } from "../../lib/portalPersona";
import { formatPortalLocation } from "../../lib/portalRelationship";
import { describeListingPrice, isRentListing } from "../../../../shared/utils/listingPrice";

export interface LeadMatchedPropertiesListProps {
  lead: PortalOverviewLead;
}

export function LeadMatchedPropertiesList({ lead }: LeadMatchedPropertiesListProps) {
  const persona = resolvePortalPersona({ role: lead.role });
  const copy = portalCopy(persona);
  if (!copy.recommendationsTitle || !lead.matched_properties?.length) return null;

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-base font-bold text-foreground flex items-center gap-2">
          <Heart className="w-4 h-4 text-primary" />
          Imóveis que combinam com você
        </h2>
      </div>
      <div className="space-y-2">
        {lead.matched_properties.slice(0, 3).map((mp, i) => {
          const p = mp.property;
          const valor = describeListingPrice(
            isRentListing(p.listing_type) ? p.rent_price : p.sale_price,
            p.listing_type,
          );
          return (
            <Link
              key={p.id || i}
              to={"/portal/imoveis/" + p.id}
              state={{ property: p, leadId: lead.id }}
              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-3 py-2.5 hover:bg-muted/70 transition-colors"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground truncate">{p.title}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {formatPortalLocation(p)}
                </p>
              </div>
              <div className="text-right shrink-0">
                {valor.hasPrice && (
                  <p className="text-sm font-bold text-foreground">
                    {valor.label && <span className="mr-1 text-caption font-bold uppercase tracking-wide text-muted-foreground">{valor.label}</span>}
                    {valor.amount}
                    {valor.period && <span className="text-caption font-normal text-muted-foreground">{valor.period}</span>}
                  </p>
                )}
                {mp.score != null && (
                  <p className="text-xs font-bold text-status-ok">{Math.round(mp.score)}% match</p>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
