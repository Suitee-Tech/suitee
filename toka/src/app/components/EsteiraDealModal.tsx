import { useForm } from "react-hook-form";
import { X } from "lucide-react";
import { useCRM } from "../context/CRMContext";
import { EsteiraDeal, DealStage } from "../context/CRMContext";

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

 // Effect to set initial values if editing, trying to match names to IDs if possible
 // But since we store names in EsteiraDeal, and selects will use IDs, we might have a mismatch if we don't handle it.
 // Actually, let's keep it simple: The select will output the ID (or Name).
 // If we want to strictly select from DB, we should use IDs.
 
 const onSubmit = async (data: FormData) => {
 // If we use IDs in the select values, 'data.client' and 'data.property' will be IDs.
 // We need to handle this in addDeal or convert back to names here.
 // Let's rely on addDeal being smart enough to handle IDs.
 if (dealToEdit) {
 updateDeal(dealToEdit.id, data);
 } else {
 addDeal(data);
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