import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DealDTO } from "../../../../shared/services/deal.service";
import { AnalysisTab } from "./AnalysisTab";

const mocks = vi.hoisted(() => ({
  updateDueDiligence: vi.fn(),
  updatePartyDueDiligence: vi.fn(),
  notifyApiError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("../../../../shared/context/DealsContext", () => ({
  useDealsContext: () => ({
    updateDueDiligence: mocks.updateDueDiligence,
    updatePartyDueDiligence: mocks.updatePartyDueDiligence,
  }),
}));

vi.mock("../../../../shared/services/errorToast", () => ({
  notifyApiError: mocks.notifyApiError,
}));

vi.mock("../../../../shared/config/flags", () => ({
  flags: { multiPartyUI: true },
}));

vi.mock("../../../../shared/components/PartyDueDiligenceCard", () => ({
  PartyDueDiligenceCard: ({ party }: { party: { name: string } }) => (
    <div>Análise individual: {party.name}</div>
  ),
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function makeDeal(withParty = false): DealDTO {
  return {
    id: "deal-1",
    tenant_id: "tenant-1",
    type: "RENT",
    status: "ANALYSIS",
    property_id: "property-1",
    owner_id: "owner-1",
    customer_id: "customer-1",
    broker_id: "broker-1",
    value: 3_200,
    commission: 0,
    created_at: "2026-07-28T12:00:00.000Z",
    updated_at: "2026-07-28T12:00:00.000Z",
    due_diligence: {
      score_serasa: 700,
      cnd_status: "OK",
      legal_opinion: "Sem restrições",
      status: "PENDING",
      updated_at: "2026-07-28T12:00:00.000Z",
    },
    parties: withParty
      ? [
          {
            id: "party-1",
            name: "Fernando Pessoa",
            email: "fernando@example.com",
            role: "tenant",
            is_primary: true,
            created_at: "2026-07-28T12:00:00.000Z",
            updated_at: "2026-07-28T12:00:00.000Z",
          },
        ]
      : [],
    signers: [],
  };
}

describe("AnalysisTab async state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses the canonical context mutation and keeps the aggregate editor pending", async () => {
    const user = userEvent.setup();
    const request = deferred<DealDTO | null>();
    mocks.updateDueDiligence.mockReturnValueOnce(request.promise);
    render(<AnalysisTab dealDetails={makeDeal()} />);

    await user.click(screen.getByRole("button", { name: "Editar" }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(mocks.updateDueDiligence).toHaveBeenCalledWith(
      "deal-1",
      expect.objectContaining({
        score_serasa: 700,
        cnd_status: "OK",
        legal_opinion: "Sem restrições",
        status: "PENDING",
      }),
    );
    expect(screen.getByRole("button", { name: "Salvando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();

    await act(async () => {
      request.resolve(makeDeal());
      await request.promise;
    });

    await waitFor(() => {
      expect(mocks.toastSuccess).toHaveBeenCalledWith("Análise atualizada!");
    });
    expect(screen.queryByRole("button", { name: "Salvar" })).not.toBeInTheDocument();
  });

  it("keeps aggregate edits visible when persistence fails", async () => {
    const user = userEvent.setup();
    const error = new Error("update failed");
    mocks.updateDueDiligence.mockRejectedValueOnce(error);
    render(<AnalysisTab dealDetails={makeDeal()} />);

    await user.click(screen.getByRole("button", { name: "Editar" }));
    await user.clear(screen.getByPlaceholderText("Ex: 750"));
    await user.type(screen.getByPlaceholderText("Ex: 750"), "650");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => {
      expect(mocks.notifyApiError).toHaveBeenCalledWith(error, {
        context: "Atualizar análise",
      });
    });
    expect(screen.getByDisplayValue("650")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });

  it("can switch from the aggregate view to party cards without changing hook order", () => {
    const view = render(<AnalysisTab dealDetails={makeDeal()} />);
    expect(screen.getByText("Consulta CPF/CNPJ")).toBeInTheDocument();

    view.rerender(<AnalysisTab dealDetails={makeDeal(true)} />);

    expect(screen.getByText("Análise individual: Fernando Pessoa")).toBeInTheDocument();
    expect(screen.getByText("Due Diligence agregada")).toBeInTheDocument();
  });
});
