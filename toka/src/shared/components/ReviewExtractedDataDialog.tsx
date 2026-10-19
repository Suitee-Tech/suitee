import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Sparkles,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { cn } from "../ui/utils";
import type { PartyDTO } from "../services/deal.service";
import { dealService } from "../services/deal.service";
import type { DocumentDTO, ExtractedDocumentDTO, ExtractedFieldDTO } from "../services/document.service";
import { formatCpfCnpj, parseCpfCnpj } from "../utils/masks";
import { DocumentInlinePreview } from "./review/DocumentInlinePreview";
import {
  currentPartyValue,
  fieldDiverges,
  isCpfCnpjField,
  isFieldInvalid,
} from "./review/review-utils";

type Decision = "pending" | "apply" | "keep" | "ignore";
type RowState = { decision: Decision; value: string };
type ReviewFilter = "all" | "divergences" | "low" | "high" | "missing";

function tierChip(tier: string): { label: string; cls: string } {
  switch (tier) {
    case "high":
      return { label: "Alta", cls: "bg-status-ok-soft text-status-ok" };
    case "medium":
      return { label: "Média", cls: "bg-status-warning-soft text-status-warning" };
    default:
      return { label: "Baixa", cls: "bg-status-critical-soft text-status-critical" };
  }
}

function pct(confidence: number): string {
  return `${Math.round(Math.max(0, Math.min(1, confidence)) * 100)}%`;
}

function decisionChip(decision: Decision): { label: string; cls: string } {
  switch (decision) {
    case "apply":
      return { label: "Aplicar", cls: "bg-primary/10 text-primary border-primary/20" };
    case "keep":
      return { label: "Manter atual", cls: "bg-muted text-muted-foreground border-border" };
    case "ignore":
      return { label: "Ignorado", cls: "bg-muted/60 text-muted-foreground/80 border-border" };
    default:
      return { label: "Pendente", cls: "bg-status-warning-soft text-status-warning border-status-warning/20" };
  }
}

/**
 * Workspace de revisão de OCR.
 *
 * Fase 1: documento ao lado, grupos por risco, decisão campo a campo,
 * "manter atual" explícito e apply preservando o endpoint atual.
 */
