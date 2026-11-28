import { AlertCircle, CalendarDays, Clock, Home } from "lucide-react";
import type { FieldErrors, UseFormRegisterReturn } from "react-hook-form";
import { isSameDay, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../../shared/ui/dialog";
import { Button } from "../../../../shared/ui/button";
import { Calendar } from "../../../../shared/ui/calendar";
import { Input } from "../../../../shared/ui/input";
import { Textarea } from "../../../../shared/ui/textarea";
import {
  formatAppointmentDate,
  isAppointmentStartInPast,
  QUICK_APPOINTMENT_TIMES,
  appointmentDurationLabel,
} from "../AppointmentPickerDialog.utils";
import type { AppointmentPickerValues } from "../AppointmentPickerDialog";

export interface AppointmentFormBodyProps {
  mode: "create" | "reschedule";
  propertyLabel?: string;
  date: Date | undefined;
  startTime: string;
  endTime: string;
  note: string;
  errors: FieldErrors<AppointmentPickerValues>;
  isSubmitting: boolean;
  hasInvalidRange: boolean;
  durationLabel: string;
  quickDates: Array<{ label: string; date: Date }>;
  referenceNow: Date;
  visibleMonth: Date | null;
  submissionError: string | null;
  startTimeField: UseFormRegisterReturn;
  endTimeField: UseFormRegisterReturn;
  noteField: UseFormRegisterReturn;
  onSelectDate: (date: Date) => void;
  onSelectQuickTime: (time: string) => void;
  onMonthChange: (month: Date) => void;
  onCancel: () => void;
  onSubmit: React.FormEventHandler;
}

export function AppointmentFormBody({
  mode,
  propertyLabel,
  date,
  startTime,
  note,
  errors,
  isSubmitting,
  hasInvalidRange,
  durationLabel,
  quickDates,
  referenceNow,
  visibleMonth,
  submissionError,
  startTimeField,
  endTimeField,
  noteField,
  onSelectDate,
  onSelectQuickTime,
  onMonthChange,
  onCancel,
  onSubmit,
}: AppointmentFormBodyProps) {
  return (
    <form onSubmit={onSubmit} noValidate className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <DialogHeader className="shrink-0 border-b border-border px-5 pb-4 pt-5 pr-12 sm:px-6 sm:pt-6">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <CalendarDays className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <DialogTitle>{mode === "reschedule" ? "Alterar horário da visita" : "Solicitar uma visita"}</DialogTitle>
            <DialogDescription className="mt-1 leading-relaxed text-foreground/70">
              {mode === "reschedule"
                ? "Escolha um novo horário para esta visita."
                : "Informe sua preferência. O horário será confirmado pelo corretor."}
            </DialogDescription>
          </div>
        </div>

        {propertyLabel && (
          <div className="mt-2 flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2 text-left text-sm text-foreground">
            <Home className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="truncate">{propertyLabel}</span>
          </div>
        )}
      </DialogHeader>

      <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
        <div className="grid gap-6 sm:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
          <section aria-labelledby="appointment-date-heading" className="min-w-0">
            <div className="mb-3 flex items-center gap-2">
              <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground" aria-hidden="true">
                1
              </span>
              <h3 id="appointment-date-heading" className="text-sm font-semibold text-foreground">
                Escolha a data
              </h3>
            </div>

            <div className="mb-3 flex gap-2" aria-label="Atalhos de data">
              {quickDates.map((option) => {
                const selected = date ? isSameDay(date, option.date) : false;
                return (
                  <Button
                    key={option.label}
                    type="button"
                    size="sm"
                    variant={selected ? "default" : "outline"}
                    aria-pressed={selected}
                    onClick={() => onSelectDate(option.date)}
                    className="flex-1 border-muted-foreground"
                  >
                    {option.label}
                  </Button>
                );
              })}
            </div>

            <div className="flex justify-center rounded-2xl border border-border bg-card p-1 sm:p-2">
              <Calendar
                mode="single"
                locale={ptBR}
                month={visibleMonth ?? date ?? undefined}
                onMonthChange={onMonthChange}
                selected={date}
                onSelect={(selectedDate) => {
                  if (selectedDate) onSelectDate(selectedDate);
                }}
                disabled={{ before: startOfDay(referenceNow) }}
                aria-label="Calendário para selecionar a data da visita"
                className="p-2"
              />
            </div>
            {errors.date?.message && (
              <p id="appointment-date-error" role="alert" className="mt-2 text-xs text-status-critical">
                {errors.date.message}
              </p>
            )}
            <p className="mt-2 text-center text-xs font-medium text-foreground/70 capitalize">
              {date ? formatAppointmentDate(date) : "Nenhuma data selecionada"}
            </p>
          </section>

          <div className="grid content-start gap-6">
            <section aria-labelledby="appointment-time-heading">
              <div className="mb-3 flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground" aria-hidden="true">
                  2
                </span>
                <h3 id="appointment-time-heading" className="text-sm font-semibold text-foreground">
                  Escolha o horário
                </h3>
              </div>

              <div className="mb-3 grid grid-cols-4 gap-1.5" aria-label="Sugestões de horário">
                {QUICK_APPOINTMENT_TIMES.map((time) => {
                  const unavailable = date ? isAppointmentStartInPast(date, time, referenceNow) : false;
                  return (
                    <Button
                      key={time}
                      type="button"
                      size="sm"
                      variant={startTime === time ? "default" : "outline"}
                      aria-pressed={startTime === time}
                      disabled={unavailable}
                      onClick={() => onSelectQuickTime(time)}
                      className="border-muted-foreground px-2 tabular-nums"
                    >
                      {time}
                    </Button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <label htmlFor="appointment-start-time" className="text-xs font-medium text-foreground">
                    Início
                  </label>
                  <Input
                    id="appointment-start-time"
                    type="time"
                    step={900}
                    aria-invalid={Boolean(errors.startTime)}
                    aria-describedby={errors.startTime ? "appointment-start-error" : undefined}
                    className="border-muted-foreground"
                    {...startTimeField}
                  />
                  {errors.startTime?.message && (
                    <p id="appointment-start-error" role="alert" className="text-xs text-status-critical">
                      {errors.startTime.message}
                    </p>
                  )}
                </div>

                <div className="grid gap-1.5">
                  <label htmlFor="appointment-end-time" className="text-xs font-medium text-foreground">
                    Término
                  </label>
                  <Input
                    id="appointment-end-time"
                    type="time"
                    step={900}
                    aria-invalid={Boolean(errors.endTime) || hasInvalidRange}
                    aria-describedby={errors.endTime || hasInvalidRange ? "appointment-end-error" : undefined}
                    className="border-muted-foreground"
                    {...endTimeField}
                  />
                  {(errors.endTime?.message || hasInvalidRange) && (
                    <p id="appointment-end-error" role="alert" className="text-xs text-status-critical">
                      {errors.endTime?.message ?? "O término precisa ser após o início"}
                    </p>
                  )}
                </div>
              </div>

              <p className="mt-2 flex items-center gap-1.5 text-xs text-foreground/70" aria-live="polite">
                <Clock className="size-3.5" aria-hidden="true" />
                {durationLabel ? "Duração prevista: " + durationLabel : "Defina um intervalo válido no mesmo dia"}
              </p>
            </section>

            <section aria-labelledby="appointment-notes-heading">
              <div className="mb-3 flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground" aria-hidden="true">
                  3
                </span>
                <h3 id="appointment-notes-heading" className="text-sm font-semibold text-foreground">
                  Conte algum detalhe <span className="font-normal text-foreground/70">(opcional)</span>
                </h3>
              </div>

              <label htmlFor="appointment-note" className="sr-only">
                Observações para a visita
              </label>
              <Textarea
                id="appointment-note"
                rows={3}
                maxLength={500}
                placeholder="Ex.: prefiro contato por WhatsApp ou preciso de acessibilidade."
                aria-invalid={Boolean(errors.note)}
                aria-describedby="appointment-note-help"
                {...noteField}
              />
              <div id="appointment-note-help" className="mt-1.5 flex justify-between gap-3 text-xs text-foreground/70">
                <span>Não inclua dados sensíveis.</span>
                <span className="tabular-nums">{note.length}/500</span>
              </div>
              {errors.note?.message && (
                <p role="alert" className="mt-1 text-xs text-status-critical">
                  {errors.note.message}
                </p>
              )}
            </section>
          </div>
        </div>

        {submissionError && (
          <div className="mt-5 flex items-start gap-2 rounded-xl border border-status-critical/30 bg-status-critical/5 p-3 text-sm text-status-critical" role="alert">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{submissionError}</span>
          </div>
        )}
      </div>

      <DialogFooter className="shrink-0 border-t border-border bg-background px-5 py-4 sm:px-6">
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting} className="w-full sm:w-auto">
          Cancelar
        </Button>
        <Button type="submit" loading={isSubmitting} loadingText="Enviando solicitação..." className="w-full sm:w-auto sm:min-w-48">
          {mode === "reschedule" ? "Salvar novo horário" : "Solicitar visita"}
        </Button>
      </DialogFooter>
    </form>
  );
}
