import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InspectionChecklistDialog } from "./InspectionChecklistDialog";
import type { Inspection } from "../../services/inspection.service";

const updateMock = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../../services/inspection.service", () => ({
  inspectionService: {
    update: (...args: unknown[]) => updateMock(...args),
    uploadFindingPhotos: vi.fn(),
  },
}));

vi.mock("./inspectionTemplates", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./inspectionTemplates")>();
  return {
    ...actual,
    loadInspectionTemplate: vi.fn().mockResolvedValue(actual.DEFAULT_RESIDENTIAL_TEMPLATE),
  };
});

vi.mock("../MediaImage", () => ({
  MediaImage: ({ src, alt, className }: { src: string; alt?: string; className?: string }) => (
    <img src={src} alt={alt ?? ""} className={className} />
  ),
}));

const BASE_INSPECTION: Inspection = {
  id: "9a478397-c59e-4e3e-aa7f-b2def9b20697",
  property_id: "prop-1",
  contract_id: "contract-1",
  type: "PERIODIC",
  status: "Em andamento",
  scheduled_date: "2026-12-03T14:00:00Z",
  inspector_id: "supp-1",
  inspector_name: "Carlos Vistoriador",
  tenant_id: "tenant-1",
  updated_at: "2026-12-03T14:00:00Z",
  notes: "Anotação inicial",
  findings: [
    {
      id: "finding-1",
      room: "Sala",
      description: "Piso",
      condition: "Bom",
      notes: "Sem riscos",
      photos: ["http://localhost:54321/storage/v1/object/sign/toca-inspections/piso.jpg?token=abc"],
      thumbnails: ["http://localhost:54321/storage/v1/object/sign/toca-inspections/piso.jpg?token=abc"],
    },
    {
      id: "finding-2",
      room: "Cozinha",
      description: "Pia e bancada",
      condition: "",
      notes: "",
      photos: [],
      thumbnails: [],
    },
  ],
  created_at: "2026-12-03T10:00:00Z",
};

beforeEach(() => {
  updateMock.mockReset();
  updateMock.mockResolvedValue({ data: BASE_INSPECTION });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("InspectionChecklistDialog", () => {
  it("renders inside ExpandableSidePanel with responsive mobile shell and expand control", () => {
    render(<InspectionChecklistDialog inspection={BASE_INSPECTION} open onClose={vi.fn()} />);

    const panel = screen.getByRole("dialog", { name: "Checklist da Vistoria" });
    expect(panel).toHaveClass("w-full", "h-[100dvh]");
    expect(screen.getByRole("button", { name: "Expandir painel" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fechar painel" })).toBeInTheDocument();
    expect(screen.getByText("1/2 avaliados · 1 foto")).toBeInTheDocument();
  });

  it("opens inspection photos in DocumentViewerDialog stacked above the panel", async () => {
    const user = userEvent.setup();
    render(<InspectionChecklistDialog inspection={BASE_INSPECTION} open onClose={vi.fn()} />);

    const photoBtn = screen.getByRole("button", { name: "Visualizar Sala — Piso (Foto 1)" });
    await user.click(photoBtn);

    const viewer = await screen.findByRole("dialog", { name: "Visualizador: Sala — Piso (Foto 1)" });
    expect(viewer).toHaveStyle({ zIndex: "60" });
    expect(screen.getByRole("img", { name: "Sala — Piso (Foto 1)" })).toHaveAttribute(
      "src",
      expect.stringContaining("/storage/v1/object/sign/toca-inspections/piso.jpg?token=abc"),
    );

    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Visualizador: Sala — Piso (Foto 1)" })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("dialog", { name: "Checklist da Vistoria" })).toBeInTheDocument();
  });

  it("adds a new room inline without window.prompt and validates duplicates", async () => {
    const user = userEvent.setup();
    const promptSpy = vi.spyOn(window, "prompt").mockImplementation(() => {
      throw new Error("window.prompt must not be used");
    });

    render(<InspectionChecklistDialog inspection={BASE_INSPECTION} open onClose={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Cômodo" }));
    const input = screen.getByLabelText("Novo cômodo");
    await user.type(input, "Sala");
    await user.click(screen.getByRole("button", { name: "Adicionar" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Já existe um cômodo com esse nome.");

    await user.clear(input);
    await user.type(input, "Varanda Gourmet");
    await user.click(screen.getByRole("button", { name: "Adicionar" }));

    expect(screen.getByRole("heading", { name: "Varanda Gourmet" })).toBeInTheDocument();
    expect(promptSpy).not.toHaveBeenCalled();
  });

  it("filters between Todos and Pendentes cleanly", async () => {
    const user = userEvent.setup();
    render(<InspectionChecklistDialog inspection={BASE_INSPECTION} open onClose={vi.fn()} />);

    expect(screen.getByRole("heading", { name: "Sala" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Cozinha" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Pendentes (1)" }));
    expect(screen.queryByRole("heading", { name: "Sala" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Cozinha" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Todos (2)" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Sala" })).toBeInTheDocument());
  });
});
