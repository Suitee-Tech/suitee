import { Link } from "react-router";
import { Heart, Home } from "lucide-react";
import { Button } from "../../../../shared/ui/button";
import { Skeleton } from "../../../../shared/ui/skeleton";
import { PropertyMediaCarousel } from "../PropertyMediaCarousel";
import { PortalError } from "../PortalState";
import { describeListingPrice } from "../../../../shared/utils/listingPrice";
import { buildPropertyTitle, matchLabel, matchReason } from "../../lib/dealDashboardHelpers";
import type { PortalPropertySummary } from "../../services/portal.service";

export interface DealRecommendedPropertyProps {
  title: string;
  recommendations: PortalPropertySummary[];
  isRecommendationsLoading: boolean;
  recommendationsError: boolean;
  favoriteIds: Set<string>;
  toggleFavoriteMutation: { isPending: boolean };
  toggleFavorite: (propertyId: string) => Promise<void>;
  onRetry: () => void;
}

export function DealRecommendedProperty({
  title,
  recommendations,
  isRecommendationsLoading,
  recommendationsError,
  favoriteIds,
  toggleFavoriteMutation,
  toggleFavorite,
  onRetry,
}: DealRecommendedPropertyProps) {
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-base font-bold text-foreground">{title}</h2>
        {!recommendationsError && !isRecommendationsLoading && (
          <Button asChild variant="link" className="h-auto p-0 text-xs font-semibold text-status-ok hover:text-status-ok">
            <Link to="/portal/buscar">Ver todos</Link>
          </Button>
        )}
      </div>

      {isRecommendationsLoading ? (
        <div className="flex gap-3 overflow-hidden -mx-5 px-5" aria-busy="true">
          {[0, 1].map((index) => (
            <Skeleton key={index} className="min-w-[220px] h-60 rounded-2xl" />
          ))}
        </div>
      ) : recommendationsError ? (
        <PortalError
          title="Não foi possível carregar as recomendações"
          description="Você ainda pode falar com seu corretor e tentar novamente."
          onRetry={onRetry}
          className="py-6"
        />
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-3 -mx-5 px-5 snap-x scrollbar-hide">
          {recommendations.map((prop) => (
            <div
              key={prop.id}
              className="min-w-[220px] w-[220px] bg-card rounded-2xl border border-border shadow-sm overflow-hidden snap-start shrink-0"
            >
              <div className="relative h-32 bg-muted overflow-hidden">
                {prop?.images?.length || prop.image_url ? (
                  <PropertyMediaCarousel
                    images={prop?.images}
                    fallbackUrl={prop.image_url}
                    alt={prop.title}
                    className="w-full h-full"
                    imgClassName="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-muted flex items-center justify-center">
                    <Home className="w-6 h-6 text-muted-foreground/30" />
                  </div>
                )}
                <span className="absolute top-2 left-2 bg-card/95 backdrop-blur-sm px-2 py-1 rounded text-micro font-bold text-foreground/80">
                  {typeof prop.match_score === "number" ? Math.round(prop.match_score) + "% match" : "Selecionado"}
                </span>
                <button
                  type="button"
                  aria-label={favoriteIds.has(prop.id) ? "Remover dos favoritos" : "Salvar nos favoritos"}
                  onClick={() => void toggleFavorite(prop.id)}
                  disabled={toggleFavoriteMutation.isPending}
                  className="absolute top-2 right-2 w-7 h-7 bg-card/90 backdrop-blur-sm rounded-full flex items-center justify-center disabled:opacity-60"
                >
                  <Heart
                    className={
                      favoriteIds.has(prop.id)
                        ? "w-3.5 h-3.5 text-status-ok fill-emerald-600"
                        : "w-3.5 h-3.5 text-muted-foreground/70"
                    }
                  />
                </button>
              </div>
              <div className="p-3">
                <p className="text-micro text-muted-foreground mb-1 truncate">
                  {prop.neighborhood} · {prop.city}
                </p>
                <h4 className="text-sm font-bold text-foreground mb-1 truncate">{buildPropertyTitle(prop)}</h4>
                <p className="text-micro text-status-ok font-semibold mb-2 truncate">
                  {matchLabel(prop.match_score)} · {matchReason(prop)}
                </p>
                {(() => {
                  const valor = describeListingPrice(prop.price, prop.listing_type);
                  return (
                    <p className="mb-3 flex items-baseline gap-1.5 text-sm font-bold text-foreground">
                      {valor.label && (
                        <span className="text-caption font-bold uppercase tracking-wide text-muted-foreground">{valor.label}</span>
                      )}
                      <span>{valor.amount}</span>
                      {valor.period && <span className="text-micro font-normal text-muted-foreground">{valor.period}</span>}
                    </p>
                  );
                })()}
                <div className="flex items-center gap-3 text-caption text-muted-foreground font-medium mb-3">
                  <span className="flex items-center gap-1">🛏 {prop.bedrooms ?? 0}</span>
                  <span className="flex items-center gap-1">🚿 {prop.bathrooms ?? 0}</span>
                  <span className="flex items-center gap-1">🚗 {prop.parking_spaces ?? 0}</span>
                </div>
                <Link
                  to={"/portal/imoveis/" + prop.id}
                  className="inline-flex min-h-9 w-full items-center justify-center rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Ver detalhes
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
