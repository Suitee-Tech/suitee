import React from "react";
import { Plus, X, ChevronDown, Check } from "lucide-react";
import { Button } from "../../../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../../../ui/command";
import { PropertyPicker } from "../../../components/PropertyPicker";
import type { Property } from "../../../data";
import { clsx } from "clsx";
import { NativeSelect } from "../../../ui/native-select";

interface MaintenanceFormProps {
  contracts: Array<{ id: string; display_id?: string; type?: string; property_id?: string; customer_id?: string; client?: string; deal_id?: string }>;
  properties: Property[];
  leads: Array<{ id: string; name: string; email?: string; isClient?: boolean }>;
  selectedPropertyId: string;
  setSelectedPropertyId: (id: string) => void;
  selectedContractId: string;
  setSelectedContractId: (id: string) => void;
  selectedRequesterId: string;
  setSelectedRequesterId: (id: string) => void;
  requesterProfile: string;
  setRequesterProfile: (profile: string) => void;
  contractSearchOpen: boolean;
  setContractSearchOpen: (open: boolean) => void;
  requesterSearchOpen: boolean;
  setRequesterSearchOpen: (open: boolean) => void;
  newTicketSubmitting: boolean;
  contractProperty: Property | undefined;
  propertyOwners: Array<{ id: string; name: string }>;
  requesterOptions: Array<{ id: string; name: string; email?: string }>;
  describeContract: (contract: { id: string; display_id?: string; type?: string; property_id?: string; customer_id?: string; client?: string }) => string;
  contractText: (id?: string) => string;
  handleCreateTicket: (event: React.FormEvent<HTMLFormElement>) => Promise<void>;
  closeModal: () => void;
}

