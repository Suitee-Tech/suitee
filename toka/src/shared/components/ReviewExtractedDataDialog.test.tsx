import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewExtractedDataDialog } from "./ReviewExtractedDataDialog";
import type { DocumentChecklistItem } from "../data";
import type { PartyDTO } from "../services/deal.service";
import type { DocumentDTO, ExtractedDocumentDTO } from "../services/document.service";

const mocks = vi.hoisted(() => ({
  applyExtractedFields: vi.fn(),
}));

vi.mock("../services/deal.service", () => ({
  dealService: {
    applyExtractedFields: mocks.applyExtractedFields,
  },
}));

vi.mock("./review/DocumentInlinePreview", () => ({
  DocumentInlinePreview: () => <div data-testid="doc-inline-preview" />,
}));

beforeAll(() => {
  (globalThis as Record<string, unknown>).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

function buildParty(overrides: Partial<PartyDTO> = {}): PartyDTO {
  return {
    id: "party-1",
    name: "Amaranta Juvenil",
    email: "amaranta@gmail.com",
    document: "68420573108",
    phone: "",
    birth_date: "",
    role: "buyer",
    is_primary: true,
    created_at: "2026-12-09T00:00:00Z",
    updated_at: "2026-12-09T00:00:00Z",
    ...overrides,
  } as PartyDTO;
}

const docStub = {
  id: "doc-1",
  name: "Certidao de Nascimento.pdf",
  extraction_status: "completed",
} as DocumentDTO;

const itemStub = {
  id: "item-1",
  name: "Certidao de Nascimento",
  category: "juridico",
  status: "uploaded",
  required: true,
} as DocumentChecklistItem;

describe("ReviewExtractedDataDialog", () => {
  beforeEach(() => {
    mocks.applyExtractedFields.mockReset();
    mocks.applyExtractedFields.mockResolvedValue({});
  });

  it("não sinaliza caixa alta como divergência e evita sobrescrever Title Case no apply", async () => {
    const extraction = {
      status: "completed",
      overall_confidence: 0.95,
      extracted_at: "2026-12-09T00:00:00Z",
      fields: [
        {
          name: "name",
          label: "Nome completo",
          target: "party.name",
          value: "AMARANTA JUVENIL",
          confidence: 0.95,
          tier: "high",
          source: "ocr",
          validation_status: "valid",
        },
        {
          name: "document",
          label: "CPF",
          target: "party.document",
          value: "68420573108",
          confidence: 0.95,
          tier: "high",
          source: "ocr",
          validation_status: "valid",
        },
        {
          name: "birth_date",
          label: "Data de nascimento",
          target: "party.birth_date",
          value: "2024-05-12",
          confidence: 0.95,
          tier: "high",
          source: "ocr",
          validation_status: "valid",
        },
      ],
    } as ExtractedDocumentDTO;

    render(
      <ReviewExtractedDataDialog
        open={true}
        onOpenChange={vi.fn()}
        dealId="deal-1"
        party={buildParty()}
        document={docStub}
        extraction={extraction}
        item={itemStub}
      />,
    );

    expect(screen.getByText(/0 divergências/i)).toBeTruthy();
    expect(screen.getByText(/2 já equivalentes em “Manter atual”, 1 para aplicar/i)).toBeTruthy();

    // Mesmo clicando "Aceitar todos", os valores já equivalentes permanecem em "Manter atual".
    fireEvent.click(screen.getByRole("button", { name: "Aceitar todos" }));
    fireEvent.click(screen.getByRole("button", { name: "Aplicar 1 campo" }));

    await waitFor(() => {
      expect(mocks.applyExtractedFields).toHaveBeenCalledTimes(1);
    });
    expect(mocks.applyExtractedFields).toHaveBeenCalledWith("deal-1", "party-1", {
      document_id: "doc-1",
      fields: [
        {
          name: "birth_date",
          target: "party.birth_date",
          value: "2024-05-12",
          confidence: 0.95,
        },
      ],
    });
  });

  it("permite aprovar diretamente quando todos os campos extraídos já correspondem à parte", async () => {
    const onApprove = vi.fn().mockResolvedValue(undefined);
    const extraction = {
      status: "completed",
      overall_confidence: 0.95,
      extracted_at: "2026-12-09T00:00:00Z",
      fields: [
        {
          name: "name",
          label: "Nome completo",
          target: "party.name",
          value: "AMARANTA JUVENIL",
          confidence: 0.95,
          tier: "high",
          source: "ocr",
          validation_status: "valid",
        },
        {
          name: "document",
          label: "CPF",
          target: "party.document",
          value: "68420573108",
          confidence: 0.95,
          tier: "high",
          source: "ocr",
          validation_status: "valid",
        },
      ],
    } as ExtractedDocumentDTO;

    render(
      <ReviewExtractedDataDialog
        open={true}
        onOpenChange={vi.fn()}
        dealId="deal-1"
        party={buildParty()}
        document={docStub}
        extraction={extraction}
        item={itemStub}
        onApprove={onApprove}
      />,
    );

    const approveBtn = screen.getByRole("button", { name: "Aprovar documento" });
    fireEvent.click(approveBtn);

    await waitFor(() => {
      expect(onApprove).toHaveBeenCalledTimes(1);
    });
    expect(mocks.applyExtractedFields).not.toHaveBeenCalled();
  });

  it("permite associar automaticamente o documento ao critério sugerido da Análise ao aplicar/aprovar", async () => {
    const onLinkToAnalysis = vi.fn().mockResolvedValue(undefined);
    const extraction = {
      status: "completed",
      overall_confidence: 0.94,
      extracted_at: "2026-12-10T00:00:00Z",
      fields: [
        {
          name: "monthly_income",
          label: "Renda mensal (R$)",
          target: "party.due_diligence.monthly_income",
          value: "4165",
          confidence: 0.94,
          tier: "high",
          source: "ocr",
          validation_status: "valid",
        },
      ],
    } as ExtractedDocumentDTO;

    render(
      <ReviewExtractedDataDialog
        open={true}
        onOpenChange={vi.fn()}
        dealId="deal-1"
        party={buildParty()}
        document={docStub}
        extraction={extraction}
        item={{ ...itemStub, name: "Comprovante de Renda", category: "financeiro" }}
        suggestedAnalysisCriterion="income"
        onLinkToAnalysis={onLinkToAnalysis}
      />,
    );

    const checkbox = screen.getByRole("checkbox", {
      name: /Associar automaticamente este comprovante ao critério/i,
    });
    expect(checkbox).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Aplicar 1 campo" }));

    await waitFor(() => {
      expect(mocks.applyExtractedFields).toHaveBeenCalledTimes(1);
      expect(onLinkToAnalysis).toHaveBeenCalledWith("income");
    });
  });
});
