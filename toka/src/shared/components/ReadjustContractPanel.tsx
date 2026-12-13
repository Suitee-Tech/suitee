import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Loader2, RefreshCw, TrendingUp } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";

import type { Contract } from "../contracts/types";
import {
  contractService,
  type ReadjustContractRequest,
  type ReadjustIndexQuote,
} from "../services/contract.service";
import { formatDateISOBRT, formatISODateBR } from "../utils/format";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { MoneyInput } from "../ui/money-input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../ui/sheet";
import { NativeSelect } from "../ui/native-select";

/**
 * Painel lateral de reajuste do contrato.
 *
 * Substitui o modal que aplicava o reajuste direto no clique: é uma alteração de
 * valor com efeito financeiro em cobranças já emitidas, e não havia nenhuma
 * etapa de confirmação — o operador só descobria o efeito depois de aplicar.
 * Aqui o formulário fica no painel (padrão do app) e o AlertDialog é usado
 * apenas para confirmar a decisão.
 */
interface ReadjustContractPanelProps {
  open: boolean;
  onClose: () => void;
  contract: Contract;
  onCompleted?: (updated: Contract) => void;
}

const formatCurrency = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value || 0);

export const READJUST_INDEX_OPTIONS = ["IGPM", "IPCA", "INPC", "INCC", "IGP-DI", "IPC-FIPE", "OUTROS"] as const;
const MANUAL_ONLY_INDICES = new Set(["OUTROS", "MANUAL", "FIXED"]);

function normalizeReadjustIndexName(raw?: string | null): string {
  const upper = (raw || "").trim().toUpperCase();
  if (!upper) return "IGPM";
  if (upper === "IGP-M") return "IGPM";
  if (upper === "IGPDI") return "IGP-DI";
  if (upper === "IPCFIPE") return "IPC-FIPE";
  return upper;
}

