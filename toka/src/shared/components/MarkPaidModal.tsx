import { useState, type FormEvent } from "react";
import { CheckCircle2, FileCheck2 } from "lucide-react";
import { toast } from "sonner";
import type { MarkPaidDTO } from "../services/charge.service";
import { formatMoneyBR, parseMoneyBR } from "../utils/format";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "../ui/dialog";
import { Button } from "../ui/button";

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

export function MarkPaidModal({ chargeId, defaultAmount, onClose, onSave }: MarkPaidModalProps) {
  const [form, setForm] = useState<{
    payment_method: string;
    paid_amount?: number;
    paid_at: string; // YYYY-MM-DD
    proof_url: string;
    note: string;
  }>({
    payment_method: "pix",
    paid_amount: defaultAmount,
    paid_at: todayISODate(),
    proof_url: "",
    note: "",
  });
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const showPaidAmountError = !!touched.paid_amount && (!form.paid_amount || form.paid_amount <= 0);
  const proofUrlInvalid = !!touched.proof_url && !isLikelyURL(form.proof_url);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.paid_amount || form.paid_amount <= 0) {
      setTouched((p) => ({ ...p, paid_amount: true }));
      toast.error("Valor pago inválido.");
      return;
    }
    if (form.proof_url && !isLikelyURL(form.proof_url)) {
      setTouched((p) => ({ ...p, proof_url: true }));
      toast.error("URL de comprovante inválida.");
      return;
    }
    setSaving(true);
    try {
      // paid_at ISO completo (meio-dia local) — backend aceita time.Time.
      const isoPaidAt = new Date(`${form.paid_at}T12:00:00`).toISOString();
      const payload: MarkPaidDTO = {
        payment_method: form.payment_method,
        paid_amount: form.paid_amount,
        paid_at: isoPaidAt,
        proof_url: form.proof_url.trim() || undefined,
        note: form.note.trim() || undefined,
      };
      await onSave(chargeId, payload);
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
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

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-bold text-foreground mb-1">Método de Pagamento *</label>
              <select
                required
                value={form.payment_method}
                onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-status-ok/20 focus:border-status-ok transition-all outline-none"
              >
                <option value="pix">PIX</option>
                <option value="boleto">Boleto Bancário</option>
                <option value="credit_card">Cartão de Crédito</option>
                <option value="transfer">Transferência / TED</option>
                <option value="cash">Dinheiro</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-bold text-foreground mb-1">Valor Recebido (R$) *</label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={
                    typeof form.paid_amount === "number"
                      ? formatMoneyBR(form.paid_amount, { withSymbol: false, fractionDigits: 2 })
                      : ""
                  }
                  onChange={(e) => {
                    const parsed = parseMoneyBR(e.target.value);
                    setForm({ ...form, paid_amount: parsed === null ? undefined : parsed });
                  }}
                  onBlur={() => setTouched((prev) => ({ ...prev, paid_amount: true }))}
                  className={`w-full px-4 py-2.5 rounded-xl border bg-muted focus:bg-card transition-all outline-none ${
                    showPaidAmountError
                      ? "border-status-critical focus:ring-2 focus:ring-status-critical/20 focus:border-status-critical"
                      : "border-border focus:ring-2 focus:ring-status-ok/20 focus:border-status-ok"
                  }`}
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-foreground mb-1">Data do Pagamento *</label>
                <input
                  type="date"
                  required
                  value={form.paid_at}
                  onChange={(e) => setForm({ ...form, paid_at: e.target.value })}
                  max={todayISODate()}
                  className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-status-ok/20 focus:border-status-ok transition-all outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-foreground mb-1 flex items-center gap-1">
                <FileCheck2 className="w-3.5 h-3.5 text-muted-foreground" /> URL do Comprovante (opcional)
              </label>
              <input
                type="url"
                value={form.proof_url}
                onChange={(e) => setForm({ ...form, proof_url: e.target.value })}
                onBlur={() => setTouched((prev) => ({ ...prev, proof_url: true }))}
                placeholder="https://drive.google.com/… ou https://s3…/recibo.pdf"
                className={`w-full px-4 py-2.5 rounded-xl border bg-muted focus:bg-card transition-all outline-none ${
                  proofUrlInvalid
                    ? "border-status-critical focus:ring-2 focus:ring-status-critical/20"
                    : "border-border focus:ring-2 focus:ring-status-ok/20 focus:border-status-ok"
                }`}
              />
              {proofUrlInvalid && (
                <p className="mt-1 text-xs text-status-critical">URL deve começar com http:// ou https://</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-bold text-foreground mb-1">Observação (opcional)</label>
              <textarea
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                rows={2}
                placeholder="Ex: TED recebido 14:30, conferido com extrato"
                className="w-full resize-y px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-status-ok/20 focus:border-status-ok transition-all outline-none text-sm"
              />
            </div>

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
            <Button type="submit" variant="success" loading={saving} loadingText="Confirmando...">
              Confirmar Recebimento
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

