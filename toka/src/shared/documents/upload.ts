import { getSafeDocumentFallbackUrl } from "../lib/documents";
import { toGatewayUrl } from "../services/api";
import { documentService, type DocumentDTO } from "../services/document.service";
import type { DocumentCategory } from "./types";

/** Alinhado ao validator do backend (`pkg/storage/validator.go`, bucket `toca-documents`). */
export const DOCUMENT_MAX_FILE_BYTES = 25 * 1024 * 1024;
export const DOCUMENT_UPLOAD_ACCEPT = ".pdf,.jpg,.jpeg,.png";
export const DOCUMENT_UPLOAD_FORMATS_LABEL = "PDF, JPG ou PNG (máx. 25 MB)";

const ALLOWED_EXTENSIONS = new Set(["pdf", "jpg", "jpeg", "png"]);
const ALLOWED_MIME_TYPES = new Set(["application/pdf", "image/jpeg", "image/jpg", "image/png"]);

export const PROPERTY_DOCUMENT_CATEGORIES: readonly DocumentCategory[] = [
  "juridico",
  "fiscal",
  "vistoria",
  "laudo",
  "contrato",
  "procuracao",
  "comprovante",
  "outros",
] as const;

export const CONTRACT_DOCUMENT_CATEGORIES: readonly DocumentCategory[] = [
  "contrato",
  "aditivo",
  "vistoria",
  "laudo",
  "procuracao",
  "financeiro",
  "juridico",
  "comprovante",
  "recibo",
  "notificacao",
  "outros",
] as const;

export function validateDocumentUploadFile(file: File): string | null {
  if (!file) return "Selecione um arquivo.";
  if (file.size <= 0) return `O arquivo "${file.name}" está vazio.`;
  if (file.size > DOCUMENT_MAX_FILE_BYTES) {
    return `O arquivo "${file.name}" excede o limite de 25 MB.`;
  }

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const mime = (file.type || "").toLowerCase();
  const hasAllowedExt = ALLOWED_EXTENSIONS.has(ext);
  const hasAllowedMime = mime !== "" && ALLOWED_MIME_TYPES.has(mime);

  // Aceita quando o MIME (confiável quando presente) ou a extensão pertence
  // ao conjunto suportado pelo bucket `toca-documents`; rejeita formatos
  // explícitos de outros tipos mesmo que a extensão seja omitida.
  if (mime !== "" && !hasAllowedMime) {
    return `Formato não suportado para "${file.name}". Envie PDF, JPG ou PNG.`;
  }
  if (!hasAllowedExt && !hasAllowedMime) {
    return `Formato não suportado para "${file.name}". Envie PDF, JPG ou PNG.`;
  }

  return null;
}

export function defaultDocumentTitleFromFilename(filename: string): string {
  const trimmed = filename.trim();
  if (!trimmed) return "";
  const stripped = trimmed.replace(/\.[^/.]+$/, "").trim();
  return stripped || trimmed;
}

export function inferPropertyDocumentCategory(filename: string): DocumentCategory {
  const normalized = filename
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  if (normalized.includes("iptu") || normalized.includes("fiscal") || normalized.includes("tributo")) {
    return "fiscal";
  }
  if (normalized.includes("vistoria")) return "vistoria";
  if (normalized.includes("laudo")) return "laudo";
  if (normalized.includes("procuracao")) return "procuracao";
  if (normalized.includes("contrato") || normalized.includes("intermediacao")) return "contrato";
  if (normalized.includes("comprovante") || normalized.includes("taxa")) return "comprovante";
  return "juridico";
}

export function formatDocumentBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, index);
  const formatted = index === 0 ? String(Math.round(value)) : value.toFixed(1).replace(/\.0$/, "");
  return `${formatted} ${units[index]}`;
}

export function formatDocumentMimeShort(fileType?: string | null): string {
  const raw = (fileType || "").toLowerCase();
  if (raw.includes("pdf")) return "PDF";
  if (raw.includes("jpeg") || raw.includes("jpg")) return "JPG";
  if (raw.includes("png")) return "PNG";
  if (raw.includes("wordprocessingml") || raw === "application/msword") return "DOCX";
  return raw ? raw.split("/").pop()?.toUpperCase() || raw : "Arquivo";
}

export function hasStoredDocumentFile(doc: Pick<DocumentDTO, "file_url" | "storage_key">): boolean {
  return Boolean(doc.storage_key?.trim() || getSafeDocumentFallbackUrl(doc.file_url));
}

export async function resolveDocumentPreviewUrl(
  doc: Pick<DocumentDTO, "id" | "file_url" | "storage_key">,
): Promise<string | null> {
  const fallback = doc.file_url ? getSafeDocumentFallbackUrl(toGatewayUrl(doc.file_url)) : null;
  try {
    const presigned = await documentService.getPresignedDownloadUrl(doc.id);
    const safePresigned = presigned ? getSafeDocumentFallbackUrl(toGatewayUrl(presigned)) : null;
    if (safePresigned) return safePresigned;
  } catch {
    // Cai no fallback caso a assinatura da URL falhe e exista URL segura persistida.
  }
  return fallback;
}