function formatDecimalBR(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

function formatQuoteWindow(start?: string, end?: string): string {
  if (!start || !end) return "";
  const fmtMonth = (ym: string) => {
    const [y, m] = ym.split("-");
    return m && y ? `${m}/${y}` : ym;
  };
  return ` · ${fmtMonth(start)}–${fmtMonth(end)}`;
}

function sanitizeSignedDecimal(raw: string): string {
  const trimmed = raw.replace(/\s+/g, "");
  const neg = trimmed.startsWith("-") ? "-" : "";
  const unsigned = trimmed.replace(/-/g, "").replace(/[^\d.,]/g, "");
  const sepIdx = unsigned.search(/[.,]/);
  if (sepIdx === -1) return neg + unsigned;
  const intPart = unsigned.slice(0, sepIdx);
  const sepChar = unsigned[sepIdx];
  const fracPart = unsigned.slice(sepIdx + 1).replace(/[.,]/g, "");
  return `${neg}${intPart}${sepChar}${fracPart}`;
}

function parseSignedDecimal(raw: string): number | undefined {
  const s = raw.trim();
  if (!s || s === "-" || s === "." || s === "," || s === "-." || s === "-,") return undefined;
  const normalized = s.replace(",", ".");
  const n = Number.parseFloat(normalized);
  return Number.isFinite(n) ? n : undefined;
}

function initialReadjustDates(nextAdjustment?: string | null): { effectiveFrom: string; nextDate: string } {
  const datePrefixMatch = typeof nextAdjustment === "string" ? nextAdjustment.trim().match(/^(\d{4}-\d{2}-\d{2})/) : null;
  if (datePrefixMatch) {
    const effectiveFrom = datePrefixMatch[1];
    const [y, m, d] = effectiveFrom.split("-").map(Number);
    const nextDate = new Date(Date.UTC(y + 1, m - 1, d)).toISOString().slice(0, 10);
    return { effectiveFrom, nextDate };
  }
  const scheduled = nextAdjustment ? new Date(nextAdjustment) : null;
  if (scheduled && !Number.isNaN(scheduled.getTime())) {
    const effectiveFrom = scheduled.toISOString().slice(0, 10);
    const nextDate = new Date(
      Date.UTC(scheduled.getUTCFullYear() + 1, scheduled.getUTCMonth(), scheduled.getUTCDate()),
    )
      .toISOString()
      .slice(0, 10);
    return { effectiveFrom, nextDate };
  }
  const effectiveFrom = formatDateISOBRT();
  const [y, m, d] = effectiveFrom.split("-").map(Number);
  const nextDate = new Date(Date.UTC(y + 1, m - 1, d)).toISOString().slice(0, 10);
  return { effectiveFrom, nextDate };
}

export function ReadjustContractPanel({ open, onClose, contract, onCompleted }: ReadjustContractPanelProps) {
  const currentValue = Math.round((contract.value || 0) * 100) / 100;
  // `adjust_index` é o campo usado pelo gerador de contrato; `index` é o legado.
  const indexFromContract = normalizeReadjustIndexName(contract.adjust_index || contract.index);
  const indexOptions = useMemo(() => {
    const base: string[] = [...READJUST_INDEX_OPTIONS];
    if (indexFromContract && !base.includes(indexFromContract)) {
      base.unshift(indexFromContract);
    }
    return base;
  }, [indexFromContract]);

  const [mode, setMode] = useState<"index" | "value">("index");
  const [indexName, setIndexName] = useState(indexFromContract);
  const [indexInput, setIndexInput] = useState("");
  const [pctDirty, setPctDirty] = useState(false);
  const pctDirtyRef = useRef(false);
  const [indexQuote, setIndexQuote] = useState<ReadjustIndexQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteLookupSeq, setQuoteLookupSeq] = useState(0);
  const fetchedQuoteKeyRef = useRef<string>("");
  const [newValue, setNewValue] = useState<number | undefined>(undefined);
  const [valueDirty, setValueDirty] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState<string>(() => initialReadjustDates(contract.next_adjustment).effectiveFrom);
  const [nextAdjustment, setNextAdjustment] = useState<string>(() => initialReadjustDates(contract.next_adjustment).nextDate);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const setPctDirtySynced = (dirty: boolean) => {
    pctDirtyRef.current = dirty;
    setPctDirty(dirty);
  };

  useEffect(() => {
    if (!open) return;
    setMode("index");
    setIndexName(indexFromContract);
    setIndexInput("");
    setPctDirtySynced(false);
    setIndexQuote(null);
    fetchedQuoteKeyRef.current = "";
    setQuoteLoading(false);
    setNewValue(undefined);
    setValueDirty(false);
    const { effectiveFrom: nextEffective, nextDate } = initialReadjustDates(contract.next_adjustment);
    setEffectiveFrom(nextEffective);
    setNextAdjustment(nextDate);
    setNote("");
    setConfirmOpen(false);
  }, [open, indexFromContract, currentValue, contract.next_adjustment]);

  useEffect(() => {
    if (!open) {
      fetchedQuoteKeyRef.current = "";
      return;
    }
    if (mode !== "index") return;
    const targetIndex = normalizeReadjustIndexName(indexName);
    const lookupKey = `${contract.id}:${targetIndex}:${quoteLookupSeq}`;
    if (fetchedQuoteKeyRef.current === lookupKey) {
      return;
    }
    if (MANUAL_ONLY_INDICES.has(targetIndex)) {
      fetchedQuoteKeyRef.current = lookupKey;
      setQuoteLoading(false);
      setIndexQuote({
        index_name: targetIndex,
        supported: false,
        available: false,
        source: "MANUAL",
        message: "Índice sem série automática — informe o percentual manualmente.",
      });
      return;
    }

    let cancelled = false;
    setQuoteLoading(true);
    setIndexQuote(null);

    Promise.resolve(contractService.getReadjustIndexQuote?.(contract.id, targetIndex))
      .then((quote) => {
        if (cancelled || !quote) return;
        fetchedQuoteKeyRef.current = lookupKey;
        setIndexQuote(quote);
        if (
          quote.supported &&
          quote.available &&
          typeof quote.accumulated_12m_pct === "number" &&
          Number.isFinite(quote.accumulated_12m_pct) &&
          !pctDirtyRef.current
        ) {
          setIndexInput(formatDecimalBR(quote.accumulated_12m_pct));
        }
      })
      .catch(() => {
        if (cancelled) return;
        fetchedQuoteKeyRef.current = lookupKey;
        setIndexQuote({
          index_name: targetIndex,
          supported: true,
          available: false,
          source: "BCB_SGS",
          message: "Não foi possível consultar o BCB agora — informe o percentual manualmente.",
        });
      })
      .finally(() => {
        if (!cancelled) setQuoteLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, mode, contract.id, indexName, quoteLookupSeq]);

  const indexValue = useMemo(() => parseSignedDecimal(indexInput), [indexInput]);
  const roundedNewValue = useMemo(
    () => (newValue != null && Number.isFinite(newValue) ? Math.round(newValue * 100) / 100 : undefined),
    [newValue],
  );

  const hasPreviewValue = mode === "index" || roundedNewValue != null;
  const calculatedValue = useMemo(() => {
    if (mode === "value") return roundedNewValue ?? 0;
    if (indexValue == null) return currentValue;
    return Math.round(currentValue * (1 + indexValue / 100) * 100) / 100;
  }, [mode, roundedNewValue, currentValue, indexValue]);

  const delta = calculatedValue - currentValue;
  const deltaPct = currentValue > 0 ? (delta / currentValue) * 100 : 0;

  const pctError = useMemo(() => {
    if (mode !== "index") return undefined;
    if (pctDirty && (indexValue == null || indexValue === 0)) {
      return "Informe um percentual de reajuste diferente de zero.";
    }
    if (indexValue != null && indexValue !== 0 && calculatedValue <= 0) {
      return "Esse percentual resulta em um valor mensal menor ou igual a R$ 0,00.";
    }
    return undefined;
  }, [mode, pctDirty, indexValue, calculatedValue]);

  const isSameAsCurrentValue =
    mode === "value" &&
    roundedNewValue != null &&
    currentValue > 0 &&
    Math.round(roundedNewValue * 100) === Math.round(currentValue * 100);

  const valueError = useMemo(() => {
    if (mode !== "value") return undefined;
    if (valueDirty && (roundedNewValue == null || roundedNewValue <= 0)) {
      return "Informe um novo valor mensal maior que R$ 0,00.";
    }
    if (roundedNewValue != null && roundedNewValue <= 0) {
      return "Informe um novo valor mensal maior que R$ 0,00.";
    }
    if (isSameAsCurrentValue) {
      return "O novo valor mensal deve ser diferente do valor atual.";
    }
    return undefined;
  }, [mode, valueDirty, roundedNewValue, isSameAsCurrentValue]);

  const effectiveFromError = !effectiveFrom ? "Informe a data de vigência." : undefined;
  const nextAdjustmentError = !nextAdjustment
    ? "Informe a data do próximo reajuste."
    : effectiveFrom && nextAdjustment <= effectiveFrom
      ? "O próximo reajuste deve ser posterior à data de vigência."
      : undefined;

  const canSubmit = useMemo(() => {
    if (effectiveFromError || nextAdjustmentError) return false;
    if (mode === "index") {
      return indexValue != null && indexValue !== 0 && calculatedValue > 0;
    }
    return roundedNewValue != null && roundedNewValue > 0 && !isSameAsCurrentValue;
  }, [effectiveFromError, nextAdjustmentError, mode, indexValue, calculatedValue, roundedNewValue, isSameAsCurrentValue]);

  const applyReadjust = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const req: ReadjustContractRequest = {
        index_name: indexName,
        effective_from: `${effectiveFrom}T00:00:00Z`,
        next_adjustment: nextAdjustment,
        note: note.trim() || undefined,
      };
      if (mode === "value") req.new_value = roundedNewValue;
      else req.index_value = indexValue ?? 0;

      const updated = await contractService.readjust(contract.id, req);
      toast.success(`Contrato reajustado. Novo valor: ${formatCurrency(calculatedValue)}.`);
      onCompleted?.(updated);
      setConfirmOpen(false);
      onClose();
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(message || "Erro ao reajustar contrato.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={(next: boolean) => { if (!next && !submitting) onClose(); }}>
        <SheetContent side="right" expandable className="w-full gap-0 overflow-hidden p-0 sm:max-w-lg">
          <div className="flex items-start gap-3 border-b border-border px-6 py-4 pr-14">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-50">
              <TrendingUp className="h-5 w-5 text-primary-600" />
            </div>
            <div className="min-w-0 flex-1">
              <SheetTitle className="text-xl font-bold text-foreground">Reajustar contrato</SheetTitle>
              <SheetDescription className="mt-1">
                Aplica o índice ou o valor novo ao contrato e recalcula as cobranças em aberto a partir da vigência.
              </SheetDescription>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
            <div className="flex items-center justify-between rounded-xl border border-border bg-muted px-4 py-3">
              <div>
                <p className="text-xs text-muted-foreground">Valor atual</p>
                <p className="text-lg font-bold text-foreground">{formatCurrency(currentValue)}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-muted-foreground">Novo valor</p>
                {hasPreviewValue ? (
                  <>
                    <p className={clsx("text-lg font-bold", delta === 0 ? "text-muted-foreground" : "text-primary-600")}>
                      {formatCurrency(calculatedValue)}
                    </p>
                    <p
                      className={clsx(
                        "text-xs font-medium",
                        delta > 0 ? "text-status-warning" : delta < 0 ? "text-status-info" : "text-muted-foreground",
                      )}
                    >
                      {delta >= 0 ? "+" : ""}
                      {formatCurrency(delta)} ({deltaPct.toFixed(2)}%)
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-lg font-bold text-muted-foreground">—</p>
                    <p className="text-xs text-muted-foreground">Informe o novo valor</p>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-border bg-muted p-1">
              {(
                [
                  { id: "index", label: "Por índice" },
                  { id: "value", label: "Valor direto" },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setMode(option.id)}
                  className={clsx(
                    "flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    mode === option.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>

            {mode === "index" ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="readjust-index" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-foreground">
                      Índice
                    </label>
                    <NativeSelect
                      id="readjust-index"
                      value={indexName}
                      onChange={(event) => {
                        setIndexName(event.target.value);
                        setPctDirtySynced(false);
                        setIndexInput("");
                      }}
                    >
                      {indexOptions.map((item) => (
                        <option key={item} value={item}>{item}</option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div>
                    <label htmlFor="readjust-pct" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-foreground">
                      % de reajuste
                    </label>
                    <div className="relative">
                      <input
                        id="readjust-pct"
                        type="text"
                        inputMode="decimal"
                        placeholder="0,00"
                        value={indexInput}
                        onChange={(event) => {
                          setPctDirtySynced(true);
                          setIndexInput(sanitizeSignedDecimal(event.target.value));
                        }}
                        aria-invalid={Boolean(pctError)}
                        aria-describedby={pctError ? "readjust-pct-error" : "readjust-pct-quote"}
                        className={clsx(
                          "h-10 w-full rounded-lg border bg-card px-3 pr-8 text-sm outline-none focus:ring-2",
                          pctError
                            ? "border-status-critical focus:ring-status-critical/30"
                            : "border-border focus:ring-primary-500",
                        )}
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                        %
                      </span>
                    </div>
                    {pctError && (
                      <p id="readjust-pct-error" role="alert" className="mt-1 text-xs font-medium text-status-critical">
                        {pctError}
                      </p>
                    )}
                  </div>
                </div>
                <div id="readjust-pct-quote" className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  {quoteLoading ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary-600" />
                      Consultando acumulado de 12 meses ({indexName}) no Banco Central…
                    </span>
                  ) : indexQuote?.supported && indexQuote.available && typeof indexQuote.accumulated_12m_pct === "number" ? (
                    <>
                      <span>
                        BCB SGS {indexQuote.series_code}
                        {formatQuoteWindow(indexQuote.reference_start, indexQuote.reference_end)}:{" "}
                        <strong className="text-foreground">
                          {formatDecimalBR(indexQuote.accumulated_12m_pct)}% em 12 meses
                        </strong>
                      </span>
                      {indexValue !== Math.round(indexQuote.accumulated_12m_pct * 100) / 100 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPctDirtySynced(false);
                            setIndexInput(formatDecimalBR(indexQuote.accumulated_12m_pct!));
                          }}
                          className="font-semibold text-primary-600 hover:underline"
                        >
                          Usar {formatDecimalBR(indexQuote.accumulated_12m_pct)}%
                        </button>
                      )}
                    </>
                  ) : indexQuote?.supported && !indexQuote.available ? (
                    <>
                      <span>{indexQuote.message || "BCB indisponível — informe o percentual manualmente."}</span>
                      <button
                        type="button"
                        onClick={() => setQuoteLookupSeq((s) => s + 1)}
                        className="inline-flex items-center gap-1 font-semibold text-primary-600 hover:underline"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Tentar novamente
                      </button>
                    </>
                  ) : indexQuote && !indexQuote.supported ? (
                    <span>{indexQuote.message}</span>
                  ) : null}
                </div>
              </div>
            ) : (
              <div>
                <label htmlFor="readjust-value" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-foreground">
                  Novo valor mensal
                </label>
                <MoneyInput
                  id="readjust-value"
                  withSymbol
                  fractionDigits={2}
                  placeholder="R$ 0,00"
                  value={newValue}
                  onChange={(val) => {
                    setValueDirty(true);
                    setNewValue(val);
                  }}
                  aria-invalid={Boolean(valueError)}
                  aria-describedby="readjust-value-feedback"
                  className={clsx(
                    "h-10 w-full rounded-lg border bg-card px-3 text-sm outline-none focus:ring-2",
                    valueError
                      ? "border-status-critical focus:ring-status-critical/30"
                      : "border-border focus:ring-primary-500",
                  )}
                />
                {valueError ? (
                  <p id="readjust-value-feedback" role="alert" className="mt-1 text-xs font-medium text-status-critical">
                    {valueError}
                  </p>
                ) : (
                  <p id="readjust-value-feedback" className="mt-1 text-xs text-muted-foreground">
                    Informe um valor maior que R$ 0,00 e diferente do valor atual ({formatCurrency(currentValue)}).
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="readjust-from" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-foreground">
                  Vigente a partir de
                </label>
                <input
                  id="readjust-from"
                  type="date"
                  value={effectiveFrom}
                  onChange={(event) => setEffectiveFrom(event.target.value)}
                  aria-invalid={Boolean(effectiveFromError)}
                  aria-describedby={effectiveFromError ? "readjust-from-error" : undefined}
                  className={clsx(
                    "h-10 w-full rounded-lg border bg-card px-3 text-sm outline-none focus:ring-2",
                    effectiveFromError
                      ? "border-status-critical focus:ring-status-critical/30"
                      : "border-border focus:ring-primary-500",
                  )}
                />
                {effectiveFromError && (
                  <p id="readjust-from-error" role="alert" className="mt-1 text-xs font-medium text-status-critical">
                    {effectiveFromError}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="readjust-next" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-foreground">
                  Próximo reajuste
                </label>
                <input
                  id="readjust-next"
                  type="date"
                  value={nextAdjustment}
                  onChange={(event) => setNextAdjustment(event.target.value)}
                  aria-invalid={Boolean(nextAdjustmentError)}
                  aria-describedby={nextAdjustmentError ? "readjust-next-error" : undefined}
                  className={clsx(
                    "h-10 w-full rounded-lg border bg-card px-3 text-sm outline-none focus:ring-2",
                    nextAdjustmentError
                      ? "border-status-critical focus:ring-status-critical/30"
                      : "border-border focus:ring-primary-500",
                  )}
                />
                {nextAdjustmentError && (
                  <p id="readjust-next-error" role="alert" className="mt-1 text-xs font-medium text-status-critical">
                    {nextAdjustmentError}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="readjust-note" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-foreground">
                Observação (opcional)
              </label>
              <textarea
                id="readjust-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                placeholder="Ex.: reajuste anual pelo IGP-M acumulado"
                className="w-full resize-none rounded-lg border border-border bg-muted px-3 py-2 text-sm outline-none focus:bg-card focus:ring-2 focus:ring-primary-500"
              />
            </div>

            {/*
              O aviso anterior dizia que cobranças já emitidas não são alteradas.
              Não é o que o financeiro faz: as PENDING com vencimento a partir da
              vigência SÃO recalculadas. Pagas e vencidas antes da vigência ficam
              intactas. Dizer o contrário escondia do operador o efeito real.
            */}
            <p className="rounded-xl border border-border bg-muted/60 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
              O reajuste altera o valor do contrato e <strong>recalcula as cobranças em aberto com vencimento a
              partir da vigência</strong>. Cobranças já pagas e as vencidas antes dessa data não mudam.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-border bg-muted/30 px-6 py-4">
            <Button variant="outline" onClick={onClose} disabled={submitting}>
              Cancelar
            </Button>
            <Button onClick={() => canSubmit && setConfirmOpen(true)} disabled={submitting || !canSubmit}>
              <TrendingUp className="h-4 w-4" />
              Revisar e aplicar
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {/* O AlertDialog existe só para a decisão: é alteração de valor com efeito
          em cobranças já emitidas, e o resumo precisa estar na frente do
          operador no momento do clique. */}
      <AlertDialog
        open={confirmOpen}
        onOpenChange={(next) => {
          if (!next && !submitting) setConfirmOpen(false);
        }}
      >
        <AlertDialogContent className="gap-4 sm:max-w-lg">
          <div className="flex items-start gap-4">
            <div className="shrink-0 rounded-xl bg-status-warning-soft p-3">
              <AlertTriangle className="h-6 w-6 text-status-warning" />
            </div>
            <div className="min-w-0 flex-1">
              <AlertDialogTitle className="text-lg font-bold text-foreground">
                Confirmar reajuste do contrato
              </AlertDialogTitle>
              <AlertDialogDescription className="mt-1">
                {mode === "index"
                  ? `Reajuste de ${formatDecimalBR(indexValue ?? 0)}% pelo índice ${indexName}.`
                  : "Reajuste por valor direto."}
              </AlertDialogDescription>
            </div>
          </div>

          <dl className="space-y-2 rounded-xl border border-border bg-muted px-4 py-3 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">Valor mensal</dt>
              <dd className="text-right font-medium text-foreground">
                {formatCurrency(currentValue)} <span className="text-muted-foreground">→</span>{" "}
                <strong className="text-primary-600">{formatCurrency(calculatedValue)}</strong>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">Variação</dt>
              <dd className={clsx("font-bold", delta > 0 ? "text-status-warning" : delta < 0 ? "text-status-info" : "text-muted-foreground")}>
                {delta >= 0 ? "+" : ""}
                {formatCurrency(delta)} ({deltaPct.toFixed(2)}%)
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">Vigência</dt>
              <dd className="font-medium text-foreground">
                {formatISODateBR(effectiveFrom)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">Próximo reajuste</dt>
              <dd className="font-medium text-foreground">
                {formatISODateBR(nextAdjustment)}
              </dd>
            </div>
          </dl>

          <p className="text-xs leading-relaxed text-muted-foreground">
            As cobranças <strong>em aberto com vencimento a partir da vigência serão recalculadas</strong> com o novo
            valor. Cobranças pagas e as vencidas antes dessa data permanecem como estão.
          </p>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>Voltar</AlertDialogCancel>
            <Button onClick={() => void applyReadjust()} disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <TrendingUp className="h-4 w-4" />}
              Aplicar reajuste
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
