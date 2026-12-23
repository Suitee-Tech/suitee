import { useEffect, useState } from "react";
import { ReceiptText, Save } from "lucide-react";
import { toast } from "sonner";
import type { Contract } from "../contracts/types";
import { contractService } from "../services/contract.service";
import { extractApiErrorMessage } from "../services/errorToast";
import { Can } from "../../lib/permissions/Can";
import { Button } from "../ui/button";
import { NativeSelect } from "../ui/native-select";

export const RENTAL_FISCAL_CODE_OPTIONS = [
  { value: "", label: "Não classificado" },
  { value: "99.03.01", label: "99.03.01 · Locação de bens imóveis" },
  { value: "99.03.02", label: "99.03.02 · Cessão onerosa de bens imóveis" },
  { value: "99.03.03", label: "99.03.03 · Arrendamento de bens imóveis" },
  { value: "99.03.04", label: "99.03.04 · Servidão, cessão de uso ou de espaço (sem ISSQN)" },
  { value: "99.03.05", label: "99.03.05 · Permissão de uso ou direito de passagem" },
] as const;

export function RentalFiscalClassificationCard({
  contract,
  onUpdated,
}: {
  contract: Contract;
  onUpdated: (next: Contract) => void;
}) {
  const [code, setCode] = useState(contract.rental_fiscal_code ?? "");
  const [hasMixed, setHasMixed] = useState(Boolean(contract.has_mixed_issqn_service));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setCode(contract.rental_fiscal_code ?? "");
    setHasMixed(Boolean(contract.has_mixed_issqn_service));
  }, [contract.id, contract.rental_fiscal_code, contract.has_mixed_issqn_service]);

  const dirty =
    code !== (contract.rental_fiscal_code ?? "") ||
    hasMixed !== Boolean(contract.has_mixed_issqn_service);

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await contractService.updateFiscalClassification(contract.id, {
        rental_fiscal_code: code,
        has_mixed_issqn_service: hasMixed,
      });
      onUpdated(updated);
      toast.success("Classificação fiscal salva.");
    } catch (err) {
      toast.error(extractApiErrorMessage(err, "Não foi possível salvar a classificação fiscal."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-card rounded-xl border border-border p-6 shadow-sm space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-foreground flex items-center gap-2">
            <ReceiptText className="w-4 h-4 text-primary shrink-0" />
            Classificação Fiscal (NFS-e 2027)
          </h3>
          <p className="text-xs text-muted-foreground mt-1">
            Tabela nacional Grupo 99.03 (não destaca ISSQN · Ato Conjunto RFB/CGIBS nº 7/2026). Não altera o documento assinado.
          </p>
        </div>
        {contract.rental_fiscal_code ? (
          <span className="shrink-0 rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 font-mono text-micro font-bold text-primary">
            {contract.rental_fiscal_code}
          </span>
        ) : (
          <span className="shrink-0 rounded-md border border-status-warning/30 bg-status-warning-soft px-2 py-0.5 text-micro font-bold text-status-warning">
            Pendente
          </span>
        )}
      </div>

      <div className="space-y-3">
        <div>
          <label htmlFor={`fiscal-code-${contract.id}`} className="block text-xs font-semibold text-foreground mb-1">
            Código de Tributação Nacional (cTribNac)
          </label>
          <NativeSelect
            id={`fiscal-code-${contract.id}`}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="w-full"
          >
            {RENTAL_FISCAL_CODE_OPTIONS.map((opt) => (
              <option key={opt.value || "empty"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </NativeSelect>
        </div>

        <label className="flex items-start gap-2.5 text-xs text-foreground cursor-pointer select-none">
          <input
            type="checkbox"
            checked={hasMixed}
            onChange={(e) => setHasMixed(e.target.checked)}
            className="mt-0.5 rounded border-border text-primary focus:ring-primary/50"
          />
          <span>
            Este contrato mistura locação com serviço sujeito a ISSQN no mesmo valor (exige revisão do contador para separar itens).
          </span>
        </label>
      </div>

      <Can permission="contracts:write">
        <div className="flex justify-end pt-1">
          <Button size="sm" disabled={!dirty} loading={saving} loadingText="Salvando..." onClick={handleSave}>
            <Save className="w-3.5 h-3.5" />
            Salvar classificação
          </Button>
        </div>
      </Can>
    </div>
  );
}
