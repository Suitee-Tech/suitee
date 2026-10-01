import { useCallback, useEffect, useState } from "react";
import { ImageOff } from "lucide-react";

import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from "../../../shared/ui/carousel";
import { getImgproxyUrl } from "../../../shared/services/imgproxy";
import { toGatewayUrl } from "../../../shared/services/api";
import { cn } from "../../../shared/ui/utils";

export type PropertyGalleryImage = { url: string; description?: string };

type Props = {
  images?: PropertyGalleryImage[] | null;
  fallbackUrl?: string;
  alt?: string;
  className?: string;
};

/**
 * Galeria do imóvel no portal do cliente: foto grande com arraste (swipe),
 * contador e miniaturas para pular direto para um ambiente. A legenda cadastrada
 * ("Fachada", "Sala de estar") aparece sobre a imagem — é o que dá contexto ao
 * cliente que está decidindo.
 *
 * Antes o detalhe mostrava só um placeholder de ícone quando o imóvel não vinha
 * no formato esperado; a galeria é o principal ativo visual da decisão.
 */
export function PropertyGallery({ images, fallbackUrl, alt, className }: Props) {
  const items = (images ?? []).filter((image) => image?.url);
  const single = items[0]?.url || fallbackUrl || "";
  const hasCarousel = items.length > 1;
  const [api, setApi] = useState<CarouselApi>();
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    if (!api) return;
    const onSelect = () => setSelected(api.selectedScrollSnap());
    onSelect();
    api.on("select", onSelect);
    api.on("reInit", onSelect);
    return () => {
      api.off("select", onSelect);
      api.off("reInit", onSelect);
    };
  }, [api]);

  const goTo = useCallback((index: number) => api?.scrollTo(index), [api]);

  if (!single && items.length === 0) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-2 bg-muted text-muted-foreground", className)}>
        <ImageOff className="w-8 h-8" aria-hidden="true" />
        <p className="text-xs">Fotos em preparação</p>
      </div>
    );
  }

  if (!hasCarousel) {
    return (
      <div className={cn("relative bg-muted", className)}>
        <img
          src={getImgproxyUrl(toGatewayUrl(single), { width: 1200, height: 800 })}
          alt={alt || items[0]?.description || "Imóvel"}
          className="w-full h-full object-cover"
          loading="lazy"
          decoding="async"
        />
      </div>
    );
  }

  return (
    <div className={cn("relative bg-muted", className)}>
      <Carousel opts={{ loop: true }} setApi={setApi} className="h-full">
        <CarouselContent className="h-full ml-0">
          {items.map((image, index) => (
            <CarouselItem key={`${image.url}-${index}`} className="h-full pl-0">
              <img
                src={getImgproxyUrl(toGatewayUrl(image.url), { width: 1200, height: 800 })}
                alt={image.description || alt || `Foto ${index + 1}`}
                className="w-full h-full object-cover"
                loading={index === 0 ? "eager" : "lazy"}
                decoding="async"
              />
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>

      {items[selected]?.description ? (
        <span className="absolute bottom-3 left-3 rounded-full bg-foreground/70 px-3 py-1 text-caption font-semibold text-background backdrop-blur-sm">
          {items[selected].description}
        </span>
      ) : null}
      <span
        className="absolute right-3 top-3 rounded-full bg-foreground/70 px-2.5 py-1 text-caption font-bold text-background tabular-nums backdrop-blur-sm"
        aria-live="polite"
      >
        {selected + 1}/{items.length}
      </span>

      {/* Miniaturas: pular direto para o ambiente que interessa. */}
      <div className="mt-2 flex gap-2 overflow-x-auto px-1 pb-1">
        {items.map((image, index) => (
          <button
            key={`thumb-${image.url}-${index}`}
            type="button"
            onClick={() => goTo(index)}
            aria-label={`Ver foto ${index + 1}${image.description ? `: ${image.description}` : ""}`}
            aria-current={index === selected}
            className={cn(
              "h-14 w-20 shrink-0 overflow-hidden rounded-lg border-2 transition-colors",
              index === selected ? "border-primary" : "border-transparent opacity-70",
            )}
          >
            <img
              src={getImgproxyUrl(toGatewayUrl(image.url), { width: 240, height: 168 })}
              alt=""
              className="h-full w-full object-cover"
              loading="lazy"
              decoding="async"
            />
          </button>
        ))}
      </div>
    </div>
  );
}
