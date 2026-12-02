import { useEffect, useState } from "react";
import { CheckCircle2, FileText, Upload, X } from "lucide-react";
import {
  defaultDocumentTitleFromFilename,
  formatDocumentBytes,
  validateDocumentUploadFile,
} from "../../documents/upload";
import type { DocumentCategory } from "../../documents/types";
import { getCategoryLabel } from "../../lib/documents";
import type { DocumentDTO } from "../../services/document.service";
import { Button } from "../../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../ui/dialog";
import { NativeSelect } from "../../ui/native-select";
import { DocumentDropzone } from "./DocumentDropzone";

export interface DocumentUploadPayload {
  file: File;
  name: string;
  category: DocumentCategory;
  notes?: string;
}

interface DocumentUploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  namePlaceholder?: string;
  categories: readonly DocumentCategory[];
  defaultCategory: DocumentCategory;
  /** Quando informado, anexa o arquivo a um registro pendente existente. */
  targetDocument?: DocumentDTO | null;
  onSubmit: (payload: DocumentUploadPayload) => Promise<void>;
}

/** Modal padrão para envio real (multipart) de documentos vinculados a imóvel ou contrato. */
export function DocumentUploadDialog({
  open,
  onOpenChange,
  title = "Adicionar Documento",
  description = "Envie um arquivo em PDF, JPG ou PNG para anexar a este registro.",
  namePlaceholder = "Ex: Matrícula do imóvel",
  categories,
  defaultCategory,
  targetDocument,
  onSubmit,
}: DocumentUploadDialogProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [autoSuggestedName, setAutoSuggestedName] = useState("");
  const [category, setCategory] = useState<DocumentCategory>(defaultCategory);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isAttachingToExisting = Boolean(targetDocument);

  useEffect(() => {
    if (!open) return;
    setSelectedFile(null);
    setFileError(null);
    setSubmitting(false);
    if (targetDocument) {
      setName(targetDocument.name);
      setAutoSuggestedName(targetDocument.name);
      setCategory(targetDocument.category);
      setNotes(targetDocument.notes ?? "");
    } else {
      setName("");
      setAutoSuggestedName("");
      setCategory(defaultCategory);
      setNotes("");
    }
  }, [open, targetDocument, defaultCategory]);

  const handleFilesSelected = (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const error = validateDocumentUploadFile(file);
    if (error) {
      setFileError(error);
      return;
    }
    setFileError(null);
    setSelectedFile(file);
    if (!isAttachingToExisting) {
      const suggested = defaultDocumentTitleFromFilename(file.name);
      if (!name.trim() || name.trim() === autoSuggestedName) {
        setName(suggested);
      }
      setAutoSuggestedName(suggested);
    }
  };

  const handleClose = (nextOpen: boolean) => {
    if (submitting) return;
    onOpenChange(nextOpen);
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedFile || !name.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit({
        file: selectedFile,
        name: name.trim(),
        category,
        notes: notes.trim() || undefined,
      });
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-lg">
        <div className="px-6 py-4 border-b border-border pr-12">
          <DialogTitle className="text-lg font-bold text-foreground flex items-center gap-2">
            <Upload className="w-5 h-5 text-primary-600" />
            {isAttachingToExisting ? "Enviar arquivo do documento" : title}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground mt-1">
            {isAttachingToExisting && targetDocument
              ? `Anexe o arquivo referente a "${targetDocument.name}".`
              : description}
          </DialogDescription>
        </div>

        <form onSubmit={handleSave}>
          <div className="p-6 space-y-4">
            {selectedFile ? (
              <div className="rounded-xl border border-status-ok/30 bg-status-ok-soft p-4 flex items-center gap-3">
                <div className="size-10 rounded-lg bg-card border border-status-ok/20 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5 text-status-ok" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-foreground truncate">{selectedFile.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDocumentBytes(selectedFile.size)} · Pronto para envio
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={submitting}
                  onClick={() => setSelectedFile(null)}
                  aria-label="Remover arquivo selecionado"
                  title="Remover arquivo selecionado"
                  className="size-8 text-muted-foreground hover:text-status-critical shrink-0"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            ) : (
              <DocumentDropzone
                onFilesSelected={handleFilesSelected}
                disabled={submitting}
                inputTestId="document-upload-file-input"
              />
            )}

            {fileError && (
              <p role="alert" className="text-xs font-medium text-status-critical">
                {fileError}
              </p>
            )}

            <div>
              <label
                htmlFor="upload-doc-name"
                className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1.5"
              >
                Nome do documento *
              </label>
              <div className="relative">
                <FileText className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="upload-doc-name"
                  type="text"
                  value={name}
                  disabled={isAttachingToExisting || submitting}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={namePlaceholder}
                  className="w-full pl-10 pr-4 py-2.5 bg-muted border border-border rounded-xl text-sm text-foreground focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 outline-none disabled:opacity-70"
                />
              </div>
            </div>

            {!isAttachingToExisting && (
              <>
                <div>
                  <label
                    htmlFor="upload-doc-category"
                    className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1.5"
                  >
                    Categoria
                  </label>
                  <NativeSelect
                    id="upload-doc-category"
                    value={category}
                    disabled={submitting}
                    onChange={(event) => setCategory(event.target.value as DocumentCategory)}
                    className="w-full bg-muted border border-border rounded-xl text-sm text-foreground"
                  >
                    {categories.map((item) => (
                      <option key={item} value={item}>
                        {getCategoryLabel(item)}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <div>
                  <label
                    htmlFor="upload-doc-notes"
                    className="block text-xs font-bold text-foreground uppercase tracking-wider mb-1.5"
                  >
                    Observações <span className="font-normal text-muted-foreground normal-case">(opcional)</span>
                  </label>
                  <input
                    id="upload-doc-notes"
                    type="text"
                    value={notes}
                    disabled={submitting}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="Ex: Certidão atualizada, folha 12..."
                    className="w-full px-4 py-2.5 bg-muted border border-border rounded-xl text-sm text-foreground focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 outline-none"
                  />
                </div>
              </>
            )}
          </div>

          <div className="px-6 py-4 border-t border-border bg-muted/40 flex justify-end gap-3">
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => handleClose(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              loading={submitting}
              loadingText="Enviando..."
              disabled={!selectedFile || !name.trim()}
            >
              <Upload className="w-4 h-4" />
              Enviar Documento
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