export function ReviewExtractedDataDialog({
  open,
  onOpenChange,
  dealId,
  party,
  document,
  extraction,
  onApplied,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dealId: string;
  party: PartyDTO | null;
  document: DocumentDTO | null;
  extraction: ExtractedDocumentDTO | null | undefined;
  onApplied?: () => void;
}) {
  const fields = useMemo(() => extraction?.fields ?? [], [extraction]);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [filter, setFilter] = useState<ReviewFilter>("all");
  const [highExpanded, setHighExpanded] = useState(false);
  const [activeField, setActiveField] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    if (!open) return;
    const initial: Record<string, RowState> = {};
    for (const field of fields) {
      const value = field.value ?? "";
      const invalid = isFieldInvalid(field, value);
      const diverges = fieldDiverges(party, field, value);
      const autoApply = field.tier === "high" && !invalid && !diverges && value.trim() !== "";
      initial[field.name] = { decision: autoApply ? "apply" : "pending", value };
    }
    setRows(initial);
    setFilter("all");
    setHighExpanded(false);
    setActiveField(fields.find((field) => field.evidence)?.name ?? fields[0]?.name ?? null);
    setSaving(false);
    setSaveError("");
  }, [open, document?.id, fields, party]);

  const updateRow = (name: string, patch: Partial<RowState>) => {
    setRows((prev) => {
      const current = prev[name] ?? { decision: "pending", value: "" };
      return { ...prev, [name]: { ...current, ...patch } };
    });
  };

  const setDecision = (name: string, decision: Decision) => updateRow(name, { decision });
  const setValue = (name: string, value: string) => updateRow(name, { value, decision: "apply" });
  const applyExtractedValue = (field: ExtractedFieldDTO) =>
    updateRow(field.name, { value: field.value ?? "", decision: "apply" });

  const rowFor = (field: ExtractedFieldDTO): RowState =>
    rows[field.name] ?? { decision: "pending", value: field.value ?? "" };
  const valueFor = (field: ExtractedFieldDTO): string => rowFor(field).value;

  const divergences = fields.filter((field) => {
    const value = valueFor(field);
    return value.trim() !== "" && fieldDiverges(party, field, value);
  });
  const missing = fields.filter((field) => valueFor(field).trim() === "");
  const low = fields.filter((field) => {
    const value = valueFor(field);
    if (value.trim() === "" || fieldDiverges(party, field, value)) return false;
    return field.tier !== "high" || isFieldInvalid(field, value);
  });
  const high = fields.filter((field) => {
    const value = valueFor(field);
    if (value.trim() === "" || fieldDiverges(party, field, value)) return false;
    return field.tier === "high" && !isFieldInvalid(field, value);
  });

  const selected = fields.filter((field) => {
    const row = rows[field.name];
    if (!row || row.decision !== "apply") return false;
    return row.value.trim() !== "" && !isFieldInvalid(field, row.value);
  });
  const selectedInvalid = fields.filter((field) => {
    const row = rows[field.name];
    return row?.decision === "apply" && row.value.trim() !== "" && isFieldInvalid(field, row.value);
  });
  const pending = fields.filter((field) => rowFor(field).decision === "pending").length;
  const overall = Math.round(Math.max(0, Math.min(1, extraction?.overall_confidence ?? 0)) * 100);
  const totalForBar = fields.length || 1;
  const segWidth = (count: number) => `${Math.round((count / totalForBar) * 100)}%`;
  const canApply = !!party && selected.length > 0 && !saving;

  const active =
    fields.find((field) => field.name === activeField) ??
    fields.find((field) => field.evidence) ??
    fields[0];

  const acceptHighConfidence = () => {
    setRows((prev) => {
      const next = { ...prev };
      for (const field of high) {
        const current = next[field.name] ?? { decision: "pending" as Decision, value: field.value ?? "" };
        next[field.name] = { ...current, decision: "apply" };
      }
      return next;
    });
  };

  const apply = async () => {
    if (!party || selected.length === 0 || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      await dealService.applyExtractedFields(dealId, party.id, {
        document_id: document?.id,
        fields: selected.map((field) => ({
          name: field.name,
          target: field.target,
          value: rowFor(field).value.trim(),
          confidence: field.confidence,
        })),
      });
      onApplied?.();
      onOpenChange(false);
    } catch {
      setSaveError("Não foi possível aplicar os campos. Tente novamente.");
    } finally {
      setSaving(false);
    }
  };

  const renderField = (field: ExtractedFieldDTO) => {
    const row = rowFor(field);
    const value = row.value;
    const current = currentPartyValue(party, field);
    const diverges = value.trim() !== "" && fieldDiverges(party, field, value);
    const invalid = isFieldInvalid(field, value);
    const tier = tierChip(field.tier);
    const decision = decisionChip(row.decision);
    const cpfField = isCpfCnpjField(field);
    const displayValue = cpfField ? formatCpfCnpj(parseCpfCnpj(value)) : value;
    const displayCurrent = cpfField ? formatCpfCnpj(parseCpfCnpj(current)) : current;

    return (
      <article
        key={field.name}
        className={cn(
          "rounded-xl border bg-card p-3 shadow-sm transition-colors",
          diverges
            ? "border-status-warning/40"
            : invalid
              ? "border-status-critical/40"
              : "border-border",
          row.decision === "ignore" && "opacity-70",
        )}
      >
        <div className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 accent-primary"
            checked={row.decision === "apply"}
            onChange={(event) =>
              setDecision(field.name, event.target.checked ? "apply" : "pending")
            }
            onFocus={() => setActiveField(field.name)}
            aria-label={`Aplicar ${field.label || field.name}`}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-bold text-foreground">{field.label || field.name}</span>
              <span className="rounded-full border border-border bg-muted/50 px-1.5 py-0.5 text-micro font-bold uppercase tracking-wide text-muted-foreground">
                OCR
              </span>
              <span className={cn("rounded-full px-1.5 py-0.5 text-micro font-bold", tier.cls)}>
                {tier.label} · {pct(field.confidence)}
              </span>
              {diverges && (
                <span className="rounded-full bg-status-warning-soft px-1.5 py-0.5 text-micro font-bold text-status-warning">
                  Divergente
                </span>
              )}
              <span className={cn("rounded-full border px-1.5 py-0.5 text-micro font-bold", decision.cls)}>
                {decision.label}
              </span>
            </div>

            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div className="min-w-0">
                <span className="mb-1 block text-micro font-bold uppercase tracking-wide text-muted-foreground">
                  Valor extraído
                </span>
                <Input
                  value={displayValue}
                  onChange={(event) =>
                    setValue(
                      field.name,
                      cpfField ? parseCpfCnpj(event.target.value) : event.target.value,
                    )
                  }
                  onFocus={() => setActiveField(field.name)}
                  aria-label={`Valor extraído de ${field.label || field.name}`}
                  className="h-9 text-sm"
                />
              </div>
              <div className="min-w-0">
                <span className="mb-1 block text-micro font-bold uppercase tracking-wide text-muted-foreground">
                  Atual na parte
                </span>
                <div
                  className={cn(
                    "flex h-9 items-center rounded-md border px-2 text-sm",
                    diverges
                      ? "border-status-warning/40 bg-status-warning-soft/40 text-status-warning"
                      : "border-dashed border-border bg-muted/30 text-muted-foreground",
                  )}
                  title={displayCurrent}
                >
                  <span className="truncate">{displayCurrent || "Não informado"}</span>
                </div>
              </div>
            </div>

            {invalid && (
              <p className="mt-1 text-caption font-medium text-status-critical">
                {cpfField
                  ? "CPF/CNPJ inválido. Corrija o valor ou mantenha o atual."
                  : field.validation_message || "Valor inválido."}
              </p>
            )}
            {!invalid && field.validation_status === "invalid" && (
              <p className="mt-1 text-caption font-medium text-status-warning">
                A validação original deste campo falhou. Revise antes de aplicar.
              </p>
            )}

            {field.evidence && (
              <p className="mt-1 line-clamp-2 text-caption italic text-muted-foreground">
                “{field.evidence}”
              </p>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 border-primary/30 bg-primary/5 px-2 text-caption text-primary hover:bg-primary/10"
                disabled={!field.value?.trim()}
                onClick={() => applyExtractedValue(field)}
                onFocus={() => setActiveField(field.name)}
              >
                Usar OCR
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2 text-caption"
                onClick={() => setDecision(field.name, "keep")}
                onFocus={() => setActiveField(field.name)}
              >
                Manter atual
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-caption text-muted-foreground"
                onClick={() => setDecision(field.name, "ignore")}
                onFocus={() => setActiveField(field.name)}
              >
                Ignorar
              </Button>
            </div>
          </div>
        </div>
      </article>
    );
  };

  const renderGroup = (
    key: Exclude<ReviewFilter, "all" | "high">,
    title: string,
    items: ExtractedFieldDTO[],
    emptyText: string,
    icon?: ReactNode,
  ) => {
    if (items.length === 0 && filter !== key) return null;
    return (
      <section>
        <div className="mb-2 flex items-center gap-1.5">
          {icon}
          <h3 className="text-caption font-bold uppercase tracking-wide text-foreground">{title}</h3>
          <span className="text-micro text-muted-foreground">{items.length}</span>
          <span className="h-px flex-1 bg-border" />
        </div>
        {items.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
            {emptyText}
          </p>
        ) : (
          <div className="space-y-2">{items.map((field) => renderField(field))}</div>
        )}
      </section>
    );
  };

  const filters: Array<{ key: ReviewFilter; label: string; count: number }> = [
    { key: "all", label: "Todos", count: fields.length },
    { key: "divergences", label: "Divergências", count: divergences.length },
    { key: "low", label: "Baixa confiança", count: low.length },
    { key: "high", label: "Alta confiança", count: high.length },
    { key: "missing", label: "Não identificados", count: missing.length },
  ];

  const showHigh = filter === "high" || highExpanded;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(94vh,920px)] w-[min(1280px,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
      >
        <header className="flex flex-none items-start justify-between gap-3 border-b border-border bg-card px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base font-bold text-foreground">Revisão de dados</DialogTitle>
              <DialogDescription className="mt-0.5 truncate text-xs text-muted-foreground">
                {document?.name || "Documento"} · {party?.name || "Parte não identificada"}
              </DialogDescription>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="hidden rounded-full bg-status-ok-soft px-2 py-1 text-micro font-bold text-status-ok sm:inline">
              OCR concluído
            </span>
            <span className="hidden rounded-full border border-border bg-card px-2 py-1 text-micro font-bold text-muted-foreground sm:inline">
              {overall}% confiança
            </span>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Fechar revisão"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,42%)_minmax(0,58%)]">
          <aside className="hidden min-h-0 flex-col border-r border-border bg-muted/20 lg:flex">
            <div className="min-h-0 flex-1">
              <DocumentInlinePreview document={document} />
            </div>
            <div className="flex-none border-t border-border bg-card p-3">
              <div className="flex items-center gap-1.5 text-micro font-bold uppercase tracking-wide text-muted-foreground">
                <Sparkles className="h-3 w-3" /> Evidência do campo
              </div>
              {active ? (
                <>
                  <p className="mt-1 line-clamp-2 text-xs italic text-foreground">
                    “{active.evidence || "Sem trecho de evidência para este campo."}”
                  </p>
                  <p className="mt-1 text-micro text-muted-foreground">
                    {active.label || active.name} · {pct(active.confidence)}
                  </p>
                </>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">Nenhum campo para revisar.</p>
              )}
            </div>
          </aside>

          <section className="flex min-h-0 flex-col">
            <div className="flex-none border-b border-border bg-card px-4 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-foreground">Campos para revisar</h2>
                  <p className="mt-0.5 text-caption text-muted-foreground">
                    {fields.length} campos · {divergences.length} divergências · {low.length} baixa confiança
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-lg font-bold leading-none text-primary">{overall}%</div>
                  <div className="mt-0.5 text-micro uppercase tracking-wide text-muted-foreground">confiança</div>
                </div>
              </div>

              <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-muted">
                <span className="bg-status-warning" style={{ width: segWidth(divergences.length) }} />
                <span className="bg-status-critical" style={{ width: segWidth(low.length) }} />
                <span className="bg-status-ok" style={{ width: segWidth(high.length) }} />
                <span className="bg-border" style={{ width: segWidth(missing.length) }} />
              </div>

              <div className="mt-2 flex gap-1 overflow-x-auto pb-0.5">
                {filters.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setFilter(item.key)}
                    className={cn(
                      "shrink-0 rounded-md border px-2 py-1 text-micro font-semibold transition-colors",
                      filter === item.key
                        ? "border-primary/20 bg-primary/10 text-primary"
                        : "border-transparent text-muted-foreground hover:bg-muted",
                    )}
                    aria-pressed={filter === item.key}
                  >
                    {item.label} <span className="opacity-60">{item.count}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              {!party && (
                <div className="mb-3 flex items-start gap-2 rounded-lg border border-status-critical/30 bg-status-critical-soft/40 p-2.5 text-caption text-status-critical">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Parte não identificada. Não é possível aplicar os campos; feche e vincule a parte antes de revisar.
                </div>
              )}

              {fields.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                  Nenhum campo foi identificado neste documento.
                </p>
              ) : (
                <div className="space-y-4">
                  {renderGroup(
                    "divergences",
                    "Divergências",
                    divergences,
                    "Nenhuma divergência entre OCR e o valor atual.",
                    <AlertTriangle className="h-3.5 w-3.5 text-status-warning" />,
                  )}
                  {renderGroup("low", "Baixa confiança", low, "Nenhum campo de baixa confiança.")}
                  {(high.length > 0 || filter === "high") && (
                    <section>
                      <div className="mb-2 flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-status-ok" />
                        <h3 className="text-caption font-bold uppercase tracking-wide text-foreground">Alta confiança</h3>
                        <span className="text-micro text-muted-foreground">{high.length}</span>
                        <span className="h-px flex-1 bg-border" />
                        <button
                          type="button"
                          onClick={() => setHighExpanded((value) => !value)}
                          className="flex items-center gap-0.5 text-micro font-semibold text-muted-foreground hover:text-foreground"
                          aria-expanded={showHigh}
                        >
                          {showHigh ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                          {showHigh ? "Recolher" : "Ver campos"}
                        </button>
                        <button
                          type="button"
                          onClick={acceptHighConfidence}
                          className="rounded-md border border-border px-2 py-1 text-micro font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          Aceitar todos
                        </button>
                      </div>
                      {high.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                          Nenhum campo de alta confiança.
                        </p>
                      ) : showHigh ? (
                        <div className="space-y-2">{high.map((field) => renderField(field))}</div>
                      ) : (
                        <p className="rounded-lg border border-border bg-card px-3 py-2 text-caption text-muted-foreground">
                          {high.length} campos sem divergência e com validação válida. Todos já vêm selecionados; use “Ver campos” para conferir.
                        </p>
                      )}
                    </section>
                  )}
                  {renderGroup("missing", "Não identificados", missing, "Nenhum campo ausente no documento.")}
                </div>
              )}
            </div>

            <footer className="flex flex-none flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-4 py-3">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">
                  <b className="text-foreground">{selected.length}</b> de {fields.length} campos selecionados
                </p>
                {pending > 0 && (
                  <p className="text-micro text-status-warning">{pending} campo(s) ainda sem decisão</p>
                )}
                {selectedInvalid.length > 0 && (
                  <p className="text-micro text-status-critical">
                    {selectedInvalid.length} inválido(s) não serão aplicados
                  </p>
                )}
                {saveError && <p className="text-micro text-status-critical">{saveError}</p>}
              </div>
              <div className="flex shrink-0 gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={saving}>
                  Cancelar
                </Button>
                <Button type="button" size="sm" disabled={!canApply} onClick={() => void apply()}>
                  {saving ? "Aplicando..." : `Aplicar ${selected.length} campos`}
                </Button>
              </div>
            </footer>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
