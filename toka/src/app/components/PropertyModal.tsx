import { useForm, useFieldArray } from "react-hook-form";
import { X, Building2, MapPin, DollarSign, Home, Bed, Bath, Square, Image as ImageIcon, User, Briefcase, Plus, Trash2, ChevronsUpDown, Check } from "lucide-react";
import { Property, PropertyStatus, PropertyAddress } from "../data";
import { useCRM } from "../context/CRMContext";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";
import { clsx } from "clsx";
import { useState } from "react";

interface PropertyModalProps {
  isOpen: boolean;
  onClose: () => void;
  property?: Property; // If provided, it's edit mode
}

type PropertyFormData = Omit<Property, "id">;

const PROPERTY_STATUSES: PropertyStatus[] = [
  'Em Captação', 'Em Portfólio', 'Anunciado', 'Em Atendimento', 
  'Em Negociação', 'Em Proposta', 'Em Análise', 'Em Contrato', 
  'Alugado', 'Vendido', 'Em Administração', 'Em Rescisão', 
  'Disponível', 'Inativo'
];

const PROPERTY_TYPES = ['Apartamento', 'Casa', 'Cobertura', 'Terreno', 'Comercial', 'Sítio/Fazenda', 'Studio', 'Loft'];

export function PropertyModal({ isOpen, onClose, property }: PropertyModalProps) {
  const { addProperty, updateProperty, leads, agents } = useCRM();

  const { register, control, handleSubmit, formState: { errors }, reset, watch, setValue } = useForm<PropertyFormData>({
    defaultValues: property ? {
      title: property.title,
      address: property.address,
      price: property.price,
      type: property.type,
      status: property.status,
      beds: property.beds,
      baths: property.baths,
      area: property.area,
      image: property.image,
      description: property.description || "",
      condominiumFee: property.condominiumFee || 0,
      propertyTax: property.propertyTax || 0,
      suites: property.suites || 0,
      parkingSpaces: property.parkingSpaces || 0,
      amenities: property.amenities || [],
      owners: property.owners || [],
      capturingBrokers: property.capturingBrokers || [],
      availableFor: property.availableFor || ['sale'],
      intermediationContractId: property.intermediationContractId || '',
    } : {
      title: "",
      address: { street: "", number: "", complement: "", neighborhood: "", city: "", state: "", stateCode: "", postalCode: "", country: "Brasil", countryCode: "BR" },
      price: 0,
      type: "Apartamento",
      status: "Em Captação",
      beds: 0,
      baths: 0,
      suites: 0,
      parkingSpaces: 0,
      area: 0,
      image: "https://images.unsplash.com/photo-1564013799919-ab600027ffc6?auto=format&fit=crop&q=80&w=800",
      description: "",
      condominiumFee: 0,
      propertyTax: 0,
      amenities: [],
      owners: [],
      capturingBrokers: [],
      availableFor: ['sale'],
      intermediationContractId: '',
    }
  });

  const { fields: ownerFields, append: appendOwner, remove: removeOwner } = useFieldArray({
    control,
    name: "owners"
  });

  const { fields: brokerFields, append: appendBroker, remove: removeBroker } = useFieldArray({
    control,
    name: "capturingBrokers"
  });

  const [openOwnerCombobox, setOpenOwnerCombobox] = useState<Record<string, boolean>>({});
  const [openBrokerCombobox, setOpenBrokerCombobox] = useState<Record<string, boolean>>({});

  const availableFor = watch("availableFor");

  if (!isOpen) return null;

  const onSubmit = (data: PropertyFormData) => {
    if (property) {
      updateProperty(property.id, data);
    } else {
      addProperty(data);
    }
    reset();
    onClose();
  };

  return (
    <div className="flex flex-col h-full font-sans bg-white dark:bg-slate-900 overflow-hidden">
      <div className="flex-1 overflow-y-auto p-6">
        <form id="property-form" onSubmit={handleSubmit(onSubmit)} className="space-y-8 flex flex-col">
          
          {/* Basic Info Section */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-700 pb-2 mb-4 flex items-center gap-2">
              <Home className="w-4 h-4 text-primary-500 dark:text-primary-400" /> Informações Básicas
            </h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="md:col-span-2">
                <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">
                  Título
                </label>
                <input 
                  {...register("title", { required: "Título é obrigatório" })}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                  placeholder="Ex: Cobertura Duplex no Leblon"
                />
                {errors.title && <span className="text-xs text-red-500 mt-1">{errors.title.message}</span>}
              </div>

              <div className="md:col-span-2">
                <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">
                  <MapPin className="w-4 h-4 text-slate-400" /> Endereço
                </label>
                <div className="grid grid-cols-6 gap-3">
                  <div className="col-span-4">
                    <input
                      {...register("address.street", { required: "Rua é obrigatória" })}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                      placeholder="Rua / Avenida"
                    />
                  </div>
                  <div className="col-span-2">
                    <input
                      {...register("address.number", { required: "Número é obrigatório" })}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                      placeholder="Número"
                    />
                  </div>
                    <div className="col-span-3">
                      <input
                        {...register("address.complement")}
                        className="w-full bg-slate-50 border border-slate-200 text-slate-900 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                        placeholder="Complemento (Apto, Bloco...)"
                      />
                    </div>
                    <div className="col-span-3">
                      <input
                        {...register("address.neighborhood", { required: "Bairro é obrigatório" })}
                        className="w-full bg-slate-50 border border-slate-200 text-slate-900 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                        placeholder="Bairro"
                      />
                    </div>
                    <div className="col-span-3">
                      <input
                        {...register("address.city", { required: "Cidade é obrigatória" })}
                        className="w-full bg-slate-50 border border-slate-200 text-slate-900 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                        placeholder="Cidade"
                      />
                    </div>
                    <div className="col-span-1">
                      <input
                        {...register("address.stateCode", { required: "UF é obrigatória" })}
                        className="w-full bg-slate-50 border border-slate-200 text-slate-900 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium uppercase"
                        placeholder="UF"
                        maxLength={2}
                      />
                    </div>
                    <div className="col-span-2">
                      <input
                        {...register("address.postalCode", { required: "CEP é obrigatório" })}
                        className="w-full bg-slate-50 border border-slate-200 text-slate-900 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                        placeholder="CEP"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">
                    <DollarSign className="w-4 h-4 text-slate-400" /> Valor (R$)
                  </label>
                  <input 
                    type="number"
                    {...register("price", { valueAsNumber: true, min: 0 })}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                  />
                </div>

                <div>
                  <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">
                    <Building2 className="w-4 h-4 text-slate-400" /> Tipo
                  </label>
                  <select 
                    {...register("type")}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                  >
                    {PROPERTY_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>

                <div>
                  <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">
                    Status
                  </label>
                  <select 
                    {...register("status")}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                  >
                    {PROPERTY_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-5 gap-4 md:col-span-2">
                  <div>
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                      <Bed className="w-3.5 h-3.5 text-slate-400" /> Quartos
                    </label>
                    <input 
                      type="number"
                      {...register("beds", { valueAsNumber: true, min: 0 })}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-3 py-2.5 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                      <Bed className="w-3.5 h-3.5 text-slate-400" /> Suítes
                    </label>
                    <input 
                      type="number"
                      {...register("suites", { valueAsNumber: true, min: 0 })}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-3 py-2.5 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                      <Bath className="w-3.5 h-3.5 text-slate-400" /> Banheiros
                    </label>
                    <input 
                      type="number"
                      {...register("baths", { valueAsNumber: true, min: 0 })}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-3 py-2.5 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                      <Square className="w-3.5 h-3.5 text-slate-400" /> Vagas
                    </label>
                    <input 
                      type="number"
                      {...register("parkingSpaces", { valueAsNumber: true, min: 0 })}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-3 py-2.5 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                      <Square className="w-3.5 h-3.5 text-slate-400" /> Área (m²)
                    </label>
                    <input 
                      type="number"
                      {...register("area", { valueAsNumber: true, min: 0 })}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-3 py-2.5 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:col-span-2">
                  <div>
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                      Condomínio (R$)
                    </label>
                    <input 
                      type="number"
                      {...register("condominiumFee", { valueAsNumber: true, min: 0 })}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-3 py-2.5 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                      IPTU (R$)
                    </label>
                    <input 
                      type="number"
                      {...register("propertyTax", { valueAsNumber: true, min: 0 })}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-3 py-2.5 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                    />
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">
                    Descrição
                  </label>
                  <textarea 
                    {...register("description")}
                    className="w-full h-24 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium resize-none"
                    placeholder="Descrição detalhada do imóvel..."
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">
                    Comodidades (separadas por vírgula)
                  </label>
                  <input 
                    value={(watch("amenities") || []).join(', ')}
                    onChange={(e) => {
                      const val = e.target.value;
                      setValue("amenities", val.split(',').map(s => s.trim()).filter(Boolean), { shouldDirty: true });
                    }}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                    placeholder="Ex: Piscina, Academia, Salão de Festas"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">
                    <ImageIcon className="w-4 h-4 text-slate-400" /> URL da Imagem
                  </label>
                  <input 
                    {...register("image")}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                    placeholder="https://..."
                  />
                </div>
              </div>
            </div>

            {/* Ownership & Business Section */}
            <div className="space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-700 pb-2 mb-4 flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-primary-500 dark:text-primary-400" /> Negócio e Propriedade
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                 {/* Available For */}
                 <div className="md:col-span-2">
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">
                    Disponível para
                  </label>
                  <div className="flex gap-4">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input 
                        type="checkbox" 
                        value="sale"
                        {...register("availableFor")}
                        className="rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-primary-600 focus:ring-primary-500"
                      />
                      <span className="text-sm text-slate-700 dark:text-slate-300">Venda</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input 
                        type="checkbox" 
                        value="rent"
                        {...register("availableFor")}
                        className="rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-primary-600 focus:ring-primary-500"
                      />
                      <span className="text-sm text-slate-700 dark:text-slate-300">Locação</span>
                    </label>
                  </div>
                </div>

                {/* Intermediation Contract */}
                <div className="md:col-span-2">
                  <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">
                    Contrato de Intermediação (ID/Ref)
                  </label>
                  <input 
                    {...register("intermediationContractId")}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                    placeholder="Ex: ADM-2024-001"
                  />
                </div>

                {/* Owners */}
                <div className="md:col-span-2 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-300">
                      <User className="w-4 h-4 text-slate-400" /> Proprietários
                    </label>
                    <button
                      type="button"
                      onClick={() => appendOwner({ id: "", percentage: 100 })}
                      className="text-xs flex items-center gap-1 text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 font-medium"
                    >
                      <Plus className="w-3 h-3" /> Adicionar
                    </button>
                  </div>
                  
                  {ownerFields.map((field, index) => {
                    const currentOwnerId = watch(`owners.${index}.id`);
                    const selectedOwner = leads.find(l => l.id === currentOwnerId);
                    
                    return (
                    <div key={field.id} className="flex gap-2 items-start">
                      <div className="flex-1">
                        <Popover 
                          open={openOwnerCombobox[field.id]} 
                          onOpenChange={(open) => setOpenOwnerCombobox(prev => ({ ...prev, [field.id]: open }))}
                        >
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              className="w-full flex items-center justify-between px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all"
                            >
                              {selectedOwner ? (
                                <span className="truncate">{selectedOwner.name} {selectedOwner.isClient ? '(Cliente)' : '(Lead)'}</span>
                              ) : (
                                <span className="text-slate-400">Selecione um cliente...</span>
                              )}
                              <ChevronsUpDown className="w-4 h-4 text-slate-400 opacity-50 shrink-0" />
                            </button>
                          </PopoverTrigger>
                          <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl rounded-lg z-50" align="start">
                            <Command>
                              <CommandInput placeholder="Buscar cliente..." />
                              <CommandList>
                                <CommandEmpty>Nenhum cliente encontrado.</CommandEmpty>
                                <CommandGroup>
                                  {leads.map(lead => (
                                    <CommandItem
                                      key={lead.id}
                                      value={lead.name}
                                      onSelect={() => {
                                        setValue(`owners.${index}.id`, lead.id, { shouldValidate: true, shouldDirty: true });
                                        setOpenOwnerCombobox(prev => ({ ...prev, [field.id]: false }));
                                      }}
                                      className="cursor-pointer"
                                    >
                                      <Check className={clsx("w-4 h-4 mr-2", currentOwnerId === lead.id ? "opacity-100" : "opacity-0")} />
                                      <span>{lead.name} <span className="text-xs text-slate-400 ml-1">{lead.isClient ? '(Cliente)' : '(Lead)'}</span></span>
                                    </CommandItem>
                                  ))}
                                </CommandGroup>
                              </CommandList>
                            </Command>
                          </PopoverContent>
                        </Popover>
                        {/* Hidden input to maintain react-hook-form connection */}
                        <input type="hidden" {...register(`owners.${index}.id` as const, { required: true })} />
                      </div>
                      <div className="w-24">
                        <input
                          type="number"
                          placeholder="%"
                          {...register(`owners.${index}.percentage` as const, { valueAsNumber: true })}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-3 py-2.5 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => removeOwner(index)}
                        className="p-2.5 text-slate-400 hover:text-rose-500 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )})}
                  {ownerFields.length === 0 && (
                    <p className="text-xs text-slate-400 italic">Nenhum proprietário vinculado.</p>
                  )}
                </div>

                {/* Capturing Brokers */}
                <div className="md:col-span-2 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-300">
                      <User className="w-4 h-4 text-slate-400" /> Corretores Captadores
                    </label>
                    <button
                      type="button"
                      onClick={() => appendBroker({ id: "", role: "captador" })}
                      className="text-xs flex items-center gap-1 text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 font-medium"
                    >
                      <Plus className="w-3 h-3" /> Adicionar
                    </button>
                  </div>
                  
                  {brokerFields.map((field, index) => {
                    const currentBrokerId = watch(`capturingBrokers.${index}.id`);
                    const selectedBroker = agents.find(a => a.id === currentBrokerId);

                    return (
                    <div key={field.id} className="flex gap-2 items-start">
                      <div className="flex-1">
                        <Popover 
                          open={openBrokerCombobox[field.id]} 
                          onOpenChange={(open) => setOpenBrokerCombobox(prev => ({ ...prev, [field.id]: open }))}
                        >
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              className="w-full flex items-center justify-between px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all"
                            >
                              {selectedBroker ? (
                                <div className="flex items-center gap-2 truncate">
                                  <div className="w-5 h-5 rounded-full bg-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-600 shrink-0">
                                    {selectedBroker.name.charAt(0)}
                                  </div>
                                  <span className="truncate">{selectedBroker.name}</span>
                                </div>
                              ) : (
                                <span className="text-slate-400">Selecione um corretor...</span>
                              )}
                              <ChevronsUpDown className="w-4 h-4 text-slate-400 opacity-50 shrink-0" />
                            </button>
                          </PopoverTrigger>
                          <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl rounded-lg z-50" align="start">
                            <Command>
                              <CommandInput placeholder="Buscar corretor..." />
                              <CommandList>
                                <CommandEmpty>Nenhum corretor encontrado.</CommandEmpty>
                                <CommandGroup>
                                  {agents.map(agent => (
                                    <CommandItem
                                      key={agent.id}
                                      value={agent.name}
                                      onSelect={() => {
                                        setValue(`capturingBrokers.${index}.id`, agent.id, { shouldValidate: true, shouldDirty: true });
                                        setOpenBrokerCombobox(prev => ({ ...prev, [field.id]: false }));
                                      }}
                                      className="cursor-pointer"
                                    >
                                      <Check className={clsx("w-4 h-4 mr-2", currentBrokerId === agent.id ? "opacity-100" : "opacity-0")} />
                                      <div className="flex items-center gap-2">
                                        <div className="w-5 h-5 rounded-full bg-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-600 shrink-0">
                                          {agent.name.charAt(0)}
                                        </div>
                                        <span>{agent.name}</span>
                                      </div>
                                    </CommandItem>
                                  ))}
                                </CommandGroup>
                              </CommandList>
                            </Command>
                          </PopoverContent>
                        </Popover>
                        <input type="hidden" {...register(`capturingBrokers.${index}.id` as const, { required: true })} />
                      </div>
                      <div className="w-32">
                        <select
                          {...register(`capturingBrokers.${index}.role` as const)}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm rounded-xl px-3 py-2.5 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
                        >
                          <option value="captador">Captador</option>
                          <option value="co_captador">Co-Captador</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeBroker(index)}
                        className="p-2.5 text-slate-400 hover:text-rose-500 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )})}
                   {brokerFields.length === 0 && (
                    <p className="text-xs text-slate-400 italic">Nenhum corretor vinculado.</p>
                  )}
                </div>

              </div>
            </div>

          </form>
        </div>

        <div className="flex-none px-6 py-4 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-end gap-3 shrink-0">
          <button 
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 bg-slate-100 dark:bg-slate-800 rounded-xl transition-colors"
          >
            Cancelar
          </button>
          <button 
            type="submit"
            form="property-form"
            className="px-5 py-2.5 text-sm font-bold text-white bg-primary-600 hover:bg-primary-700 rounded-xl transition-colors shadow-sm"
          >
            {property ? 'Salvar Alterações' : 'Criar Imóvel'}
          </button>
        </div>
      </div>
  );
}