import { useEffect, useMemo, useState, type FormEvent } from "react";
import { DollarSign, AlertCircle, ArrowUpRight, Pencil, Plus, Trash2 } from "lucide-react";
import { useNavigate } from "react-router";
import type { CreateChargeDTO, UpdateChargeDTO, Charge } from "../services/charge.service";
import { toast } from "sonner";
import { formatMoneyBR, parseMoneyBR } from "../utils/format";
import { buildContractIssues, showContractIssueToasts } from "../utils/contractIssues";
import { canEditCharge } from "../utils/charge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "../ui/dialog";
import { Button } from "../ui/button";

type Mode = "create" | "edit";

interface CommonProps {
  initial?: Partial<CreateChargeDTO> & { id?: string; status?: string };
  onClose: () => void;
  contracts: any[];
  properties: Array<{ id: string; ownerId?: string; owners?: Array<{ id: string }> }>;
}

interface CreateProps extends CommonProps {
  mode?: "create";
  onSave: (data: CreateChargeDTO) => Promise<void>;
}
interface EditProps extends CommonProps {
  mode: "edit";
  onSave: (data: UpdateChargeDTO, id: string) => Promise<void>;
  initial: Partial<CreateChargeDTO> & { id: string; status?: string };
}

type NovaCobrancaModalProps = CreateProps | EditProps;

