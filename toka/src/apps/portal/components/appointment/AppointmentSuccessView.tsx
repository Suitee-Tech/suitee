import { CalendarDays, CheckCircle2, Clock, Home, MessageSquareText } from "lucide-react";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../../../shared/ui/dialog";
import { Button } from "../../../../shared/ui/button";
import { formatAppointmentDate } from "../AppointmentPickerDialog.utils";
import type { AppointmentPickerValues } from "../AppointmentPickerDialog";

export interface AppointmentSuccessViewProps {
  mode: "create" | "reschedule";
  submittedValues: AppointmentPickerValues;
  propertyLabel?: string;
  onFinish: () => void;
}

export function AppointmentSuccessView({
  mode,
  submittedValues,
  propertyLabel,
  onFinish,
}: AppointmentSuccessViewProps) {
  return (
    <div className="flex flex-col">
      <DialogHeader className="px-6 pb-2 pt-8 text-center sm:text-center">
        <div className="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-status-ok/10 text-status-ok">
          <CheckCircle2 className="size-6" aria-hidden="true" />
        </div>
        <DialogTitle>{mode === "reschedule" ? "Horário alterado" : "Solicitação enviada"}</DialogTitle>
        <DialogDescription>
          {mode === "reschedule"
            ? "O novo horário foi atualizado na agenda da imobiliária. Acompanhe o status da visita no portal."
            : "O corretor recebeu sua preferência e entrará em contato para confirmar a visita."}
        </DialogDescription>
      </DialogHeader>

      <div className="mx-5 my-5 rounded-2xl border border-border bg-muted/30 p-4 sm:mx-6">
        {propertyLabel && (
          <div className="mb-3 flex items-start gap-2 border-b border-border pb-3 text-sm font-medium text-foreground">
            <Home className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{propertyLabel}</span>
          </div>
        )}
        <div className="flex items-start gap-2 text-sm text-foreground">
          <CalendarDays className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="capitalize">{formatAppointmentDate(submittedValues.date)}</span>
        </div>
        <div className="mt-2 flex items-start gap-2 text-sm text-foreground">
          <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>
            Das {submittedValues.startTime} às {submittedValues.endTime}
          </span>
        </div>
        {submittedValues.note && (
          <div className="mt-2 flex items-start gap-2 text-sm text-muted-foreground">
            <MessageSquareText className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{submittedValues.note}</span>
          </div>
        )}
      </div>

      <DialogFooter className="border-t border-border px-5 py-4 sm:px-6">
        <Button type="button" onClick={onFinish} className="w-full sm:w-auto">
          Concluir
        </Button>
      </DialogFooter>
    </div>
  );
}
