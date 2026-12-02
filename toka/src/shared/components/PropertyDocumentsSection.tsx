import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye, FileText, Loader2, RotateCcw, Trash2 } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import type { DocumentCategory } from "../documents/types";
import {
  defaultDocumentTitleFromFilename,
  formatDocumentBytes,
  formatDocumentMimeShort,
  hasStoredDocumentFile,
  inferPropertyDocumentCategory,
  PROPERTY_DOCUMENT_CATEGORIES,
  resolveDocumentPreviewUrl,
  validateDocumentUploadFile,
} from "../documents/upload";
import { getCategoryLabel, getCategoryMeta } from "../lib/documents";
import { unwrapApiData } from "../services/api";
import { documentService, type DocumentDTO } from "../services/document.service";
import { notifyApiError } from "../services/errorToast";
import { formatISODateBR } from "../utils/format";
import { Button } from "../ui/button";
import { NativeSelect } from "../ui/native-select";
import { Skeleton } from "../ui/skeleton";
import { DocumentViewerDialog } from "./DocumentViewerDialog";
import { DocumentDropzone } from "./documents/DocumentDropzone";

export interface PendingPropertyDocument {
  localId: string;
  file: File;
  name: string;
  category: DocumentCategory;
}

interface PropertyDocumentsSectionProps {
  propertyId?: string;
  tenantId?: string;
  canReadDocuments: boolean;
  canWriteDocuments: boolean;
  canDeleteDocuments: boolean;
  pendingUploads: PendingPropertyDocument[];
  onAddPendingUploads: (items: PendingPropertyDocument[]) => void;
  onUpdatePendingUpload: (
    localId: string,
    patch: Partial<Pick<PendingPropertyDocument, "name" | "category">>,
  ) => void;
  onRemovePendingUpload: (localId: string) => void;
  pendingDeleteIds: ReadonlySet<string>;
  onToggleDeleteExisting: (docId: string) => void;
  disabled?: boolean;
}

const nextLocalId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function propertyEntityDocumentsQueryKey(propertyId: string, tenantId?: string) {
  return ["documents", tenantId ?? "no-tenant", "entity", "property", propertyId] as const;
}

