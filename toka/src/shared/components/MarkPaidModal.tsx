import { useForm } from "react-hook-form";
import type { Control, UseFormSetValue } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMemo, useState } from "react";
import { CheckCircle2, FileCheck2 } from "lucide-react";
import { toast } from "sonner";
import type { Charge, MarkPaidDTO } from "../services/charge.service";
import { proofService } from "../services/proof.service";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "../ui/dialog";
import { Button } from "../ui/button";
import { Form } from "../ui/form";
import { DateField, MoneyField, SelectField } from "../ui/fields";
import { computeEconomicBreakdown } from "./ChargeDetailDrawer";
import { SettlementEffects } from "./SettlementEffects";
import type { SettlementEffectRow, SettlementEffectsData } from "../lib/lancamentos/settlement";
import { formatCurrencyBRL0 } from "../utils/format";
import { ProofAttachmentFields } from "./lancamentos/ProofAttachmentFields";

interface MarkPaidModalProps {
  chargeId: string;
  defaultAmount: number;
  /** Cobrança completa (opcional) — habilita o painel de efeitos da baixa. */
  charge?: Charge;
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

export function MarkPaidModal({ chargeId, defaultAmount, charge, onClose, onSave }: MarkPaidModalProps) {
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

  const [file, setFile] = useState<File | null>(null);
  const [uploadedProof, setUploadedProof] = useState<{ file: File; url: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const settlementData = useMemo<SettlementEffectsData | null>(() => {
    if (!charge) return null;
    const bd = computeEconomicBreakdown(charge);
    const effects: SettlementEffectRow[] = [{ label: "Valor desta baixa", value: formatCurrencyBRL0(defaultAmount) }];
    if (bd.desconto > 0) effects.push({ label: "Descontos incidentes", value: `-${formatCurrencyBRL0(bd.desconto)}`, accent: "critical" });
    if (bd.imobiliaria > 0) effects.push({ label: "Para a imobiliária (taxa adm.)", value: formatCurrencyBRL0(bd.imobiliaria), accent: "primary" });
    if (bd.corretor > 0) effects.push({ label: "Para o corretor (intermediação)", value: formatCurrencyBRL0(bd.corretor), accent: "primary" });
    if (bd.proprietario > 0) effects.push({ label: "Repasse ao proprietário", value: formatCurrencyBRL0(bd.proprietario), accent: "ok" });
    if (bd.parceiro > 0) effects.push({ label: "Repasse ao parceiro", value: formatCurrencyBRL0(bd.parceiro) });
    if (bd.tributario > 0) effects.push({ label: "Tributo retido", value: formatCurrencyBRL0(bd.tributario) });
    if (bd.outros > 0) effects.push({ label: "Outros destinos", value: formatCurrencyBRL0(bd.outros), accent: "muted" });
    return {
      title: "Registrar pagamento",
      effects,
      accounting: [
        "Débito: Caixa (valor recebido).",
        "Crédito: Obrigação ao proprietário + Comissão a pagar + Receita da imobiliária.",
      ],
      impactNote:
        "A baixa distribui o valor entre os destinos do valor. Se houver mais de um item em aberto, a alocação é proporcional ao saldo de cada um.",
    };
  }, [charge, defaultAmount]);

  const onSubmit = async (values: FormValues) => {
    try {
      let proofURL = values.proof_url.trim() || undefined;
      if (file) {
        if (uploadedProof?.file === file) {
          proofURL = uploadedProof.url;
        } else {
          setUploading(true);
          const uploaded = await proofService.upload(file, "charge");
          proofURL = uploaded.url;
          setUploadedProof({ file, url: uploaded.url });
        }
      }
      // paid_at ISO completo (meio-dia local) — backend aceita time.Time.
      const isoPaidAt = new Date(`${values.paid_at}T12:00:00`).toISOString();
      const payload: MarkPaidDTO = {
        payment_method: values.payment_method,
        paid_amount: values.paid_amount,
        paid_at: isoPaidAt,
        proof_url: proofURL,
        note: values.note.trim() || undefined,
      };
      await onSave(chargeId, payload);
      onClose();
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      const message =
        status && status >= 500
          ? "O armazenamento de comprovantes está temporariamente indisponível. O arquivo selecionado foi mantido; tente novamente."
          : "Não foi possível confirmar o pagamento. Revise os dados e tente novamente.";
      setSubmitError(message);
      toast.error(message);
      console.error(err);
    } finally {
      setUploading(false);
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

              {/* Comprovante: upload de arquivo OU link — componente padrão
                  compartilhado com os demais fluxos de baixa. */}
              <ProofAttachmentFields
                control={form.control as Control<any>}
                setValue={form.setValue as UseFormSetValue<any>}
                state={{ file, uploadedProof, uploading }}
                setFile={setFile}
                setUploadedProof={setUploadedProof}
                setSubmitError={setSubmitError}
              />

              <div className="p-3 bg-status-warning-soft border border-status-warning/30 rounded-xl text-xs text-status-warning flex gap-2">
                <span className="font-bold">Atenção:</span>
                <p>
                  Quando você fornece comprovante, observação ou data, o registro vai pelo endpoint{" "}
                  <strong>/reconcile-manual</strong> e grava evidência no audit trail (operador + proof_url + paid_at).
                </p>
              </div>

              {submitError && (
                <div role="alert" className="rounded-xl border border-status-critical/30 bg-status-critical-soft p-3 text-xs text-status-critical">
                  <p className="font-bold">Não foi possível concluir</p>
                  <p className="mt-1 leading-relaxed">{submitError}</p>
                </div>
              )}

              {settlementData && (
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Destinos do valor</p>
                  <SettlementEffects data={settlementData} />
                </div>
              )}
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" variant="success" loading={form.formState.isSubmitting} loadingText={uploading ? "Enviando..." : "Confirmando..."}>
                <FileCheck2 className="w-4 h-4" /> Confirmar Recebimento
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
