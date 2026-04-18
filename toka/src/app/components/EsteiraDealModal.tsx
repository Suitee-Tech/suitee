import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { X } from "lucide-react";
import { useCRM } from "../context/CRMContext";
import { EsteiraDeal, DealStage } from "../context/CRMContext";
import { flags } from "../config/flags";

interface EsteiraDealModalProps {
 onClose: () => void;
 onSuccess?: (data: FormData) => void | Promise<void>;
 dealToEdit?: EsteiraDeal | null;
 initialLeadId?: string;
 initialPropertyTitle?: string;
}

interface FormData {
 client: string;
 property: string;
 type: 'Venda' | 'Locação';
 value: number;
 stage: DealStage;
 avatarUrl: string;
}

export function EsteiraDealModal({ onClose, onSuccess, dealToEdit, initialLeadId, initialPropertyTitle }: EsteiraDealModalProps) {
 const { addDeal, updateDeal, leads, properties } = useCRM();

 // Try to find the property ID if initialPropertyTitle is provided
 const initialPropertyId = initialPropertyTitle 
 ? properties.find(p => p.title.toLowerCase() === initialPropertyTitle.toLowerCase())?.id || ''
 : '';

 const { register, handleSubmit, setValue, watch, formState: { errors } } = useForm<FormData>({
 defaultValues: dealToEdit ? {
 client: dealToEdit.clientId || dealToEdit.client,
 property: dealToEdit.propertyId || dealToEdit.property,
 type: dealToEdit.type,
 value: dealToEdit.value,
 stage: dealToEdit.stage,
 avatarUrl: dealToEdit.avatarUrl,
 } : {
 client: initialLeadId || '',
 property: initialPropertyId,
 type: 'Venda',
 value: 0,
 stage: 'Em Negociação',
 avatarUrl: ''
 }
 });

 const watchType = watch("type");
 const partyRoleOptions = useMemo(() => {
  if (watchType === 'Venda') return ['buyer', 'owner', 'guarantor', 'witness'] as const;
  return ['tenant', 'owner', 'guarantor', 'witness'] as const;
 }, [watchType]);

 const defaultCustomerRole = watchType === 'Venda' ? 'buyer' : 'tenant';
 const [selectedParties, setSelectedParties] = useState<Array<{ leadId: string; role: typeof partyRoleOptions[number]; isPrimary: boolean }>>([]);

 useEffect(() => {
  if (!flags.multiPartyUI || dealToEdit) return;
  if (selectedParties.length === 0) {
   setValue('client', '');
   return;
  }
  const primary =
   selectedParties.find((p) => p.role === defaultCustomerRole && p.isPrimary) ||
   selectedParties.find((p) => p.role === defaultCustomerRole) ||
   selectedParties[0];
  setValue('client', primary?.leadId ?? '');
 }, [selectedParties, defaultCustomerRole, setValue, dealToEdit]);

 // Effect to set initial values if editing, trying to match names to IDs if possible
 // But since we store names in EsteiraDeal, and selects will use IDs, we might have a mismatch if we don't handle it.
 // Actually, let's keep it simple: The select will output the ID (or Name).
 // If we want to strictly select from DB, we should use IDs.
 
 const onSubmit = async (data: FormData) => {
  if (dealToEdit) {
   await updateDeal(dealToEdit.id, data);
  } else {
   const parties = flags.multiPartyUI
    ? selectedParties.map((sp) => {
      const lead = leads.find((l) => l.id === sp.leadId);
      return {
       lead_id: sp.leadId,
       account_id: lead?.accountId,
       name: lead?.name,
       email: lead?.email,
       phone: lead?.phone,
       role: sp.role,
       is_primary: sp.isPrimary,
      };
     })
    : undefined;
   await addDeal({ ...data, parties } as any);
  }
  if (onSuccess) {
   await onSuccess(data);
  }
  onClose();
 };

 return (
 <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
 <div className="bg-card rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
 <div className="flex items-center justify-between p-6 border-b border-border">
 <h2 className="text-xl font-bold text-foreground font-sans tracking-tight">
 {dealToEdit ? 'Editar Negócio' : 'Nova Proposta'}
 </h2>
 <button onClick={onClose} className="p-2 text-muted-foreground hover:bg-muted hover:text-muted-foreground rounded-lg transition-colors">
 <X className="w-5 h-5" />
 </button>
 </div>

 <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col flex-1 overflow-hidden">
 <div className="flex-1 overflow-y-auto p-6 space-y-4">
 <div>
 <label className="block text-sm font-medium text-foreground mb-1">Cliente / Lead</label>
 {flags.multiPartyUI && !dealToEdit ? (
 <>
 <input type="hidden" {...register("client", { required: "Nome do cliente é obrigatório" })} />
 <select
 multiple
 value={selectedParties.map((p) => p.leadId)}
 onChange={(e) => {
 const ids = Array.from(e.target.selectedOptions).map((o) => o.value).filter(Boolean);
 setSelectedParties((prev) => {
 const byId = new Map(prev.map((p) => [p.leadId, p]));
 const next = ids.map((id) => byId.get(id) ?? { leadId: id, role: defaultCustomerRole as any, isPrimary: false });
 const roles = new Set(next.map((p) => p.role));
 for (const r of roles) {
 const primaries = next.filter((p) => p.role === r && p.isPrimary);
 if (primaries.length > 1) {
 let kept = false;
 for (let i = 0; i < next.length; i++) {
 if (next[i].role !== r) continue;
 if (!next[i].isPrimary) continue;
 if (!kept) {
 kept = true;
 continue;
 }
 next[i] = { ...next[i], isPrimary: false };
 }
 }
 }
 if (!next.some((p) => p.role === defaultCustomerRole && p.isPrimary)) {
 const idx = next.findIndex((p) => p.role === defaultCustomerRole);
 if (idx !== -1) next[idx] = { ...next[idx], isPrimary: true };
 }
 return next;
 });
 }}
 className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-600 focus:border-transparent text-sm min-h-[120px]"
 >
 {leads.map((lead) => (
 <option key={lead.id} value={lead.id}>
 {lead.name} {lead.isClient ? '(Cliente)' : '(Lead)'}
 </option>
 ))}
 </select>
 {selectedParties.length > 0 && (
 <div className="mt-3 space-y-2">
 {selectedParties.map((p) => {
 const lead = leads.find((l) => l.id === p.leadId);
 return (
 <div key={p.leadId} className="flex items-center gap-2 p-2 rounded-lg border border-border bg-muted">
 <div className="flex-1 min-w-0">
 <div className="text-sm font-semibold text-foreground truncate">{lead?.name ?? p.leadId}</div>
 <div className="text-xs text-muted-foreground truncate">{lead?.email}</div>
 </div>
 <select
 value={p.role}
 onChange={(ev) => {
 const role = ev.target.value as any;
 setSelectedParties((prev) => {
 const next = prev.map((x) => x.leadId === p.leadId ? { ...x, role } : x);
 if (!next.some((x) => x.role === defaultCustomerRole && x.isPrimary)) {
 const idx = next.findIndex((x) => x.role === defaultCustomerRole);
 if (idx !== -1) next[idx] = { ...next[idx], isPrimary: true };
 }
 return next;
 });
 }}
 className="px-2 py-1 border border-border rounded-md text-xs bg-card"
 >
 {partyRoleOptions.map((r) => (
 <option key={r} value={r}>{r}</option>
 ))}
 </select>
 <label className="flex items-center gap-2 text-xs font-semibold text-foreground">
 <input
 type="checkbox"
 checked={p.isPrimary}
 onChange={(ev) => {
 const checked = ev.target.checked;
 setSelectedParties((prev) =>
 prev.map((x) =>
 x.role === p.role ? { ...x, isPrimary: x.leadId === p.leadId ? checked : false } : x
 )
 );
 }}
 />
 Primário
 </label>
 <button
 type="button"
 onClick={() => setSelectedParties((prev) => prev.filter((x) => x.leadId !== p.leadId))}
 className="px-2 py-1 text-xs font-bold text-rose-600 hover:bg-rose-50 rounded-md"
 >
 Remover
 </button>
 </div>
 );
 })}
 </div>
 )}
 </>
 ) : (
 <select
 {...register("client", { required: "Nome do cliente é obrigatório" })}
 className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-600 focus:border-transparent text-sm"
 >
 <option value="">Selecione um cliente</option>
 {leads.map((lead) => (
 <option key={lead.id} value={lead.id}>
 {lead.name} {lead.isClient ? '(Cliente)' : '(Lead)'}
 </option>
 ))}
 </select>
 )}
 {errors.client && <span className="text-xs text-rose-500 mt-1">{errors.client.message}</span>}
 </div>

 <div>
 <label className="block text-sm font-medium text-foreground mb-1">Imóvel</label>
 <select
 {...register("property", { required: "Imóvel é obrigatório" })}
 className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-600 focus:border-transparent text-sm"
 >
 <option value="">Selecione um imóvel</option>
 {properties.map((property) => (
 <option key={property.id} value={property.id}>
 {property.title}
 </option>
 ))}
 </select>
 {errors.property && <span className="text-xs text-rose-500 mt-1">{errors.property.message}</span>}
 </div>

 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-sm font-medium text-foreground mb-1">Tipo</label>
 <select
 {...register("type")}
 className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-600 focus:border-transparent text-sm"
 >
 <option value="Venda">Venda</option>
 <option value="Locação">Locação</option>
 </select>
 </div>

 <div>
 <label className="block text-sm font-medium text-foreground mb-1">Valor (R$)</label>
 <input
 type="number"
 {...register("value", { required: true, valueAsNumber: true, min: 0 })}
 className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-600 focus:border-transparent text-sm"
 />
 </div>
 </div>

 <div>
 <label className="block text-sm font-medium text-foreground mb-1">Estágio</label>
 <select
 {...register("stage")}
 className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-600 focus:border-transparent text-sm"
 >
 <option value="Em Negociação">Em Negociação</option>
 <option value="Proposta">Proposta</option>
 <option value="Análise">Análise (Doc)</option>
 <option value="Contrato">Contrato</option>
 <option value="Concluído">Concluído</option>
 </select>
 </div>
 </div>

 <div className="p-6 border-t border-border flex justify-end gap-3 bg-muted">
 <button
 type="button"
 onClick={onClose}
 className="px-4 py-2 text-sm font-medium text-foreground bg-card border border-border rounded-lg hover:bg-muted transition-colors"
 >
 Cancelar
 </button>
 <button
 type="submit"
 className="px-4 py-2 text-sm font-medium text-white bg-primary-600 rounded-lg hover:bg-primary-700 transition-colors shadow-sm"
 >
 {dealToEdit ? 'Salvar Alterações' : 'Criar Negócio'}
 </button>
 </div>
 </form>
 </div>
 </div>
 );
}
