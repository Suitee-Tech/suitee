import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import type { Charge } from "../services/charge.service";
import CobrancasPage from "./CobrancasPage";

const testState = vi.hoisted(() => ({
  charges: [
    {
      id: "charge-1",
      tenant_id: "tenant-1",
      contract_id: "contract-1",
      tenant_party_id: "tenant-1",
      owner_id: "owner-uuid-1",
      property_id: "prop-1",
      type: "rent",
      description: "Aluguel 12/2026",
      reference_month: "2026-12",
      amount: 1500,
      late_fee: 0,
      interest: 0,
      discount: 0,
      total_amount: 1500,
      due_date: "2026-12-10",
      status: "PENDING",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
      line_items: [
        { id: "li-1", description: "Aluguel base", amount_cents: 100000, allocation_type: "owner_payable" },
        { id: "li-2", description: "Condomínio", amount_cents: 50000, allocation_type: "owner_payable" },
      ],
    } as Charge,
  ],
  contracts: [
    {
      id: "contract-1",
      type: "rent",
      property_id: "prop-1",
      property_title: "Apartamento Paulista",
      customer_id: "tenant-1",
      client: "João Locatário",
      value: 1500,
      status: "ACTIVE",
    },
  ],
  properties: [
    {
      id: "prop-1",
      title: "Apartamento Paulista",
      ownerId: "owner-uuid-1",
    },
  ],
  leads: [
    {
      id: "owner-uuid-1",
      name: "Ana Proprietária Teste",
    },
  ],
}));

vi.mock("../hooks/useProofPolicy", () => ({
  useProofPolicy: () => ({ proofRequired: false, loading: false }),
}));

vi.mock("../services/invoice.service", () => ({
  invoiceService: { list: vi.fn().mockResolvedValue([]) },
}));

vi.mock("../context/FinanceContext", () => ({
  useFinanceContext: () => ({
    charges: testState.charges,
    addCharge: vi.fn(),
    markChargePaid: vi.fn(),
    updateCharge: vi.fn(),
    cancelCharge: vi.fn(),
    reverseCharge: vi.fn(),
    notifyCharge: vi.fn(),
    transactions: [],
    errors: { charges: null },
    loading: { charges: false },
    refetchCharges: vi.fn(),
    refetchTransactions: vi.fn(),
  }),
}));

vi.mock("../context/ContractsContext", () => ({
  useContractsContext: () => ({ contracts: testState.contracts }),
}));

vi.mock("../context/PropertiesContext", () => ({
  usePropertiesContext: () => ({ properties: testState.properties }),
}));

vi.mock("../context/LeadsContext", () => ({
  useLeadsContext: () => ({ leads: testState.leads }),
}));

vi.mock("../context/FocusModeContext", () => ({
  useFocusMode: () => ({ focusMode: false }),
}));

vi.mock("../context/AuditLogContext", () => ({
  useAuditLogContext: () => ({ getAuditLog: vi.fn() }),
}));

vi.mock("./Finance/CobrancasSection", () => ({
  CobrancasSection: ({
    charges,
    onRegisterPayment,
    setShowNovaCobranca,
  }: {
    charges: Charge[];
    onRegisterPayment: (
      tx: { id: string; _chargeId: string; _source: "charge"; valor: number },
      defaultAmount?: number,
    ) => void;
    setShowNovaCobranca: (open: boolean) => void;
  }) => (
    <div>
      <button
        type="button"
        onClick={() =>
          onRegisterPayment(
            { id: charges[0].id, _chargeId: charges[0].id, _source: "charge", valor: charges[0].amount },
            charges[0].amount,
          )
        }
      >
        Baixar linha
      </button>
      <button type="button" onClick={() => setShowNovaCobranca(true)}>
        Abrir Nova Cobrança
      </button>
    </div>
  ),
}));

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

describe("CobrancasPage — regressões de recebimentos", () => {
  it("passa o objeto charge ao acionar Baixar da linha e exibe Destinos do valor no MarkPaidModal", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(
      <MemoryRouter>
        <CobrancasPage />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole("button", { name: "Baixar linha" }));

    await waitFor(() => expect(screen.getByRole("heading", { name: "Destinos do valor" })).toBeInTheDocument());
    expect(screen.getByText(/Valor desta baixa/i)).toBeInTheDocument();
  });

  it("passa leads ao NovaCobrancaModal para exibir o nome do proprietário em vez do UUID", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(
      <MemoryRouter>
        <CobrancasPage />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole("button", { name: "Abrir Nova Cobrança" }));
    await user.click(await screen.findByRole("combobox", { name: /contrato/i }));
    await user.click(await screen.findByText(/Apartamento Paulista - João Locatário/i));

    await waitFor(() => expect(screen.getByText("Ana Proprietária Teste")).toBeInTheDocument());
    expect(screen.queryByText("owner-uuid-1")).not.toBeInTheDocument();
  });
});
