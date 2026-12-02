import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONTRACT_DOCUMENT_CATEGORIES } from "../../documents/upload";
import type { DocumentDTO } from "../../services/document.service";
import { EntityDocumentsSection } from "./EntityDocumentsSection";

const mocks = vi.hoisted(() => ({
  getPresignedDownloadUrl: vi.fn(),
  download: vi.fn(),
}));

vi.mock("../DocumentViewerDialog", () => ({
  DocumentViewerDialog: ({ open, title, url }: { open: boolean; title?: string; url: string }) =>
    open ? (
      <div role="dialog" aria-label="viewer">
        <span>{title}</span>
        <span>{url}</span>
      </div>
    ) : null,
}));

vi.mock("../../services/document.service", () => ({
  documentService: {
    getPresignedDownloadUrl: mocks.getPresignedDownloadUrl,
    download: mocks.download,
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const baseDoc: DocumentDTO = {
  id: "doc-1",
  tenant_id: "t1",
  name: "Aditivo de Reajuste.pdf",
  file_url: "https://storage.test/aditivo.pdf",
  file_type: "application/pdf",
  file_size: 2048,
  storage_key: "t1/aditivo/aditivo.pdf",
  category: "aditivo",
  status: "pendente",
  source: "manual",
  uploaded_by: "user-1",
  upload_date: "2026-12-02T12:00:00Z",
  signers: [],
  version: 1,
  created_at: "2026-12-02T12:00:00Z",
  updated_at: "2026-12-02T12:00:00Z",
};

describe("EntityDocumentsSection", () => {
  it("permite anexar arquivo manualmente, rejeitando formatos inválidos e enviando o payload completo", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const onUploadNew = vi.fn().mockResolvedValue(undefined);

    render(
      <EntityDocumentsSection
        title="Documentação Anexada"
        emptyTitle="Nenhum documento anexado"
        emptyMessage="Envie documentos."
        documents={[]}
        canWrite
        canDelete
        categories={CONTRACT_DOCUMENT_CATEGORIES}
        defaultCategory="outros"
        onUploadNew={onUploadNew}
      />,
    );

    await user.click(screen.getAllByRole("button", { name: /Adicionar Documento/i })[0]);

    const fileInput = screen.getByTestId("document-upload-file-input") as HTMLInputElement;
    const submitBtn = screen.getByRole("button", { name: /Enviar Documento/i });
    expect(submitBtn).toBeDisabled();

    const badFile = new File(["zip"], "pacote.zip", { type: "application/zip" });
    await user.upload(fileInput, badFile);
    expect(screen.getByRole("alert")).toHaveTextContent(/Formato não suportado/i);
    expect(submitBtn).toBeDisabled();

    const pdfFile = new File(["%PDF-1.4"], "termo-entrega.pdf", { type: "application/pdf" });
    await user.upload(fileInput, pdfFile);
    expect(screen.getByDisplayValue("termo-entrega")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Categoria"), "vistoria");
    await user.type(screen.getByLabelText(/Observações/i), "Vistoria de entrega");
    expect(submitBtn).toBeEnabled();

    await user.click(submitBtn);

    await waitFor(() => expect(onUploadNew).toHaveBeenCalledOnce());
    expect(onUploadNew).toHaveBeenCalledWith({
      file: pdfFile,
      name: "termo-entrega",
      category: "vistoria",
      notes: "Vistoria de entrega",
    });
  });

  it("abre o visualizador com URL pré-assinada e solicita confirmação ao excluir", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockResolvedValue(undefined);
    mocks.getPresignedDownloadUrl.mockResolvedValue("https://cdn.test/signed-aditivo.pdf");

    render(
      <EntityDocumentsSection
        title="Documentação Anexada"
        emptyTitle="Nenhum documento anexado"
        emptyMessage="Envie documentos."
        documents={[baseDoc]}
        canWrite
        canDelete
        categories={CONTRACT_DOCUMENT_CATEGORIES}
        defaultCategory="outros"
        onUploadNew={vi.fn()}
        onDelete={onDelete}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Visualizar Aditivo de Reajuste\.pdf/i }));
    await waitFor(() =>
      expect(screen.getByRole("dialog", { name: "viewer" })).toHaveTextContent(
        "https://cdn.test/signed-aditivo.pdf",
      ),
    );

    await user.click(screen.getByRole("button", { name: /Remover Aditivo de Reajuste\.pdf/i }));
    expect(screen.getByText(/Esta ação não pode ser desfeita/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Excluir" }));

    await waitFor(() => expect(onDelete).toHaveBeenCalledWith(baseDoc));
  });
});
