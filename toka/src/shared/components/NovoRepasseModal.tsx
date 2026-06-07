import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Hand } from "lucide-react";

import type { CreateTransferDTO } from "../services/transfer.service";
import { formatMoneyBR } from "../utils/format";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "../ui/dialog";
import { Button } from "../ui/button";
import { Form } from "../ui/form";
import { MoneyField, SelectField, TextField } from "../ui/fields";

interface NovoRepasseModalProps {
  onClose: () => void;
  onSave: (data: Partial<CreateTransferDTO>) => Promise<void>;
  contracts: any[];
}

const schema = z.object({
  contract_id: z.string().min(1, "Selecione um contrato"),
  month: z.string().min(1, "Informe o mês de referência"),
  gross_rent: z.number().optional(),
  admin_fee: z.number().optional(),
  irrf: z.number().optional(),
  other_discounts: z.number().optional(),
  description: z.string().optional(),
});
type FormValues = z.infer<typeof schema>;

export function NovoRepasseModal({ onClose, onSave, contracts }: NovoRepasseModalProps) {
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
      description: "",
    },
  });

  const w = form.watch();
  // Repasse líquido é derivado (não é campo do form): bruto − admin − irrf − desc.
  const netAmount = (w.gross_rent ?? 0) - (w.admin_fee ?? 0) - (w.irrf ?? 0) - (w.other_discounts ?? 0);

  const contractOptions = contracts.map((c) => ({
    value: c.id,
    label: `${c.property_title} - ${c.client}`,
  }));

  const onSubmit = async (values: FormValues) => {
    try {
      const payload: Partial<CreateTransferDTO> & {
        admin_fee?: number;
        irrf?: number;
        other_discounts?: number;
        amount?: number;
        month?: string;
        description?: string;
      } = { ...values, amount: netAmount };
      await onSave(payload);
      onClose();
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <div className="flex items-center gap-3 border-b border-border bg-muted/50 px-6 py-4 pr-12">
          <div className="p-2 bg-primary/10 rounded-xl">
            <Hand className="w-5 h-5 text-primary" />
          </div>
          <div>
            <DialogTitle className="text-lg font-bold text-foreground">Novo Repasse</DialogTitle>
            <DialogDescription className="text-xs">Agendar um repasse ao proprietário</DialogDescription>
          </div>
        </div>

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            data-dirty={form.formState.isDirty ? "1" : "0"}
            className="flex-1 overflow-y-auto p-6 space-y-6"
          >
            <div className="space-y-4">
              <SelectField
                control={form.control}
                name="contract_id"
                label="Contrato"
                required
                placeholder="Selecione um contrato..."
                options={contractOptions}
              />

              <TextField control={form.control} name="month" label="Mês de Referência" type="month" required />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <MoneyField control={form.control} name="gross_rent" label="Valor Bruto (R$)" />
                <MoneyField control={form.control} name="admin_fee" label="Taxa Admin (R$)" />
                <MoneyField control={form.control} name="irrf" label="IRRF (R$)" />
                <MoneyField control={form.control} name="other_discounts" label="Outros Desc. (R$)" />
              </div>

              <div className="p-4 bg-muted rounded-xl border border-border flex justify-between items-center">
                <span className="font-bold text-foreground">Repasse Líquido</span>
                <span className="text-lg font-bold text-primary">
                  {formatMoneyBR(netAmount, { withSymbol: true, fractionDigits: 2 })}
                </span>
              </div>

              <TextField
                control={form.control}
                name="description"
                label="Descrição"
                placeholder="Ex: Repasse aluguel e descontos"
              />
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={netAmount <= 0 || form.formState.isSubmitting}
                loading={form.formState.isSubmitting}
                loadingText="Salvando..."
              >
                Agendar Repasse
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
