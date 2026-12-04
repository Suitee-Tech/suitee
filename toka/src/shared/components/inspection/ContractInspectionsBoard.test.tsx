import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContractInspectionsBoard } from "./ContractInspectionsBoard";
import type { Inspection } from "../../services/inspection.service";

const mocks = vi.hoisted(() => ({
  inspections: [
    {
      id: "9a478397-c59e-4e3e-aa7f-b2def9b20697",
      tenant_id: "tenant-1",
      property_id: "prop-1",
      contract_id: "ct-1",
      type: "PERIODIC",
      status: "Agendada",
      scheduled_date: "2026-12-10T17:00:00Z",
      inspector_id: "supp-1",
      inspector_name: "Ricardo Almeida",
      findings: [
        { id: "f-1", room: "Sala", description: "Piso", condition: "Bom", photos: ["https://x/1.jpg"] },
        { id: "f-2", room: "Sala", description: "Teto", condition: "", photos: [] },
      ],
      created_at: "2026-12-03T10:00:00Z",
      updated_at: "2026-12-03T10:00:00Z",
    },
    {
      id: "20fdfe62-5a0f-43f6-a94a-97f6963e4a4e",
      tenant_id: "tenant-1",
      property_id: "prop-1",
      contract_id: "ct-1",
      type: "ENTRY",
      status: "Concluída",
      scheduled_date: "2026-12-01T14:00:00Z",
      completed_date: "2026-12-01T15:00:00Z",
      inspector_id: "supp-1",
      inspector_name: "Ricardo Almeida",
      findings: [],
      created_at: "2026-12-01T10:00:00Z",
      updated_at: "2026-12-01T15:00:00Z",
    },
  ] as Inspection[],
  reloadInspections: vi.fn().mockResolvedValue(undefined),
  upsertInspection: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("../../context/InspectionsContext", () => ({
  useOptionalInspectionsContext: () => ({
    inspections: mocks.inspections,
    loading: false,
    reloadInspections: mocks.reloadInspections,
    upsertInspection: mocks.upsertInspection,
    addInspection: vi.fn(),
    updateInspection: vi.fn(),
    deleteInspection: vi.fn(),
  }),
}));

vi.mock("../../context/ContractsContext", () => ({
  useContractsContext: () => ({
    contracts: [
      {
        id: "ct-1",
        display_id: "CTR-2026-002",
        type: "locacao",
        status: "SIGNED",
        property_id: "prop-1",
        property_title: "Conjunto Comercial Vila Mariana",
        client: "Beta Tecnologia S/A",
        customer_id: "lead-1",
        content: "",
        signatories: [],
        created_at: "2026-12-01T10:00:00Z",
        updated_at: "2026-12-01T10:00:00Z",
        tenant_id: "tenant-1",
      },
    ],
  }),
}));

vi.mock("../../context/PropertiesContext", () => ({
  usePropertiesContext: () => ({
    properties: [
      {
        id: "prop-1",
        displayId: "IM-002",
        title: "Conjunto Comercial Vila Mariana",
        address: {},
        price: 8500,
        type: "Comercial",
        status: "Alugado",
        beds: 0,
        baths: 2,
        area: 120,
        image: "",
      },
    ],
  }),
}));

vi.mock("../../context/LeadsContext", () => ({
  useLeadsContext: () => ({
    leads: [{ id: "lead-1", name: "Beta Tecnologia S/A", email: "contato@beta.com", isClient: true }],
  }),
}));

vi.mock("./InspectionChecklistDialog", () => ({
  InspectionChecklistDialog: ({ open, inspection, onClose }: { open: boolean; inspection: Inspection; onClose: () => void }) =>
    open ? (
      <div role="dialog" aria-label={`Checklist aberto ${inspection.id.slice(0, 8)}`}>
        <button type="button" onClick={onClose}>
          Fechar checklist
        </button>
      </div>
    ) : null,
}));

vi.mock("./InspectionDiffDialog", () => ({
  InspectionDiffDialog: () => null,
}));

vi.mock("./InspectionScheduleForm", () => ({
  InspectionScheduleForm: () => <div>Form agendamento</div>,
}));

function renderBoard(props?: { searchTerm?: string }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ContractInspectionsBoard embedded searchTerm={props?.searchTerm} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

describe("ContractInspectionsBoard", () => {
  it("lists rental contract inspections with property, contract, progress, and Locação link", () => {
    renderBoard();

    expect(screen.getByText("Vistorias dos Contratos de Locação")).toBeInTheDocument();
    expect(screen.getAllByText("IM-002 - Conjunto Comercial Vila Mariana")).toHaveLength(2);
    expect(screen.getAllByText("CTR-2026-002 · Beta Tecnologia S/A")).toHaveLength(2);
    expect(screen.getByText(/1\/2 itens avaliados · 1 foto/)).toBeInTheDocument();
    const rentalLinks = screen.getAllByRole("link", { name: /Locação/i });
    expect(rentalLinks[0]).toHaveAttribute("href", "/locacao?contract=ct-1&tab=vistorias");
  });

  it("opens InspectionChecklistDialog directly from Checklist button and filters by search/status", async () => {
    const user = userEvent.setup();
    renderBoard();

    await user.click(screen.getByRole("button", { name: "Checklist" }));
    expect(screen.getByRole("dialog", { name: "Checklist aberto 9a478397" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Fechar checklist" }));
    expect(screen.queryByRole("dialog", { name: "Checklist aberto 9a478397" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Concluída" }));
    expect(screen.getByText("20fdfe62")).toBeInTheDocument();
    expect(screen.queryByText("9a478397")).not.toBeInTheDocument();
  });
});
