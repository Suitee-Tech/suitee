import { clsx } from "clsx";
import { AlertTriangle, CalendarDays, Clock, Loader2, MessageSquareText } from "lucide-react";
import { Button } from "../../../../shared/ui/button";
import { AddToCalendarButton } from "../../../../shared/components/AddToCalendarButton";
import { portalService, type PortalAppointment } from "../../services/portal.service";
import type { DealDTO } from "../../../../shared/services/deal.service";
import { formatAppointmentDate, sortAppointments } from "../../pages/PortalDealDetail.presentation";
import type { PortalVisitCopy } from "../../lib/portalPersona";
import { canManageAppointment, showsAppointmentActions } from "./StageDetails";

const statusConfig: Record<string, string> = {
  Agendado: "bg-muted text-muted-foreground",
  Confirmado: "bg-status-ok-soft text-status-ok",
  Concluido: "bg-status-info-soft text-status-info",
  "Concluído": "bg-status-info-soft text-status-info",
  Cancelado: "bg-status-critical-soft text-status-critical",
  Reagendado: "bg-status-warning-soft text-status-warning",
  Pendente: "bg-muted text-muted-foreground",
};

export function StageNegotiation({
  deal,
  appointments,
  appointmentsError,
  onRetry,
  onCreateAppointment,
  onRescheduleAppointment,
  onCancelAppointment,
  busyAppointmentId,
  onOpenChat,
  isChatLoading,
  appointmentPropertyLabel,
  visits,
}: {
  deal: DealDTO;
  appointments: PortalAppointment[];
  appointmentsError: boolean;
  onRetry: () => void;
  onCreateAppointment: () => void;
  onRescheduleAppointment: (a: PortalAppointment) => void;
  onCancelAppointment: (a: PortalAppointment) => void;
  busyAppointmentId: string | null;
  onOpenChat: () => void;
  isChatLoading: boolean;
  appointmentPropertyLabel?: string;
  visits: PortalVisitCopy;
}) {
  return (
    <div className="mt-3 p-4 bg-muted/50 border border-border rounded-2xl">
      <p className="text-label text-muted-foreground mb-3">{visits.sectionIntro}</p>
      <div className={clsx("grid grid-cols-1 gap-2 mb-3", visits.canSchedule && "sm:grid-cols-2")}>
        {visits.canSchedule && (
          <Button
            onClick={onCreateAppointment}
            className="h-10 rounded-xl bg-status-ok hover:bg-status-ok/90 text-white font-semibold text-sm"
          >
            <CalendarDays className="w-4 h-4" /> Agendar visita
          </Button>
        )}
        <Button
          onClick={onOpenChat}
          disabled={isChatLoading}
          className="h-10 rounded-xl bg-primary hover:bg-primary-600 text-primary-foreground font-semibold text-sm"
        >
          {isChatLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageSquareText className="w-4 h-4" />} Falar com corretor
        </Button>
      </div>

      {appointmentsError ? (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-status-warning/25 bg-status-warning-soft/60 p-3">
          <div className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
            <p className="text-label text-muted-foreground">Não foi possível carregar seus agendamentos.</p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onRetry} className="shrink-0 bg-card">
            Tentar novamente
          </Button>
        </div>
      ) : appointments && appointments.length > 0 ? (
        <div className="space-y-2">
          {sortAppointments(appointments).map((appt) => (
            <div
              key={appt.id}
              className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-3 p-3 bg-card border border-border rounded-xl shadow-sm sm:grid-cols-[2.5rem_minmax(0,1fr)_auto]"
            >
              <div className="w-10 h-10 rounded-full bg-status-ok-soft flex items-center justify-center text-status-ok flex-shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-foreground">{appt.title || "Visita Agendada"}</p>
                <p className="text-xs text-muted-foreground">
                  {formatAppointmentDate(appt.date)} · {appt.time}{appt.end_time ? "–" + appt.end_time : ""}
                </p>
                {(appt.property || appointmentPropertyLabel) && (
                  <p className="text-xs text-muted-foreground mt-1 truncate">
                    {appt.property || appointmentPropertyLabel}
                  </p>
                )}
              </div>
              <span
                className={clsx(
                  "col-start-2 justify-self-start px-2 py-1 rounded-full text-caption font-bold whitespace-nowrap sm:col-start-3 sm:row-start-1",
                  statusConfig[appt.status] || "bg-muted text-muted-foreground",
                )}
              >
                {appt.status === "Pendente" ? "Aguardando confirmação" : appt.status === "Concluido" ? "Concluído" : appt.status}
              </span>
              {showsAppointmentActions(appt) && (
                <div className="col-span-2 flex flex-wrap gap-2 sm:col-span-1 sm:col-start-2">
                  {canManageAppointment(appt) && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={Boolean(busyAppointmentId)}
                        onClick={() => onRescheduleAppointment(appt)}
                      >
                        Alterar horário
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="text-status-critical"
                        disabled={Boolean(busyAppointmentId)}
                        onClick={() => onCancelAppointment(appt)}
                      >
                        {busyAppointmentId === appt.id ? "Cancelando…" : "Cancelar visita"}
                      </Button>
                    </>
                  )}
                  <AddToCalendarButton
                    appointmentId={appt.id}
                    status={appt.status}
                    date={appt.date}
                    time={appt.time}
                    endTime={appt.end_time}
                    load={() => portalService.downloadDealAppointmentCalendar(deal.id, appt.id)}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-label text-muted-foreground italic">Nenhuma visita agendada.</p>
      )}
    </div>
  );
}
