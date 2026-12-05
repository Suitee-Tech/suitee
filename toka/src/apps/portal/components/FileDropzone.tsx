import { useState, useRef } from "react";
import { AlertCircle, UploadCloud, CheckCircle2, Loader2 } from "lucide-react";
import { cn } from "../../../shared/ui/utils";
import { safeExternalUrl } from "../../../shared/utils/sanitizeHtmlUrl";

interface FileDropzoneProps {
  accept?: string;
  maxSize?: number;
  onUpload: (file: File) => Promise<void>;
  disabled?: boolean;
  currentFile?: { name: string; url: string } | null;
  onPreviewCurrentFile?: () => void;
  className?: string;
}

export function FileDropzone({
  accept,
  maxSize,
  onUpload,
  disabled,
  currentFile,
  onPreviewCurrentFile,
  className,
}: FileDropzoneProps) {
  const [isDragActive, setIsDragActive] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled) setIsDragActive(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    if (disabled) return;

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await processFile(e.dataTransfer.files[0]);
    }
  };

  const handleChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await processFile(e.target.files[0]);
    }
  };

  const processFile = async (file: File) => {
    setError(null);

    if (maxSize && file.size > maxSize) {
      setError(`O arquivo excede o limite de ${Math.round(maxSize / 1024 / 1024)}MB`);
      return;
    }

    setIsUploading(true);
    try {
      await onUpload(file);
    } catch {
      setError("Erro ao fazer upload do arquivo.");
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div
      className={cn(
        "relative flex flex-col items-center justify-center p-5 border-2 border-dashed rounded-xl transition-colors",
        isDragActive ? "border-status-ok bg-status-ok-soft/50" : "border-border hover:border-border",
        disabled ? "opacity-50 cursor-not-allowed" : "",
        className,
      )}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        type="file"
        ref={inputRef}
        onChange={handleChange}
        accept={accept}
        className="hidden"
        disabled={disabled || isUploading}
      />

      {isUploading ? (
        <div className="flex flex-col items-center gap-2 text-muted-foreground">
          <Loader2 className="w-8 h-8 animate-spin text-status-ok" />
          <span className="text-sm font-medium">Enviando arquivo...</span>
        </div>
      ) : currentFile ? (
        <div className="flex flex-col items-center gap-1.5 text-center">
          <CheckCircle2 className="w-7 h-7 text-status-ok" />
          <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
            <span className="font-medium truncate max-w-[220px]" title={currentFile.name}>
              {currentFile.name}
            </span>
            {onPreviewCurrentFile ? (
              <button
                type="button"
                className="text-xs font-bold text-primary hover:underline"
                onClick={onPreviewCurrentFile}
              >
                Ver arquivo
              </button>
            ) : safeExternalUrl(currentFile.url, { allowBlob: true }) ? (
              <a
                href={safeExternalUrl(currentFile.url, { allowBlob: true })}
                target="_blank"
                rel="noopener noreferrer"
                className="text-status-ok hover:underline"
              >
                (Ver arquivo)
              </a>
            ) : null}
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Clique ou arraste outro arquivo para substituir
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="flex w-full cursor-pointer flex-col items-center gap-1.5 text-center text-muted-foreground focus:outline-none disabled:cursor-not-allowed"
        >
          <UploadCloud className="w-7 h-7 mb-1" />
          <span className="text-sm font-medium text-foreground">Clique ou arraste um arquivo</span>
          <span className="text-xs">
            {accept ? accept.split(",").join(", ") : "PDF, JPG, PNG ou DOC"}
            {maxSize ? ` até ${Math.round(maxSize / 1024 / 1024)}MB` : ""}
          </span>
        </button>
      )}

      {error && (
        <p
          role="alert"
          className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-status-critical-soft px-2.5 py-1 text-xs font-medium text-status-critical"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}

