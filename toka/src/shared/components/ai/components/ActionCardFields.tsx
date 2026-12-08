import { useEffect, useId, useMemo, useState } from "react";
import { addDays, format, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarDays, ChevronDown, Pencil, ShieldCheck, X } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "../../../ui/button";
import { Calendar } from "../../../ui/calendar";
import { CepInput } from "../../../ui/cep-input";
import { DocumentInput } from "../../../ui/document-input";
import { Input, inputClassNames } from "../../../ui/input";
import { MoneyInput } from "../../../ui/money-input";
import { PercentInput } from "../../../ui/percent-input";
import { PhoneInput } from "../../../ui/phone-input";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../../ui/select";
import { Switch } from "../../../ui/switch";
import { Textarea } from "../../../ui/textarea";
import { cn } from "../../../ui/utils";
import { formatLocalDateISO, parseLocalDateISO } from "../../calendar/AppointmentDateField";
import { parsePhoneBR } from "../../../utils/masks";
import {
  isCurrencyFieldKey,
  getSemanticSelectOptions,
  normalizeSemanticOptionValue,
  translateFieldLabelPtBR,
  translateStatusTokenPtBR,
} from "./chatConstants";
import {
  isCepFieldKey,
  isDateFieldKey,
  isDateTimeFieldKey,
  isDocumentFieldKey,
  isEmailFieldKey,
  isPercentFieldKey,
  isPhoneFieldKey,
  isTimeFieldKey,
  isUuidString,
  tryParseJsonStructure,
  type JsonSchemaProperty,
} from "./actionValidation";

function parseDateAndTime(raw: string): { dateIso: string; timeStr: string } {
  const trimmed = (raw || "").trim();
  if (!trimmed) return { dateIso: "", timeStr: "" };

  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/);
  if (isoMatch) {
    return { dateIso: isoMatch[1], timeStr: isoMatch[2] ?? "" };
  }
  const brMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    return { dateIso: `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`, timeStr: "" };
  }
  return { dateIso: "", timeStr: "" };
}

function buildCombinedDateValue(dateIso: string, timeStr: string, includeTime: boolean): string {
  if (!dateIso) return "";
  if (!includeTime) return dateIso;
  const hhmm = /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : "09:00";
  const offsetMin = -new Date().getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const offH = String(Math.floor(abs / 60)).padStart(2, "0");
  const offM = String(abs % 60).padStart(2, "0");
  return `${dateIso}T${hhmm}:00${sign}${offH}:${offM}`;
}

function ActionDateField({
  id,
  label,
  value,
  includeTime,
  hasError,
  errorId,
  onChange,
  onBlur,
}: {
  id: string;
  label: string;
  value: string;
  includeTime: boolean;
  hasError: boolean;
  errorId?: string;
  onChange: (nextVal: string) => void;
  onBlur?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const today = useMemo(() => startOfDay(new Date()), []);
  const { dateIso, timeStr } = useMemo(() => parseDateAndTime(value), [value]);
  const selectedDate = useMemo(() => parseLocalDateISO(dateIso), [dateIso]);
  const [visibleMonth, setVisibleMonth] = useState<Date>(() => selectedDate ?? today);

  useEffect(() => {
    if (selectedDate) setVisibleMonth(selectedDate);
  }, [selectedDate]);

  const displayLabel = useMemo(() => {
    if (!selectedDate) return "";
    return format(selectedDate, "dd/MM/yyyy", { locale: ptBR });
  }, [selectedDate]);

  const presets = useMemo(
    () => [
      { label: "Hoje", iso: formatLocalDateISO(today) },
      { label: "Amanhã", iso: formatLocalDateISO(addDays(today, 1)) },
      { label: "Em 7 dias", iso: formatLocalDateISO(addDays(today, 7)) },
    ],
    [today],
  );

  const pickDateIso = (nextIso: string, closePopover = true) => {
    onChange(buildCombinedDateValue(nextIso, timeStr || "09:00", includeTime));
    if (closePopover) setOpen(false);
    onBlur?.();
  };

  return (
    <div className={includeTime ? "grid grid-cols-[1fr_auto] gap-2 items-center" : ""}>
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) onBlur?.();
        }}
      >
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            role="combobox"
            aria-controls={`${id}-calendar-popover`}
            aria-expanded={open}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            className={cn(
              inputClassNames,
              "justify-between text-left font-normal cursor-pointer bg-card",
              !displayLabel && "text-muted-foreground",
            )}
          >
            <span className="flex items-center gap-2 min-w-0">
              <CalendarDays className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate">{displayLabel || "Selecione a data"}</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-70" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent id={`${id}-calendar-popover`} align="start" className="w-auto p-0 bg-card border border-border shadow-xl rounded-xl overflow-hidden">
          <div className="flex items-center gap-1.5 border-b border-border bg-muted/30 p-2">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => pickDateIso(p.iso)}
                className={cn(
                  "flex-1 rounded-md border px-2 py-1 text-caption font-medium transition-colors cursor-pointer",
                  dateIso === p.iso
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-foreground border-border hover:bg-muted",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          <Calendar
            mode="single"
            locale={ptBR}
            month={visibleMonth}
            onMonthChange={setVisibleMonth}
            selected={selectedDate}
            onSelect={(day) => {
              if (day) pickDateIso(formatLocalDateISO(day));
            }}
          />
          <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/20 px-3 py-2">
            <input
              type="date"
              aria-label={`Digitar ${label.toLowerCase()}`}
              value={dateIso}
              onChange={(e) => {
                if (e.target.value) {
                  pickDateIso(e.target.value, false);
                } else {
                  onChange("");
                }
              }}
              className="h-8 rounded-md border border-border bg-card px-2 text-xs text-foreground"
            />
            {dateIso && (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                aria-label="Limpar data"
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-caption text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3 w-3" />
                Limpar
              </button>
            )}
          </div>
        </PopoverContent>
      </Popover>

      {includeTime && (
        <Input
          type="time"
          aria-label={`Horário de ${label.toLowerCase()}`}
          value={timeStr || ""}
          onChange={(e) => {
            const nextDate = dateIso || formatLocalDateISO(today);
            onChange(buildCombinedDateValue(nextDate, e.target.value || "09:00", true));
          }}
          onBlur={onBlur}
          className="h-9 w-[112px] bg-card"
        />
      )}
    </div>
  );
}

