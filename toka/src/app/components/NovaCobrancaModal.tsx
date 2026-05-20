import { useState, type FormEvent } from 'react';
import { DollarSign } from 'lucide-react';
import { CreateChargeDTO } from '../services/charge.service';
import { toast } from 'sonner';
import { formatMoneyBR, parseMoneyBR } from '../utils/format';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';

interface NovaCobrancaModalProps {
 onClose: () => void;
 onSave: (data: Partial<CreateChargeDTO>) => Promise<void>;
 contracts: any[];
}

export function NovaCobrancaModal({ onClose, onSave, contracts }: NovaCobrancaModalProps) {
 const [form, setForm] = useState<Partial<CreateChargeDTO>>({
 type: 'RENT',
 });
 const [saving, setSaving] = useState(false);

 const handleSubmit = async (e: FormEvent) => {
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
 <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
 <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
 <div className="flex items-center gap-3 border-b border-border bg-muted/50 px-6 py-4 pr-12">
 <div className="p-2 bg-primary-100 rounded-xl">
 <DollarSign className="w-5 h-5 text-primary-600" />
 </div>
 <div>
 <DialogTitle className="text-lg font-bold text-foreground">Nova Cobrança</DialogTitle>
 <DialogDescription className="text-xs">Crie uma cobrança manual vinculada a um contrato</DialogDescription>
 </div>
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

 <DialogFooter className="pt-4 border-t border-border">
 <Button type="button" variant="outline" onClick={onClose}>
 Cancelar
 </Button>
 <Button type="submit" loading={saving} loadingText="Salvando...">
 Criar Cobrança
 </Button>
 </DialogFooter>
 </form>
 </DialogContent>
 </Dialog>
 );
}
