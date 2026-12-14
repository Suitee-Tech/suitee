import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentsTab } from "./DocumentsTab";

const mocks = vi.hoisted(() => ({
  documents: [
    {
      id: "doc-docx-1",
      contractId: "ct-1",
      name: "Contrato de Locação — João",
      category: "contrato" as const,
      fileType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      fileSize: 42_500,
      uploadDate: "2026-12-13T21:41:20.155019917Z",
      uploadedBy: "Sistema",
      status: "pendente" as const,
      signers: [],
      tags: [],
    },
  ],
  fetchDocumentsByContract: vi.fn().mockResolvedValue([]),
  getEnvelopeByContract: vi.fn().mockResolvedValue(null),
  getSignedFileUrl: vi.fn().mockResolvedValue({ url: "https://storage.local/signed.pdf" }),
  getPresignedDownloadUrl: vi.fn().mockResolvedValue(null),
}));

vi.mock("../context/DocumentsContext", () => ({
  useDocumentsContext: () => ({
    documents: mocks.documents,
    updateDocument: vi.fn(),
    deleteDocument: vi.fn(),
    fetchDocumentsByContract: mocks.fetchDocumentsByContract,
  }),
}));

vi.mock("../services/signature.service", () => ({
  signatureService: {
    getByContract: mocks.getEnvelopeByContract,
  },
}));

vi.mock("../services/contract.service", () => ({
  contractService: {
    getSignedFileUrl: mocks.getSignedFileUrl,
  },
}));

vi.mock("../services/document.service", () => ({
  documentService: {
    getPresignedDownloadUrl: mocks.getPresignedDownloadUrl,
    download: vi.fn(),
    upload: vi.fn(),
  },
}));

vi.mock("./DocumentViewerDialog", () => ({
  DocumentViewerDialog: ({ open, url, title }: { open: boolean; url: string; title?: string }) =>
    open ? <div data-testid="real-doc-viewer" data-url={url}>{title}</div> : null,
}));

vi.mock("../context/AuditLogContext", () => ({
  useAuditLogContext: () => ({
    getAuditLog: vi.fn().mockResolvedValue([]),
  }),
}));

vi.mock("../hooks/useConfirmAction", () => ({
  useConfirmAction: () => ({
    confirmAction: vi.fn().mockResolvedValue(true),
    confirmationDialog: null,
  }),
}));

describe("DocumentsTab — formatação de MIME type e data de upload", () => {
  afterEach(() => {
    cleanup();
  });

  it("exibe extensão curta DOCX em vez de MIME longo e formata timestamp ISO em pt-BR", () => {
    render(
      <DocumentsTab
        contract={{
          id: "ct-1",
          property_id: "prop-1",
          property_title: "Apartamento Paulista E2E",
          client: "João Teste",
          type: "RENT",
          value: 4500,
          status: "PENDING_SIGNATURE",
        } as any}
      />,
    );

    expect(screen.getByText("DOCX")).toBeInTheDocument();
    expect(
      screen.queryByText("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/2026-12-13T21:41:20/)).not.toBeInTheDocument();
    expect(screen.getByText(/13\/12\/2026/)).toBeInTheDocument();
  });

  it("exibe o documento real do Documenso com signatários e abre no visualizador real sem Lorem ipsum", async () => {
    const user = userEvent.setup();
    mocks.fetchDocumentsByContract.mockResolvedValueOnce([
      {
        id: "doc-signed-1",
        contractId: "ct-docu-1",
        name: "Contrato de Locação assinado — Lodon Residence",
        category: "contrato",
        fileType: "application/pdf",
        fileSize: 420_000,
        uploadDate: "2026-12-13T20:05:00Z",
        uploadedBy: "Clicksign",
        status: "assinado",
        signers: [],
        tags: [],
      },
    ]);
    mocks.getEnvelopeByContract.mockResolvedValue({
      provider: "documenso",
      status: "SIGNED",
      documents: [{ filename: "contrato-lodon.pdf", size_bytes: 420_000 }],
      signers: [
        {
          id: "s-1",
          name: "Ariano Suassuna",
          email: "ariano@example.com",
          role: "Inquilino",
          status: "SIGNED",
          signed_at: "2026-12-13T20:05:00Z",
        },
      ],
    });
    mocks.getSignedFileUrl.mockResolvedValue({ url: "https://minio.local/real-documenso.pdf" });

    render(
      <DocumentsTab
        contract={{
          id: "ct-docu-1",
          property_id: "prop-1",
          property_title: "Lodon Residence",
          client: "Ariano Suassuna",
          type: "locacao",
          value: 3200,
          status: "SIGNED",
          signature_provider: "documenso",
        } as any}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Documenso")).toBeInTheDocument();
      expect(screen.getByText(/1\/1 assinaturas/)).toBeInTheDocument();
      expect(screen.getByText("Documentos assinados pelas partes")).toBeInTheDocument();
    });
    expect(screen.queryByText("Clicksign")).not.toBeInTheDocument();

    const previewButtons = screen.getAllByRole("button", { name: /Visualizar/i });
    await user.click(previewButtons[previewButtons.length - 1]);

    await waitFor(() => {
      const viewer = screen.getByTestId("real-doc-viewer");
      expect(viewer).toHaveAttribute("data-url", "https://minio.local/real-documenso.pdf");
    });
    expect(screen.queryByText(/Lorem ipsum/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sem signatarios/i)).not.toBeInTheDocument();
  });
});