function currencyFractionDigits(key: string, currentVal?: number): 0 | 2 {
  if (typeof currentVal === "number" && Number.isFinite(currentVal) && !Number.isInteger(currentVal)) {
    return 2;
  }
  const k = (key || "").toLowerCase();
  return /rent|aluguel|fee|tax|multa|juros|cobranca|charge|installment/.test(k) ? 2 : 0;
}

function UuidReferenceControl({
  id,
  fieldKey,
  label,
  value,
  onChange,
  hasError,
  errorId,
}: {
  id: string;
  fieldKey: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  hasError: boolean;
  errorId?: string;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <div className="flex items-center gap-1.5">
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError ? errorId : undefined}
          className="h-9 font-mono text-xs flex-1"
        />
        <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => setEditing(false)}>
          Concluir
        </Button>
      </div>
    );
  }

  const refPrefix = fieldKey.replace(/_id$/, "").replace(/_/g, " ");
  const friendlyRef = label || refPrefix;

  return (
    <div
      className="flex h-9 items-center justify-between gap-2 rounded-md border border-border bg-muted/25 px-3 text-xs"
      title={value}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-status-ok" aria-hidden="true" />
        <span className="shrink-0 font-medium text-foreground">Vinculado</span>
        <span className="truncate rounded bg-muted px-1.5 py-0.5 font-mono text-caption text-muted-foreground">
          #{value.slice(0, 8)}
        </span>
      </div>
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label={`Alterar identificador de ${friendlyRef.toLowerCase()}`}
        className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-caption font-medium text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
      >
        <Pencil className="h-3 w-3" />
        Alterar
      </button>
    </div>
  );
}

