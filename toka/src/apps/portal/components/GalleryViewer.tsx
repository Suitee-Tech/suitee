import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from "../../../shared/ui/carousel";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "../../../shared/ui/dialog";
import { cn } from "../../../shared/ui/utils";
import { useCarouselIndex } from "./hooks/useCarouselIndex";
import type { PropertyGalleryImage } from "./PropertyGallery";

export interface GalleryViewerProps {
  items: PropertyGalleryImage[];
  alt?: string;
  open: boolean;
  startIndex: number;
  hasCarousel: boolean;
  onOpenChange: (open: boolean) => void;
  onApiChange: (api: CarouselApi | undefined) => void;
  slideLabel: (index: number, description?: string) => string;
  imageUrl: (url: string, width: number, height: number) => string;
}

export function GalleryViewer({
  items,
  alt,
  open,
  startIndex,
  hasCarousel,
  onOpenChange,
  onApiChange,
  slideLabel,
  imageUrl,
}: GalleryViewerProps) {
  const total = items.length;
  const [viewerApi, setViewerApi] = useState<CarouselApi>();
  const viewerIndex = useCarouselIndex(viewerApi);

  const handleSetApi = (api: CarouselApi) => {
    setViewerApi(api);
    onApiChange(api);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="inset-0 top-0 left-0 h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 gap-0 rounded-none border-0 bg-black p-0 text-white data-[state=closed]:animate-none data-[state=open]:animate-none sm:max-w-none"
      >
        <DialogTitle className="sr-only">{`Fotos de ${alt || "imóvel"}`}</DialogTitle>
        <div className="flex h-full w-full flex-col">
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-caption font-semibold text-white/70 tabular-nums" aria-live="polite">
              {`${viewerIndex + 1}/${total}`}
            </span>
            <DialogClose className="rounded-full p-2 text-white/80 transition hover:bg-white/10 hover:text-white">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
              </svg>
              <span className="sr-only">Fechar</span>
            </DialogClose>
          </div>

          <Carousel opts={{ loop: true, startIndex }} setApi={handleSetApi} className="min-h-0 flex-1">
            <CarouselContent className="h-full ml-0">
              {items.map((image, index) => (
                <CarouselItem
                  key={`viewer-${image.url}-${index}`}
                  className="flex h-full items-center justify-center pl-0"
                  aria-label={slideLabel(index, image.description)}
                >
                  <img
                    src={imageUrl(image.url, 1600, 1200)}
                    alt={image.description || alt || `Foto ${index + 1}`}
                    className="max-h-full max-w-full object-contain"
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                  />
                </CarouselItem>
              ))}
            </CarouselContent>
            {hasCarousel && (
              <>
                <button
                  type="button"
                  onClick={() => viewerApi?.scrollPrev()}
                  aria-label="Foto anterior"
                  className="absolute left-2 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
                >
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => viewerApi?.scrollNext()}
                  aria-label="Próxima foto"
                  className="absolute right-2 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
                >
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </button>
              </>
            )}
          </Carousel>

          <div className="flex flex-col items-center gap-3 px-6 pb-8 pt-3 text-center">
            {items[viewerIndex]?.description && (
              <p className="text-sm font-semibold text-white">{items[viewerIndex].description}</p>
            )}
            {hasCarousel && (
              <div className="flex items-center gap-1.5">
                {items.map((image, index) => (
                  <button
                    key={`dot-${image.url}-${index}`}
                    type="button"
                    onClick={() => viewerApi?.scrollTo(index)}
                    aria-label={`Ir para foto ${index + 1}`}
                    aria-current={index === viewerIndex}
                    className={cn(
                      "h-1.5 rounded-full transition-all",
                      index === viewerIndex ? "w-6 bg-white" : "w-1.5 bg-white/40 hover:bg-white/70",
                    )}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