/** Gerencia documentos vinculados ao imóvel durante o cadastro e a edição. */
export function PropertyDocumentsSection({
  propertyId,
  tenantId,
  canReadDocuments,
  canWriteDocuments,
  canDeleteDocuments,
  pendingUploads,
  onAddPendingUploads,
  onUpdatePendingUpload,
  onRemovePendingUpload,
  pendingDeleteIds,
  onToggleDeleteExisting,
  disabled = false,
}: PropertyDocumentsSectionProps) {
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [previewBusyId, setPreviewBusyId] = useState<string | null>(null);
  const [viewerDoc, setViewerDoc] = useState<{
    url: string;
    title: string;
    contentType?: string | null;
  } | null>(null);

  const existingQuery = useQuery({
    queryKey: propertyEntityDocumentsQueryKey(propertyId ?? "", tenantId),
    queryFn: async () => {
      if (!propertyId) return [] as DocumentDTO[];
      const response = await documentService.getByEntity(propertyId, "property");
      const raw = unwrapApiData<DocumentDTO[]>(response) ?? [];
      return Array.isArray(raw) ? raw : [];
    },
    enabled: Boolean(propertyId && tenantId && canReadDocuments),
    staleTime: 15_000,
  });

  const handleFilesSelected = (files: File[]) => {
    const accepted: PendingPropertyDocument[] = [];
    const errors: string[] = [];

    for (const file of files) {
      const error = validateDocumentUploadFile(file);
      if (error) {
        errors.push(error);
        continue;
      }
      accepted.push({
        localId: nextLocalId(),
        file,
        name: defaultDocumentTitleFromFilename(file.name),
        category: inferPropertyDocumentCategory(file.name),
      });
    }

    setSelectionError(errors.length > 0 ? errors.join(" ") : null);
    if (accepted.length > 0) {
      onAddPendingUploads(accepted);
    }
  };

  const handlePreview = async (doc: DocumentDTO) => {
    if (!hasStoredDocumentFile(doc)) {
      toast.info("Arquivo ainda não disponível para visualização.");
      return;
    }
    setPreviewBusyId(doc.id);
    try {
      const url = await resolveDocumentPreviewUrl(doc);
      if (!url) {
        toast.error("Não foi possível abrir o documento.");
        return;
      }
      setViewerDoc({ url, title: doc.name, contentType: doc.file_type });
    } catch (err) {
      notifyApiError(err, { context: "Visualizar documento do imóvel" });
    } finally {
      setPreviewBusyId((current) => (current === doc.id ? null : current));
    }
  };

  const existingDocs = existingQuery.data ?? [];

  return (
    <div className="space-y-4">
      {canWriteDocuments ? (
        <div className="space-y-2">
          <label className="block text-sm font-bold text-foreground">
            Documentos do imóvel{" "}
            <span className="font-normal text-xs text-muted-foreground">(matrícula, certidão, IPTU, escritura)</span>
          </label>
          <DocumentDropzone
            multiple
            compact
            disabled={disabled}
            onFilesSelected={handleFilesSelected}
            label="Arraste documentos aqui ou clique para anexar"
            inputTestId="property-document-upload-input"
          />
          {selectionError && (
            <p role="alert" className="text-xs font-medium text-status-critical">
              {selectionError}
            </p>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Seu perfil possui acesso apenas para visualização de documentos vinculados ao imóvel.
        </p>
      )}

      {pendingUploads.length > 0 && (
        <div className="space-y-2.5">
          <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
            Prontos para envio ({pendingUploads.length})
          </p>
          <div className="space-y-2.5">
            {pendingUploads.map((item) => (
              <div
                key={item.localId}
                className="rounded-xl border border-primary-200 dark:border-primary-800/60 bg-primary-50/40 dark:bg-primary-950/20 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-primary-600 shrink-0" />
                    <span className="text-xs font-medium text-muted-foreground truncate">
                      {item.file.name} · {formatDocumentBytes(item.file.size)}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={disabled}
                    onClick={() => onRemovePendingUpload(item.localId)}
                    aria-label={`Remover arquivo pendente ${item.file.name}`}
                    className="size-7 text-muted-foreground hover:text-status-critical shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      value={item.name}
                      disabled={disabled}
                      onChange={(event) =>
                        onUpdatePendingUpload(item.localId, { name: event.target.value })
                      }
                      aria-label={`Nome do documento ${item.file.name}`}
                      placeholder="Nome do documento"
                      className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm text-foreground outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <NativeSelect
                      value={item.category}
                      disabled={disabled}
                      onChange={(event) =>
                        onUpdatePendingUpload(item.localId, {
                          category: event.target.value as DocumentCategory,
                        })
                      }
                      aria-label={`Categoria do documento ${item.file.name}`}
                      className="w-full bg-card border border-border rounded-lg text-sm text-foreground"
                    >
                      {PROPERTY_DOCUMENT_CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {getCategoryLabel(category)}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {propertyId && canReadDocuments && (
        <div className="space-y-2">
          {existingQuery.isLoading ? (
            <Skeleton className="h-14 w-full rounded-xl" />
          ) : existingQuery.isError ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-status-critical/30 bg-status-critical-soft/50 px-3.5 py-2.5 text-xs">
              <span className="text-status-critical font-medium">
                Não foi possível carregar os documentos atuais do imóvel.
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => void existingQuery.refetch()}>
                Recarregar
              </Button>
            </div>
          ) : existingDocs.length > 0 ? (
            <>
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Documentos vinculados ({existingDocs.length})
              </p>
              <div className="space-y-2">
                {existingDocs.map((doc) => {
                  const categoryMeta = getCategoryMeta(doc.category);
                  const markedForDelete = pendingDeleteIds.has(doc.id);
                  const hasFile = hasStoredDocumentFile(doc);
                  return (
                    <div
                      key={doc.id}
                      className={clsx(
                        "flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors",
                        markedForDelete
                          ? "border-status-critical/40 bg-status-critical-soft/40 opacity-75"
                          : "border-border bg-muted/50",
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <FileText className="w-4 h-4 text-primary-600 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className={clsx("text-sm font-semibold text-foreground truncate", markedForDelete && "line-through")}>
                              {doc.name}
                            </p>
                            <span
                              className={clsx(
                                "text-micro font-bold uppercase px-1.5 py-0.5 rounded border shrink-0",
                                categoryMeta.badgeClass,
                              )}
                            >
                              {categoryMeta.label}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {formatDocumentMimeShort(doc.file_type)}
                            {doc.file_size > 0 ? ` · ${formatDocumentBytes(doc.file_size)}` : ""}
                            {" · "}
                            {formatISODateBR(doc.upload_date || doc.created_at)}
                            {markedForDelete ? " · Será removido ao salvar" : ""}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={!hasFile || previewBusyId === doc.id}
                          onClick={() => void handlePreview(doc)}
                          aria-label={`Visualizar ${doc.name}`}
                          className="size-8 text-muted-foreground hover:text-primary-600"
                        >
                          {previewBusyId === doc.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </Button>
                        {canDeleteDocuments && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={disabled}
                            onClick={() => onToggleDeleteExisting(doc.id)}
                            aria-label={markedForDelete ? `Desfazer remoção de ${doc.name}` : `Marcar ${doc.name} para remoção`}
                            title={markedForDelete ? "Desfazer remoção" : "Remover ao salvar"}
                            className={clsx(
                              "size-8",
                              markedForDelete
                                ? "text-foreground hover:text-primary-600"
                                : "text-muted-foreground hover:text-status-critical",
                            )}
                          >
                            {markedForDelete ? <RotateCcw className="w-4 h-4" /> : <Trash2 className="w-4 h-4" />}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : null}
        </div>
      )}

      <DocumentViewerDialog
        open={Boolean(viewerDoc)}
        onOpenChange={(next) => {
          if (!next) setViewerDoc(null);
        }}
        url={viewerDoc?.url ?? ""}
        title={viewerDoc?.title}
        contentType={viewerDoc?.contentType}
      />
    </div>
  );
}
