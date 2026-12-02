import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Carousel, CarouselContent, CarouselItem } from "./carousel";

vi.mock("embla-carousel-react", () => ({
  default: () => [vi.fn(), undefined],
}));

describe("Carousel", () => {
  it("constrains the carousel-content viewport to h-full and overflow-hidden", () => {
    const { container } = render(
      <Carousel className="h-[440px]">
        <CarouselContent className="h-full">
          <CarouselItem className="h-full">
            <img src="/foto.jpg" alt="Sala" className="w-full h-full object-cover" />
          </CarouselItem>
        </CarouselContent>
      </Carousel>,
    );

    const viewport = container.querySelector('[data-slot="carousel-content"]');
    expect(viewport).toHaveClass("overflow-hidden", "h-full");
    expect(screen.getByRole("img", { name: "Sala" })).toHaveClass("w-full", "h-full", "object-cover");
  });
});
