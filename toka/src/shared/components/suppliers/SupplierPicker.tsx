import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Loader2, Pencil, Phone, Plus, UserRoundCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { SearchableSelect, type SearchableSelectOption } from "../../ui/searchable-select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../../ui/sheet";
import {
  supplierContact,
  supplierDisplayName,
  supplierService,
  type CreateSupplierDTO,
  type Supplier,
  type SupplierKind,
} from "../../services/supplier.service";

const SUPPLIER_QUERY_KEY = "suppliers";

/**
 * Campos do cadastro de prestador. Reaproveitado pela seleção inline e pelo
 * formulário de edição — as características, o contato e o tipo de serviço
 * ficam no cadastro, para o próximo chamado só escolher quem já atende.
 */
interface SupplierFormState {
  name: string;
  serviceType: string;
  kind: SupplierKind;
  phone: string;
  email: string;
  document: string;
  city: string;
  notes: string;
}

const EMPTY_FORM: SupplierFormState = {
  name: "",
  serviceType: "",
  kind: "externo",
  phone: "",
  email: "",
  document: "",
  city: "",
  notes: "",
};

function formFromSupplier(supplier: Supplier): SupplierFormState {
  return {
    name: supplier.name,
    serviceType: supplier.service_type,
    kind: supplier.kind ?? "externo",
    phone: supplier.phone ?? "",
    email: supplier.email ?? "",
    document: supplier.document ?? "",
    city: supplier.city ?? "",
    notes: supplier.notes ?? "",
  };
}

function toDTO(form: SupplierFormState): CreateSupplierDTO {
  return {
    name: form.name.trim(),
    service_type: form.serviceType.trim(),
    kind: form.kind,
    phone: form.phone.trim(),
    email: form.email.trim(),
    document: form.document.trim(),
    city: form.city.trim(),
    notes: form.notes.trim(),
  };
}

/**
 * Validação local espelhando a do serviço: sem tipo de serviço o prestador não
 * é reutilizável e sem contato ninguém consegue acioná-lo.
 */
export function validateSupplierForm(form: SupplierFormState): string | null {
  if (!form.name.trim()) return "Informe o nome do profissional.";
  if (!form.serviceType.trim()) return "Informe o tipo de serviço.";
  if (!form.phone.trim() && !form.email.trim()) return "Informe telefone ou e-mail de contato.";
  return null;
}

export function SupplierFields({
  form,
  onChange,
  serviceTypeOptions,
  idPrefix = "supplier",
}: {
  form: SupplierFormState;
  onChange: (form: SupplierFormState) => void;
  serviceTypeOptions: string[];
  idPrefix?: string;
}) {
  const update = (patch: Partial<SupplierFormState>) => onChange({ ...form, ...patch });

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label htmlFor={`${idPrefix}-name`} className="mb-1 block text-label font-bold text-foreground">
          Nome *
        </label>
        <Input
          id={`${idPrefix}-name`}
          value={form.name}
          onChange={(event) => update({ name: event.target.value })}
          placeholder="Ex.: Carlos Silva"
        />
      </div>

      <div>
        <label htmlFor={`${idPrefix}-service-type`} className="mb-1 block text-label font-bold text-foreground">
          Tipo de serviço *
        </label>
        <Input
          id={`${idPrefix}-service-type`}
          value={form.serviceType}
          onChange={(event) => update({ serviceType: event.target.value })}
          placeholder="Elétrica, Hidráulica, Vistoria…"
          list={`${idPrefix}-service-types`}
        />
        <datalist id={`${idPrefix}-service-types`}>
          {serviceTypeOptions.map((type) => (
            <option key={type} value={type} />
          ))}
        </datalist>
        <p className="mt-1 text-caption text-muted-foreground">
          Reutilize um tipo já cadastrado para agrupar quem atende o mesmo serviço.
        </p>
      </div>

      <div>
        <label htmlFor={`${idPrefix}-kind`} className="mb-1 block text-label font-bold text-foreground">
          Vínculo
        </label>
        <select
          id={`${idPrefix}-kind`}
          value={form.kind}
          onChange={(event) => update({ kind: event.target.value as SupplierKind })}
          className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-label focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <option value="externo">Externo (terceirizado)</option>
          <option value="interno">Interno (equipe da imobiliária)</option>
        </select>
      </div>

      <div>
        <label htmlFor={`${idPrefix}-phone`} className="mb-1 block text-label font-bold text-foreground">
          Telefone
        </label>
        <Input
          id={`${idPrefix}-phone`}
          value={form.phone}
          onChange={(event) => update({ phone: event.target.value })}
          placeholder="(11) 99999-0000"
          inputMode="tel"
        />
      </div>

      <div>
        <label htmlFor={`${idPrefix}-email`} className="mb-1 block text-label font-bold text-foreground">
          E-mail
        </label>
        <Input
          id={`${idPrefix}-email`}
          type="email"
          value={form.email}
          onChange={(event) => update({ email: event.target.value })}
          placeholder="contato@prestador.com"
        />
      </div>

      <div>
        <label htmlFor={`${idPrefix}-document`} className="mb-1 block text-label font-bold text-foreground">
          CPF/CNPJ
        </label>
        <Input
          id={`${idPrefix}-document`}
          value={form.document}
          onChange={(event) => update({ document: event.target.value })}
          placeholder="Opcional"
        />
      </div>

      <div>
        <label htmlFor={`${idPrefix}-city`} className="mb-1 block text-label font-bold text-foreground">
          Cidade / região
        </label>
        <Input
          id={`${idPrefix}-city`}
          value={form.city}
          onChange={(event) => update({ city: event.target.value })}
          placeholder="Onde costuma atender"
        />
      </div>

      <div className="sm:col-span-2">
        <label htmlFor={`${idPrefix}-notes`} className="mb-1 block text-label font-bold text-foreground">
          Características
        </label>
        <textarea
          id={`${idPrefix}-notes`}
          rows={3}
          value={form.notes}
          onChange={(event) => update({ notes: event.target.value })}
          placeholder="Especialidades, marcas que atende, condições combinadas, disponibilidade…"
          className="w-full rounded-lg border border-border bg-background px-2.5 py-2 text-label focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
        <p className="mt-1 text-caption text-muted-foreground">
          O que o próximo agendamento precisa saber sem perguntar de novo.
        </p>
      </div>
    </div>
  );
}

