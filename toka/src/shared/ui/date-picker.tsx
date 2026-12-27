import * as React from "react";
import { CalendarDays, X } from "lucide-react";
import { ptBR } from "date-fns/locale";
import { Calendar } from "./calendar";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { cn } from "./utils";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const BR_DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

function isValidCivilDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const candidate = new Date(year, month - 1, day);
  return (
    candidate.getFullYear() === year &&
    candidate.getMonth() === month - 1 &&
    candidate.getDate() === day
  );
}

function parseISOCivil(iso: string): Date | undefined {
  const m = ISO_DATE_RE.exec((iso || "").trim());
  if (!m) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!isValidCivilDate(year, month, day)) return undefined;
  return new Date(year, month - 1, day);
}

function formatDateToISO(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isoToDisplayBR(iso: string): string {
  const m = ISO_DATE_RE.exec((iso || "").trim());
  if (!m) return "";
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function todayLocalISO(): string {
  return formatDateToISO(new Date());
}

function maskBRDate(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function brToValidISO(br: string): string | null {
  const m = BR_DATE_RE.exec(br.trim());
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (year < 1900 || year > 2100 || !isValidCivilDate(year, month, day)) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export interface DatePickerProps {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
  onFocus?: React.FocusEventHandler<HTMLInputElement>;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  clearable?: boolean;
  /** Tamanho compacto (h-8, text-xs), alinhado com `NativeSelect`. */
  compact?: boolean;
  min?: string;
  max?: string;
  startYear?: number;
  endYear?: number;
  align?: "start" | "center" | "end";
  className?: string;
  inputClassName?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

/**
 * DatePicker padrão do design system.
 *
 * Mantém paridade visual com `inputClassNames` (`input.tsx`) e `NativeSelect`
 * (`h-9`, `rounded-md`, `border-input`, `bg-input-background`, foco e
 * `aria-invalid`). Armazena/emite datas civis em `YYYY-MM-DD` (sem desvio de
 * fuso horário) enquanto exibe e mascara em `DD/MM/YYYY`.
 */
export const DatePicker = React.forwardRef<HTMLInputElement, DatePickerProps>(
  (
    {
      id,
      name,
      value,
      onChange,
      onBlur,
      onFocus,
      placeholder = "DD/MM/AAAA",
      disabled = false,
      readOnly = false,
      required = false,
      clearable = false,
      compact = false,
      min,
      max,
      startYear = 1990,
      endYear = 2050,
      align = "start",
      className,
      inputClassName,
      "aria-label": ariaLabel,
      "aria-labelledby": ariaLabelledBy,
      "aria-describedby": ariaDescribedBy,
      "aria-invalid": ariaInvalid,
    },
    ref,
  ) => {
    const [open, setOpen] = React.useState(false);
    const [text, setText] = React.useState(() => isoToDisplayBR(value));

    React.useEffect(() => {
      setText(isoToDisplayBR(value));
    }, [value]);

    const selectedDate = React.useMemo(() => parseISOCivil(value), [value]);
    const minDate = React.useMemo(() => (min ? parseISOCivil(min) : undefined), [min]);
    const maxDate = React.useMemo(() => (max ? parseISOCivil(max) : undefined), [max]);
    const todayISO = todayLocalISO();
    const todayDate = React.useMemo(() => parseISOCivil(todayISO), [todayISO]);
    const todayDisabled = Boolean(
      todayDate &&
        ((minDate && todayDate < minDate) || (maxDate && todayDate > maxDate)),
    );

    const disabledMatchers = React.useMemo(() => {
      const matchers: Array<{ before: Date } | { after: Date }> = [];
      if (minDate) matchers.push({ before: minDate });
      if (maxDate) matchers.push({ after: maxDate });
      return matchers.length > 0 ? matchers : undefined;
    }, [minDate, maxDate]);

    const [month, setMonth] = React.useState<Date>(() => selectedDate ?? new Date());
    React.useEffect(() => {
      if (open) {
        setMonth(selectedDate ?? new Date());
      }
    }, [open, selectedDate]);

    const interactive = !disabled && !readOnly;

    const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      if (!raw.trim()) {
        setText("");
        onChange("");
        return;
      }
      // Aceita colar ou definir valor programático em formato ISO (YYYY-MM-DD).
      if (ISO_DATE_RE.test(raw.trim())) {
        const iso = raw.trim();
        if (parseISOCivil(iso)) {
          setText(isoToDisplayBR(iso));
          onChange(iso);
          return;
        }
      }
      const masked = maskBRDate(raw);
      setText(masked);
      if (masked.length === 10) {
        const validISO = brToValidISO(masked);
        if (validISO) {
          onChange(validISO);
        }
      }
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      if (!text.trim()) {
        if (value) onChange("");
      } else {
        const validISO = brToValidISO(text);
        if (validISO) {
          if (validISO !== value) onChange(validISO);
          setText(isoToDisplayBR(validISO));
        } else {
          // Restaura a última data válida quando a digitação fica incompleta/inválida.
          setText(isoToDisplayBR(value));
        }
      }
      onBlur?.(e);
    };

    const handleSelectDay = (day: Date | undefined) => {
      if (!day) {
        if (clearable) {
          setText("");
          onChange("");
        }
        return;
      }
      const iso = formatDateToISO(day);
      setText(isoToDisplayBR(iso));
      onChange(iso);
      setOpen(false);
    };

    const handlePickToday = () => {
      if (todayDisabled) return;
      if (todayDate) setMonth(todayDate);
      setText(isoToDisplayBR(todayISO));
      onChange(todayISO);
      setOpen(false);
    };

    const handleClear = () => {
      setText("");
      onChange("");
      setOpen(false);
    };

    return (
      <Popover open={open} onOpenChange={(next) => interactive && setOpen(next)}>
        <div
          data-slot="date-picker"
          aria-invalid={ariaInvalid || undefined}
          className={cn(
            "border-input bg-input-background dark:bg-input/30 flex h-9 w-full min-w-0 items-center rounded-md border transition-[color,box-shadow] outline-none",
            "focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px]",
            "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
            disabled && "pointer-events-none cursor-not-allowed opacity-50",
            compact && "h-8",
            className,
          )}
        >
          <input
            ref={ref}
            id={id}
            name={name}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            disabled={disabled}
            readOnly={readOnly}
            required={required}
            value={text}
            onChange={handleTextChange}
            onBlur={handleBlur}
            onFocus={onFocus}
            placeholder={placeholder}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            aria-describedby={ariaDescribedBy}
            aria-invalid={ariaInvalid}
            maxLength={10}
            className={cn(
              "placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground h-full min-w-0 flex-1 bg-transparent pl-3 pr-1 text-base text-foreground tabular-nums outline-none disabled:cursor-not-allowed md:text-sm",
              compact && "pl-2 text-xs md:text-xs",
              inputClassName,
            )}
          />
          {clearable && value && interactive && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Limpar data"
              className="shrink-0 rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={!interactive}
              aria-label={ariaLabel ? `Abrir calendário: ${ariaLabel}` : "Abrir calendário"}
              className={cn(
                "mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
                compact && "size-6",
              )}
            >
              <CalendarDays className={compact ? "size-3.5" : "size-4"} aria-hidden="true" />
            </button>
          </PopoverTrigger>
        </div>
        <PopoverContent
          align={align}
          sideOffset={6}
          collisionPadding={12}
          className="w-auto rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-lg"
        >
          <Calendar
            mode="single"
            locale={ptBR}
            captionLayout="dropdown"
            startMonth={new Date(startYear, 0)}
            endMonth={new Date(endYear, 11)}
            month={month}
            onMonthChange={setMonth}
            selected={selectedDate}
            onSelect={handleSelectDay}
            disabled={disabledMatchers}
            classNames={{
              month_caption: "flex h-9 items-center justify-center gap-1.5 px-9",
              dropdowns: "flex items-center gap-1.5",
              dropdown_root:
                "relative inline-flex items-center rounded-md border border-border bg-muted/50 px-1.5 py-0.5 text-xs font-medium text-foreground",
              dropdown: "cursor-pointer bg-popover text-xs font-medium text-popover-foreground outline-none",
              caption_label: "hidden",
              button_previous:
                "absolute left-0 top-0 inline-flex size-8 items-center justify-center rounded-md border border-border bg-transparent text-foreground hover:bg-muted",
              button_next:
                "absolute right-0 top-0 inline-flex size-8 items-center justify-center rounded-md border border-border bg-transparent text-foreground hover:bg-muted",
            }}
          />
          <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/30 px-3 py-2">
            <button
              type="button"
              onClick={handlePickToday}
              disabled={todayDisabled}
              className="rounded-sm px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Hoje
            </button>
            {clearable && value && interactive ? (
              <button
                type="button"
                onClick={handleClear}
                className="rounded-sm px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                Limpar
              </button>
            ) : (
              <span className="text-micro text-muted-foreground">DD/MM/AAAA</span>
            )}
          </div>
        </PopoverContent>
      </Popover>
    );
  },
);

DatePicker.displayName = "DatePicker";
