import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MetricValue, resolveMetricCharCount } from "./metric-value";

describe("resolveMetricCharCount", () => {
  it("aplica piso mínimo de 6 caracteres para números curtos", () => {
    expect(resolveMetricCharCount(7)).toBe(6);
    expect(resolveMetricCharCount("42%")).toBe(6);
  });

  it("preserva a contagem exata para valores monetários longos", () => {
    expect(resolveMetricCharCount("R$ 3.580.000,00")).toBe(15);
    expect(resolveMetricCharCount("R$ 128.450.000,00")).toBe(17);
  });

  it("limita o teto em 26 caracteres", () => {
    expect(resolveMetricCharCount("R$ 999.999.999.999.999,00")).toBe(25);
    expect(resolveMetricCharCount("R$ 999.999.999.999.999.999,00")).toBe(26);
  });

  it("extrai comprimento de conteúdo composto com children", () => {
    const count = resolveMetricCharCount(
      undefined,
      <>
        12 <span className="text-sm">/ 30 ativos</span>
      </>,
    );
    expect(count).toBe("12 / 30 ativos".length);
  });
});

describe("MetricValue", () => {
  it("renderiza container @container, tag semântica e classes de escala sem truncate/nowrap", () => {
    const { container } = render(
      <MetricValue as="h2" value="R$ 3.580.000,00" size="hero" className="text-white" />,
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("metric-container");

    const heading = screen.getByRole("heading", { level: 2, name: "R$ 3.580.000,00" });
    expect(heading.className).toContain("metric-value");
    expect(heading.className).toContain("metric-value--hero");
    expect(heading.className).toContain("text-white");
    expect(heading.className).not.toContain("truncate");
    expect(heading.className).not.toContain("whitespace-nowrap");
    expect(heading.style.getPropertyValue("--mv-chars")).toBe("15");
  });

  it("suporta renderização semântica como dd dentro de dl", () => {
    const { container } = render(
      <dl>
        <dt>Valor</dt>
        <MetricValue as="dd" value="R$ 150.000,00" size="xs" className="text-status-ok" />
      </dl>,
    );

    const dd = container.querySelector("dd");
    expect(dd).not.toBeNull();
    expect(dd!.className).toContain("metric-container");

    const text = screen.getByText("R$ 150.000,00");
    expect(text.tagName).toBe("SPAN");
    expect(text.className).toContain("metric-value--xs");
    expect(text.className).toContain("text-status-ok");
  });
});
