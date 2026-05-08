import React, { useState } from 'react';
import { motion } from 'motion/react';
import { X, CheckCircle2 } from 'lucide-react';
import { MarkPaidDTO } from '../services/charge.service';
import { toast } from 'sonner';
import { formatMoneyBR, parseMoneyBR } from '../utils/format';

interface MarkPaidModalProps {
 chargeId: string;
 defaultAmount: number;
 onClose: () => void;
 onSave: (chargeId: string, data: MarkPaidDTO) => Promise<void>;
}

export function MarkPaidModal({ chargeId, defaultAmount, onClose, onSave }: MarkPaidModalProps) {
 const [form, setForm] = useState<Omit<MarkPaidDTO, "paid_amount"> & { paid_amount?: number }>({
 payment_method: 'pix',
 paid_amount: defaultAmount,
 });
 const [saving, setSaving] = useState(false);
 const [touched, setTouched] = useState<Record<string, boolean>>({});
 const [dirty, setDirty] = useState<Record<string, boolean>>({});
 const showPaidAmountError = !!touched.paid_amount && (!form.paid_amount || form.paid_amount <= 0);
 const isPaidAmountDirty = !!dirty.paid_amount;

 const handleSubmit = async (e: React.FormEvent) => {
 e.preventDefault();
 if (!form.paid_amount || form.paid_amount <= 0) {
 toast.error('Valor pago inválido.');
 return;
 }
 setSaving(true);
 try {
 await onSave(chargeId, form as MarkPaidDTO);
 onClose();
 } catch (err) {
 console.error(err);
 } finally {
 setSaving(false);
 }
 };

 return (
 <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/50 backdrop-blur-sm p-4">
 <motion.div
 initial={{ opacity: 0, scale: 0.95 }}
 animate={{ opacity: 1, scale: 1 }}
 exit={{ opacity: 0, scale: 0.95 }}
 className="bg-card rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]"
 >
 <div className="px-6 py-4 border-b border-border flex justify-between items-center bg-muted/50">
 <div className="flex items-center gap-3">
 <div className="p-2 bg-status-ok-soft rounded-xl">
 <CheckCircle2 className="w-5 h-5 text-status-ok" />
 </div>
 <div>
 <h2 className="text-lg font-bold text-foreground">Registrar Pagamento</h2>
 <p className="text-xs text-muted-foreground">Confirme o recebimento da cobrança</p>
 </div>
 </div>
 <button onClick={onClose} className="text-muted-foreground hover:text-muted-foreground hover:bg-muted p-2 rounded-lg transition-colors">
 <X className="w-5 h-5" />
 </button>
 </div>

 <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
 <div className="space-y-4">
 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Método de Pagamento *</label>
 <select
 required
 value={form.payment_method}
 onChange={e => setForm({ ...form, payment_method: e.target.value })}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-status-ok/20 focus:border-status-ok transition-all outline-none"
 >
 <option value="pix">PIX</option>
 <option value="boleto">Boleto Bancário</option>
 <option value="credit_card">Cartão de Crédito</option>
 <option value="transfer">Transferência / TED</option>
 <option value="cash">Dinheiro</option>
 </select>
 </div>

 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Valor Recebido (R$) *</label>
 <input
 type="text"
 inputMode="decimal"
 required
 value={typeof form.paid_amount === "number" ? formatMoneyBR(form.paid_amount, { withSymbol: false, fractionDigits: 2 }) : ''}
 onChange={e => {
  const parsed = parseMoneyBR(e.target.value);
  setDirty((prev) => ({ ...prev, paid_amount: true }));
  setForm({ ...form, paid_amount: parsed ?? undefined });
 }}
 onBlur={(e) => {
  setTouched((prev) => ({ ...prev, paid_amount: true }));
  const parsed = parseMoneyBR(e.target.value);
  setForm({ ...form, paid_amount: parsed ?? undefined });
 }}
  className={`w-full px-4 py-2.5 rounded-xl border bg-muted focus:bg-card transition-all outline-none ${
   showPaidAmountError ? "border-status-critical focus:ring-2 focus:ring-status-critical/20 focus:border-status-critical" : "border-border focus:ring-2 focus:ring-status-ok/20 focus:border-status-ok"
  } ${isPaidAmountDirty ? "" : ""}`}
 />
 </div>
 
 <div className="p-3 bg-status-warning-soft border border-status-warning/30 rounded-xl text-xs text-status-warning flex gap-2">
 <span className="font-bold">Atenção:</span>
 <p>Ao registrar o pagamento, a cobrança constará como paga e conciliações poderão ser geradas.</p>
 </div>
 </div>

 <div className="pt-4 border-t border-border flex justify-end gap-3">
 <button
 type="button"
 onClick={onClose}
 className="px-6 py-2.5 text-sm font-bold text-muted-foreground bg-card border border-border rounded-xl hover:bg-muted transition-colors"
 >
 Cancelar
 </button>
 <button
 type="submit"
 disabled={saving}
 className="px-6 py-2.5 text-sm font-bold text-white bg-status-ok/90 rounded-xl hover:bg-status-ok/85 transition-colors disabled:opacity-50"
 >
 {saving ? 'Confirmando...' : 'Confirmar Recebimento'}
 </button>
 </div>
 </form>
 </motion.div>
 </div>
 );
}
