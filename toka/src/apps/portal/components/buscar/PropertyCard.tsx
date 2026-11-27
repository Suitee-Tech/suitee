import { Link } from "react-router";
import { clsx } from "clsx";
import {
  Bath,
  BedDouble,
  CalendarDays,
  CarFront,
  Heart,
  Home,
  MapPin,
  Ruler,
  Sparkles,
} from "lucide-react";
import { PropertyMediaCarousel } from "../PropertyMediaCarousel";
import { Button } from "../../../../shared/ui/button";
import {
  propertyLocation,
  propertyMatchLabel,
  type PortalPropertyView,
} from "../../pages/portalPropertyPresentation";
import { describeListingPrice } from "../../../../shared/utils/listingPrice";
import type { SearchPropertyEntry } from "../../hooks/usePortalBuscar";

function PropertyFacts({ property }: { property: PortalPropertyView }) {
  const facts = [
    property.bedrooms ? { icon: BedDouble, label: `${property.bedrooms} ${property.bedrooms === 1 ? "quarto" : "quartos"}` } : null,
    property.bathrooms ? { icon: Bath, label: `${property.bathrooms} ${property.bathrooms === 1 ? "banheiro" : "banheiros"}` } : null,
    property.parkingSpaces ? { icon: CarFront, label: `${property.parkingSpaces} ${property.parkingSpaces === 1 ? "vaga" : "vagas"}` } : null,
    property.totalAreaM2 ? { icon: Ruler, label: `${Math.round(property.totalAreaM2)} m²` } : null,
  ].filter((fact): fact is { icon: typeof BedDouble; label: string } => fact != null);

  if (facts.length === 0) return null;

  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground" aria-label="Características do imóvel">
      {facts.map(({ icon: Icon, label }) => (
        <li key={label} className="inline-flex items-center gap-1.5">
          <Icon className="size-3.5" aria-hidden="true" />
          {label}
        </li>
      ))}
    </ul>
  );
}

export interface PropertyCardProps {
  entry: SearchPropertyEntry;
  dealId: string | undefined;
  isFavorite: boolean;
  isTogglingFavorite: boolean;
  dealListingType: "rent" | "sale" | null;
  listingType: "rent" | "sale";
  onSchedule: (entry: SearchPropertyEntry) => void;
  onToggleFavorite: (propertyId: string) => void;
  canSchedule: (entry: SearchPropertyEntry) => boolean;
  isScheduling: boolean;
  selectedPropertyId: string | null | undefined;
}

export function PropertyCard({
  entry,
  dealId,
  isFavorite,
  isTogglingFavorite,
  dealListingType,
  listingType,
  onSchedule,
  onToggleFavorite,
  canSchedule,
  isScheduling,
  selectedPropertyId,
}: PropertyCardProps) {
  const { property } = entry;
  const detailState = { property, leadId: entry.leadId, dealId };
  const detailPath = "/portal/imoveis/" + property.id;

  return (
    <article className="group overflow-hidden rounded-3xl border border-border bg-card shadow-sm transition hover:-translate-y-0.5 hover:border-primary-300 hover:shadow-md">
      <div className="relative h-48 overflow-hidden bg-muted">
        <Link
          to={detailPath}
          state={detailState}
          className="block h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500"
          aria-label={"Ver detalhes de " + property.title}
        >
          {property.images.length > 0 || property.imageUrl ? (
            <PropertyMediaCarousel
              images={property.images}
              fallbackUrl={property.imageUrl}
              alt={property.title}
              className="h-full w-full"
              imgClassName="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-muted-foreground">
              <Home className="size-8" aria-hidden="true" />
              <span className="sr-only">Imagem indisponível</span>
            </div>
          )}
        </Link>

        {entry.recommended && (
          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-primary/95 px-2.5 py-1 text-caption font-bold text-primary-foreground shadow-sm">
            <Sparkles className="size-3" aria-hidden="true" /> Sugestão do corretor
          </span>
        )}

        {dealId && (
          <button
            type="button"
            onClick={() => void onToggleFavorite(property.id)}
            disabled={isTogglingFavorite}
            aria-label={isFavorite ? "Remover " + property.title + " dos favoritos" : "Salvar " + property.title + " nos favoritos"}
            aria-pressed={isFavorite}
            className="absolute right-3 top-3 inline-flex size-10 items-center justify-center rounded-full bg-card/95 text-muted-foreground shadow-sm backdrop-blur transition hover:scale-105 hover:text-primary-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 disabled:opacity-60"
          >
            <Heart className={clsx("size-4", isFavorite && "fill-primary-600 text-primary-600")} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="p-5">
        {propertyLocation(property) && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{propertyLocation(property)}</span>
          </p>
        )}
        <h3 className="mt-1.5 text-base font-bold leading-6 text-foreground">
          <Link to={detailPath} state={detailState} className="rounded-sm hover:text-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
            {property.title}
          </Link>
        </h3>
        {(() => {
          const valor = describeListingPrice(property.price, property.listingType);
          return (
            <p className="mt-2 flex items-baseline gap-1.5 text-lg font-bold tabular-nums text-foreground">
              {valor.label && (
                <span className="text-caption font-bold uppercase tracking-wide text-muted-foreground">{valor.label}</span>
              )}
              <span>{valor.amount}</span>
              {valor.period && <span className="text-xs font-normal text-muted-foreground">{valor.period}</span>}
            </p>
          );
        })()}

        {dealListingType && listingType !== dealListingType && (
          <p className="mt-1 text-caption text-muted-foreground">
            Fora do seu negócio de {dealListingType === "rent" ? "locação" : "compra"} — mostrando{" "}
            {listingType === "rent" ? "locação" : "compra"}.
          </p>
        )}

        <PropertyFacts property={property} />

        {typeof property.matchScore === "number" && (
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-status-ok-soft px-2.5 py-1 text-xs font-bold text-status-ok">
            <Sparkles className="size-3" aria-hidden="true" />
            {Math.round(property.matchScore)}% · {propertyMatchLabel(property.matchScore)}
          </p>
        )}

        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onSchedule(entry)}
            disabled={!canSchedule(entry) || (isScheduling && selectedPropertyId === property.id)}
            title={canSchedule(entry) ? undefined : "Fale com a imobiliária pelo chat para agendar uma visita"}
            className="h-11 rounded-xl px-3 text-sm font-semibold"
          >
            <CalendarDays className="mr-1.5 size-4" aria-hidden="true" />
            Agendar
          </Button>
          <Button asChild className="h-11 rounded-xl px-3 text-sm font-semibold">
            <Link to={detailPath} state={detailState}>Ver detalhes</Link>
          </Button>
        </div>
      </div>
    </article>
  );
}
