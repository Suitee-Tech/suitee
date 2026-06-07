import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import { NovoRepasseModal } from "./NovoRepasseModal";

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.scrollIntoView ??= vi.fn();
  proto.hasPointerCapture ??= vi.fn(() => false);
  proto.setPointerCapture ??= vi.fn();
  proto.releasePointerCapture ??= vi.fn();
  (globalThis as Record<string, unknown>).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

describe("NovoRepasseModal", () => {
  it("calcula o repasse líquido = bruto − admin − irrf − outros", () => {
    render(<NovoRepasseModal contracts={[]} onClose={vi.fn()} onSave={vi.fn()} />);
    // Ordem dos MoneyField: bruto, taxa admin, irrf, outros descontos.
    const money = screen.getAllByPlaceholderText("R$ 0,00") as HTMLInputElement[];
    expect(money).toHaveLength(4);

    fireEvent.change(money[0], { target: { value: "200000" } }); // R$ 2.000,00
    fireEvent.change(money[1], { target: { value: "20000" } }); // R$ 200,00
    fireEvent.change(money[2], { target: { value: "5000" } }); // R$ 50,00
    // líquido = 2000 − 200 − 50 − 0 = 1750
    expect(screen.getByText(/1\.750,00/)).toBeInTheDocument();
  });

  it("desabilita o submit enquanto o líquido for <= 0", () => {
    render(<NovoRepasseModal contracts={[]} onClose={vi.fn()} onSave={vi.fn()} />);
    const submit = screen.getByRole("button", { name: /agendar repasse/i });
    expect(submit).toBeDisabled();

    const money = screen.getAllByPlaceholderText("R$ 0,00") as HTMLInputElement[];
    fireEvent.change(money[0], { target: { value: "100000" } }); // R$ 1.000,00 -> líquido 1000
    expect(submit).not.toBeDisabled();
  });
});
