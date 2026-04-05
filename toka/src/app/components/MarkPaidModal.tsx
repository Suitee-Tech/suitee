import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { X, CheckCircle2 } from 'lucide-react';
import { MarkPaidDTO } from '../../services/charge.service';
import { toast } from 'sonner';

interface MarkPaidModalProps {
  chargeId: string;
  defaultAmount: number;
  onClose: () => void;
  onSave: (chargeId: string, data: MarkPaidDTO) => Promise<void>;
}

export function MarkPaidModal({ chargeId, defaultAmount, onClose, onSave }: MarkPaidModalProps) {
  const [form, setForm] = useState<MarkPaidDTO>({
    payment_method: 'pix',
    paid_amount: defaultAmount,
  });
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.paid_amount || form.paid_amount <= 0) {
      toast.error('Valor pago inválido.');
      return;
    }
    setSaving(true);
    try {
      await onSave(chargeId, form);
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex justify-between items-center bg-slate-50/50">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-emerald-100 rounded-xl">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Registrar Pagamento</h2>
              <p className="text-xs text-slate-500">Confirme o recebimento da cobrança</p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 p-2 rounded-lg transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">Método de Pagamento *</label>
              <select
                required
                value={form.payment_method}
                onChange={e => setForm({ ...form, payment_method: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all outline-none"
              >
                <option value="pix">PIX</option>
                <option value="boleto">Boleto Bancário</option>
                <option value="credit_card">Cartão de Crédito</option>
                <option value="transfer">Transferência / TED</option>
                <option value="cash">Dinheiro</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">Valor Recebido (R$) *</label>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={form.paid_amount || ''}
                onChange={e => setForm({ ...form, paid_amount: parseFloat(e.target.value) })}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all outline-none"
              />
            </div>
            
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex gap-2">
              <span className="font-bold">Atenção:</span>
              <p>Ao registrar o pagamento, a cobrança constará como paga e conciliações poderão ser geradas.</p>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2.5 text-sm font-bold text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 text-sm font-bold text-white bg-emerald-600 rounded-xl hover:bg-emerald-700 transition-colors disabled:opacity-50"
            >
              {saving ? 'Confirmando...' : 'Confirmar Recebimento'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
