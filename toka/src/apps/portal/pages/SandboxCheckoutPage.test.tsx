import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { SandboxCheckoutPage } from "./SandboxCheckoutPage";

const mockFetch = vi.fn();
const mockSimulate = vi.fn();

vi.mock("../../../shared/services/paymentGateway.service", () => ({
  fetchSandboxCheckout: (...args: unknown[]) => mockFetch(...args),
  simulateSandboxCheckout: (...args: unknown[]) => mockSimulate(...args),
}));

describe("SandboxCheckoutPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.location.hash = "";
  });

  it("rejeita link sem token no fragmento (#token=)", async () => {
    render(
      <MemoryRouter initialEntries={["/pagamentos/sandbox/sbx-1?token=legacy-query"]}>
        <Routes>
          <Route path="/pagamentos/sandbox/:chargeId" element={<SandboxCheckoutPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/sem token no fragmento/i)).toBeInTheDocument();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("carrega resumo e executa simulação usando o token do fragmento", async () => {
    window.location.hash = "#token=abc.def";
    mockFetch.mockResolvedValue({
      charge_id: "sbx-1",
      description: "SBX-Teste",
      amount_cents: 1000,
      status: "PENDING",
      due_date: "2026-12-31T00:00:00Z",
      provider: "sandbox",
      is_sandbox: true,
      banner: "AMBIENTE DE SIMULAÇÃO — SEM VALOR FINANCEIRO",
      methods: ["PIX", "BOLETO", "CARD"],
    });
    mockSimulate.mockResolvedValue({
      scenario: "payment.confirmed",
      http_status: 200,
      external_event_id: "evt-1",
      response_body: "{}",
      passed: true,
    });

    render(
      <MemoryRouter initialEntries={["/pagamentos/sandbox/sbx-1"]}>
        <Routes>
          <Route path="/pagamentos/sandbox/:chargeId" element={<SandboxCheckoutPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("SBX-Teste")).toBeInTheDocument();
    expect(screen.getByText(/AMBIENTE DE SIMULAÇÃO/i)).toBeInTheDocument();
    expect(mockFetch).toHaveBeenCalledWith("sbx-1", "abc.def");

    fireEvent.click(screen.getByRole("button", { name: /Confirmar pagamento/i }));
    await waitFor(() => {
      expect(mockSimulate).toHaveBeenCalledWith("sbx-1", "abc.def", "confirm", "PIX", undefined);
    });
  });
});
