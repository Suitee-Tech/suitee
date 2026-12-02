import { useRef } from "react";
import { render, act } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { useDomVariableHighlight } from "./useDomVariableHighlight";

function HighlightHarness({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useDomVariableHighlight(ref, true);
  return <div ref={ref} dangerouslySetInnerHTML={{ __html: html }} />;
}

describe("useDomVariableHighlight", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("diferencia variáveis identificadas do sistema de variáveis pendentes", () => {
    const { container } = render(
      <HighlightHarness html="<p>Tipo: {{deal_type}} · Custom: {{clausula_custom}}</p>" />,
    );

    act(() => {
      vi.advanceTimersByTime(600);
    });

    const known = container.querySelector('[data-variable-key="deal_type"]');
    const unknown = container.querySelector('[data-variable-key="clausula_custom"]');

    expect(known).toHaveAttribute("data-variable-status", "identified");
    expect(known).toHaveClass("variable-highlight");
    expect(known).not.toHaveClass("variable-highlight-unidentified");

    expect(unknown).toHaveAttribute("data-variable-status", "unidentified");
    expect(unknown).toHaveClass("variable-highlight", "variable-highlight-unidentified");
  });
});
