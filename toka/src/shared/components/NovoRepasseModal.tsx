import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Hand } from "lucide-react";
import { toast } from "sonner";

import type { CreateTransferDTO, Deduction } from "../services/transfer.service";
import type { Contract } from "../contracts/types";
import type { Lead, Property } from "../data";
import { formatMoneyBR } from "../utils/format";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetTitle } from "../ui/sheet";
import { Button } from "../ui/button";
import { Form } from "../ui/form";
import { MoneyField, SelectField, TextField } from "../ui/fields";

interface NovoRepasseModalProps {
  onClose: () => void;
  onSave: (data: Partial<CreateTransferDTO>) => Promise<void>;
  contracts: Contract[];
  properties?: Property[];
  leads?: Lead[];
}

const schema = z.object({
  contract_id: z.string().min(1, "Selecione um contrato"),
  month: z.string().min(1, "Informe o mês de referência"),
  gross_rent: z.number().optional(),
  admin_fee: z.number().optional(),
  irrf: z.number().optional(),
  other_discounts: z.number().optional(),
  other_discount_type: z.enum(["maintenance", "utility", "other"]),
  description: z.string().optional(),
});
type FormValues = z.infer<typeof schema>;

export function NovoRepasseModal({ onClose, onSave, contracts, properties = [], leads = [] }: NovoRepasseModalProps) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: "onTouched",
    defaultValues: {
      contract_id: "",
      month: "",
      gross_rent: undefined,
      admin_fee: undefined,
      irrf: undefined,
      other_discounts: undefined,
      other_discount_type: "other",
      description: "",
    },
  });

  const w = form.watch();
  // Repasse líquido é derivado (não é campo do form): bruto − admin − irrf − desc.
  const netAmount = (w.gross_rent ?? 0) - (w.admin_fee ?? 0) - (w.irrf ?? 0) - (w.other_discounts ?? 0);

  const contractOptions = contracts.map((c) => ({
    value: c.id,
    label: `${c.property_title || "Imóvel sem título"} - ${c.client || "Sem cliente"}`,
    searchText: `${c.property_title || ""} ${c.client || ""} ${c.id}`,
  }));
  const selectedContract = useMemo(
    () => contracts.find((contract) => contract.id === w.contract_id),
    [contracts, w.contract_id],
  );
  const selectedProperty = useMemo(
    () => (selectedContract?.property_id ? properties.find((property) => property.id === selectedContract.property_id) : undefined),
    [properties, selectedContract?.property_id],
  );
  const resolvedOwnerId = selectedProperty?.ownerId || selectedProperty?.owners?.[0]?.id || "";
  const resolvedOwnerLabel = leads.find((lead) => lead.id === resolvedOwnerId)?.name || resolvedOwnerId;
  const resolvedPropertyId = selectedContract?.property_id || "";
  const otherDiscountTypeLabel = {
    maintenance: "Manutenção / reparo",
    utility: "Consumo / utilidade",
    other: "Outra dedução",
  }[w.other_discount_type];

  const onSubmit = async (values: FormValues) => {
    if (!selectedContract || !resolvedOwnerId || !resolvedPropertyId) {
      toast.error("Selecione um contrato com imóvel e proprietário vinculados.");
      return;
    }
    try {
      const adminFeePercent = values.gross_rent && values.gross_rent > 0
        ? ((values.admin_fee ?? 0) / values.gross_rent) * 100
        : 0;
      const extraDeduction = values.other_discounts ?? 0;
      const maintenanceDeductions = values.other_discount_type === "maintenance" ? extraDeduction : 0;
      const otherDeductions = (values.irrf ?? 0) + (values.other_discount_type === "maintenance" ? 0 : extraDeduction);
      const deductionDetails: Deduction[] = [
        ...(values.irrf && values.irrf > 0 ? [{ description: "IRRF", amount: values.irrf, type: "IRRF" }] : []),
        ...(extraDeduction > 0 ? [{ description: otherDiscountTypeLabel, amount: extraDeduction, type: values.other_discount_type.toUpperCase() }] : []),
      ];
      const payload: Partial<CreateTransferDTO> = {
        contract_id: values.contract_id,
        owner_id: resolvedOwnerId,
        property_id: resolvedPropertyId,
        reference_month: values.month,
        gross_rent: values.gross_rent ?? 0,
        admin_fee_percent: adminFeePercent,
        maintenance_deductions: maintenanceDeductions,
        other_deductions: otherDeductions,
        deduction_details: deductionDetails.length > 0 ? deductionDetails : undefined,
        notes: values.description?.trim() || undefined,
      };
      await onSave(payload);
      onClose();
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <Sheet
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        expandable
        expandedWidth="sm:max-w-3xl lg:max-w-5xl"
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
      >
        <div className="flex items-center gap-3 border-b border-border bg-muted/50 px-6 py-4 pr-12">
          <div className="p-2 bg-primary/10 rounded-xl">
            <Hand className="w-5 h-5 text-primary" />
          </div>
          <div>
            <SheetTitle className="text-lg font-bold text-foreground">Novo repasse mensal</SheetTitle>
            <SheetDescription className="text-xs">Agende a obrigação do aluguel ao proprietário. Repasses de venda são gerados na liquidação da venda.</SheetDescription>
          </div>
        </div>

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            data-dirty={form.formState.isDirty ? "1" : "0"}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
              <SelectField
                control={form.control}
                name="contract_id"
                label="Contrato"
                required
                placeholder="Selecione um contrato..."
                options={contractOptions}
                searchable
                searchPlaceholder="Buscar contrato, cliente ou imóvel..."
                className="min-h-[76px] items-start"
              />

              {selectedContract && (
                <div className="rounded-xl border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                  <p className="font-bold text-foreground">Relação do repasse</p>
                  <div className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-3">
                    <span>Cliente: <strong className="text-foreground">{selectedContract.client || "—"}</strong></span>
                    <span>Imóvel: <strong className="text-foreground">{selectedContract.property_title || "—"}</strong></span>
                    <span>Proprietário: <strong className="text-foreground">{resolvedOwnerLabel || "não identificado"}</strong></span>
                  </div>
                  {!resolvedOwnerId && <p className="mt-2 text-status-critical">O proprietário precisa estar cadastrado no imóvel para gerar o repasse.</p>}
                </div>
              )}

              <TextField
                control={form.control}
                name="month"
                label="Mês de Referência"
                type="month"
                required
                className="min-h-[76px] items-start"
              />

              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
                <MoneyField control={form.control} name="gross_rent" label="Aluguel bruto (R$)" className="min-h-[76px] items-start" />
                <MoneyField control={form.control} name="admin_fee" label="Taxa de administração (R$)" className="min-h-[76px] items-start" />
                <MoneyField control={form.control} name="irrf" label="IRRF (R$)" className="min-h-[76px] items-start" />
                <MoneyField control={form.control} name="other_discounts" label="Outra dedução (R$)" className="min-h-[76px] items-start" />
              </div>

              <SelectField
                control={form.control}
                name="other_discount_type"
                label="Classificação da dedução adicional"
                options={[
                  { value: "maintenance", label: "Manutenção / reparo" },
                  { value: "utility", label: "Consumo / utilidade" },
                  { value: "other", label: "Outra dedução" },
                ]}
                description="A classificação alimenta a composição do repasse e fica registrada para conferência."
                className="min-h-[76px] items-start"
              />

              <div className="p-4 bg-muted rounded-xl border border-border flex justify-between items-center">
                <span className="font-bold text-foreground">Obrigação líquida ao proprietário</span>
                <span className="text-lg font-bold text-primary">
                  {formatMoneyBR(netAmount, { withSymbol: true, fractionDigits: 2 })}
                </span>
              </div>

              <TextField
                control={form.control}
                name="description"
                label="Descrição"
                placeholder="Ex: Repasse aluguel e descontos"
                className="min-h-[76px] items-start"
              />
            </div>

            <SheetFooter className="mt-auto flex-row justify-end gap-2 border-t border-border bg-background px-6 py-4">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={netAmount <= 0 || form.formState.isSubmitting}
                loading={form.formState.isSubmitting}
                loadingText="Salvando..."
              >
                  Agendar repasse
              </Button>
            </SheetFooter>
          </form>
        </Form>
      </SheetContent>
    </Sheet>
  );
}
