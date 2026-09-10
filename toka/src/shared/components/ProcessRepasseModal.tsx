import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useState } from "react";
import { CheckCircle2, FileCheck2, Link2, Paperclip, Upload } from "lucide-react";
import { toast } from "sonner";
import { useProofUpload } from "../hooks/useProofUpload";
import { useProofPolicy } from "../hooks/useProofPolicy";
import type { OwnerTransfer } from "../services/transfer.service";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "../ui/dialog";
import { Button } from "../ui/button";
import { Form } from "../ui/form";
import { TextField, TextareaField } from "../ui/fields";
import { formatCurrencyBRL } from "../utils/format";
import { isLikelyProofURL, proofErrorStageMessage } from "../utils/proof";

interface ProcessRepasseModalProps {
  transferId: string;
  transfer: OwnerTransfer;
  onClose: () => void;
  onProcess: (transferId: string, evidence: { proof_url?: string; note?: string }) => Promise<void>;
}

const schema = z.object({
  proof_url: z.string().refine(isLikelyProofURL, "URL deve começar com http:// ou https://"),
  note: z.string(),
});
type FormValues = z.infer<typeof schema>;

/**
 * Modal para processar (efetivar) um repasse ao proprietário manualmente,
 * quando o depósito depende de fluxo externo (banco/TED/Pix). Permite anexar o
 * comprovante (arquivo ou link) e uma observação. O backend persiste o
 * proof_url/note no repasse e no audit trail (transfer.processed).
 *
 * O repasse é uma operação externa: nada aqui movimenta dinheiro. O que o
 * modal registra é a confirmação manual do operador, com evidência.
 */
export function ProcessRepasseModal({ transferId, transfer, onClose, onProcess }: ProcessRepasseModalProps) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: "onTouched",
    defaultValues: { proof_url: "", note: "" },
  });

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const proof = useProofUpload({
    purpose: "payout",
    onFileAccepted: () => {
      form.setValue("proof_url", "", { shouldValidate: false });
      setSubmitError(null);
    },
    onFileCleared: () => setSubmitError(null),
  });

  const beneficiary = transfer.owner_id || "Proprietário";
  const netAmount = transfer.net_amount;

  // Política do tenant. O backend aplica a mesma regra, então a interface não
  // pode ser nem mais frouxa (400 depois do envio) nem mais rígida do que ele.
  const { proofRequired } = useProofPolicy();

  const onSubmit = async (values: FormValues) => {
    if (proofRequired && !proof.file && !values.proof_url.trim()) {
      const message = "Anexe um comprovante ou informe a URL do comprovante antes de concluir o repasse.";
      setSubmitError(message);
      toast.error(message);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    // Etapa 1 — envio do arquivo. Uma falha aqui é de armazenamento e o
    // arquivo permanece selecionado para nova tentativa.
    let proofURL: string | undefined;
    try {
      proofURL = await proof.resolveProofURL(values.proof_url);
    } catch (err) {
      const message = proofErrorStageMessage(
        err,
        "upload",
        "Não foi possível enviar o comprovante. O arquivo selecionado foi mantido; tente novamente.",
      );
      setSubmitError(message);
      toast.error(message);
      console.error(err);
      setSubmitting(false);
      return;
    }

    // Etapa 2 — gravação financeira. Não é falha de armazenamento: o
    // comprovante já está guardado e o resultado do registro é incerto, então
    // a orientação é verificar antes de repetir (a mutação não é idempotente).
    try {
      await onProcess(transferId, {
        proof_url: proofURL,
        note: values.note.trim() || undefined,
      });
      onClose();
    } catch (err) {
      const message = proofErrorStageMessage(
        err,
        "mutation",
        "Não foi possível processar o repasse. Revise os dados e tente novamente.",
      );
      setSubmitError(message);
      toast.error(message);
      console.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    // Fechar durante o envio descarta o contexto de uma operação em curso e
    // induz nova tentativa com resultado incerto. O guard cobre Escape, clique
    // fora e o X, que passam todos por onOpenChange.
    <Dialog open onOpenChange={(next) => { if (!next && !submitting) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogTitle className="flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-status-ok" />
          Processar Repasse
        </DialogTitle>
        <DialogDescription>
          Registre o repasse ao proprietário já realizado externamente e anexe o comprovante do depósito (banco, TED ou Pix).
        </DialogDescription>

        <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 text-sm">
          <div className="flex items-center justify-between">
            <span className="font-medium text-foreground">{beneficiary}</span>
            {/* Duas casas: o valor confirmado precisa ser o valor repassado. */}
            <span className="font-bold text-foreground">{formatCurrencyBRL(netAmount)}</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            O repasse será marcado como <strong>Concluído</strong> e o comprovante/observação gravados no audit trail.
          </p>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            {/* Comprovante: upload de arquivo OU link */}
            <div>
              <p className="mb-1.5 flex items-center gap-1 text-sm font-bold text-foreground">
                <Upload className="h-3.5 w-3.5 text-muted-foreground" /> Arquivo do comprovante
              </p>
              <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/30 px-4 py-4 text-center transition-colors hover:border-primary-500 hover:bg-muted/50">
                <Paperclip className="mb-2 h-5 w-5 text-primary-600" />
                <span className="text-sm font-bold text-foreground">{proof.file ? proof.file.name : "Selecionar PDF, JPG ou PNG"}</span>
                <span className="mt-1 text-xs text-muted-foreground">Máximo de 20 MB</span>
                <input
                  id="repasse-proof-file"
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  className="sr-only"
                  onChange={proof.handleFileChange}
                />
              </label>
            </div>

            <div className="flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
              ou informe um link
            </div>

            <TextField
              control={form.control}
              name="proof_url"
              type="url"
              label={
                <span className="flex items-center gap-1">
                  <Link2 className="w-3.5 h-3.5 text-muted-foreground" /> URL do comprovante
                </span>
              }
              placeholder="https://drive.google.com/… ou https://s3…/recibo-bank.pdf"
            />

            <TextareaField
              control={form.control}
              name="note"
              label="Observação (opcional)"
              rows={2}
              placeholder="Ex: TED enviado 14:30 ao proprietário; conferido com extrato"
            />

            {submitError && (
              <div role="alert" className="rounded-xl border border-status-critical/30 bg-status-critical-soft p-3 text-xs text-status-critical">
                <p className="font-bold">Não foi possível concluir</p>
                <p className="mt-1 leading-relaxed">{submitError}</p>
              </div>
            )}

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="success"
                loading={form.formState.isSubmitting || submitting}
                loadingText={proof.uploading ? "Enviando..." : "Processando..."}
              >
                <FileCheck2 className="w-4 h-4" /> Confirmar Repasse
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