export function MaintenanceForm({
  contracts,
  properties,
  selectedPropertyId,
  setSelectedPropertyId,
  selectedContractId,
  setSelectedContractId,
  selectedRequesterId,
  setSelectedRequesterId,
  requesterProfile,
  setRequesterProfile,
  contractSearchOpen,
  setContractSearchOpen,
  requesterSearchOpen,
  setRequesterSearchOpen,
  newTicketSubmitting,
  contractProperty,
  propertyOwners,
  requesterOptions,
  describeContract,
  contractText,
  handleCreateTicket,
  closeModal,
}: MaintenanceFormProps) {
  return (
    <form className="flex flex-col h-full" onSubmit={handleCreateTicket}>
      <div className="px-6 py-4 border-b border-border flex items-start justify-between bg-card z-10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-primary-50 flex items-center justify-center text-primary-600">
            <Plus className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-foreground">Nova Solicitação</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Criar OS ou agendar Vistoria</p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={closeModal}
          disabled={newTicketSubmitting}
          className="size-8"
        >
          <X className="w-5 h-5" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="maintenance-form-type" className="block text-sm font-bold text-foreground mb-1.5">Tipo *</label>
            <NativeSelect
              id="maintenance-form-type"
              name="type" required
              className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
            >
              <option value="Manutenção">Manutenção</option>
              <option value="Vistoria">Vistoria</option>
            </NativeSelect>
          </div>
          <div>
            <label htmlFor="maintenance-form-priority" className="block text-sm font-bold text-foreground mb-1.5">Prioridade *</label>
            <NativeSelect
              id="maintenance-form-priority"
              name="priority" required
              className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
            >
              <option value="Baixa">Baixa</option>
              <option value="Média">Média</option>
              <option value="Alta">Alta</option>
            </NativeSelect>
          </div>
        </div>

        <div>
          <label htmlFor="maintenance-form-category" className="block text-sm font-bold text-foreground mb-1.5">Categoria / Serviço *</label>
          <input id="maintenance-form-category" type="text" name="category" placeholder="Ex: Elétrica, Hidráulica, Pintura..." className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none" required />
        </div>

        <div>
          {contractProperty ? (
            <>
              <p className="block text-sm font-bold text-foreground mb-1.5">Imóvel Referência *</p>
              <div className="px-4 py-2.5 bg-muted border border-border rounded-xl text-sm flex items-center justify-between gap-3">
                <span className="truncate text-foreground">
                  {contractProperty.displayId ? `${contractProperty.displayId} - ${contractProperty.title}` : contractProperty.title}
                </span>
                <span className="shrink-0 text-micro font-bold uppercase tracking-wide text-muted-foreground">
                  do contrato
                </span>
              </div>
            </>
          ) : (
            <>
              <label htmlFor="maintenance-form-property" className="block text-sm font-bold text-foreground mb-1.5">Imóvel Referência *</label>
              <PropertyPicker
                id="maintenance-form-property"
                properties={properties}
                value={selectedPropertyId}
                includeNone={false}
                placeholder="Selecione um imóvel..."
                inputPlaceholder="Buscar por código ou título..."
                onChange={setSelectedPropertyId}
                buttonClassName="px-4 py-2.5 rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
              />
            </>
          )}
          {!contractProperty && propertyOwners.length > 0 && (
            <p className="mt-1.5 text-caption text-muted-foreground">
              Proprietário{propertyOwners.length > 1 ? "s" : ""}: {propertyOwners.map((owner) => owner.name).join(", ")}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <p className="block text-sm font-bold text-foreground mb-1.5">Contrato Referência</p>
            <Popover open={contractSearchOpen} onOpenChange={setContractSearchOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm flex items-center justify-between focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                >
                  {selectedContractId ? (
                    <span className="truncate">
                      {contractText(selectedContractId)}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">Opcional</span>
                  )}
                  <ChevronDown className="w-4 h-4 text-muted-foreground" />
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-(--radix-popover-trigger-width) p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
                <Command className="w-full">
                  <CommandInput placeholder="Buscar por cliente, imóvel ou código..." className="h-10 text-sm border-b-0 focus:ring-0" />
                  <CommandList className="max-h-[200px] overflow-y-auto">
                    <CommandEmpty className="py-3 text-sm text-muted-foreground text-center">Nenhum contrato encontrado.</CommandEmpty>
                    <CommandGroup>
                      {contracts.map((ctr) => (
                        <CommandItem
                          key={ctr.id}
                          value={ctr.id}
                          keywords={[describeContract(ctr)]}
                          onSelect={() => {
                            setSelectedContractId(ctr.id);
                            setContractSearchOpen(false);
                          }}
                          className="px-3 py-2 text-sm text-foreground hover:bg-primary-50 hover:text-primary-700 cursor-pointer flex items-center justify-between group"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-foreground truncate">{describeContract(ctr)}</p>
                            <p className="text-micro text-muted-foreground truncate">{ctr.type || "Contrato"}</p>
                          </div>
                          <Check className={clsx("w-4 h-4 shrink-0", selectedContractId === ctr.id ? "opacity-100 text-primary-600" : "opacity-0")} />
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>
          <div>
            <label htmlFor="maintenance-form-profile" className="block text-sm font-bold text-foreground mb-1.5">Perfil Solicitante *</label>
            <NativeSelect
              id="maintenance-form-profile"
              name="profile"
              value={requesterProfile}
              onChange={(event) => setRequesterProfile(event.target.value)}
              className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
              required
            >
              <option value="Inquilino">Inquilino</option>
              <option value="Proprietário">Proprietário</option>
              <option value="Sistema">Sistema</option>
            </NativeSelect>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="col-span-2">
            <label htmlFor="maintenance-form-requester" className="block text-sm font-bold text-foreground mb-1.5">Nome do Solicitante *</label>
            <Popover open={requesterSearchOpen} onOpenChange={setRequesterSearchOpen}>
              <PopoverTrigger asChild>
                <button
                  id="maintenance-form-requester"
                  type="button"
                  className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm flex items-center justify-between focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none"
                >
                  {selectedRequesterId ? (
                    <span className="truncate">
                      {requesterOptions.find(l => l.id === selectedRequesterId)?.name}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      {selectedContractId ? 'Selecione a parte do contrato...' : 'Selecione um solicitante (Cliente)...'}
                    </span>
                  )}
                  <ChevronDown className="w-4 h-4 text-muted-foreground" />
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-(--radix-popover-trigger-width) p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
                <Command className="w-full">
                  <CommandInput placeholder="Buscar por nome ou email..." className="h-10 text-sm border-b-0 focus:ring-0" />
                  <CommandList className="max-h-[200px] overflow-y-auto">
                    <CommandEmpty className="py-3 text-sm text-muted-foreground text-center">
                      {selectedContractId ? 'Nenhuma parte vinculada a este contrato.' : 'Nenhum cliente encontrado.'}
                    </CommandEmpty>
                    <CommandGroup>
                      {requesterOptions.map((lead) => (
                        <CommandItem
                          key={lead.id}
                          value={lead.name}
                          onSelect={() => {
                            setSelectedRequesterId(lead.id);
                            setRequesterSearchOpen(false);
                          }}
                          className="px-3 py-2 text-sm text-foreground hover:bg-primary-50 hover:text-primary-700 cursor-pointer flex items-center justify-between group"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-foreground truncate">{lead.name}</p>
                            <p className="text-micro text-muted-foreground truncate">{lead.email}</p>
                          </div>
                          <Check className={clsx("w-4 h-4 shrink-0", selectedRequesterId === lead.id ? "opacity-100 text-primary-600" : "opacity-0")} />
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>
        </div>

        <div>
          <label htmlFor="maintenance-form-description" className="block text-sm font-bold text-foreground mb-1.5">Descrição do Problema</label>
          <textarea id="maintenance-form-description" name="description" rows={4} placeholder="Descreva os detalhes..." className="w-full px-4 py-3 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none"></textarea>
        </div>
      </div>

      <div className="px-6 py-4 border-t border-border flex gap-3 bg-muted">
        <Button
          type="button"
          variant="outline"
          onClick={closeModal}
          disabled={newTicketSubmitting}
          className="flex-1"
        >
          Cancelar
        </Button>
        <Button
          type="submit"
          className="flex-2"
          loading={newTicketSubmitting}
          loadingText="Criando..."
          disabled={newTicketSubmitting}
        >
          <Plus className="w-4 h-4" /> Criar Solicitação
        </Button>
      </div>
    </form>
  );
}
