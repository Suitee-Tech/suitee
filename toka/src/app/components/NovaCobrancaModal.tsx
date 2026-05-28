import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { DollarSign, AlertCircle, ArrowUpRight, Pencil, AlertTriangle } from 'lucide-react';
import { useNavigate } from 'react-router';
import { CreateChargeDTO, UpdateChargeDTO, Charge } from '../services/charge.service';
import { toast } from 'sonner';
import { formatMoneyBR, parseMoneyBR } from '../utils/format';
import { useCRM } from '../context/CRMContext';
import { buildContractIssues, showContractIssueToasts } from '../utils/contractIssues';
import { canEditCharge } from '../utils/charge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';

type Mode = 'create' | 'edit';

interface CommonProps {
 // Quando mode='edit', initial contém o snapshot da cobrança a editar.
 // O contrato/tenant/owner/property são tratados como imutáveis no edit
 // (mudar contraparte equivale a outra cobrança — cancele e crie outra).
 initial?: Partial<CreateChargeDTO> & { id?: string; status?: string };
 onClose: () => void;
 contracts: any[];
}

// Discriminated union por `mode` — TS narrow garante que o caller de
// create recebe `(data: CreateChargeDTO) => Promise<void>` e o caller
// de edit recebe `(data: UpdateChargeDTO, id: string) => Promise<void>`.
// Elimina o cast `as CreateChargeDTO`/`as any` que os call sites
// precisavam quando a assinatura era a união solta.
interface CreateProps extends CommonProps {
 mode?: 'create';
 onSave: (data: CreateChargeDTO) => Promise<void>;
}
interface EditProps extends CommonProps {
 mode: 'edit';
 onSave: (data: UpdateChargeDTO, id: string) => Promise<void>;
 initial: Partial<CreateChargeDTO> & { id: string; status?: string };
}

type NovaCobrancaModalProps = CreateProps | EditProps;

// Today as YYYY-MM for the reference month default. Mantém o reference_month
// alinhado ao mês atual quando o operador não preenche — evita rejeição do
// backend (`reference_month` é obrigatório).
const defaultReferenceMonth = () => {
 const d = new Date();
 const month = String(d.getMonth() + 1).padStart(2, '0');
 return `${d.getFullYear()}-${month}`;
};

