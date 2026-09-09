import { useForm } from "react-hook-form";
import type { Control, UseFormSetValue } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../ui/dialog";
import { Button } from "../../ui/button";
import { Form } from "../../ui/form";
import { DateField, SelectField, TextField } from "../../ui/fields";
import { transactionService } from "../../services/transaction.service";
import { proofService } from "../../services/proof.service";
import { formatCurrencyBRL } from "../../utils/format";
import { ProofAttachmentFields } from "./ProofAttachmentFields";

const todayISODate = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
};

const isLikelyURL = (s: string) => {
  if (!s) return true; // opcional
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
};

const PAYMENT_METHODS = [
  { value: "pix", label: "PIX" },
  { value: "boleto", label: "Boleto Bancário" },
  { value: "credit_card", label: "Cartão de Crédito" },
  { value: "transfer", label: "Transferência / TED" },
  { value: "cash", label: "Dinheiro" },
];

const schema = z.object({
  payment_method: z.string().min(1, "Selecione o método"),
  payment_date: z.string().min(1, "Informe a data do pagamento"),
  proof_url: z.string().refine(isLikelyURL, "URL deve começar com http:// ou https://"),
  note: z.string(),
});
type FormValues = z.infer<typeof schema>;

export interface SettleLancamentoTarget {
  id: string;
  /** receita | despesa | comissao | repasse */
  type: string;
  description: string;
  value: number;
}

const TYPE_LABELS: Record<string, string> = {
  receita: "Entrada",
  despesa: "Saída",
  comissao: "Comissão",
  repasse: "Repasse",
};

interface SettleLancamentoModalProps {
  lancamento: SettleLancamentoTarget;
  onClose: () => void;
  /** Chamado após a baixa persistida (com comprovante, quando anexado). */
  onSaved: () => void;
}

/**
 * Baixa padronizada de um lançamento (entrada/saída/comissão/repasse):
 * método + data + comprovante (upload ou link) + observação, com o MESMO
 * padrão dos demais fluxos do financeiro. A baixa registra o movimento no
 * caixa (journal) e persiste a evidência no lançamento.
 */
export function SettleLancamentoModal({ lancamento, onClose, onSaved }: SettleLancamentoModalProps) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: "onTouched",
    defaultValues: {
      payment_method: "pix",
      payment_date: todayISODate(),
      proof_url: "",
      note: "",
    },
  });

  const [file, setFile] = useState<File | null>(null);
  const [uploadedProof, setUploadedProof] = useState<{ file: File; url: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const typeLabel = TYPE_LABELS[lancamento.type] ?? "Lançamento";

  const onSubmit = async (values: FormValues) => {
    try {
      let proofURL = values.proof_url.trim() || undefined;
      if (file) {
        if (uploadedProof?.file === file) {
          proofURL = uploadedProof.url;
        } else {
          setUploading(true);
          const uploaded = await proofService.upload(file, "transaction");
          proofURL = uploaded.url;
          setUploadedProof({ file, url: uploaded.url });
        }
      }
      setSubmitting(true);
      const isoPaidAt = new Date(`${values.payment_date}T12:00:00`).toISOString();
      await transactionService.settle(lancamento.id, {
        payment_date: isoPaidAt,
        payment_method: values.payment_method,
        proof_url: proofURL,
        note: values.note.trim() || undefined,
      });
      toast.success(`${typeLabel} baixada.`);
      onSaved();
      onClose();
    } catch (err) {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        "Não foi possível baixar o lançamento. Revise os dados e tente novamente.";
      setSubmitError(message);
      toast.error(message);
      console.error(err);
    } finally {
      setSubmitting(false);
      setUploading(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        <div className="flex items-center gap-3 border-b border-border bg-muted/50 px-6 py-4 pr-12">
          <div className="p-2 bg-status-ok-soft rounded-xl">
            <CheckCircle2 className="w-5 h-5 text-status-ok" />
          </div>
          <div>
            <DialogTitle className="text-lg font-bold text-foreground">Baixar {typeLabel}</DialogTitle>
            <DialogDescription className="text-xs">Registra o pagamento e o movimento no caixa</DialogDescription>
          </div>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex-1 overflow-y-auto p-6 space-y-5">
            <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-1.5 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Descrição</span>
                <span className="truncate font-bold">{lancamento.description || typeLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Valor</span>
                <span className="font-bold tabular-nums">{formatCurrencyBRL(lancamento.value)}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SelectField
                control={form.control}
                name="payment_method"
                label="Método de Pagamento"
                required
                options={PAYMENT_METHODS}
              />
              <DateField
                control={form.control}
                name="payment_date"
                label="Data do Pagamento"
                required
                max={todayISODate()}
              />
            </div>

            <ProofAttachmentFields
              control={form.control as Control<any>}
              setValue={form.setValue as UseFormSetValue<any>}
              state={{ file, uploadedProof, uploading }}
              setFile={setFile}
              setUploadedProof={setUploadedProof}
              setSubmitError={setSubmitError}
            />

            {submitError && (
              <div role="alert" className="rounded-xl border border-status-critical/30 bg-status-critical-soft p-3 text-xs text-status-critical">
                <p className="font-bold">Não foi possível concluir</p>
                <p className="mt-1 leading-relaxed">{submitError}</p>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting || uploading}>
                Cancelar
              </Button>
              <Button type="submit" disabled={submitting || uploading}>
                {submitting ? "Baixando…" : `Confirmar baixa`}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
