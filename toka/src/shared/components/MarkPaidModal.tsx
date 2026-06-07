import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CheckCircle2, FileCheck2 } from "lucide-react";
import type { MarkPaidDTO } from "../services/charge.service";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "../ui/dialog";
import { Button } from "../ui/button";
import { Form } from "../ui/form";
import { DateField, MoneyField, SelectField, TextField, TextareaField } from "../ui/fields";

interface MarkPaidModalProps {
  chargeId: string;
  defaultAmount: number;
  onClose: () => void;
  onSave: (chargeId: string, data: MarkPaidDTO) => Promise<void>;
}

// HTML <input type="date"> usa YYYY-MM-DD local-naive — convertemos pra ISO
// com 12:00 local no submit. 12:00 evita drift de fuso para o dia anterior.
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
  paid_amount: z.number().positive("Valor pago inválido"),
  paid_at: z.string().min(1, "Informe a data do pagamento"),
  proof_url: z.string().refine(isLikelyURL, "URL deve começar com http:// ou https://"),
  note: z.string(),
});
type FormValues = z.infer<typeof schema>;

export function MarkPaidModal({ chargeId, defaultAmount, onClose, onSave }: MarkPaidModalProps) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: "onTouched",
    defaultValues: {
      payment_method: "pix",
      paid_amount: defaultAmount,
      paid_at: todayISODate(),
      proof_url: "",
      note: "",
    },
  });

  const onSubmit = async (values: FormValues) => {
    try {
      // paid_at ISO completo (meio-dia local) — backend aceita time.Time.
      const isoPaidAt = new Date(`${values.paid_at}T12:00:00`).toISOString();
      const payload: MarkPaidDTO = {
        payment_method: values.payment_method,
        paid_amount: values.paid_amount,
        paid_at: isoPaidAt,
        proof_url: values.proof_url.trim() || undefined,
        note: values.note.trim() || undefined,
      };
      await onSave(chargeId, payload);
      onClose();
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        <div className="flex items-center gap-3 border-b border-border bg-muted/50 px-6 py-4 pr-12">
          <div className="p-2 bg-status-ok-soft rounded-xl">
            <CheckCircle2 className="w-5 h-5 text-status-ok" />
          </div>
          <div>
            <DialogTitle className="text-lg font-bold text-foreground">Registrar Pagamento</DialogTitle>
            <DialogDescription className="text-xs">Confirme o recebimento da cobrança</DialogDescription>
          </div>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex-1 overflow-y-auto p-6 space-y-5">
            <div className="space-y-4">
              <SelectField
                control={form.control}
                name="payment_method"
                label="Método de Pagamento"
                required
                options={PAYMENT_METHODS}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <MoneyField control={form.control} name="paid_amount" label="Valor Recebido (R$)" required />
                <DateField
                  control={form.control}
                  name="paid_at"
                  label="Data do Pagamento"
                  required
                  max={todayISODate()}
                />
              </div>

              <TextField
                control={form.control}
                name="proof_url"
                type="url"
                label={
                  <span className="flex items-center gap-1">
                    <FileCheck2 className="w-3.5 h-3.5 text-muted-foreground" /> URL do Comprovante (opcional)
                  </span>
                }
                placeholder="https://drive.google.com/… ou https://s3…/recibo.pdf"
              />

              <TextareaField
                control={form.control}
                name="note"
                label="Observação (opcional)"
                rows={2}
                placeholder="Ex: TED recebido 14:30, conferido com extrato"
              />

              <div className="p-3 bg-status-warning-soft border border-status-warning/30 rounded-xl text-xs text-status-warning flex gap-2">
                <span className="font-bold">Atenção:</span>
                <p>
                  Quando você fornece comprovante, observação ou data, o registro vai pelo endpoint{" "}
                  <strong>/reconcile-manual</strong> e grava evidência no audit trail (operador + proof_url + paid_at).
                </p>
              </div>
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" variant="success" loading={form.formState.isSubmitting} loadingText="Confirmando...">
                Confirmar Recebimento
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
