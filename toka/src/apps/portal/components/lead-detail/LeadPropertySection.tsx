import { Sparkles, Home } from "lucide-react";
import { Link } from "react-router";
import { Button } from "../../../../shared/ui/button";
import { PortalSiteListingLink } from "../PortalSiteListingLink";
import type { PortalOverviewLead } from "../../services/portal.service";

interface PriceInfo {
  label?: string;
  amount: string;
  period?: string;
}

interface Props {
  lead: PortalOverviewLead;
  price: PriceInfo | null;
}

export function LeadPropertySection({ lead, price }: Props) {
  const recommendation = lead.recommended_property;

  if (!recommendation) {
    return (
      <section className="rounded-2xl border border-dashed border-border bg-card p-5">
        <div className="flex items-center gap-2 mb-2">
          <Home className="w-4 h-4 text-muted-foreground" />
          <h2 className="text-sm font-bold text-foreground">Imóveis do atendimento</h2>
        </div>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Seu corretor ainda não separou um imóvel específico. Fale com ele para receber opções.
        </p>
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link to="/portal/buscar">Explorar imóveis</Link>
        </Button>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      {/* Foto do imóvel */}
      {(recommendation.media_images?.[0] || recommendation.thumbnail_url) ? (
        <img
          src={recommendation.media_images?.[0] || recommendation.thumbnail_url}
          alt={recommendation.title || "Imóvel recomendado"}
          className="h-48 w-full object-cover"
        />
      ) : null}

      <div className="p-5">
        <p className="flex items-center gap-1.5 text-caption font-bold uppercase tracking-wide text-primary mb-2">
          <Sparkles className="size-3.5" aria-hidden="true" />
          Sugestão do seu corretor
        </p>

        <h2 className="text-lg font-bold text-foreground leading-snug">{recommendation.title}</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {[recommendation.neighborhood, recommendation.city, recommendation.state]
            .filter(Boolean)
            .join(", ")}
        </p>

        {price ? (
          <p className="mt-3 text-xl font-bold text-foreground">
            {price.label ? (
              <span className="mr-1 text-caption font-bold uppercase tracking-wide text-muted-foreground">
                {price.label}
              </span>
            ) : null}
            {price.amount}
            {price.period ? (
              <span className="text-sm font-normal text-muted-foreground">{price.period}</span>
            ) : null}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button asChild size="sm">
            <Link
              to={"/portal/imoveis/" + recommendation.id}
              state={{ property: recommendation, tenantId: lead.tenant_id, leadId: lead.id }}
            >
              Ver imóvel
            </Link>
          </Button>
          <PortalSiteListingLink propertyId={recommendation.id} tenantId={lead.tenant_id} />
        </div>
      </div>
    </section>
  );
}
