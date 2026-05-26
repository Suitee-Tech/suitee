import { useEffect, useState } from "react";
import { Building2, Droplet, Zap, Flame, ShieldCheck, Receipt, FileText } from "lucide-react";
import { Contract } from "../types";
import { useCreateUtilityAccountMutation } from "../hooks/useContracts";
import { parseMoneyBR, formatMoneyBR } from "../utils/format";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "./ui/sheet";
import { Button } from "./ui/button";
import type {
  UtilityAccountType,
  UtilityResponsibleParty,
  UtilityBillingMode,
} from "../services/utilityAccount.service";

interface UtilityAccountModalProps {
  contract: Contract;
  onClose: () => void;
}

const TYPE_OPTIONS: { value: UtilityAccountType; label: string; icon: React.ReactNode }[] = [
  { value: "AGUA", label: "Água", icon: <Droplet className="w-4 h-4" /> },
  { value: "ENERGIA", label: "Energia", icon: <Zap className="w-4 h-4" /> },
  { value: "GAS", label: "Gás", icon: <Flame className="w-4 h-4" /> },
  { value: "CONDOMINIO", label: "Condomínio", icon: <Building2 className="w-4 h-4" /> },
  { value: "IPTU", label: "IPTU", icon: <Receipt className="w-4 h-4" /> },
  { value: "INTERNET", label: "Internet", icon: <Zap className="w-4 h-4" /> },
  { value: "SEGURO", label: "Seguro", icon: <ShieldCheck className="w-4 h-4" /> },
  { value: "OUTROS", label: "Outros", icon: <FileText className="w-4 h-4" /> },
];

