import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FluidGlass from "./FluidGlass";

describe("FluidGlass", () => {
  it("renderiza canvas, container e fallback seguro sem WebGL2 em ambiente headless", () => {
    const { container } = render(
      <FluidGlass
        text="Look closer."
        shape="blob"
        size={260}
        refraction={1.3}
        dispersion={0.35}
        interaction="follow"
        color="#10b981"
        tint={0.4}
        reflection={0.8}
      />,
    );

    const root = container.querySelector(".fluid-glass");
    expect(root).not.toBeNull();
    expect(root).toHaveAttribute("data-interaction", "follow");
    expect(container.querySelector("canvas.fluid-glass__canvas")).not.toBeNull();
    expect(screen.getByText("Look closer.")).toBeInTheDocument();
  });

  it("permite uso puramente decorativo sem rótulo oculto", () => {
    const { container } = render(
      <FluidGlass
        text=""
        shape="blob"
        refraction={1.3}
        dispersion={0.35}
        tint={0.58}
        interaction="follow"
        idleDrift={0.16}
        followRange={0.26}
        shadow={0.22}
        shadowProjection={0.28}
        elevation={0.12}
        onMotion={() => {}}
        morphOnClick={false}
      />,
    );

    expect(container.querySelector(".fluid-glass__label")).toBeNull();
    const root = container.querySelector(".fluid-glass");
    expect(root).not.toHaveAttribute("data-preset");
    expect(root).not.toHaveAttribute("data-clickable");
  });
});