function StructuredObjectFields({
  obj,
  parentKey,
  toolName,
  idPrefix,
  onChange,
  onBlur,
}: {
  obj: Record<string, unknown>;
  parentKey?: string;
  toolName?: string;
  idPrefix: string;
  onChange: (nextObj: Record<string, unknown>) => void;
  onBlur?: () => void;
}) {
  const updateEntry = (subKey: string, nextSubVal: unknown) => {
    onChange({ ...obj, [subKey]: nextSubVal });
  };
  const isPriceContext = /price|budget|valor/i.test(parentKey || "");

  return (
    <div className="space-y-2.5 rounded-xl border border-border/70 bg-muted/20 p-3">
      {Object.entries(obj).map(([subKey, subVal]) => {
        const subLabel =
          isPriceContext && subKey.toLowerCase() === "min"
            ? "Valor mínimo (R$)"
            : isPriceContext && subKey.toLowerCase() === "max"
              ? "Valor máximo (R$)"
              : translateFieldLabelPtBR(subKey);
        const subId = `${idPrefix}-${subKey}`;

        if (typeof subVal === "boolean") {
          return (
            <div key={subKey} className="flex items-center justify-between gap-3">
              <label htmlFor={subId} className="text-xs font-medium text-muted-foreground cursor-pointer">
                {subLabel}
              </label>
              <Switch
                id={subId}
                checked={subVal}
                onCheckedChange={(checked) => updateEntry(subKey, checked)}
              />
            </div>
          );
        }

        if (subVal && typeof subVal === "object" && !Array.isArray(subVal)) {
          return (
            <div key={subKey} className="space-y-1">
              <span className="block text-xs font-medium text-muted-foreground">{subLabel}</span>
              <StructuredObjectFields
                obj={subVal as Record<string, unknown>}
                parentKey={subKey}
                toolName={toolName}
                idPrefix={subId}
                onChange={(nested) => updateEntry(subKey, nested)}
                onBlur={onBlur}
              />
            </div>
          );
        }

        const effectiveCurrency = isCurrencyFieldKey(subKey) || (isPriceContext && (subKey === "min" || subKey === "max"));
        if (typeof subVal === "number" || (subVal === null && (effectiveCurrency || isPercentFieldKey(subKey)))) {
          const numericVal = typeof subVal === "number" && Number.isFinite(subVal) ? subVal : undefined;
          return (
            <div key={subKey} className="space-y-1">
              <label htmlFor={subId} className="block text-xs font-medium text-muted-foreground">
                {subLabel}
              </label>
              {effectiveCurrency ? (
                <MoneyInput
                  id={subId}
                  value={numericVal}
                  fractionDigits={currencyFractionDigits(subKey, numericVal)}
                  withSymbol
                  onChange={(nextNum) => updateEntry(subKey, nextNum ?? null)}
                  onBlur={onBlur}
                  className={cn(inputClassNames, "h-9 bg-card tabular-nums")}
                />
              ) : isPercentFieldKey(subKey) ? (
                <PercentInput
                  id={subId}
                  value={numericVal}
                  onChange={(nextNum) => updateEntry(subKey, nextNum ?? null)}
                  onBlur={onBlur}
                  className={cn(inputClassNames, "h-9 bg-card")}
                />
              ) : (
                <Input
                  id={subId}
                  type="number"
                  value={numericVal !== undefined ? String(numericVal) : ""}
                  onChange={(e) => updateEntry(subKey, e.target.value === "" ? null : Number(e.target.value))}
                  onBlur={onBlur}
                  className="h-9 bg-card"
                />
              )}
            </div>
          );
        }

        const selectOpts = getSemanticSelectOptions(subKey, toolName);
        if (selectOpts && typeof subVal === "string") {
          const normalized = normalizeSemanticOptionValue(subVal, selectOpts);
          const hasMatch = selectOpts.some((o) => o.value === normalized);
          return (
            <div key={subKey} className="space-y-1">
              <label htmlFor={subId} className="block text-xs font-medium text-muted-foreground">
                {subLabel}
              </label>
              <Select value={normalized} onValueChange={(next) => updateEntry(subKey, next)}>
                <SelectTrigger id={subId} className="h-9 bg-card">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {selectOpts.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                  {normalized && !hasMatch && (
                    <SelectItem value={normalized}>{translateStatusTokenPtBR(normalized)}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
          );
        }

        const displaySub = typeof subVal === "string" ? subVal : JSON.stringify(subVal ?? "");
        return (
          <div key={subKey} className="space-y-1">
            <label htmlFor={subId} className="block text-xs font-medium text-muted-foreground">
              {subLabel}
            </label>
            {isPhoneFieldKey(subKey) && !displaySub.includes("*") ? (
              <PhoneInput
                id={subId}
                value={parsePhoneBR(displaySub)}
                placeholder="(11) 99999-9999"
                onChange={(digits) => updateEntry(subKey, digits)}
                onBlur={onBlur}
                className={cn(inputClassNames, "h-9 bg-card")}
              />
            ) : isDateFieldKey(subKey) ? (
              <ActionDateField
                id={subId}
                label={subLabel}
                value={displaySub}
                includeTime={isDateTimeFieldKey(subKey, undefined, displaySub)}
                hasError={false}
                onChange={(nextDate) => updateEntry(subKey, nextDate)}
                onBlur={onBlur}
              />
            ) : (
              <Input
                id={subId}
                type={isEmailFieldKey(subKey) ? "email" : "text"}
                value={displaySub}
                onChange={(e) => {
                  const nextText = e.target.value;
                  if (typeof subVal === "string") {
                    updateEntry(subKey, nextText);
                    return;
                  }
                  try {
                    updateEntry(subKey, JSON.parse(nextText));
                  } catch {
                    updateEntry(subKey, nextText);
                  }
                }}
                onBlur={onBlur}
                className="h-9 bg-card"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ActionField({
  fieldKey,
  toolName,
  prop,
  required,
  vaultProtectedMask,
  control,
  error,
  onChange,
  onBlur,
}: {
  fieldKey: string;
  toolName?: string;
  prop: JsonSchemaProperty;
  required: boolean;
  vaultProtectedMask?: string;
  control: ReturnType<typeof useForm<Record<string, unknown>>>["control"];
  error?: string;
  onChange: (key: string, value: unknown) => void;
  onBlur: (key: string) => void;
}) {
  const inputId = useId();
  const errorId = `${inputId}-err`;
  const val = useWatch({ control, name: fieldKey });
  const label = translateFieldLabelPtBR(fieldKey, prop?.title);
  const type = prop?.type;
  const hasError = Boolean(error);

  const semanticOptions = getSemanticSelectOptions(fieldKey, toolName, prop?.enum);
  if ((type === "string" || type === undefined) && semanticOptions && semanticOptions.length > 0) {
    const normalizedVal = normalizeSemanticOptionValue(String(val ?? ""), semanticOptions);
    const hasMatch = semanticOptions.some((o) => o.value === normalizedVal);
    return (
      <div className="space-y-1">
        <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
          {label}
          {required && <span className="text-destructive ml-0.5">*</span>}
        </label>
        <Select
          value={normalizedVal}
          onValueChange={(next) => {
            onChange(fieldKey, next);
            onBlur(fieldKey);
          }}
        >
          <SelectTrigger id={inputId} aria-required={required} aria-invalid={hasError || undefined} className="h-9">
            <SelectValue placeholder="Selecione" />
          </SelectTrigger>
          <SelectContent>
            {semanticOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
            {normalizedVal && !hasMatch && (
              <SelectItem value={normalizedVal}>{translateStatusTokenPtBR(normalizedVal)}</SelectItem>
            )}
          </SelectContent>
        </Select>
        {error && (
          <p id={errorId} role="alert" className="text-caption text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (type === "boolean") {
    return (
      <div className="flex items-center justify-between gap-3 py-1">
        <label htmlFor={inputId} className="text-xs font-medium text-muted-foreground cursor-pointer">
          {label}
        </label>
        <Switch id={inputId} checked={Boolean(val)} onCheckedChange={(next) => onChange(fieldKey, next)} />
      </div>
    );
  }

  if (type === "number" || type === "integer") {
    const numVal = typeof val === "number" && Number.isFinite(val) ? val : undefined;
    return (
      <div className="space-y-1">
        <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
          {label}
          {required && <span className="text-destructive ml-0.5">*</span>}
        </label>
        {isCurrencyFieldKey(fieldKey) ? (
          <MoneyInput
            id={inputId}
            value={numVal}
            fractionDigits={currencyFractionDigits(fieldKey, numVal)}
            withSymbol
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            onChange={(next) => onChange(fieldKey, next)}
            onBlur={() => onBlur(fieldKey)}
            className={cn(inputClassNames, "h-9 tabular-nums")}
          />
        ) : isPercentFieldKey(fieldKey) ? (
          <PercentInput
            id={inputId}
            value={numVal}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            onChange={(next) => onChange(fieldKey, next)}
            onBlur={() => onBlur(fieldKey)}
            className={cn(inputClassNames, "h-9")}
          />
        ) : (
          <Input
            id={inputId}
            type="number"
            required={required}
            value={numVal === undefined ? "" : String(numVal)}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            onChange={(e) => onChange(fieldKey, e.target.value === "" ? undefined : Number(e.target.value))}
            onBlur={() => onBlur(fieldKey)}
            className="h-9"
          />
        )}
        {error && (
          <p id={errorId} role="alert" className="text-caption text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  }

  const parsedStruct = tryParseJsonStructure(val);
  if (parsedStruct && !Array.isArray(parsedStruct) && Object.keys(parsedStruct).length > 0) {
    return (
      <div className="space-y-1.5">
        <span className="block text-xs font-medium text-muted-foreground">
          {label}
          {required && <span className="text-destructive ml-0.5">*</span>}
        </span>
        <StructuredObjectFields
          obj={parsedStruct}
          parentKey={fieldKey}
          toolName={toolName}
          idPrefix={inputId}
          onChange={(nextObj) => onChange(fieldKey, typeof val === "string" ? JSON.stringify(nextObj) : nextObj)}
          onBlur={() => onBlur(fieldKey)}
        />
        {error && (
          <p id={errorId} role="alert" className="text-caption text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (parsedStruct && Array.isArray(parsedStruct) && parsedStruct.length > 0) {
    return (
      <div className="space-y-1.5">
        <span className="block text-xs font-medium text-muted-foreground">
          {label}
          {required && <span className="text-destructive ml-0.5">*</span>}
        </span>
        <div className="space-y-2.5">
          {parsedStruct.map((entry, idx) => (
            <div key={idx} className="space-y-1.5">
              <div className="text-caption font-semibold text-foreground/80">Item {idx + 1}</div>
              <StructuredObjectFields
                obj={entry}
                parentKey={fieldKey}
                toolName={toolName}
                idPrefix={`${inputId}-${idx}`}
                onChange={(nextEntry) => {
                  const nextArr = parsedStruct.map((item, i) => (i === idx ? nextEntry : item));
                  onChange(fieldKey, typeof val === "string" ? JSON.stringify(nextArr) : nextArr);
                }}
                onBlur={() => onBlur(fieldKey)}
              />
            </div>
          ))}
        </div>
        {error && (
          <p id={errorId} role="alert" className="text-caption text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (type === "string" || type === undefined) {
    const strVal = typeof val === "string" || typeof val === "number" ? String(val) : "";
    const isUuidRef = fieldKey.toLowerCase().endsWith("_id") && isUuidString(strVal);
    const isVaultProtectedActive = Boolean(vaultProtectedMask && strVal.trim() === vaultProtectedMask);

    if (isVaultProtectedActive) {
      return (
        <div className="space-y-1">
          <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
            {label}
            {required && <span className="text-destructive ml-0.5">*</span>}
          </label>
          <div className="flex h-9 items-center gap-2 rounded-md border border-status-ok/35 bg-status-ok-soft/30 px-2.5">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-status-ok" aria-hidden="true" />
            <input
              id={inputId}
              type="text"
              readOnly
              value={strVal}
              aria-describedby={`${inputId}-vault-hint`}
              className="min-w-0 flex-1 bg-transparent font-mono text-xs text-foreground outline-none"
            />
            <button
              type="button"
              onClick={() => onChange(fieldKey, "")}
              aria-label={`Alterar ${label.toLowerCase()}`}
              className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-caption font-medium text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            >
              <Pencil className="h-3 w-3" />
              Alterar
            </button>
          </div>
          <p id={`${inputId}-vault-hint`} className="text-caption text-muted-foreground">
            Protegido pela privacidade · dado completo preservado ao executar.
          </p>
        </div>
      );
    }

    if (isDateFieldKey(fieldKey)) {
      return (
        <div className="space-y-1">
          <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
            {label}
            {required && <span className="text-destructive ml-0.5">*</span>}
          </label>
          <ActionDateField
            id={inputId}
            label={label}
            value={strVal}
            includeTime={isDateTimeFieldKey(fieldKey, prop, strVal)}
            hasError={hasError}
            errorId={errorId}
            onChange={(nextDate) => onChange(fieldKey, nextDate)}
            onBlur={() => onBlur(fieldKey)}
          />
          {error && (
            <p id={errorId} role="alert" className="text-caption text-destructive">
              {error}
            </p>
          )}
        </div>
      );
    }

    if (isTimeFieldKey(fieldKey)) {
      return (
        <div className="space-y-1">
          <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
            {label}
            {required && <span className="text-destructive ml-0.5">*</span>}
          </label>
          <Input
            id={inputId}
            type="time"
            required={required}
            value={strVal}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            onChange={(e) => onChange(fieldKey, e.target.value)}
            onBlur={() => onBlur(fieldKey)}
            className="h-9"
          />
          {error && (
            <p id={errorId} role="alert" className="text-caption text-destructive">
              {error}
            </p>
          )}
        </div>
      );
    }

    if (isUuidRef) {
      return (
        <div className="space-y-1">
          <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
            {label}
            {required && <span className="text-destructive ml-0.5">*</span>}
          </label>
          <UuidReferenceControl
            id={inputId}
            fieldKey={fieldKey}
            label={label}
            value={strVal}
            hasError={hasError}
            errorId={errorId}
            onChange={(next) => onChange(fieldKey, next)}
          />
          {error && (
            <p id={errorId} role="alert" className="text-caption text-destructive">
              {error}
            </p>
          )}
        </div>
      );
    }

    if (isPhoneFieldKey(fieldKey) && !strVal.includes("*")) {
      return (
        <div className="space-y-1">
          <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
            {label}
            {required && <span className="text-destructive ml-0.5">*</span>}
          </label>
          <PhoneInput
            id={inputId}
            value={parsePhoneBR(strVal)}
            placeholder="(11) 99999-9999"
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            onChange={(digits) => onChange(fieldKey, digits)}
            onBlur={() => onBlur(fieldKey)}
            className={cn(inputClassNames, "h-9")}
          />
          {error && (
            <p id={errorId} role="alert" className="text-caption text-destructive">
              {error}
            </p>
          )}
        </div>
      );
    }

    if (isDocumentFieldKey(fieldKey) && !strVal.includes("*")) {
      const mode = fieldKey.toLowerCase() === "cpf" ? "cpf" : fieldKey.toLowerCase() === "cnpj" ? "cnpj" : "auto";
      return (
        <div className="space-y-1">
          <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
            {label}
            {required && <span className="text-destructive ml-0.5">*</span>}
          </label>
          <DocumentInput
            id={inputId}
            mode={mode}
            value={strVal}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            onChange={(digits) => onChange(fieldKey, digits)}
            onBlur={() => onBlur(fieldKey)}
            className={cn(inputClassNames, "h-9")}
          />
          {error && (
            <p id={errorId} role="alert" className="text-caption text-destructive">
              {error}
            </p>
          )}
        </div>
      );
    }

    if (isCepFieldKey(fieldKey)) {
      return (
        <div className="space-y-1">
          <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
            {label}
            {required && <span className="text-destructive ml-0.5">*</span>}
          </label>
          <CepInput
            id={inputId}
            value={strVal}
            placeholder="00000-000"
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            onChange={(digits) => onChange(fieldKey, digits)}
            onBlur={() => onBlur(fieldKey)}
            className={cn(inputClassNames, "h-9")}
          />
          {error && (
            <p id={errorId} role="alert" className="text-caption text-destructive">
              {error}
            </p>
          )}
        </div>
      );
    }

    const isLongField =
      !isEmailFieldKey(fieldKey) &&
      !isPhoneFieldKey(fieldKey) &&
      (/observ|desc|nota|note|mensag|text|motivo|coment|summary|resumo|content/i.test(fieldKey) ||
        strVal.length > 36);

    return (
      <div className="space-y-1">
        <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
          {label}
          {required && <span className="text-destructive ml-0.5">*</span>}
        </label>
        {isLongField ? (
          <Textarea
            id={inputId}
            required={required}
            rows={2}
            value={strVal}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            onChange={(e) => onChange(fieldKey, e.target.value)}
            onBlur={() => onBlur(fieldKey)}
            className="min-h-[60px] resize-y text-sm"
          />
        ) : (
          <Input
            id={inputId}
            type={isEmailFieldKey(fieldKey) ? "email" : "text"}
            inputMode={isEmailFieldKey(fieldKey) ? "email" : undefined}
            autoComplete={isEmailFieldKey(fieldKey) ? "email" : undefined}
            placeholder={isEmailFieldKey(fieldKey) ? "nome@empresa.com" : undefined}
            required={required}
            value={strVal}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : undefined}
            onChange={(e) => onChange(fieldKey, e.target.value)}
            onBlur={() => onBlur(fieldKey)}
            className="h-9"
          />
        )}
        {error && (
          <p id={errorId} role="alert" className="text-caption text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <Textarea
        id={inputId}
        value={typeof val === "string" ? val : JSON.stringify(val ?? null, null, 2)}
        onChange={(e) => {
          try {
            onChange(fieldKey, JSON.parse(e.target.value));
          } catch {
            onChange(fieldKey, e.target.value);
          }
        }}
        onBlur={() => onBlur(fieldKey)}
        className="min-h-[80px] font-mono text-xs"
      />
      {error && (
        <p id={errorId} role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