export function UtilityAccountModal({ contract, onClose }: UtilityAccountModalProps) {
  const createMutation = useCreateUtilityAccountMutation();
  const [form, setForm] = useState({
    type: "ENERGIA" as UtilityAccountType,
    provider: "",
    accountNumber: "",
    responsibleParty: "TENANT" as UtilityResponsibleParty,
    estimatedAmount: "",
    paymentMethod: "",
    autoPayEnabled: false,
    dueDay: "",
    notes: "",
    billingMode: "INFORMATIONAL" as UtilityBillingMode,
  });
  const [error, setError] = useState<string | null>(null);

  // Reset the form whenever the modal is reopened so it doesn't bleed state
  // across contracts.
  useEffect(() => {
    setForm({
      type: "ENERGIA",
      provider: "",
      accountNumber: "",
      responsibleParty: "TENANT",
      estimatedAmount: "",
      paymentMethod: "",
      autoPayEnabled: false,
      dueDay: "",
      notes: "",
      billingMode: "INFORMATIONAL",
    });
    setError(null);
  }, [contract.id]);

  const handleSubmit = async () => {
    setError(null);
    if (!form.provider.trim()) {
      setError("Informe a concessionária / fornecedor");
      return;
    }
    if (!contract.property_id) {
      setError("Contrato sem imóvel vinculado");
      return;
    }
    const estimated = parseMoneyBR(form.estimatedAmount) ?? 0;
    const dueDay = form.dueDay ? parseInt(form.dueDay, 10) : undefined;
    try {
      await createMutation.mutateAsync({
        contract_id: contract.id,
        property_id: contract.property_id,
        type: form.type,
        provider: form.provider.trim(),
        account_number: form.accountNumber.trim() || undefined,
        responsible_party: form.responsibleParty,
        estimated_amount: estimated,
        payment_method: form.paymentMethod.trim() || undefined,
        auto_pay_enabled: form.autoPayEnabled,
        due_day: dueDay,
        notes: form.notes.trim() || undefined,
        billing_mode: form.billingMode,
      });
      onClose();
    } catch {
      // Toast already shown by mutation onError
    }
  };

  return (
    <Sheet open onOpenChange={(next) => { if (!next) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-xl">
          <div className="bg-card px-6 py-4 border-b border-border flex items-center gap-3 flex-shrink-0 pr-12">
            <div className="p-2 bg-primary-50 text-primary-700 rounded-lg">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <SheetTitle className="text-lg font-bold text-foreground">Vincular Conta de Consumo</SheetTitle>
              <SheetDescription className="text-sm">{contract.client} — {contract.property_title}</SheetDescription>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            <div>
              <label className="block text-sm font-bold text-foreground mb-3">Tipo de Conta *</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {TYPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, type: opt.value }))}
                    className={
                      "flex flex-col items-center gap-1 px-2 py-3 rounded-xl border text-xs font-medium transition-all " +
                      (form.type === opt.value
                        ? "bg-primary-50 border-primary-300 text-primary-700 ring-2 ring-primary-600/20"
                        : "bg-card border-border text-muted-foreground hover:border-border hover:bg-muted")
                    }
                  >
                    <span className={form.type === opt.value ? "text-primary-600" : "text-muted-foreground"}>{opt.icon}</span>
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">Concessionária / Fornecedor *</label>
                <input
                  type="text"
                  value={form.provider}
                  onChange={(e) => setForm((f) => ({ ...f, provider: e.target.value }))}
                  placeholder="Ex: Light, Enel, Sabesp..."
                  className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">Número da Conta</label>
                <input
                  type="text"
                  value={form.accountNumber}
                  onChange={(e) => setForm((f) => ({ ...f, accountNumber: e.target.value }))}
                  className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">Responsável *</label>
                <select
                  value={form.responsibleParty}
                  onChange={(e) => setForm((f) => ({ ...f, responsibleParty: e.target.value as UtilityResponsibleParty }))}
                  className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
                >
                  <option value="TENANT">Inquilino</option>
                  <option value="OWNER">Proprietário</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">Valor Estimado (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.estimatedAmount}
                  onChange={(e) => setForm((f) => ({ ...f, estimatedAmount: e.target.value }))}
                  placeholder="0,00"
                  className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
                />
                {form.estimatedAmount && (
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Estimativa: {formatMoneyBR(parseMoneyBR(form.estimatedAmount) ?? 0, { withSymbol: true, fractionDigits: 2 })}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">Dia de Vencimento</label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={form.dueDay}
                  onChange={(e) => setForm((f) => ({ ...f, dueDay: e.target.value }))}
                  className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">Forma de Pagamento</label>
                <input
                  type="text"
                  value={form.paymentMethod}
                  onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value }))}
                  placeholder="Débito automático, boleto..."
                  className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={form.autoPayEnabled}
                onChange={(e) => setForm((f) => ({ ...f, autoPayEnabled: e.target.checked }))}
                className="rounded border-border focus:ring-2 focus:ring-primary-600/20"
              />
              Pagamento automático configurado
            </label>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Modo de cobrança
              </label>
              <select
                value={form.billingMode}
                onChange={(e) =>
                  setForm((f) => ({ ...f, billingMode: e.target.value as UtilityBillingMode }))
                }
                className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
              >
                <option value="INFORMATIONAL">Apenas informativo (não gera cobrança)</option>
                <option value="VARIABLE_SEPARATE">Variável — cobrança separada por mês</option>
                <option value="BUNDLED">Inclusa no aluguel (Pacote)</option>
              </select>
              <p className="text-xs text-muted-foreground mt-1">
                {form.billingMode === "VARIABLE_SEPARATE"
                  ? "A cada mês, lance o valor do consumo na tela de detalhes — uma cobrança será emitida."
                  : form.billingMode === "BUNDLED"
                    ? "O valor é somado ao aluguel mensal. Configure o valor em Pacote de Locação."
                    : "Catálogo: serve apenas para acompanhamento; não emite cobrança."}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">Observações</label>
              <textarea
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                rows={3}
                className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none resize-none transition-all"
              />
            </div>

            {error && <p className="text-xs text-status-critical">{error}</p>}
          </div>

          <div className="px-6 py-4 border-t border-border flex justify-end gap-3 bg-card flex-shrink-0">
            <Button variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              onClick={handleSubmit}
              loading={createMutation.isPending}
              loadingText="Vinculando…"
            >
              Vincular Conta
            </Button>
          </div>
      </SheetContent>
    </Sheet>
  );
}
