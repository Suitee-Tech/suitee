import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Bath,
  Bed,
  Building2,
  MapPin,
  Pencil,
  Square,
} from "lucide-react";
import { clsx } from "clsx";
import { Property, PropertyStatus, formatPropertyAddress } from "../data";
import { usePropertiesContext } from "../context/PropertiesContext";
import { propertyService, type PropertyDTO } from "../services/property.service";
import { unwrapApiData, toGatewayUrl } from "../services/api";
import { mapPropertyDtoToProperty } from "../lib/properties/mappers";
import { getImgproxyUrl } from "../services/imgproxy";
import { SharedBadge } from "../components/SharedBadge";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/EmptyState";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "../ui/carousel";
import { Can } from "../../lib/permissions/Can";

const getStatusPill = (status: PropertyStatus) => {
  switch (status) {
    case "Em Captação":
      return "bg-stage-contract/10 text-stage-contract border-stage-contract/20";
    case "Em Portfólio":
    case "Anunciado":
      return "bg-primary-50 text-primary-700 border-primary-200";
    case "Em Negociação":
    case "Em Proposta":
      return "bg-status-warning-soft text-status-warning border-status-warning/30";
    case "Vendido":
    case "Em Rescisão":
      return "bg-status-critical-soft text-status-critical border-status-critical/30";
    case "Alugado":
    case "Em Contrato":
    case "Disponível":
      return "bg-status-ok-soft text-status-ok border-status-ok/30";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
};

export function PropertyDetails() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const { properties } = usePropertiesContext();

  const fromContext = useMemo(
    () => (id ? properties.find((p) => p.id === id) : null),
    [properties, id],
  );

  const fallbackQuery = useQuery({
    queryKey: ["property-fallback", id],
    queryFn: async () => {
      if (!id) return null;
      const res = await propertyService.getById(id);
      const dto = unwrapApiData<PropertyDTO>(res);
      return mapPropertyDtoToProperty(dto);
    },
    enabled: !!id && !fromContext,
    staleTime: 30_000,
  });

  const property = fromContext ?? fallbackQuery.data ?? null;

  const [current, setCurrent] = useState(0);

  if (!property && fallbackQuery.isLoading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-muted p-8">
        <p className="text-sm text-muted-foreground">Carregando imóvel…</p>
      </div>
    );
  }

  if (!property) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-muted p-8">
        <EmptyState
          icon={Building2}
          title="Imóvel não encontrado"
          message="Não foi possível localizar este imóvel."
          className="border-none bg-transparent"
          action={<Button onClick={() => navigate(-1)}>Voltar</Button>}
        />
      </div>
    );
  }

  const gallery = property.images?.length ? property.images : property.image ? [{ url: property.image }] : [];
  const hasNav = gallery.length > 1;

  return (
    <div className="flex flex-col h-full bg-muted overflow-auto">
      <div className="flex-none px-6 py-4 lg:px-8 border-b border-border bg-card sticky top-0 z-20">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground font-medium truncate">
                REF: {property.id}
              </p>
              <h1 className="text-lg font-bold text-foreground truncate">{property.title}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={clsx(
                "px-2.5 py-1 rounded-md border text-[10px] font-bold uppercase tracking-wider",
                getStatusPill(property.status),
              )}
            >
              {property.status}
            </span>
            <Can permission="properties:write">
              <Button variant="outline" onClick={() => navigate(`/properties/${property.id}?edit=1`)}>
                <Pencil className="w-4 h-4" /> Editar
              </Button>
            </Can>
          </div>
        </div>
      </div>

      <div className="flex-1 p-6 lg:p-8">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="bg-card rounded-3xl border border-border shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-5">
            <div className="lg:col-span-3 bg-muted">
              {gallery.length > 0 ? (
                <Carousel
                  opts={{ loop: true }}
                  className="h-[280px] sm:h-[360px] lg:h-[440px]"
                  setApi={(api) => {
                    if (!api) return;
                    setCurrent(api.selectedScrollSnap());
                    api.on("select", () => setCurrent(api.selectedScrollSnap()));
                  }}
                >
                  <CarouselContent className="h-full">
                    {gallery.map((img, idx) => (
                      <CarouselItem key={`${img.url}-${idx}`} className="h-full">
                        <img
                          src={getImgproxyUrl(toGatewayUrl(img.url), { width: 1400, height: 900 })}
                          alt={property.title}
                          className="w-full h-full object-cover"
                        />
                      </CarouselItem>
                    ))}
                  </CarouselContent>
                  {hasNav ? (
                    <>
                      <CarouselPrevious className="left-4 top-1/2 -translate-y-1/2" />
                      <CarouselNext className="right-4 top-1/2 -translate-y-1/2" />
                    </>
                  ) : null}
                </Carousel>
              ) : (
                <div className="h-[280px] sm:h-[360px] lg:h-[440px] flex items-center justify-center text-muted-foreground">
                  <Building2 className="w-10 h-10" />
                </div>
              )}
              {hasNav ? (
                <div className="px-5 py-3 text-xs text-muted-foreground bg-card border-t border-border flex items-center justify-between">
                  <span>
                    {current + 1} / {gallery.length}
                  </span>
                  <span className="truncate">{property.type}</span>
                </div>
              ) : null}
            </div>

            <div className="lg:col-span-2 p-6 lg:p-8 space-y-5">
              <div className="space-y-2">
                {property.sharedFrom?.companyName ? (
                  <SharedBadge companyName={property.sharedFrom.companyName} size="md" />
                ) : null}
                <div className="flex items-start gap-3 text-muted-foreground">
                  <MapPin className="w-5 h-5 text-primary-500 shrink-0 mt-0.5" />
                  <span className="text-sm font-medium leading-snug">
                    {formatPropertyAddress(property.address)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-2xl border border-border bg-muted/60 flex flex-col items-center">
                  <Bed className="w-5 h-5 text-muted-foreground mb-1" />
                  <span className="text-lg font-bold text-foreground">{property.beds}</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Quartos
                  </span>
                </div>
                <div className="p-3 rounded-2xl border border-border bg-muted/60 flex flex-col items-center">
                  <Bath className="w-5 h-5 text-muted-foreground mb-1" />
                  <span className="text-lg font-bold text-foreground">{property.baths}</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Banheiros
                  </span>
                </div>
                <div className="p-3 rounded-2xl border border-border bg-muted/60 flex flex-col items-center">
                  <Square className="w-5 h-5 text-muted-foreground mb-1" />
                  <span className="text-lg font-bold text-foreground">{property.area}</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    m²
                  </span>
                </div>
                <div className="p-3 rounded-2xl border border-border bg-muted/60 flex flex-col items-center">
                  <Building2 className="w-5 h-5 text-muted-foreground mb-1" />
                  <span className="text-lg font-bold text-foreground">{property.type}</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Tipo
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-4">
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">
                  Descrição
                </p>
                <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                  {property.description || "Nenhuma descrição cadastrada."}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
