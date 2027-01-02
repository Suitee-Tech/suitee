import { useId } from "react";
import { Link2, Paperclip, Upload, X } from "lucide-react";
import { toast } from "sonner";
import type { Control, UseFormSetValue } from "react-hook-form";

import { TextField, TextareaField } from "../../ui/fields";
import type { useProofUpload } from "../../hooks/useProofUpload";

export const PROOF_MAX_SIZE_BYTES = 20 * 1024 * 1024;

export interface ProofAttachmentState {
  file: File | null;
  uploadedProof: { file: File; url: string } | null;
  uploading: boolean;
}

/** Máquina de estado compartilhada devolvida por `useProofUpload` (N-06). */
export type ProofUploadState = Pick<
  ReturnType<typeof useProofUpload>,
  "file" | "uploading" | "handleFileChange" | "clearFile"
>;

export interface ProofAttachmentFieldsProps {
  control: Control<any>;
  setValue: UseFormSetValue<any>;
  /**
   * Máquina de estado compartilhada do comprovante. Quando informada, é ela
   * quem manda: o fluxo migrado não mantém mais `file`/`uploadedProof` locais,
   * e as props abaixo ficam sem uso.
   */
  upload?: ProofUploadState;
  /** Quando true, exibe "(obrigatório)" nos campos de arquivo e URL do comprovante. */
  required?: boolean;
  /** Estado local — apenas fluxos ainda não migrados para `useProofUpload`. */
  state?: ProofAttachmentState;
  setFile?: (file: File | null) => void;
  setUploadedProof?: (proof: { file: File; url: string } | null) => void;
  setSubmitError?: (message: string | null) => void;
}

/**
 * Seção padronizada de comprovante usada por TODOS os fluxos de baixa do
 * financeiro (cobranças, comissões, payouts, repasses e lançamentos):
 * upload de arquivo (PDF/JPG/PNG, até 20 MB) OU link, mais observação.
 *
 * A origem do estado é escolhida por quem renderiza: fluxos migrados passam o
 * hook `useProofUpload` (fonte única da máquina de estado — N-06) e os demais
 * ainda passam `state`/`setFile`/`setUploadedProof` locais.
 */
export function ProofAttachmentFields({
  control,
  setValue,
  state,
  setFile,
  setUploadedProof,
  upload,
  required = false,
  setSubmitError,
}: ProofAttachmentFieldsProps) {
  const fileId = useId();
  const file = upload?.file ?? state?.file ?? null;
  const uploading = upload?.uploading ?? state?.uploading ?? false;

  const handleClearFile = () => {
    if (upload?.clearFile) {
      upload.clearFile();
    } else {
      setFile?.(null);
      setUploadedProof?.(null);
    }
    const el = document.getElementById(fileId) as HTMLInputElement | null;
    if (el) el.value = "";
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    // Fluxos migrados delegam a seleção ao hook: ele aplica o limite de 20 MB,
    // invalida o envio anterior e avisa quem o instanciou.
    if (upload) {
      upload.handleFileChange(event);
      return;
    }
    const selected = event.target.files?.[0] ?? null;
    if (selected && selected.size > PROOF_MAX_SIZE_BYTES) {
      toast.error("O comprovante deve ter no máximo 20 MB.");
      event.target.value = "";
      setFile?.(null);
      setUploadedProof?.(null);
      return;
    }
    setFile?.(selected);
    setUploadedProof?.(null);
    setSubmitError?.(null);
    // Com arquivo anexado, o link deixa de ser a fonte — limpa para evitar
    // conflito de validação.
    if (selected) setValue("proof_url", "", { shouldValidate: false });
  };

  return (
    <>
      {/* Comprovante: upload de arquivo OU link */}
      <div>
        <p className="mb-1.5 flex items-center gap-1 text-sm font-bold text-foreground">
          <Upload className="h-3.5 w-3.5 text-muted-foreground" /> Arquivo do comprovante {required ? "(obrigatório)" : "(opcional)"}
        </p>
        <label
          htmlFor={fileId}
          className="flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/30 px-4 py-4 text-center transition-colors hover:border-primary-500 hover:bg-muted/50"
        >
          <Paperclip className="mb-2 h-5 w-5 text-primary-600" />
          <span className="text-sm font-bold text-foreground">{file ? file.name : "Selecionar PDF, JPG ou PNG"}</span>
          <span className="mt-1 text-xs text-muted-foreground">Máximo de 20 MB</span>
          <input
            id={fileId}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png"
            className="sr-only"
            onChange={handleFileChange}
            disabled={uploading}
          />
        </label>
        {file && !uploading && (
          <button
            type="button"
            onClick={handleClearFile}
            className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-status-critical transition-colors"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" /> Remover arquivo
          </button>
        )}
        {uploading && <p role="status" aria-live="polite" className="mt-1 text-xs text-muted-foreground">Enviando comprovante…</p>}
      </div>

      <div className="flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
        ou informe um link
      </div>

      <TextField
        control={control}
        name="proof_url"
        type="url"
        label={
          <span className="flex items-center gap-1">
            <Link2 className="w-3.5 h-3.5 text-muted-foreground" /> URL do comprovante {required ? "(obrigatório)" : "(opcional)"}
          </span>
        }
        placeholder="https://drive.google.com/… ou https://s3…/recibo.pdf"
      />

      <TextareaField
        control={control}
        name="note"
        label="Observação (opcional)"
        rows={2}
        placeholder="Ex: TED recebido 14:30, conferido com extrato"
      />
    </>
  );
}
