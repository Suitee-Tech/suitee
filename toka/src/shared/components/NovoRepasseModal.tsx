import { useState, type FormEvent } from "react";
import { Hand } from "lucide-react";
import { toast } from "sonner";

import type { CreateTransferDTO } from "../services/transfer.service";
import { formatMoneyBR, parseMoneyBR } from "../utils/format";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "../ui/dialog";
import { Button } from "../ui/button";

interface NovoRepasseModalProps {
  onClose: () => void;
  onSave: (data: Partial<CreateTransferDTO>) => Promise<void>;
  contracts: any[];
}

export function NovoRepasseModal({ onClose, onSave, contracts }: NovoRepasseModalProps) {
  const [form, setForm] = useState<
    Partial<CreateTransferDTO> & {
      admin_fee?: number;
      irrf?: number;
      other_discounts?: number;
      amount?: number;
      month?: string;
      description?: string;
    }
  >({
    gross_rent: undefined,
    admin_fee: undefined,
    irrf: undefined,
    other_discounts: undefined,
    amount: 0,
  });
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const showContractError = !!touched.contract_id && !form.contract_id;
  const showMonthError = !!touched.month && !form.month;
  const hasDirty = Object.keys(dirty).length > 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.contract_id || !form.amount) {
      toast.error("Preencha os campos obrigatórios.");
      return;
    }
    setSaving(true);
    try {
      await onSave(form);
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const calculateNet = (gross: number, admin: number, irrf: number, desc: number) => {
    return gross - admin - irrf - desc;
  };

  const handleUpdateAmount = (field: string, val: number | undefined) => {
    const updated = { ...form, [field]: val };
    const net = calculateNet((updated as any).gross_rent ?? 0, (updated as any).admin_fee ?? 0, (updated as any).irrf ?? 0, (updated as any).other_discounts ?? 0);
    setForm({ ...updated, amount: net });
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <div className="flex items-center gap-3 border-b border-border bg-muted/50 px-6 py-4 pr-12">
          <div className="p-2 bg-primary/10 rounded-xl">
            <Hand className="w-5 h-5 text-primary" />
          </div>
          <div>
            <DialogTitle className="text-lg font-bold text-foreground">Novo Repasse</DialogTitle>
            <DialogDescription className="text-xs">Agendar um repasse ao proprietário</DialogDescription>
          </div>
        </div>

        <form onSubmit={handleSubmit} data-dirty={hasDirty ? "1" : "0"} className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-bold text-foreground mb-1">Contrato *</label>
              <select
                required
                value={form.contract_id || ""}
                onChange={(e) => {
                  setDirty((prev) => ({ ...prev, contract_id: true }));
                  setForm({ ...form, contract_id: e.target.value });
                }}
                onBlur={() => setTouched((prev) => ({ ...prev, contract_id: true }))}
                className={`w-full px-4 py-2.5 rounded-xl border bg-muted focus:bg-card transition-all outline-none ${
                  showContractError
                    ? "border-status-critical focus:ring-2 focus:ring-status-critical/20 focus:border-status-critical"
                    : "border-border focus:ring-2 focus:ring-primary/20 focus:border-primary"
                }`}
              >
                <option value="">Selecione um contrato...</option>
                {contracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.property_title} - {c.client}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-bold text-foreground mb-1">Mês de Referência *</label>
              <input
                type="month"
                required
                value={form.month || ""}
                onChange={(e) => {
                  setDirty((prev) => ({ ...prev, month: true }));
                  setForm({ ...form, month: e.target.value });
                }}
                onBlur={() => setTouched((prev) => ({ ...prev, month: true }))}
                className={`w-full px-4 py-2.5 rounded-xl border bg-muted focus:bg-card transition-all outline-none ${
                  showMonthError
                    ? "border-status-critical focus:ring-2 focus:ring-status-critical/20 focus:border-status-critical"
                    : "border-border focus:ring-2 focus:ring-primary/20 focus:border-primary"
                }`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-bold text-foreground mb-1">Valor Bruto (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={typeof form.gross_rent === "number" ? formatMoneyBR(form.gross_rent, { withSymbol: false, fractionDigits: 2 }) : ""}
                  onChange={(e) => {
                    const parsed = parseMoneyBR(e.target.value);
                    setDirty((prev) => ({ ...prev, gross_rent: true }));
                    handleUpdateAmount("gross_rent", parsed ?? undefined);
                  }}
                  onBlur={(e) => {
                    const parsed = parseMoneyBR(e.target.value);
                    setTouched((prev) => ({ ...prev, gross_rent: true }));
                    handleUpdateAmount("gross_rent", parsed ?? undefined);
                  }}
                  className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-foreground mb-1">Taxa Admin (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={typeof form.admin_fee === "number" ? formatMoneyBR(form.admin_fee, { withSymbol: false, fractionDigits: 2 }) : ""}
                  onChange={(e) => {
                    const parsed = parseMoneyBR(e.target.value);
                    setDirty((prev) => ({ ...prev, admin_fee: true }));
                    handleUpdateAmount("admin_fee", parsed ?? undefined);
                  }}
                  onBlur={(e) => {
                    const parsed = parseMoneyBR(e.target.value);
                    setTouched((prev) => ({ ...prev, admin_fee: true }));
                    handleUpdateAmount("admin_fee", parsed ?? undefined);
                  }}
                  className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-foreground mb-1">IRRF (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={typeof form.irrf === "number" ? formatMoneyBR(form.irrf, { withSymbol: false, fractionDigits: 2 }) : ""}
                  onChange={(e) => {
                    const parsed = parseMoneyBR(e.target.value);
                    setDirty((prev) => ({ ...prev, irrf: true }));
                    handleUpdateAmount("irrf", parsed ?? undefined);
                  }}
                  onBlur={(e) => {
                    const parsed = parseMoneyBR(e.target.value);
                    setTouched((prev) => ({ ...prev, irrf: true }));
                    handleUpdateAmount("irrf", parsed ?? undefined);
                  }}
                  className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-foreground mb-1">Outros Desc. (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={typeof form.other_discounts === "number" ? formatMoneyBR(form.other_discounts, { withSymbol: false, fractionDigits: 2 }) : ""}
                  onChange={(e) => {
                    const parsed = parseMoneyBR(e.target.value);
                    setDirty((prev) => ({ ...prev, other_discounts: true }));
                    handleUpdateAmount("other_discounts", parsed ?? undefined);
                  }}
                  onBlur={(e) => {
                    const parsed = parseMoneyBR(e.target.value);
                    setTouched((prev) => ({ ...prev, other_discounts: true }));
                    handleUpdateAmount("other_discounts", parsed ?? undefined);
                  }}
                  className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all outline-none"
                />
              </div>
            </div>

            <div className="p-4 bg-muted rounded-xl border border-border flex justify-between items-center">
              <span className="font-bold text-foreground">Repasse Líquido</span>
              <span className="text-lg font-bold text-primary">{formatMoneyBR(form.amount || 0, { withSymbol: true, fractionDigits: 2 })}</span>
            </div>

            <div>
              <label className="block text-sm font-bold text-foreground mb-1">Descrição</label>
              <input
                type="text"
                value={form.description || ""}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all outline-none"
                placeholder="Ex: Repasse aluguel e descontos"
              />
            </div>
          </div>

          <DialogFooter className="pt-4 border-t border-border">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={(form.amount || 0) <= 0} loading={saving} loadingText="Salvando...">
              Agendar Repasse
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

