import { useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { ExpandableSidePanel } from "./ExpandableSidePanel";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { cn } from "../ui/utils";
import type { PartyDTO } from "../services/deal.service";
import { dealService } from "../services/deal.service";
import type { ExtractedDocumentDTO, ExtractedFieldDTO } from "../services/document.service";
import { formatCpfCnpj, parseCpfCnpj, isValidCpfCnpj } from "../utils/masks";

type RowState = { accepted: boolean; value: string };

function tierChip(tier: string): { label: string; cls: string } {
  switch (tier) {
    case "high":
      return { label: "Alta confiança", cls: "bg-status-ok-soft text-status-ok" };
    case "medium":
      return { label: "Média confiança", cls: "bg-status-warning-soft text-status-warning" };
    default:
      return { label: "Baixa confiança", cls: "bg-status-critical-soft text-status-critical" };
  }
}

function pct(c: number): string {
  return `${Math.round(Math.max(0, Math.min(1, c)) * 100)}%`;
}

/** Valor atual da party para o campo extraído, para destacar divergências. */
function currentPartyValue(party: PartyDTO | null, f: ExtractedFieldDTO): string {
  if (!party) return "";
  const target = f.target || `party.${f.name}`;
  switch (target) {
    case "party.name":
      return party.name ?? "";
    case "party.email":
      return party.email ?? "";
    case "party.phone":
      return party.phone ?? "";
    case "party.document":
      return party.document ?? "";
    case "party.birth_date":
      return party.birth_date ?? "";
    default: {
      const pfx = "party.custom_fields.";
      if (target.startsWith(pfx)) return party.custom_fields?.[target.slice(pfx.length)] ?? "";
      return party.custom_fields?.[f.name] ?? "";
    }
  }
}

function displayValue(f: ExtractedFieldDTO, raw: string): string {
  if (f.name === "document") return formatCpfCnpj(parseCpfCnpj(raw));
  return raw;
}

/**
 * ReviewExtractedDataDialog — operador revisa os dados identificados pela IA,
 * corrige divergências e valida (grava na party com origem "validated"). Campos
 * de alta confiança vêm pré-selecionados (já podem ter sido auto-aplicados).
 */
export function ReviewExtractedDataDialog({
  open,
  onOpenChange,
  dealId,
  party,
  extraction,
  documentId,
  onApplied,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dealId: string;
  party: PartyDTO | null;
  extraction: ExtractedDocumentDTO | null | undefined;
  documentId?: string;
  onApplied?: () => void;
}) {
  const fields = useMemo(
    () => (extraction?.fields ?? []).filter((f) => f.value && f.value.trim() !== ""),
    [extraction],
  );
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const init: Record<string, RowState> = {};
    for (const f of fields) {
      init[f.name] = { accepted: f.tier === "high" && f.validation_status !== "invalid", value: f.value };
    }
    setRows(init);
    setSaving(false);
  }, [open, fields]);

  const setRow = (name: string, patch: Partial<RowState>) =>
    setRows((prev) => ({ ...prev, [name]: { ...prev[name], ...patch } }));

  const acceptHighConfidence = () =>
    setRows((prev) => {
      const next = { ...prev };
      for (const f of fields) {
        if (f.tier === "high" && f.validation_status !== "invalid") {
          next[f.name] = { ...next[f.name], accepted: true };
        }
      }
      return next;
    });

  const acceptedCount = fields.filter((f) => rows[f.name]?.accepted).length;
  const canSubmit = !!party && acceptedCount > 0 && !saving;

  const apply = async () => {
    if (!party) return;
    const payloadFields = fields
      .filter((f) => rows[f.name]?.accepted)
      .map((f) => ({
        name: f.name,
        target: f.target,
        value: (rows[f.name]?.value ?? "").trim(),
        confidence: f.confidence,
      }))
      .filter((f) => f.value !== "");
    if (payloadFields.length === 0) return;
    setSaving(true);
    try {
      await dealService.applyExtractedFields(dealId, party.id, { document_id: documentId, fields: payloadFields });
      onApplied?.();
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ExpandableSidePanel
      open={open}
      onClose={() => onOpenChange(false)}
      defaultSize="lg"
      expandedSize="2xl"
      zIndex={60}
      renderHeader={({ expandButton, closeButton }) => (
        <div className="flex-none px-6 py-5 border-b border-border bg-card">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-primary-50 text-primary-600 flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-foreground">Revisar dados identificados pela IA</h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Confira os campos extraídos do documento, corrija divergências e valide para gravar na parte.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {expandButton}
              {closeButton}
            </div>
          </div>
        </div>
      )}
    >
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
        {fields.length === 0 && (
          <p className="text-sm text-muted-foreground">Nenhum campo foi identificado neste documento.</p>
        )}

        {fields.map((f) => {
          const chip = tierChip(f.tier);
          const current = currentPartyValue(party, f);
          const row = rows[f.name] ?? { accepted: false, value: f.value };
          const diverges = current.trim() !== "" && current.trim() !== row.value.trim();
          const invalidDoc = f.name === "document" && row.value.trim() !== "" && !isValidCpfCnpj(row.value);
          return (
            <div
              key={f.name}
              className={cn(
                "rounded-xl border bg-card p-4 space-y-3",
                row.accepted ? "border-primary-300" : "border-border",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-primary-500"
                      checked={row.accepted}
                      onChange={(e) => setRow(f.name, { accepted: e.target.checked })}
                    />
                    <Label className="cursor-pointer">{f.label || f.name}</Label>
                  </label>
                </div>
                <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap", chip.cls)}>
                  {chip.label} · {pct(f.confidence)}
                </span>
              </div>

              {current.trim() !== "" && (
                <p className="text-xs text-muted-foreground">
                  Atual: <span className={cn(diverges && "text-status-warning font-medium")}>{current}</span>
                  {diverges && <span className="ml-1 text-status-warning">(divergente)</span>}
                </p>
              )}

              <Input
                value={f.name === "document" ? formatCpfCnpj(parseCpfCnpj(row.value)) : row.value}
                onChange={(e) =>
                  setRow(f.name, {
                    value: f.name === "document" ? parseCpfCnpj(e.target.value) : e.target.value,
                  })
                }
                placeholder="Valor identificado"
              />
              {invalidDoc && <p className="text-xs text-status-critical">CPF/CNPJ inválido.</p>}
              {f.validation_status === "invalid" && f.validation_message && (
                <p className="text-xs text-status-critical">{f.validation_message}</p>
              )}
              {f.evidence && <p className="text-[11px] text-muted-foreground/80 italic truncate">“{f.evidence}”</p>}
            </div>
          );
        })}
      </div>

      <div className="flex-none px-6 py-4 border-t border-border bg-card">
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" onClick={acceptHighConfidence} disabled={saving || fields.length === 0}>
            Validar todos de alta confiança
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button disabled={!canSubmit} onClick={apply}>
              {saving ? "Aplicando..." : `Aplicar (${acceptedCount})`}
            </Button>
          </div>
        </div>
      </div>
    </ExpandableSidePanel>
  );
}
