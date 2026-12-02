import { useState, type ReactNode } from "react";
import {
  AlertCircle,
  Download,
  Eye,
  FileText,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import type { DocumentCategory } from "../../documents/types";
import {
  formatDocumentBytes,
  formatDocumentMimeShort,
  hasStoredDocumentFile,
  resolveDocumentPreviewUrl,
} from "../../documents/upload";
import { getCategoryMeta, normalizeBackendStatus } from "../../lib/documents";
import { getSignatureStateMeta, resolveSignatureState } from "../../documents/signature";
import { useConfirmAction } from "../../hooks/useConfirmAction";
import { documentService, type DocumentDTO } from "../../services/document.service";
import { notifyApiError } from "../../services/errorToast";
import { formatISODateBR } from "../../utils/format";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/EmptyState";
import { LoadError } from "../../ui/load-error";
import { Skeleton } from "../../ui/skeleton";
import { DocumentViewerDialog } from "../DocumentViewerDialog";
import { DocumentUploadDialog, type DocumentUploadPayload } from "./DocumentUploadDialog";

interface EntityDocumentsSectionProps {
  title: string;
  subtitle?: string;
  emptyTitle: string;
  emptyMessage: string;
  uploadTitle?: string;
  uploadDescription?: string;
  namePlaceholder?: string;
  documents: DocumentDTO[];
  loading?: boolean;
  error?: boolean;
  errorDescription?: string;
  onRetry?: () => void;
  canWrite?: boolean;
  canDelete?: boolean;
  categories: readonly DocumentCategory[];
  defaultCategory: DocumentCategory;
  headerAction?: ReactNode;
  onUploadNew: (payload: DocumentUploadPayload) => Promise<void>;
  onUploadExisting?: (doc: DocumentDTO, file: File) => Promise<void>;
  onDelete?: (doc: DocumentDTO) => Promise<void>;
}

/** Lista e gerencia documentos vinculados a uma entidade (Imóvel ou Contrato). */
export function EntityDocumentsSection({
  title,
  subtitle,
  emptyTitle,
  emptyMessage,
  uploadTitle = "Adicionar Documento",
  uploadDescription,
  namePlaceholder,
  documents,
  loading = false,
  error = false,
  errorDescription = "Não foi possível carregar os documentos vinculados.",
  onRetry,
  canWrite = false,
  canDelete = false,
  categories,
  defaultCategory,
  headerAction,
  onUploadNew,
  onUploadExisting,
  onDelete,
}: EntityDocumentsSectionProps) {
  const { confirmAction, confirmationDialog } = useConfirmAction();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [targetDocument, setTargetDocument] = useState<DocumentDTO | null>(null);
  const [previewBusyId, setPreviewBusyId] = useState<string | null>(null);
  const [downloadBusyId, setDownloadBusyId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [viewerDoc, setViewerDoc] = useState<{
    url: string;
    title: string;
    contentType?: string | null;
  } | null>(null);

  const openNewUpload = () => {
    setTargetDocument(null);
    setUploadOpen(true);
  };

  const openExistingUpload = (doc: DocumentDTO) => {
    setTargetDocument(doc);
    setUploadOpen(true);
  };

  const handleDialogSubmit = async (payload: DocumentUploadPayload) => {
    if (targetDocument && onUploadExisting) {
      await onUploadExisting(targetDocument, payload.file);
      return;
    }
    await onUploadNew(payload);
  };

  const handlePreview = async (doc: DocumentDTO) => {
    if (!hasStoredDocumentFile(doc)) {
      toast.info("Nenhum arquivo foi enviado para este documento ainda.");
      return;
    }
    setPreviewBusyId(doc.id);
    try {
      const url = await resolveDocumentPreviewUrl(doc);
      if (!url) {
        toast.error("Arquivo ainda não está disponível para visualização.");
        return;
      }
      setViewerDoc({ url, title: doc.name, contentType: doc.file_type });
    } catch (err) {
      notifyApiError(err, { context: "Visualizar documento" });
    } finally {
      setPreviewBusyId((current) => (current === doc.id ? null : current));
    }
  };

  const handleDownload = async (doc: DocumentDTO) => {
    if (!hasStoredDocumentFile(doc)) {
      toast.info("Nenhum arquivo foi enviado para este documento ainda.");
      return;
    }
    setDownloadBusyId(doc.id);
    try {
      await documentService.download(doc.id);
    } catch (err) {
      notifyApiError(err, { context: "Baixar documento" });
    } finally {
      setDownloadBusyId((current) => (current === doc.id ? null : current));
    }
  };

  const handleRequestDelete = (doc: DocumentDTO) => {
    if (!onDelete || deletingId) return;
    confirmAction(
      `Excluir o documento "${doc.name}"? Esta ação não pode ser desfeita.`,
      async () => {
        setDeletingId(doc.id);
        try {
          await onDelete(doc);
        } finally {
          setDeletingId((current) => (current === doc.id ? null : current));
        }
      },
      { title: "Excluir documento", confirmLabel: "Excluir", variant: "danger" },
    );
  };

  return (
    <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
      <div className="p-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
            <FileText className="w-5 h-5 text-primary-600 shrink-0" />
            <span className="truncate">{title}</span>
            <span className="text-sm font-normal text-muted-foreground">({documents.length})</span>
          </h3>
          {subtitle && (
            <p className="text-sm text-muted-foreground mt-0.5">{subtitle}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {headerAction}
          {canWrite && (
            <Button variant="outline" onClick={openNewUpload}>
              <Plus className="w-4 h-4" />
              Adicionar Documento
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-6" aria-label="Carregando documentos">
          {Array.from({ length: 2 }).map((_, index) => (
            <Skeleton key={index} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : error && onRetry ? (
        <div className="p-6">
          <LoadError description={errorDescription} onRetry={onRetry} />
        </div>
      ) : documents.length === 0 ? (
        <EmptyState
          icon={Upload}
          title={emptyTitle}
          message={emptyMessage}
          action={
            canWrite ? (
              <Button variant="outline" onClick={openNewUpload}>
                <Upload className="w-4 h-4" />
                Adicionar Documento
              </Button>
            ) : undefined
          }
          className="border-none bg-transparent my-4"
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-6">
          {documents.map((doc) => {
            const categoryMeta = getCategoryMeta(doc.category);
            const normalizedStatus = normalizeBackendStatus(doc.status);
            const signatureState = resolveSignatureState({
              status: normalizedStatus,
              category: doc.category,
              signers: doc.signers,
              contractId: doc.contract_id,
            });
            const signatureMeta = getSignatureStateMeta(signatureState);
            const hasFile = hasStoredDocumentFile(doc);
            const dateLabel = formatISODateBR(doc.upload_date || doc.created_at);

            return (
              <div
                key={doc.id}
                className="flex items-start sm:items-center justify-between gap-3 p-4 border border-border rounded-xl bg-muted/40 hover:bg-card hover:border-primary-300 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-lg bg-primary-50 text-primary-600 border border-primary-100 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-foreground text-sm truncate" title={doc.name}>
                      {doc.name}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span
                        className={clsx(
                          "text-micro font-bold uppercase px-1.5 py-0.5 rounded border",
                          categoryMeta.badgeClass,
                        )}
                      >
                        {categoryMeta.label}
                      </span>
                      {signatureState !== "not_required" && (
                        <span
                          className={clsx(
                            "text-micro font-bold uppercase px-1.5 py-0.5 rounded border",
                            signatureMeta.badgeClass,
                          )}
                        >
                          {signatureMeta.label}
                        </span>
                      )}
                      {!hasFile && (
                        <span className="inline-flex items-center gap-1 text-micro font-bold uppercase px-1.5 py-0.5 rounded border bg-status-warning-soft text-status-warning border-status-warning/30">
                          <AlertCircle className="w-3 h-3" />
                          Sem arquivo
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 truncate">
                      {formatDocumentMimeShort(doc.file_type)}
                      {doc.file_size > 0 ? ` · ${formatDocumentBytes(doc.file_size)}` : ""}
                      {dateLabel && dateLabel !== "—" ? ` · ${dateLabel}` : ""}
                    </p>
                    {doc.notes && (
                      <p className="text-xs text-muted-foreground mt-1 truncate" title={doc.notes}>
                        {doc.notes}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!hasFile && canWrite && onUploadExisting ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openExistingUpload(doc)}
                      title="Enviar arquivo"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Enviar
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    disabled={!hasFile || previewBusyId === doc.id}
                    onClick={() => void handlePreview(doc)}
                    aria-label={`Visualizar ${doc.name}`}
                    title={hasFile ? "Visualizar documento" : "Nenhum arquivo enviado"}
                    className="size-8 rounded-lg text-muted-foreground hover:text-primary-600"
                  >
                    {previewBusyId === doc.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    disabled={!hasFile || downloadBusyId === doc.id}
                    onClick={() => void handleDownload(doc)}
                    aria-label={`Baixar ${doc.name}`}
                    title={hasFile ? "Baixar documento" : "Nenhum arquivo enviado"}
                    className="size-8 rounded-lg text-muted-foreground hover:text-primary-600"
                  >
                    {downloadBusyId === doc.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                  </Button>
                  {canDelete && onDelete && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      disabled={deletingId === doc.id}
                      onClick={() => handleRequestDelete(doc)}
                      aria-label={`Remover ${doc.name}`}
                      title="Remover documento"
                      className="size-8 rounded-lg text-muted-foreground hover:text-status-critical hover:border-status-critical/40"
                    >
                      {deletingId === doc.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <DocumentUploadDialog
        open={uploadOpen}
        onOpenChange={(next) => {
          setUploadOpen(next);
          if (!next) setTargetDocument(null);
        }}
        title={uploadTitle}
        description={uploadDescription}
        namePlaceholder={namePlaceholder}
        categories={categories}
        defaultCategory={defaultCategory}
        targetDocument={targetDocument}
        onSubmit={handleDialogSubmit}
      />

      <DocumentViewerDialog
        open={Boolean(viewerDoc)}
        onOpenChange={(next) => {
          if (!next) setViewerDoc(null);
        }}
        url={viewerDoc?.url ?? ""}
        title={viewerDoc?.title}
        contentType={viewerDoc?.contentType}
      />

      {confirmationDialog}
    </div>
  );
}
