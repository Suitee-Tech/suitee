import { useState } from "react";
import { ArrowDownCircle, ArrowUpCircle } from "lucide-react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../ui/dialog";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { MoneyInput } from "../../ui/money-input";
import { transactionService, type PayerKind } from "../../services/transaction.service";

export type NovaTransacaoDirection = "entrada" | "saida";

interface NovaTransacaoModalProps {
  direction: NovaTransacaoDirection;
  onClose: () => void;
  onCreated: () => void;
}

const PAYER_KINDS: { value: PayerKind; label: string }[] = [
  { value: "tenant", label: "Inquilino" },
  { value: "owner", label: "Proprietário" },
  { value: "broker", label: "Corretor" },
  { value: "partner", label: "Parceiro" },
  { value: "external", label: "Externo" },
];

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function NovaTransacaoModal({ direction, onClose, onCreated }: NovaTransacaoModalProps) {
  const isEntrada = direction === "entrada";
  const [description, setDescription] = useState("");
  const [value, setValue] = useState<number | undefined>(undefined);
  const [date, setDate] = useState<string>(todayISO());
  const [dueDate, setDueDate] = useState<string>("");
  const [category, setCategory] = useState("");
  const [payerName, setPayerName] = useState("");
  const [payerKind, setPayerKind] = useState<PayerKind | "">("");
  const [submitting, setSubmitting] = useState(false);

  const canSubmit = description.trim().length > 0 && (value ?? 0) > 0 && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      await transactionService.create({
        contract_id: "",
        type: isEntrada ? "receita" : "despesa",
        description: description.trim(),
        value: value ?? 0,
        date: new Date(`${date}T00:00:00`).toISOString(),
        status: "Pendente",
        due_date: dueDate ? new Date(`${dueDate}T00:00:00`).toISOString() : undefined,
        category: category.trim() || undefined,
        payer_name: payerName.trim() || undefined,
        payer_kind: payerKind || undefined,
      });
      toast.success(isEntrada ? "Entrada registrada." : "Saída registrada.");
      onCreated();
      onClose();
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível registrar o lançamento.");
    } finally {
      setSubmitting(false);
    }
  };

  const Icon = isEntrada ? ArrowDownCircle : ArrowUpCircle;
  const accent = isEntrada ? "text-status-ok" : "text-status-critical";

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
        <div className="border-b border-border bg-muted/50 px-6 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-foreground">
            <Icon className={`h-5 w-5 ${accent}`} />
            {isEntrada ? "Nova Entrada" : "Nova Saída"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Lançamento avulso no livro-caixa (sem vínculo com contrato).
          </DialogDescription>
        </div>

        <div className="space-y-3 p-4">
          <div>
            <label className="mb-1 block text-xs font-bold text-foreground">Descrição *</label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: Conta de luz do escritório" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-foreground">Valor *</label>
              <MoneyInput value={value} onChange={setValue} withSymbol />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-foreground">Data</label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-foreground">Vencimento</label>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-foreground">Categoria</label>
              <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Ex.: Despesa fixa" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-foreground">Pagador / Recebedor</label>
              <Input value={payerName} onChange={(e) => setPayerName(e.target.value)} placeholder="Nome" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-foreground">Tipo</label>
              <select
                value={payerKind}
                onChange={(e) => setPayerKind(e.target.value as PayerKind | "")}
                className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20"
              >
                <option value="">—</option>
                {PAYER_KINDS.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/30 px-6 py-4">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={handleSubmit} disabled={!canSubmit}>
            {submitting ? "Salvando…" : isEntrada ? "Registrar entrada" : "Registrar saída"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
