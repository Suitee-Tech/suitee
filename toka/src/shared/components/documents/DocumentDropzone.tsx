import { useId, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { clsx } from "clsx";
import { DOCUMENT_UPLOAD_ACCEPT, DOCUMENT_UPLOAD_FORMATS_LABEL } from "../../documents/upload";

interface DocumentDropzoneProps {
  onFilesSelected: (files: File[]) => void;
  multiple?: boolean;
  disabled?: boolean;
  label?: string;
  hint?: string;
  accept?: string;
  compact?: boolean;
  inputTestId?: string;
}

/** Zona reutilizável de seleção e arraste de documentos (PDF, JPG e PNG). */
export function DocumentDropzone({
  onFilesSelected,
  multiple = false,
  disabled = false,
  label = "Arraste um arquivo aqui ou clique para selecionar",
  hint = DOCUMENT_UPLOAD_FORMATS_LABEL,
  accept = DOCUMENT_UPLOAD_ACCEPT,
  compact = false,
  inputTestId,
}: DocumentDropzoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const emitFiles = (list: FileList | null) => {
    if (!list || list.length === 0 || disabled) return;
    const files = Array.from(list);
    onFilesSelected(multiple ? files : files.slice(0, 1));
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) inputRef.current?.click();
      }}
      onKeyDown={(event) => {
        if (disabled) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        emitFiles(event.dataTransfer.files);
      }}
      className={clsx(
        "rounded-xl border-2 border-dashed text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40",
        compact ? "p-4" : "p-6",
        disabled
          ? "border-border bg-muted/40 opacity-60 cursor-not-allowed"
          : dragging
            ? "border-primary-500 bg-primary-50/70 dark:bg-primary-950/20 cursor-pointer"
            : "border-border bg-muted/40 hover:bg-card hover:border-primary-300 cursor-pointer",
      )}
    >
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        data-testid={inputTestId}
        aria-label={label}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          emitFiles(event.target.files);
          event.target.value = "";
        }}
        className="hidden"
      />
      <div className="flex flex-col items-center gap-2">
        <div className={clsx("rounded-xl bg-card border border-border flex items-center justify-center", compact ? "size-9" : "size-11")}>
          <Upload className={clsx("text-primary-600", compact ? "w-4 h-4" : "w-5 h-5")} />
        </div>
        <div>
          <p className="text-sm font-bold text-foreground">{label}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>
        </div>
      </div>
    </div>
  );
}
