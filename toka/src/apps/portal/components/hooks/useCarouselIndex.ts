import { useEffect, useState } from "react";
import type { CarouselApi } from "../../../../shared/ui/carousel";

/** Índice da foto visível, acompanhando o Embla (arraste, seta ou teclado). */
export function useCarouselIndex(api?: CarouselApi): number {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!api) return;
    const onSelect = () => setIndex(api.selectedScrollSnap());
    onSelect();
    api.on("select", onSelect);
    api.on("reInit", onSelect);
    return () => {
      api.off("select", onSelect);
      api.off("reInit", onSelect);
    };
  }, [api]);
  return index;
}
