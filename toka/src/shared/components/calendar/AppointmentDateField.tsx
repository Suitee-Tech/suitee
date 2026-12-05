import { useEffect, useMemo, useState } from "react";
import { addDays, format, isBefore, isSameDay, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarDays, ChevronDown, X } from "lucide-react";
import { clsx } from "clsx";
import { Calendar } from "../../ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";

/**
 * Converte "YYYY-MM-DD" para `Date` no fuso local (meia-noite local).
 * Evita `new Date("YYYY-MM-DD")`, que interpreta como UTC e recua um dia
 * no Brasil (-03:00).
 */
export function parseLocalDateISO(iso?: string): Date | undefined {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
  const [y, m, d] = iso.split("-").map(Number);
  const parsed = new Date(y, m - 1, d);
  if (
    parsed.getFullYear() !== y ||
    parsed.getMonth() !== m - 1 ||
    parsed.getDate() !== d
  ) {
    return undefined;
  }
  return startOfDay(parsed);
}

export function formatLocalDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatReadableDate(iso: string, today: Date): string {
  const date = parseLocalDateISO(iso);
  if (!date) return "";
  const formattedShort = format(date, "dd/MM/yyyy", { locale: ptBR });
  if (isSameDay(date, today)) return `Hoje · ${formattedShort}`;
  if (isSameDay(date, addDays(today, 1))) return `Amanhã · ${formattedShort}`;
  return format(date, "EEE, dd 'de' MMM 'de' yyyy", { locale: ptBR });
}

export interface AppointmentDateFieldProps {
  id: string;
  value: string;
  minDate?: string;
  error?: string;
  errorId?: string;
  onChange: (nextDate: string) => void;
  onBlurValidate?: () => void;
}

export function AppointmentDateField({
  id,
  value,
  minDate,
  error,
  errorId,
  onChange,
  onBlurValidate,
}: AppointmentDateFieldProps) {
  const [open, setOpen] = useState(false);
  const today = useMemo(() => startOfDay(new Date()), []);
  const selectedDate = useMemo(() => parseLocalDateISO(value), [value]);
  const minDateObj = useMemo(() => parseLocalDateISO(minDate), [minDate]);
  const [visibleMonth, setVisibleMonth] = useState<Date>(() => selectedDate ?? minDateObj ?? today);

  useEffect(() => {
    if (selectedDate) {
      setVisibleMonth(selectedDate);
    }
  }, [selectedDate]);

  const quickPresets = useMemo(
    () => [
      { label: "Hoje", date: today },
      { label: "Amanhã", date: addDays(today, 1) },
      { label: "Em 7 dias", date: addDays(today, 7) },
    ].map((preset) => ({
      ...preset,
      iso: formatLocalDateISO(preset.date),
      disabled: minDateObj ? isBefore(preset.date, minDateObj) : false,
    })),
    [minDateObj, today],
  );

  const readableValue = useMemo(() => formatReadableDate(value, today), [today, value]);

  const pickDate = (iso: string, closePopover = true) => {
    const parsed = parseLocalDateISO(iso);
    if (parsed) setVisibleMonth(parsed);
    onChange(iso);
    onBlurValidate?.();
    if (closePopover) setOpen(false);
  };

  return (
    <div className="space-y-1.5">
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) {
            onBlurValidate?.();
          }
        }}
      >
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            role="combobox"
            aria-controls={`${id}-calendar-popover`}
            data-min={minDate || undefined}
            aria-expanded={open}
            aria-invalid={error ? true : undefined}
            aria-describedby={error && errorId ? errorId : undefined}
            onBlur={() => {
              if (!open) onBlurValidate?.();
            }}
            className={clsx(
              "w-full px-3.5 py-3 bg-muted border rounded-xl text-sm flex items-center justify-between gap-2 text-left transition-colors focus:bg-card focus:ring-2 outline-none cursor-pointer",
              error ? "border-destructive focus:ring-destructive/20" : "border-border focus:ring-primary-500",
            )}
          >
            <span className="flex items-center gap-2 min-w-0">
              <CalendarDays className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
              <span
                className={clsx(
                  "truncate",
                  readableValue ? "text-foreground font-medium capitalize" : "text-muted-foreground",
                )}
              >
                {readableValue || "Selecione a data"}
              </span>
            </span>
            <ChevronDown className="w-4 h-4 text-muted-foreground opacity-70 shrink-0" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent id={`${id}-calendar-popover`} align="start" className="w-auto p-0 bg-card border border-border shadow-xl rounded-xl overflow-hidden">
          <div className="p-2.5 border-b border-border bg-muted/40 flex items-center gap-1.5" aria-label="Atalhos no calendário">
            {quickPresets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={preset.disabled}
                onClick={() => pickDate(preset.iso)}
                className={clsx(
                  "flex-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer",
                  value === preset.iso
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-foreground border-border hover:bg-muted",
                  preset.disabled && "opacity-40 cursor-not-allowed",
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <Calendar
            mode="single"
            locale={ptBR}
            month={visibleMonth}
            onMonthChange={setVisibleMonth}
            selected={selectedDate}
            disabled={minDateObj ? { before: minDateObj } : undefined}
            aria-label="Calendário de seleção de data"
            onSelect={(day) => {
              if (!day) return;
              pickDate(formatLocalDateISO(day));
            }}
          />

          <div className="px-3 py-2.5 border-t border-border bg-muted/30 flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
              <span className="shrink-0">Digitar:</span>
              <input
                type="date"
                aria-label="Digitar data manualmente"
                min={minDate}
                value={value}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next) {
                    pickDate(next, false);
                  } else {
                    onChange("");
                    onBlurValidate?.();
                  }
                }}
                className="bg-card border border-border rounded-md px-2 py-1 text-xs text-foreground outline-none focus:ring-1 focus:ring-primary-500"
              />
            </label>
            {value ? (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  onBlurValidate?.();
                  setOpen(false);
                }}
                aria-label="Limpar data"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded-md hover:bg-muted cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Limpar
              </button>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>

      <div className="flex flex-wrap items-center gap-1.5" aria-label="Atalhos rápidos de data">
        {quickPresets.map((preset) => (
          <button
            key={preset.label}
            type="button"
            disabled={preset.disabled}
            aria-pressed={value === preset.iso}
            onClick={() => pickDate(preset.iso)}
            className={clsx(
              "px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer",
              value === preset.iso
                ? "bg-primary/10 text-primary border-primary/40 font-semibold"
                : "bg-muted/60 text-muted-foreground border-border hover:text-foreground hover:bg-muted",
              preset.disabled && "opacity-40 cursor-not-allowed",
            )}
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
}
