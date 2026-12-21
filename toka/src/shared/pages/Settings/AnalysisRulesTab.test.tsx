import { createRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { DEFAULT_ANALYSIS_POLICY } from "../../documents/analysisPolicy";
import { analysisPolicyQueryKey } from "../../hooks/useAnalysisPolicy";
import type { TabRef } from "./_shared";
import { AnalysisRulesTab } from "./AnalysisRulesTab";

const mocks = vi.hoisted(() => ({
  getAnalysisPolicy: vi.fn(),
  updateSaleAnalysisPolicy: vi.fn(),
  updateRentAnalysisPolicy: vi.fn(),
}));

vi.mock("../../services/settings.service", () => ({
  settingsService: {
    getAnalysisPolicy: mocks.getAnalysisPolicy,
    updateSaleAnalysisPolicy: mocks.updateSaleAnalysisPolicy,
    updateRentAnalysisPolicy: mocks.updateRentAnalysisPolicy,
  },
}));

describe("AnalysisRulesTab — contextos isolados", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAnalysisPolicy.mockResolvedValue({
      ...DEFAULT_ANALYSIS_POLICY,
      spouse_inherits_by_deal_type: { SALE: true, RENT: true },
    });
    mocks.updateSaleAnalysisPolicy.mockResolvedValue({
      ...DEFAULT_ANALYSIS_POLICY,
      revision: 2,
      spouse_inherits_by_deal_type: { SALE: false, RENT: true },
    });
    mocks.updateRentAnalysisPolicy.mockResolvedValue({
      ...DEFAULT_ANALYSIS_POLICY,
      revision: 2,
      spouse_inherits_by_deal_type: { SALE: true, RENT: true },
    });
  });

  it("Compra e Venda exibe apenas papéis de venda e salva no endpoint /sale", async () => {
    const ref = createRef<TabRef>();
    const onChange = vi.fn();
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <AnalysisRulesTab ref={ref} dealType="SALE" onChange={onChange} />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Regras de Análise — Compra e Venda" }),
      ).toBeInTheDocument();
    });
    expect(screen.getByText("Comprador")).toBeInTheDocument();
    expect(screen.getByText("Proprietário (Vendedor)")).toBeInTheDocument();
    expect(screen.queryByText("Inquilino")).not.toBeInTheDocument();
    expect(screen.getByText(/Permissões & Acessos/)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Compra e Venda — Comprador — Score: Opcional/i }),
    );
    expect(onChange).toHaveBeenCalledTimes(1);

    await act(async () => {
      await ref.current!.save();
    });
    expect(mocks.updateSaleAnalysisPolicy).toHaveBeenCalledTimes(1);
    expect(mocks.updateRentAnalysisPolicy).not.toHaveBeenCalled();
    expect(mocks.updateSaleAnalysisPolicy.mock.calls[0][0].rules.buyer.score).toBe("required");
    expect(qc.getQueryData(analysisPolicyQueryKey(null))).toMatchObject({ revision: 2 });
  });

  it("Locação exibe apenas papéis de locação e salva no endpoint /rent", async () => {
    const ref = createRef<TabRef>();
    const onChange = vi.fn();
    render(<AnalysisRulesTab ref={ref} dealType="RENT" onChange={onChange} />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Regras de Análise — Locação" }),
      ).toBeInTheDocument();
    });
    expect(screen.getByText("Inquilino")).toBeInTheDocument();
    expect(screen.getByText("Proprietário (Locador)")).toBeInTheDocument();
    expect(screen.queryByText("Comprador")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Locação — Proprietário \(Locador\) — Score: Opcional/i }),
    );
    await act(async () => {
      await ref.current!.save();
    });
    expect(mocks.updateRentAnalysisPolicy).toHaveBeenCalledTimes(1);
    expect(mocks.updateSaleAnalysisPolicy).not.toHaveBeenCalled();
    expect(mocks.updateRentAnalysisPolicy.mock.calls[0][0].rules.owner.score).toBe("required");
  });
});
