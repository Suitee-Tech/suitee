import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, DollarSign } from 'lucide-react';
import { CreateChargeDTO } from '../services/charge.service';
import { toast } from 'sonner';
import { formatMoneyBR, parseMoneyBR } from '../utils/format';

interface NovaCobrancaModalProps {
 onClose: () => void;
 onSave: (data: Partial<CreateChargeDTO>) => Promise<void>;
 contracts: any[];
}

export function NovaCobrancaModal({ onClose, onSave, contracts }: NovaCobrancaModalProps) {
 const [form, setForm] = useState<Partial<CreateChargeDTO>>({
 type: 'RENT',
 payment_method: 'pix',
 });
 const [saving, setSaving] = useState(false);

 const handleSubmit = async (e: React.FormEvent) => {
 e.preventDefault();
 if (!form.contract_id || !form.amount) {
 toast.error('Preencha os campos obrigatórios.');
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

 return (
 <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/50 backdrop-blur-sm p-4">
 <motion.div
 initial={{ opacity: 0, scale: 0.95 }}
 animate={{ opacity: 1, scale: 1 }}
 exit={{ opacity: 0, scale: 0.95 }}
 className="bg-card rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
 >
 <div className="px-6 py-4 border-b border-border flex justify-between items-center bg-muted/50">
 <div className="flex items-center gap-3">
 <div className="p-2 bg-primary-100 rounded-xl">
 <DollarSign className="w-5 h-5 text-primary-600" />
 </div>
 <div>
 <h2 className="text-lg font-bold text-foreground">Nova Cobrança</h2>
 <p className="text-xs text-muted-foreground">Crie uma cobrança manual vinculada a um contrato</p>
 </div>
 </div>
 <button onClick={onClose} className="text-muted-foreground hover:text-muted-foreground hover:bg-muted p-2 rounded-lg transition-colors">
 <X className="w-5 h-5" />
 </button>
 </div>

 <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
 <div className="space-y-4">
 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Contrato *</label>
 <select
 required
 value={form.contract_id || ''}
 onChange={e => setForm({ ...form, contract_id: e.target.value })}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
 >
 <option value="">Selecione um contrato...</option>
 {contracts.map(c => (
 <option key={c.id} value={c.id}>{c.property_title} - {c.client}</option>
 ))}
 </select>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Valor (R$) *</label>
 <input
 type="text"
 inputMode="decimal"
 required
 value={typeof form.amount === "number" ? formatMoneyBR(form.amount, { withSymbol: false, fractionDigits: 2 }) : ''}
 onChange={e => {
  const parsed = parseMoneyBR(e.target.value);
  setForm({ ...form, amount: parsed === null ? undefined : parsed });
 }}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
 placeholder="0.00"
 />
 </div>
 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Vencimento *</label>
 <input
 type="date"
 required
 value={form.due_date ? form.due_date.split('T')[0] : ''}
 onChange={e => setForm({ ...form, due_date: new Date(e.target.value).toISOString() })}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
 />
 </div>
 </div>

 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Tipo de Cobrança</label>
 <select
 value={form.type || 'RENT'}
 onChange={e => setForm({ ...form, type: e.target.value })}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
 >
 <option value="RENT">Aluguel</option>
 <option value="MAINTENANCE">Manutenção / Reparo</option>
 <option value="CONDOMINIO">Condomínio</option>
 <option value="IPTU">IPTU</option>
 <option value="FEE">Taxa Administrativa</option>
 <option value="OTHER">Outros</option>
 </select>
 </div>

 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Descrição</label>
 <input
 type="text"
 value={form.description || ''}
 onChange={e => setForm({ ...form, description: e.target.value })}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
 placeholder="Ex: Reparo hidráulico banheiro"
 />
 </div>
 
 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Mês de Referência</label>
 <input
 type="month"
 value={form.reference_month || ''}
 onChange={e => setForm({ ...form, reference_month: e.target.value })}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
 />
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
 className="px-6 py-2.5 text-sm font-bold text-white bg-primary-600 rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50"
 >
 {saving ? 'Salvando...' : 'Criar Cobrança'}
 </button>
 </div>
 </form>
 </motion.div>
 </div>
 );
}