/**
 * Seleção reutilizável de profissional/fornecedor: lista o cadastro da
 * imobiliária, permite cadastrar um novo sem sair do formulário e reaproveita
 * o registro quando o contato já existe.
 */
export function SupplierPicker({
  value,
  onChange,
  label = "Profissional / Fornecedor",
  required = false,
  onSupplierSelected,
}: {
  value: string;
  onChange: (supplierId: string) => void;
  label?: string;
  required?: boolean;
  onSupplierSelected?: (supplier: Supplier | undefined) => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<SupplierFormState>(EMPTY_FORM);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const suppliersQuery = useQuery({
    queryKey: [SUPPLIER_QUERY_KEY, "list"],
    queryFn: async () => {
      const response = await supplierService.getAll({ limit: 200 });
      return (response?.data ?? []) as Supplier[];
    },
    staleTime: 30_000,
  });

  const serviceTypesQuery = useQuery({
    queryKey: [SUPPLIER_QUERY_KEY, "service-types"],
    queryFn: async () => (await supplierService.getServiceTypes())?.data ?? [],
    staleTime: 60_000,
  });

  const suppliers = suppliersQuery.data ?? [];
  const activeVendors = useMemo(() => suppliers.filter((supplier) => supplier.active), [suppliers]);
  const options = useMemo<SearchableSelectOption[]>(
    () =>
      activeVendors.map((supplier) => ({
        value: supplier.id,
        label: supplierDisplayName(supplier),
        searchText: [supplier.name, supplier.service_type, supplier.phone, supplier.email, supplier.notes]
          .filter(Boolean)
          .join(" "),
      })),
    [activeVendors],
  );

  const serviceTypeOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...(serviceTypesQuery.data ?? []),
          ...suppliers.map((supplier) => supplier.service_type).filter(Boolean),
        ]),
      ).sort(),
    [serviceTypesQuery.data, suppliers],
  );

  const selectedSupplier = useMemo(
    () => suppliers.find((supplier) => supplier.id === value),
    [value, suppliers],
  );

  useEffect(() => {
    onSupplierSelected?.(selectedSupplier);
  }, [onSupplierSelected, selectedSupplier]);

  const saveMutation = useMutation({
    mutationFn: async (payload: CreateSupplierDTO) =>
      editing ? supplierService.update(editing.id, payload) : supplierService.create(payload),
    onSuccess: (response) => {
      const saved = response?.data as Supplier | undefined;
      queryClient.invalidateQueries({ queryKey: [SUPPLIER_QUERY_KEY] });
      if (saved?.id) {
        onChange(saved.id);
        onSupplierSelected?.(saved);
      }
      toast.success(editing ? "Profissional atualizado." : "Profissional cadastrado.");
      setFormOpen(false);
      setEditing(null);
      setForm(EMPTY_FORM);
    },
    onError: () => toast.error("Não foi possível salvar o profissional."),
  });

  const deactivateMutation = useMutation({
    mutationFn: async (supplier: Supplier) => supplierService.deactivate(supplier.id),
    onSuccess: (_response, supplier) => {
      queryClient.invalidateQueries({ queryKey: [SUPPLIER_QUERY_KEY] });
      if (supplier.id === value) onChange("");
      toast.success("Profissional desativado e fora da seleção.");
    },
    onError: () => toast.error("Não foi possível desativar o profissional."),
  });

  const openCreate = useCallback(() => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
  }, []);

  const openEdit = useCallback((supplier: Supplier) => {
    setEditing(supplier);
    setForm(formFromSupplier(supplier));
    setFormOpen(true);
  }, []);

  const submitForm = () => {
    const invalid = validateSupplierForm(form);
    if (invalid) {
      toast.error(invalid);
      return;
    }
    saveMutation.mutate(toDTO(form));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-end justify-between gap-2">
        <label className="block text-label font-bold text-foreground">
          {label}
          {required ? " *" : ""}
        </label>
        <Button type="button" variant="ghost" size="sm" onClick={openCreate} className="h-7 gap-1 px-2 text-caption">
          <Plus className="h-3.5 w-3.5" /> Novo
        </Button>
      </div>

      {suppliersQuery.isLoading ? (
        <div className="flex h-9 items-center gap-2 text-caption text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando profissionais…
        </div>
      ) : (
        <SearchableSelect
          value={value}
          onValueChange={onChange}
          options={options}
          placeholder="Selecione um profissional cadastrado…"
          searchPlaceholder="Buscar por nome, serviço, telefone…"
          emptyMessage="Nenhum profissional cadastrado. Use “Novo” para cadastrar."
          aria-label={label}
        />
      )}

      {suppliersQuery.isError && (
        <p className="text-caption font-bold text-status-warning">
          Não foi possível carregar o cadastro de profissionais.
        </p>
      )}

      {selectedSupplier ? (
        <div className="rounded-lg border border-border bg-muted/30 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-label font-bold text-foreground">
                <Briefcase className="h-3.5 w-3.5 text-primary-600" />
                {selectedSupplier.service_type}
                <span className="text-caption font-medium text-muted-foreground">
                  {selectedSupplier.kind === "interno" ? "equipe interna" : "externo"}
                </span>
              </p>
              {supplierContact(selectedSupplier) ? (
                <p className="mt-1 flex items-center gap-1.5 text-caption text-muted-foreground">
                  <Phone className="h-3 w-3" /> {supplierContact(selectedSupplier)}
                </p>
              ) : (
                <p className="mt-1 text-caption font-bold text-status-warning">
                  Cadastro sem contato: complete para conseguir acionar.
                </p>
              )}
              {selectedSupplier.notes && (
                <p className="mt-1 text-caption text-muted-foreground">{selectedSupplier.notes}</p>
              )}
              {selectedSupplier.city && (
                <p className="mt-1 text-caption text-muted-foreground">Atende: {selectedSupplier.city}</p>
              )}
            </div>
            <div className="flex shrink-0 gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                title="Editar cadastro"
                onClick={() => openEdit(selectedSupplier)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 text-muted-foreground hover:text-status-critical"
                title="Desativar (sai da seleção, histórico mantido)"
                onClick={() => deactivateMutation.mutate(selectedSupplier)}
                loading={deactivateMutation.isPending}
              >
                <UserRoundCheck className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <p className="text-caption text-muted-foreground">
          Escolher um profissional cadastrado evita redigitar contato e características a cada chamado.
        </p>
      )}

      {/* Painel lateral (padrão do projeto para formulários). Abre por cima do
          painel de agendamento: o overlay escurece o que está atrás — inclusive
          o próprio agendamento — e o foco volta ao botão "Novo" ao fechar. */}
      <Sheet
        open={formOpen}
        onOpenChange={(open: boolean) => {
          setFormOpen(open);
          if (!open) {
            setEditing(null);
            setForm(EMPTY_FORM);
          }
        }}
      >
        <SheetContent
          side="right"
          expandable
          className="z-[60] w-full gap-0 overflow-hidden p-0 sm:max-w-lg"
          data-testid="supplier-form-panel"
        >
          <div className="flex items-start justify-between gap-3 border-b border-border px-6 py-4 pr-20">
            <div className="min-w-0">
              <SheetTitle className="flex items-center gap-2 text-xl font-bold text-foreground">
                <Briefcase className="h-5 w-5 text-primary-600" />
                {editing ? "Editar profissional" : "Novo profissional"}
              </SheetTitle>
              <SheetDescription className="mt-1 text-xs text-muted-foreground">
                Contato, tipo de serviço e características ficam no cadastro para reutilizar no próximo chamado.
              </SheetDescription>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-5">
            <SupplierFields form={form} onChange={setForm} serviceTypeOptions={serviceTypeOptions} />
          </div>

          <div className="flex justify-end gap-2 border-t border-border bg-muted px-6 py-4">
            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" onClick={submitForm} loading={saveMutation.isPending}>
              {editing ? "Salvar alterações" : "Cadastrar profissional"}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}