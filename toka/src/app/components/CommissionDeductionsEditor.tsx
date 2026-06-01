import { useState } from 'react';
import { Trash2, Plus, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { formatMoneyBR, parseMoneyBR } from '../utils/format';
import { commissionService } from '../services/commission.service';
import type { Commission, DeductionKind } from '../services/commission.service';

export { CommissionDeductionsEditor } from "../../shared/components/CommissionDeductionsEditor";

interface CommissionDeductionsEditorProps {
  commission: Commission;
  onChange: (updated: Commission) => void;
  readOnly?: boolean;
}

const KIND_OPTIONS: { value: DeductionKind; label: string }[] = [
  { value: 'IRRF', label: 'IRRF (Imposto de Renda)' },
  { value: 'INSS', label: 'INSS' },
  { value: 'ISS', label: 'ISS' },
  { value: 'OUTROS', label: 'Outros' },
];

function CommissionDeductionsEditorApp({ commission, onChange, readOnly }: CommissionDeductionsEditorProps) {
  const [kind, setKind] = useState<DeductionKind>('IRRF');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);

  const handleAdd = async () => {
    const parsed = parseMoneyBR(amount);
    if (!parsed || parsed <= 0) {
      toast.error('Informe um valor maior que zero.');
      return;
    }
    setLoading(true);
    try {
      const updated = await commissionService.addDeduction(commission.id, {
        kind,
        description,
        amount: parsed,
      });
      onChange(updated);
      setKind('IRRF');
      setDescription('');
      setAmount('');
      toast.success('Dedução adicionada');
    } catch (err) {
      console.error(err);
      toast.error('Não foi possível adicionar a dedução.');
    } finally {
      setLoading(false);
    }
  };

  const handleRemove = async (index: number) => {
    setLoading(true);
    try {
      const updated = await commissionService.removeDeduction(commission.id, index);
      onChange(updated);
      toast.success('Dedução removida');
    } catch (err) {
      console.error(err);
      toast.error('Não foi possível remover a dedução.');
    } finally {
      setLoading(false);
    }
  };

  const gross = commission.gross_amount ?? commission.amount;
  const net = commission.net_amount ?? gross;
  const deductionsTotal = gross - net;

  return (
    <Card className="p-4">
      <h4 className="text-sm font-bold mb-3">Deduções</h4>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-sm">
        <div>
          <p className="text-xs text-muted-foreground">Bruto</p>
          <p className="font-bold">{formatMoneyBR(gross)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Deduções</p>
          <p className="font-bold text-status-critical">-{formatMoneyBR(deductionsTotal)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Líquido</p>
          <p className="font-bold text-status-success">{formatMoneyBR(net)}</p>
        </div>
      </div>

      <div className="border-t border-border mt-3 pt-3 space-y-2">
        {(commission.deductions || []).map((d, idx) => (
          <div key={idx} className="flex items-center justify-between text-sm">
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
                  onClick={() => handleRemove(idx)}
                  disabled={loading}
                  title="Remover dedução"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
          </div>
        ))}
        {(commission.deductions?.length ?? 0) === 0 && (
          <p className="text-xs text-muted-foreground">Nenhuma dedução registrada.</p>
        )}
      </div>

      {!readOnly && (
        <div className="border-t border-border mt-3 pt-3">
          <p className="text-xs font-semibold mb-2">Adicionar dedução</p>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <select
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
              placeholder="Descrição (opcional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="px-3 py-2 bg-card border border-border rounded-xl text-sm"
            />
            <input
              type="text"
              inputMode="decimal"
              placeholder="0,00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="px-3 py-2 bg-card border border-border rounded-xl text-sm"
            />
            <Button onClick={handleAdd} disabled={loading}>
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span className="ml-2">Adicionar</span>
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

void CommissionDeductionsEditorApp;
