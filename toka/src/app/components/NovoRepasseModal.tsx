import React, { useState } from 'react';
import { motion } from 'motion/react';
import { X, Hand } from 'lucide-react';
import { CreateTransferDTO } from '../services/transfer.service';
import { toast } from 'sonner';
import { formatMoneyBR, parseMoneyBR } from '../utils/format';

interface NovoRepasseModalProps {
 onClose: () => void;
 onSave: (data: Partial<CreateTransferDTO>) => Promise<void>;
 contracts: any[];
}

export function NovoRepasseModal({ onClose, onSave, contracts }: NovoRepasseModalProps) {
 const [form, setForm] = useState<Partial<CreateTransferDTO>>({
 gross_rent: 0,
 admin_fee: 0,
 irrf: 0,
 other_discounts: 0,
 amount: 0,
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

 const calculateNet = (gross: number, admin: number, irrf: number, desc: number) => {
 return gross - admin - irrf - desc;
 };

 const handleUpdateAmount = (field: string, val: number) => {
 const updated = { ...form, [field]: val };
 const net = calculateNet(
 updated.gross_rent || 0,
 updated.admin_fee || 0,
 updated.irrf || 0,
 updated.other_discounts || 0
 );
 setForm({ ...updated, amount: net });
 };

 return (
 <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
 <motion.div
 initial={{ opacity: 0, scale: 0.95 }}
 animate={{ opacity: 1, scale: 1 }}
 exit={{ opacity: 0, scale: 0.95 }}
 className="bg-card rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
 >
 <div className="px-6 py-4 border-b border-border flex justify-between items-center bg-muted/50">
 <div className="flex items-center gap-3">
 <div className="p-2 bg-indigo-100 rounded-xl">
 <Hand className="w-5 h-5 text-indigo-600" />
 </div>
 <div>
 <h2 className="text-lg font-bold text-foreground">Novo Repasse</h2>
 <p className="text-xs text-muted-foreground">Agendar um repasse ao proprietário</p>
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
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all outline-none"
 >
 <option value="">Selecione um contrato...</option>
 {contracts.map(c => (
 <option key={c.id} value={c.id}>{c.property_title} - {c.client}</option>
 ))}
 </select>
 </div>

 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Mês de Referência *</label>
 <input
 type="month"
 required
 value={form.month || ''}
 onChange={e => setForm({ ...form, month: e.target.value })}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all outline-none"
 />
 </div>

 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Valor Bruto (R$)</label>
 <input
 type="text"
 inputMode="decimal"
 value={formatMoneyBR(form.gross_rent || 0, { withSymbol: false, fractionDigits: 2 })}
 onChange={e => handleUpdateAmount('gross_rent', parseMoneyBR(e.target.value) ?? 0)}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all outline-none"
 />
 </div>
 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Taxa Admin (R$)</label>
 <input
 type="text"
 inputMode="decimal"
 value={formatMoneyBR(form.admin_fee || 0, { withSymbol: false, fractionDigits: 2 })}
 onChange={e => handleUpdateAmount('admin_fee', parseMoneyBR(e.target.value) ?? 0)}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all outline-none"
 />
 </div>
 <div>
 <label className="block text-sm font-bold text-foreground mb-1">IRRF (R$)</label>
 <input
 type="text"
 inputMode="decimal"
 value={formatMoneyBR(form.irrf || 0, { withSymbol: false, fractionDigits: 2 })}
 onChange={e => handleUpdateAmount('irrf', parseMoneyBR(e.target.value) ?? 0)}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all outline-none"
 />
 </div>
 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Outros Desc. (R$)</label>
 <input
 type="text"
 inputMode="decimal"
 value={formatMoneyBR(form.other_discounts || 0, { withSymbol: false, fractionDigits: 2 })}
 onChange={e => handleUpdateAmount('other_discounts', parseMoneyBR(e.target.value) ?? 0)}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all outline-none"
 />
 </div>
 </div>

 <div className="p-4 bg-muted rounded-xl border border-border flex justify-between items-center">
 <span className="font-bold text-foreground">Repasse Líquido</span>
 <span className="text-lg font-bold text-indigo-600">
 {formatMoneyBR(form.amount || 0, { withSymbol: true, fractionDigits: 2 })}
 </span>
 </div>

 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Descrição</label>
 <input
 type="text"
 value={form.description || ''}
 onChange={e => setForm({ ...form, description: e.target.value })}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all outline-none"
 placeholder="Ex: Repasse aluguel e descontos"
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
 disabled={saving || (form.amount || 0) <= 0}
 className="px-6 py-2.5 text-sm font-bold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 transition-colors disabled:opacity-50"
 >
 {saving ? 'Salvando...' : 'Agendar Repasse'}
 </button>
 </div>
 </form>
 </motion.div>
 </div>
 );
}
