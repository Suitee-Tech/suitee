import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SuiteeIntelligenceMark, stepGlyphTransform } from "./SuiteeIntelligenceMark";

// A marca do produto existia em quatro desenhos diferentes (navbar, cabeçalho do
// chat, avatar do assistente e indicador "digitando"). Este teste fixa o
// contrato único: mesma moldura, glifo e estados.
describe("SuiteeIntelligenceMark", () => {
  it("desenha o brilho da marca por padrão", () => {
    render(<SuiteeIntelligenceMark />);

    const marca = screen.getByTestId("suitee-intelligence-mark");
    expect(marca.querySelector(".lucide-sparkles")).not.toBeNull();
    expect(marca.className).toContain("h-8");
  });

  it("troca o brilho pela coroa no perfil sem acesso, sem mudar a moldura orgânica", () => {
    render(<SuiteeIntelligenceMark locked />);

    const marca = screen.getByTestId("suitee-intelligence-mark");
    expect(marca.querySelector(".lucide-crown")).not.toBeNull();
    expect(marca.querySelector(".lucide-sparkles")).toBeNull();
    expect(marca.className).toContain("ai-blob-shape");
  });

  it("respeita os tamanhos usados no produto, incluindo bolha flutuante", () => {
    const { unmount: u1 } = render(<SuiteeIntelligenceMark size="sm" />);
    expect(screen.getByTestId("suitee-intelligence-mark").className).toContain("h-7");
    u1();
    const { unmount: u2 } = render(<SuiteeIntelligenceMark size="lg" />);
    expect(screen.getByTestId("suitee-intelligence-mark").className).toContain("h-9");
    u2();
    render(<SuiteeIntelligenceMark size="bubble" fluid />);
    const bubble = screen.getByTestId("suitee-intelligence-mark");
    expect(bubble.className).toContain("h-14");
    expect(bubble.className).toContain("bg-transparent");
    expect(bubble.querySelector(".ai-orb-gradient")).toBeNull();
    expect(bubble.querySelector(".ai-orb-aura")).toBeNull();
    const glyphMotion = screen.getByTestId("suitee-intelligence-glyph-motion");
    expect(glyphMotion.className).toContain("will-change-transform");
    const glyphClass = glyphMotion.querySelector(".lucide-sparkles")?.getAttribute("class") ?? "";
    expect(glyphClass).toContain("text-white");
    expect(glyphClass).toContain("fill-current");
    expect(glyphClass).not.toContain("text-primary");
    const fluidStage = screen.getByTestId("suitee-intelligence-fluid-glass");
    const fluidRoot = fluidStage.querySelector(".fluid-glass");
    expect(fluidRoot).toHaveAttribute("data-interaction", "follow");
    expect(fluidRoot).not.toHaveAttribute("data-preset");
  });

  it("no tom de destaque usa a cor primária sólida, halo em gradiente OKLCH e camada fluida", () => {
    render(<SuiteeIntelligenceMark tone="prominent" live />);

    const marca = screen.getByTestId("suitee-intelligence-mark");
    // Sólido na primária (não o gradiente suave do chat) — é o que dá destaque
    // na barra, ao lado de botões de ícone comuns.
    expect(marca.className).toContain("bg-primary");
    expect(marca.className).not.toContain("from-primary/10");
    const halo = marca.querySelector('[class*="blur-md"]');
    expect(halo).not.toBeNull();
    expect(halo?.className).toContain("ai-orb-aura");
    const orbGradient = marca.querySelector(".ai-orb-gradient");
    expect(orbGradient).not.toBeNull();
    expect(orbGradient?.className).toContain("animate-ai-gradient");
  });

  it("no tom suave aplica superfície frosted com transição refinada de gradiente", () => {
    render(<SuiteeIntelligenceMark tone="soft" />);
    const marca = screen.getByTestId("suitee-intelligence-mark");
    expect(marca.querySelector(".ai-orb-soft-surface")).not.toBeNull();
  });

  it("é decorativa: o nome acessível fica no botão que a contém", () => {
    render(<SuiteeIntelligenceMark />);

    expect(screen.getByTestId("suitee-intelligence-mark")).toHaveAttribute("aria-hidden", "true");
  });

  it("só anima quando o movimento é seguro e no estado certo", () => {
    const { unmount } = render(<SuiteeIntelligenceMark pulse="hover" />);
    const comHover = screen.getByTestId("suitee-intelligence-mark").querySelector('[class*="animate-ai-pulse"]');
    // Anel aparece no hover do container, com `motion-safe`.
    expect(comHover?.className).toContain("group-hover:opacity-100");
    expect(comHover?.className).toContain("motion-safe:group-hover:animate-ai-pulse");
    unmount();

    render(<SuiteeIntelligenceMark live pulse="always" shimmer />);
    const sempre = screen.getByTestId("suitee-intelligence-mark").querySelector('[class*="animate-ai-pulse"]');
    expect(sempre?.className).toContain("motion-safe:animate-ai-pulse");
    expect(screen.getByTestId("suitee-intelligence-mark").querySelector('[class*="animate-ai-core"]')).not.toBeNull();
  });

  it("acopla paralaxe, inclinação 3D e reset de movimento reduzido do ícone ao FluidGlass", () => {
    const track = { hoverEnergy: 0, lookX: 0, lookY: 0 };
    const active = stepGlyphTransform(
      track,
      {
        x: 2,
        y: -1,
        tiltX: 0.08,
        tiltY: 0.12,
        pointerX: 0.8,
        pointerY: -0.5,
        hovered: true,
        stretch: 1.06,
        scale: 1,
        time: 1.2,
        dt: 0.016,
      },
      { parallax: 2.4, activeEnergy: true },
    );
    expect(active).toContain("perspective(140px)");
    expect(active).toContain("rotateX(");
    expect(active).toContain("rotateY(");
    expect(track.hoverEnergy).toBeGreaterThan(0);

    const reset = stepGlyphTransform(
      track,
      {
        x: 0,
        y: 0,
        tiltX: 0,
        tiltY: 0,
        pointerX: 0,
        pointerY: 0,
        hovered: false,
        stretch: 1,
        scale: 1,
        time: 0,
        dt: 0,
      },
      { parallax: 2.4, activeEnergy: false },
    );
    expect(reset).toBe("");
    expect(track.hoverEnergy).toBe(0);
  });
});