const defaultReferenceMonth = () => {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${d.getFullYear()}-${month}`;
};

export function NovaCobrancaModal(props: NovaCobrancaModalProps) {
  const { initial, onClose, contracts, properties } = props;
  const isEdit = props.mode === "edit";
  const navigate = useNavigate();

  const blockedReason = useMemo(() => {
    if (!isEdit) return null;
    if (initial && initial.status && !canEditCharge({ status: initial.status } as Charge)) {
      return `Cobrança ${initial.status} não pode ser editada. Cancele e crie uma nova se for o caso.`;
    }
    return null;
  }, [isEdit, initial]);

  const [form, setForm] = useState<Partial<CreateChargeDTO>>(() => ({
    type: initial?.type || "RENT",
    reference_month: initial?.reference_month || defaultReferenceMonth(),
    contract_id: initial?.contract_id,
    amount: initial?.amount,
    due_date: initial?.due_date,
    description: initial?.description,
    discount: initial?.discount,
  }));

  const [lineItems, setLineItems] = useState<Array<{ description: string; amount?: number }>>(() =>
    (initial?.line_items ?? []).map((li) => ({
      description: li.description,
      amount: li.amount_cents / 100,
    }))
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isEdit) return;
    setForm({
      type: initial?.type || "RENT",
      reference_month: initial?.reference_month || defaultReferenceMonth(),
      contract_id: initial?.contract_id,
      amount: initial?.amount,
      due_date: initial?.due_date,
      description: initial?.description,
      discount: initial?.discount,
    });
    setLineItems(
      (initial?.line_items ?? []).map((li) => ({
        description: li.description,
        amount: li.amount_cents / 100,
      }))
    );
  }, [
    initial?.id,
    isEdit,
    initial?.amount,
    initial?.due_date,
    initial?.description,
    initial?.discount,
    initial?.contract_id,
    initial?.reference_month,
    initial?.type,
    initial?.line_items,
  ]);

  const selectedContract = useMemo(
    () => (form.contract_id ? contracts.find((c) => c.id === form.contract_id) : undefined),
    [form.contract_id, contracts]
  );
  const resolvedProperty = useMemo(
    () => (selectedContract?.property_id ? properties.find((p) => p.id === selectedContract.property_id) : undefined),
    [selectedContract?.property_id, properties]
  );
  const resolvedOwnerId = resolvedProperty?.ownerId ?? resolvedProperty?.owners?.[0]?.id ?? "";
  const resolvedTenantPartyId = selectedContract?.customer_id ?? "";
  const resolvedPropertyId = selectedContract?.property_id ?? "";

  const issues = useMemo(
    () => (!isEdit && selectedContract ? buildContractIssues(selectedContract, resolvedProperty, navigate) : []),
    [isEdit, selectedContract, resolvedProperty, navigate]
  );

  const hasLineItems = lineItems.length > 0;
  const lineItemsTotal = useMemo(() => lineItems.reduce((sum, li) => sum + (li.amount ?? 0), 0), [lineItems]);
  const effectiveAmount = hasLineItems ? lineItemsTotal : form.amount;

  const addLineItem = () => setLineItems((prev) => [...prev, { description: "", amount: undefined }]);
  const removeLineItem = (idx: number) => setLineItems((prev) => prev.filter((_, i) => i !== idx));
  const updateLineItem = (idx: number, patch: Partial<{ description: string; amount?: number }>) =>
    setLineItems((prev) => prev.map((li, i) => (i === idx ? { ...li, ...patch } : li)));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (blockedReason) {
      toast.error(blockedReason);
      return;
    }
    if (hasLineItems) {
      const invalid = lineItems.some((li) => !li.description.trim() || !li.amount || li.amount <= 0);
      if (invalid) {
        toast.error("Cada item da composição precisa de descrição e valor maior que zero.");
        return;
      }
    }
    if (!form.contract_id || !effectiveAmount || effectiveAmount <= 0 || !form.due_date) {
      toast.error("Preencha contrato, valor e vencimento.");
      return;
    }
    if (!isEdit && !selectedContract) {
      toast.error("Contrato selecionado não encontrado.");
      return;
    }
    if (!isEdit && issues.length > 0) {
      showContractIssueToasts(issues);
      return;
    }
    const lineItemsPayload = hasLineItems
      ? lineItems.map((li) => ({
          description: li.description.trim(),
          amount_cents: Math.round((li.amount ?? 0) * 100),
        }))
      : undefined;
    setSaving(true);
    try {
      if (props.mode === "edit") {
        const payload: UpdateChargeDTO = {
          type: form.type,
          description: form.description?.trim() || undefined,
          reference_month: form.reference_month || undefined,
          amount: effectiveAmount,
          due_date: form.due_date,
          discount: form.discount,
          line_items: lineItemsPayload,
        };
        await props.onSave(payload, props.initial.id);
      } else {
        const payload: CreateChargeDTO = {
          contract_id: form.contract_id!,
          tenant_party_id: resolvedTenantPartyId,
          owner_id: resolvedOwnerId,
          property_id: resolvedPropertyId,
          type: form.type || "RENT",
          description:
            form.description?.trim() || `Cobrança ${form.type || "RENT"} ${form.reference_month || defaultReferenceMonth()}`,
          reference_month: form.reference_month || defaultReferenceMonth(),
          amount: effectiveAmount!,
          due_date: form.due_date!,
          discount: form.discount,
          line_items: lineItemsPayload,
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

  const title = isEdit ? "Editar Cobrança" : "Nova Cobrança";
  const description = isEdit ? "Ajuste os termos da cobrança." : "Crie uma cobrança manual vinculada a um contrato";
  const Icon = isEdit ? Pencil : DollarSign;
  const submitLabel = isEdit ? "Salvar Alterações" : "Criar Cobrança";

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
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
              <label className="block text-sm font-bold text-foreground mb-1">Contrato {!isEdit && "*"}</label>
              {isEdit ? (
                <div className="px-4 py-2.5 rounded-xl border border-border bg-muted/40 text-sm text-foreground/80">
                  {selectedContract
                    ? `${selectedContract.property_title || "Imóvel"} — ${selectedContract.client || "Cliente"}`
                    : form.contract_id || "—"}
                  <span className="ml-2 text-xs text-muted-foreground">(imutável)</span>
                </div>
              ) : (
                <select
                  required
                  value={form.contract_id || ""}
                  onChange={(e) => setForm({ ...form, contract_id: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
                >
                  <option value="">Selecione um contrato...</option>
                  {contracts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.property_title || "Imóvel sem título"} - {c.client || "Sem cliente"}
                    </option>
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
                  required={!hasLineItems}
                  readOnly={hasLineItems}
                  value={
                    typeof effectiveAmount === "number"
                      ? formatMoneyBR(effectiveAmount, { withSymbol: false, fractionDigits: 2 })
                      : ""
                  }
                  onChange={(e) => {
                    if (hasLineItems) return;
                    const parsed = parseMoneyBR(e.target.value);
                    setForm({ ...form, amount: parsed === null ? undefined : parsed });
                  }}
                  className={`w-full px-4 py-2.5 rounded-xl border border-border transition-all outline-none ${
                    hasLineItems
                      ? "bg-muted/40 text-foreground/80 cursor-not-allowed"
                      : "bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
                  }`}
                  placeholder="0.00"
                />
                {hasLineItems && (
                  <p className="mt-1 text-xs text-muted-foreground">Calculado pela soma dos itens da composição.</p>
                )}
              </div>
              <div>
                <label className="block text-sm font-bold text-foreground mb-1">Vencimento *</label>
                <input
                  type="date"
                  required
                  value={form.due_date ? form.due_date.split("T")[0] : ""}
                  onChange={(e) => setForm({ ...form, due_date: new Date(e.target.value).toISOString() })}
                  className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold text-foreground mb-1">Desconto (R$)</label>
              <input
                type="text"
                inputMode="decimal"
                value={
                  typeof form.discount === "number" ? formatMoneyBR(form.discount, { withSymbol: false, fractionDigits: 2 }) : ""
                }
                onChange={(e) => {
                  const parsed = parseMoneyBR(e.target.value);
                  setForm({ ...form, discount: parsed === null ? undefined : parsed });
                }}
                className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
                placeholder="0.00"
              />
              <p className="mt-1 text-xs text-muted-foreground">Total cobrado = valor − desconto.</p>
            </div>

            <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-foreground">Composição da cobrança (itens inclusos)</p>
                  <p className="text-xs text-muted-foreground">
                    Opcional. Detalhe o que compõe o valor (ex.: Aluguel + Condomínio + IPTU).
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={addLineItem}>
                  <Plus className="w-3.5 h-3.5" /> Item
                </Button>
              </div>
              {lineItems.length > 0 && (
                <div className="space-y-2">
                  {lineItems.map((li, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <input
                        type="text"
                        value={li.description}
                        onChange={(e) => updateLineItem(idx, { description: e.target.value })}
                        placeholder="Descrição (ex.: Condomínio)"
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-border bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none text-sm"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={typeof li.amount === "number" ? formatMoneyBR(li.amount, { withSymbol: false, fractionDigits: 2 }) : ""}
                        onChange={(e) => {
                          const parsed = parseMoneyBR(e.target.value);
                          updateLineItem(idx, { amount: parsed === null ? undefined : parsed });
                        }}
                        placeholder="0,00"
                        className="w-28 shrink-0 px-3 py-2 rounded-lg border border-border bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none text-sm text-right"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 shrink-0 text-status-critical"
                        onClick={() => removeLineItem(idx)}
                        title="Remover item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-1 text-sm border-t border-border">
                    <span className="text-muted-foreground">Soma dos itens</span>
                    <span className="font-bold text-foreground tabular-nums">
                      {formatMoneyBR(lineItemsTotal, { withSymbol: true, fractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-bold text-foreground mb-1">Tipo de Cobrança</label>
              <select
                value={form.type || "RENT"}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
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
                value={form.description || ""}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
                placeholder="Ex: Reparo hidráulico banheiro"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-foreground mb-1">Mês de Referência</label>
              <input
                type="month"
                value={form.reference_month || ""}
                onChange={(e) => setForm({ ...form, reference_month: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl border border-border bg-muted focus:bg-card focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all outline-none"
              />
            </div>
          </div>

          <DialogFooter className="pt-4 border-t border-border">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              type="submit"
              loading={saving}
              loadingText="Salvando..."
              disabled={!!blockedReason || (!isEdit && !!selectedContract && issues.length > 0)}
            >
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