export function NovaCobrancaModal(props: NovaCobrancaModalProps) {
 const { initial, onClose, contracts } = props;
 const isEdit = props.mode === 'edit';
 // Properties são necessárias para resolver o owner_id (proprietário) que o
 // backend exige no POST /charges. Pegamos via context em vez de prop pra
 // manter a assinatura compatível com o uso atual em Finance.tsx.
 const { properties } = useCRM();
 const navigate = useNavigate();

 // Estado defensivo: se mode='edit' mas a cobrança não é editável (PAID/
 // CANCELLED), bloqueamos o submit. O caller deveria checar antes de abrir,
 // mas mantemos essa porta como cinto de segurança.
 const blockedReason = useMemo(() => {
   if (!isEdit) return null;
   if (initial && initial.status && !canEditCharge({ status: initial.status } as Charge)) {
     return `Cobrança ${initial.status} não pode ser editada. Cancele e crie uma nova se for o caso.`;
   }
   return null;
 }, [isEdit, initial]);

 const [form, setForm] = useState<Partial<CreateChargeDTO>>(() => ({
   type: initial?.type || 'RENT',
   reference_month: initial?.reference_month || defaultReferenceMonth(),
   contract_id: initial?.contract_id,
   amount: initial?.amount,
   due_date: initial?.due_date,
   description: initial?.description,
   discount: initial?.discount,
 }));
 const [saving, setSaving] = useState(false);

 // Diff vs. initial para destacar campos sensíveis no edit (amount/due_date
 // reemitem o link de pagamento no backend).
 const amountChanged = isEdit && initial?.amount !== undefined && form.amount !== initial.amount;
 const dueDateChanged = isEdit && initial?.due_date !== undefined && form.due_date !== initial.due_date;
 const willReissueCheckout = amountChanged || dueDateChanged;

 // Reset form se trocar initial enquanto o modal estiver aberto (caso o
 // operador alterne entre cobranças via teclado, sem fechar e reabrir).
 useEffect(() => {
   if (!isEdit) return;
   setForm({
     type: initial?.type || 'RENT',
     reference_month: initial?.reference_month || defaultReferenceMonth(),
     contract_id: initial?.contract_id,
     amount: initial?.amount,
     due_date: initial?.due_date,
     description: initial?.description,
     discount: initial?.discount,
   });
 }, [initial?.id, isEdit, initial?.amount, initial?.due_date, initial?.description, initial?.discount, initial?.contract_id, initial?.reference_month, initial?.type]);

 // Resolve o contrato selecionado + party IDs derivados. Quando faltam dados
 // críticos (imóvel sem proprietário, contrato sem inquilino), expomos um
 // aviso inline com CTAs em vez de deixar o submit virar 400 silencioso.
 const selectedContract = useMemo(
 () => (form.contract_id ? contracts.find((c) => c.id === form.contract_id) : undefined),
 [form.contract_id, contracts],
 );
 const resolvedProperty = useMemo(
 () => (selectedContract?.property_id
 ? properties.find((p) => p.id === selectedContract.property_id)
 : undefined),
 [selectedContract?.property_id, properties],
 );
 const resolvedOwnerId = resolvedProperty?.ownerId ?? resolvedProperty?.owners?.[0]?.id ?? '';
 const resolvedTenantPartyId = selectedContract?.customer_id ?? '';
 const resolvedPropertyId = selectedContract?.property_id ?? '';

 // Em create, usamos o pipeline `issues` upstream — cada item já vem com
 // CTA navegável (corrigir contrato/imóvel). Em edit, contraparte é imutável
 // (mudar pessoa equivale a outra cobrança), então não rodamos a validação.
 const issues = useMemo(
 () => (!isEdit && selectedContract ? buildContractIssues(selectedContract, resolvedProperty, navigate) : []),
 [isEdit, selectedContract, resolvedProperty, navigate],
 );

 const handleSubmit = async (e: FormEvent) => {
 e.preventDefault();
 if (blockedReason) {
   toast.error(blockedReason);
   return;
 }
 if (!form.contract_id || !form.amount || !form.due_date) {
 toast.error('Preencha contrato, valor e vencimento.');
 return;
 }
 if (!isEdit && !selectedContract) {
 toast.error('Contrato selecionado não encontrado.');
 return;
 }
 if (!isEdit && issues.length > 0) {
 showContractIssueToasts(issues);
 return;
 }
 setSaving(true);
 try {
   if (props.mode === 'edit') {
     // Edit: enviamos apenas o subset mutável. Contrato/partes são imutáveis;
     // o backend Update aceita description/type/amount/dueDate/discount/etc.
     const payload: UpdateChargeDTO = {
       type: form.type,
       description: form.description?.trim() || undefined,
       reference_month: form.reference_month || undefined,
       amount: form.amount,
       due_date: form.due_date,
       discount: form.discount,
     };
     await props.onSave(payload, props.initial.id);
   } else {
     const payload: CreateChargeDTO = {
       contract_id: form.contract_id!,
       tenant_party_id: resolvedTenantPartyId,
       owner_id: resolvedOwnerId,
       property_id: resolvedPropertyId,
       type: form.type || 'RENT',
       // Backend marca description e reference_month como obrigatórios.
       // Quando o operador deixa em branco, derivamos um default sensato
       // (categoria + mês de referência) em vez de propagar erro 400.
       description: form.description?.trim() || `Cobrança ${form.type || 'RENT'} ${form.reference_month || defaultReferenceMonth()}`,
       reference_month: form.reference_month || defaultReferenceMonth(),
       amount: form.amount!,
       due_date: form.due_date!,
       discount: form.discount,
     };
     await props.onSave(payload);
   }
   onClose();
 } catch (err) {
 console.error(err);
 } finally {
 setSaving(false);
 }
 };

 const title = isEdit ? 'Editar Cobrança' : 'Nova Cobrança';
 const description = isEdit
   ? 'Ajuste os termos. Mudar valor ou vencimento reemitirá o link de pagamento.'
   : 'Crie uma cobrança manual vinculada a um contrato';
 const Icon = isEdit ? Pencil : DollarSign;
 const submitLabel = isEdit ? 'Salvar Alterações' : 'Criar Cobrança';

 return (
 <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
 <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
 <div className="flex items-center gap-3 border-b border-border bg-muted/50 px-6 py-4 pr-12">
 <div className="p-2 bg-primary-100 rounded-xl">
 <Icon className="w-5 h-5 text-primary-600" />
 </div>
 <div>
 <DialogTitle className="text-lg font-bold text-foreground">{title}</DialogTitle>
 <DialogDescription className="text-xs">{description}</DialogDescription>
 </div>
 </div>

 <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
 {blockedReason && (
   <div className="p-3 bg-status-critical-soft border border-status-critical/30 rounded-xl text-xs text-status-critical flex gap-2">
     <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
     <p>{blockedReason}</p>
   </div>
 )}
 <div className="space-y-4">
 <div>
 <label className="block text-sm font-bold text-foreground mb-1">Contrato {!isEdit && '*'}</label>
 {isEdit ? (
   <div className="px-4 py-2.5 rounded-xl border border-border bg-muted/40 text-sm text-foreground/80">
     {selectedContract ? `${selectedContract.property_title || 'Imóvel'} — ${selectedContract.client || 'Cliente'}` : (form.contract_id || '—')}
     <span className="ml-2 text-xs text-muted-foreground">(imutável)</span>
   </div>
 ) : (
 <select
 required
 value={form.contract_id || ''}
 onChange={e => setForm({ ...form, contract_id: e.target.value })}
 className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
 >
 <option value="">Selecione um contrato...</option>
 {contracts.map(c => (
 <option key={c.id} value={c.id}>{c.property_title || 'Imóvel sem título'} - {c.client || 'Sem cliente'}</option>
 ))}
 </select>
 )}
 {!isEdit && selectedContract && issues.length > 0 && (
 <div className="mt-2 p-3 bg-status-critical-soft border border-status-critical/30 rounded-xl text-xs text-status-critical">
 <div className="flex items-start gap-2 mb-2">
 <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
 <p className="font-bold">Contrato incompleto — resolva antes de emitir:</p>
 </div>
 <ul className="space-y-1.5 ml-6">
 {issues.map((issue) => (
 <li key={issue.ref} className="flex items-center justify-between gap-3">
 <span>{issue.message}</span>
 <button
 type="button"
 onClick={issue.onCtaClick}
 className="inline-flex items-center gap-1 font-bold underline hover:no-underline whitespace-nowrap"
 >
 {issue.ctaLabel}
 <ArrowUpRight className="w-3 h-3" />
 </button>
 </li>
 ))}
 </ul>
 </div>
 )}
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

 {willReissueCheckout && (
   <div className="p-3 bg-status-warning-soft border border-status-warning/30 rounded-xl text-xs text-status-warning flex gap-2">
     <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
     <p>
       Mudança em <strong>{amountChanged && 'valor'}{amountChanged && dueDateChanged && ' e '}{dueDateChanged && 'vencimento'}</strong> reemitirá o link de pagamento — o anterior fica inválido.
     </p>
   </div>
 )}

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
 <Button type="submit" loading={saving} loadingText="Salvando..." disabled={!!blockedReason || (!isEdit && !!selectedContract && issues.length > 0)}>
 {submitLabel}
 </Button>
 </DialogFooter>
 </form>
 </DialogContent>
 </Dialog>
 );
}
