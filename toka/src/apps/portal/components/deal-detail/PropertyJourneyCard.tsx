import { Home, Eye } from "lucide-react";
import { Button } from "../../../../shared/ui/button";
import { PropertyMediaCarousel } from "../PropertyMediaCarousel";
import { PortalPropertySummary } from "../../services/portal.service";
import { describeListingPrice, isRentListing } from "../../../../shared/utils/listingPrice";

export interface PropertyJourneyCardProps {
  property: PortalPropertySummary | null;
  error?: unknown;
  displayTitle: string;
  cityLine: string;
  onRetry?: () => void;
  onViewProperty?: () => void;
}

export function PropertyJourneyCard({
  property,
  error,
  displayTitle,
  cityLine,
  onRetry,
  onViewProperty,
}: PropertyJourneyCardProps) {
  const valor = describeListingPrice(
    property ? (isRentListing(property.listing_type) ? property.rent_price : property.sale_price) : 0,
    property?.listing_type,
  );

  return (
    <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm">
      <div className="relative w-full h-44 bg-muted overflow-hidden">
        {property?.images?.length || property?.image_url ? (
          <PropertyMediaCarousel
            images={property?.images}
            fallbackUrl={property?.image_url}
            alt={property?.title || "Imóvel"}
            className="w-full h-full"
            imgClassName="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-muted-foreground">
            <Home className="w-8 h-8" />
          </div>
        )}
      </div>
      <div className="p-4">
        {error ? (
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">Não foi possível carregar o imóvel.</p>
            {onRetry && (
              <Button size="sm" variant="outline" onClick={onRetry}>
                Tentar novamente
              </Button>
            )}
          </div>
        ) : property ? (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-base font-bold text-foreground truncate">{displayTitle}</p>
                {cityLine && (
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">{cityLine}</p>
                )}
              </div>
              {valor.hasPrice && (
                <p className="flex shrink-0 items-baseline gap-1.5 text-base font-bold text-foreground tabular-nums">
                  {valor.label && (
                    <span className="text-caption font-bold uppercase tracking-wide text-muted-foreground">
                      {valor.label}
                    </span>
                  )}
                  <span>{valor.amount}</span>
                  {valor.period && (
                    <span className="text-xs font-normal text-muted-foreground">{valor.period}</span>
                  )}
                </p>
              )}
            </div>
            {onViewProperty && (
              <Button size="sm" variant="ghost" className="mt-3 w-full" onClick={onViewProperty}>
                <Eye className="w-4 h-4" /> Ver imóvel
              </Button>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Carregando informações do imóvel…</p>
        )}
      </div>
    </div>
  );
}
