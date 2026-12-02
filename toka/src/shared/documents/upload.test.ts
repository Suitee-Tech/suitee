import { describe, expect, it } from "vitest";
import {
  DOCUMENT_MAX_FILE_BYTES,
  defaultDocumentTitleFromFilename,
  formatDocumentBytes,
  hasStoredDocumentFile,
  inferPropertyDocumentCategory,
  validateDocumentUploadFile,
} from "./upload";

describe("shared/documents/upload", () => {
  it("valida tipos e tamanhos aceitos pelo bucket toca-documents", () => {
    const validPdf = new File(["%PDF-1.4"], "matricula.pdf", { type: "application/pdf" });
    const validJpg = new File(["jpg"], "foto.jpg", { type: "image/jpeg" });
    const validPng = new File(["png"], "certidao.png", { type: "image/png" });
    const emptyFile = new File([], "vazio.pdf", { type: "application/pdf" });
    const hugeFile = new File(["x"], "grande.pdf", { type: "application/pdf" });
    Object.defineProperty(hugeFile, "size", { value: DOCUMENT_MAX_FILE_BYTES + 1 });
    const wrongType = new File(["docx"], "minuta.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });

    expect(validateDocumentUploadFile(validPdf)).toBeNull();
    expect(validateDocumentUploadFile(validJpg)).toBeNull();
    expect(validateDocumentUploadFile(validPng)).toBeNull();
    expect(validateDocumentUploadFile(emptyFile)).toMatch(/vazio/i);
    expect(validateDocumentUploadFile(hugeFile)).toMatch(/25 MB/i);
    expect(validateDocumentUploadFile(wrongType)).toMatch(/Formato não suportado/i);
  });

  it("deriva nome inicial e categoria sugerida para documentos de imóvel", () => {
    expect(defaultDocumentTitleFromFilename("Matricula_45821.pdf")).toBe("Matricula_45821");
    expect(inferPropertyDocumentCategory("IPTU-2026.pdf")).toBe("fiscal");
    expect(inferPropertyDocumentCategory("laudo_avaliacao.pdf")).toBe("laudo");
    expect(inferPropertyDocumentCategory("vistoria-entrada.pdf")).toBe("vistoria");
    expect(inferPropertyDocumentCategory("matricula-cartorio.pdf")).toBe("juridico");
  });

  it("formata bytes e detecta arquivos persistidos com URL segura", () => {
    expect(formatDocumentBytes(0)).toBe("0 B");
    expect(formatDocumentBytes(1536)).toBe("1.5 KB");
    expect(hasStoredDocumentFile({ storage_key: "t1/juridico/abc.pdf", file_url: "" })).toBe(true);
    expect(hasStoredDocumentFile({ storage_key: "", file_url: "https://files.example/a.pdf" })).toBe(true);
    expect(hasStoredDocumentFile({ storage_key: "", file_url: "/storage/v1/object/authenticated/x.pdf" })).toBe(false);
    expect(hasStoredDocumentFile({ storage_key: "", file_url: "" })).toBe(false);
  });
});
