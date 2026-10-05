import { useRef, useState } from "react";
import { ArrowRight, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { MoneyInput } from "../ui/money-input";
import { formatMoneyBR, parseMoneyBR } from "../utils/format";
import { commissionService, type Commission, type DeductionKind } from "../services/commission.service";

interface CommissionDeductionsEditorProps {
  commission: Commission;
  onChange: (updated: Commission) => void;
  readOnly?: boolean;
  /**
   * Por que o lançamento está bloqueado. Sem isto o editor fica inerte e o
   * operador não descobre o que fazer — o backend só aceita desconto enquanto a
   * comissão está `PENDING`.
   */
  readOnlyReason?: string;
}

const KIND_OPTIONS: { value: DeductionKind; label: string }[] = [
  { value: "IRRF", label: "IRRF (Imposto de Renda)" },
  { value: "INSS", label: "INSS" },
  { value: "ISS", label: "ISS" },
  { value: "OUTROS", label: "Outros" },
];

export function CommissionDeductionsEditor({ commission, onChange, readOnly, readOnlyReason }: CommissionDeductionsEditorProps) {
  const [kind, setKind] = useState<DeductionKind>("IRRF");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const pendingDeductionRef = useRef<{ payloadKey: string; requestID: string } | null>(null);

  const handleAdd = async () => {
    const parsed = parseMoneyBR(amount);
    if (!parsed || parsed <= 0) {
      toast.error("Informe um valor maior que zero.");
      return;
    }
    const payloadKey = JSON.stringify([kind, description.trim(), parsed]);
    let pendingDeduction = pendingDeductionRef.current;
    if (pendingDeduction?.payloadKey !== payloadKey) {
      pendingDeduction = { payloadKey, requestID: crypto.randomUUID() };
      pendingDeductionRef.current = pendingDeduction;
    }
    setLoading(true);
    try {
      const updated = await commissionService.addDeduction(commission.id, {
        deduction_id: pendingDeduction.requestID,
        kind,
        description,
        amount: parsed,
      });
      onChange(updated);
      setKind("IRRF");
      setDescription("");
      setAmount("");
      pendingDeductionRef.current = null;
      toast.success("Dedução adicionada");
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível adicionar a dedução.");
    } finally {
      setLoading(false);
    }
  };

  const handleRemove = async (deductionId?: string) => {
    if (!deductionId) {
      toast.error("Esta dedução antiga ainda não possui identificador. Recarregue a página após a migração.");
      return;
    }
    setLoading(true);
    try {
      const updated = await commissionService.removeDeduction(commission.id, deductionId);
      onChange(updated);
      toast.success("Dedução removida");
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível remover a dedução.");
    } finally {
      setLoading(false);
    }
  };

  const gross = commission.gross_amount ?? commission.amount;
  const net = commission.net_amount ?? gross;
  const deductionsTotal = gross - net;
  const deductionCount = commission.deductions?.length ?? 0;

  return (
    <Card className="p-4">
      <h4 className="text-sm font-bold mb-3">Descontos (IRRF, INSS, ISS)</h4>

      {/* Bruto → Descontos → Líquido: a composição que explica o valor que o
          corretor recebe. Sem ela o operador só via o líquido e não tinha como
          conferir a retenção que o gerou. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <div>
          <p className="text-xs text-muted-foreground">Bruto</p>
          <p className="font-bold">{formatMoneyBR(gross)}</p>
        </div>
        <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div>
          <p className="text-xs text-muted-foreground">
            Descontos{deductionCount > 0 ? ` (${deductionCount})` : ""}
          </p>
          <p className={deductionsTotal > 0 ? "font-bold text-status-critical" : "font-bold text-muted-foreground"}>
            {deductionsTotal > 0 ? `−${formatMoneyBR(deductionsTotal)}` : formatMoneyBR(0)}
          </p>
        </div>
        <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div>
          <p className="text-xs text-muted-foreground">Líquido</p>
          <p className="font-bold text-status-ok">{formatMoneyBR(net)}</p>
        </div>
      </div>

      <div className="border-t border-border mt-3 pt-3 space-y-2">
        {(commission.deductions || []).map((d, idx) => (
          <div key={d.id || idx} className="flex items-center justify-between text-sm">
            <div>
              <span className="font-medium">{d.kind}</span>
              {d.description && <span className="text-muted-foreground ml-2">— {d.description}</span>}
            </div>
            <div className="flex items-center gap-2">
              <span className="font-bold">-{formatMoneyBR(d.amount)}</span>
              {!readOnly && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-status-critical"
                  onClick={() => handleRemove(d.id)}
                  disabled={loading || !d.id}
                  title="Remover dedução"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
          </div>
        ))}
        {(commission.deductions?.length ?? 0) === 0 && <p className="text-xs text-muted-foreground">Nenhuma dedução registrada.</p>}
      </div>

      {!readOnly && (
        <div className="border-t border-border mt-3 pt-3">
          <p className="text-xs font-semibold mb-2">Adicionar desconto</p>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <select
              aria-label="Tipo de desconto"
              value={kind}
              onChange={(e) => setKind(e.target.value as DeductionKind)}
              className="px-3 py-2 bg-card border border-border rounded-xl text-sm"
            >
              {KIND_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              aria-label="Descrição do desconto"
              placeholder="Descrição (opcional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="px-3 py-2 bg-card border border-border rounded-xl text-sm"
            />
            <MoneyInput
              aria-label="Valor do desconto"
              placeholder="0,00"
              value={amount === "" ? undefined : (parseMoneyBR(amount) ?? undefined)}
              onChange={(v) => setAmount(v === undefined ? "" : String(v))}
              className="px-3 py-2 bg-card border border-border rounded-xl text-sm"
            />
            <Button onClick={handleAdd} disabled={loading}>
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span className="ml-2">Adicionar</span>
            </Button>
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            O lançamento fica liberado enquanto a comissão está <span className="font-bold">Pendente</span> — antes da
            aprovação da ordem de pagamento. Depois disso o líquido já está comprometido.
          </p>
        </div>
      )}

      {/* Bloqueio EXPLICADO: sem isto o formulário simplesmente não aparece e o
          operador não sabe se é permissão, status ou um erro da tela. */}
      {readOnly && readOnlyReason && (
        <div className="border-t border-border mt-3 pt-3">
          <div className="rounded-xl border border-status-warning/30 bg-status-warning-soft p-3">
            <p className="text-xs font-bold text-status-warning">Lançamento de desconto indisponível</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{readOnlyReason}</p>
          </div>
        </div>
      )}
    </Card>
  );
}
