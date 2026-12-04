import { useState } from "react";
import { clsx } from "clsx";
import { AddToCalendarButton } from "../../../shared/components/AddToCalendarButton";
import { ConfirmDialog } from "../../../shared/components/ConfirmDialog";
import { portalService, type PortalOverviewLead } from "../services/portal.service";
import { isVisitClosed, visitStatusLabel, visitStatusClass } from "../pages/portalVisitPresentation";

function visitDate(iso?: string) {
  if (!iso) return "Data não informada";
  const [year, month, day] = iso.split("-");
  return day && month && year ? `${day}/${month}/${year}` : iso;
}

export function PortalVisitActions({ lead, dealId, loadCalendar, cancelLoading, onReschedule, onCancel }: {
  lead: PortalOverviewLead;
  /**
   * Negócio do lead. O `.ics` do portal é servido por negócio (a agenda do
   * negócio também devolve as visitas anteriores do lead), e sem ele não há
   * rota do cliente que entregue o arquivo — por isso o botão não aparece.
   */
  dealId?: string;
  /** Baixa pelo negócio quando existe; a visita pré-negócio usa o próprio lead. */
  loadCalendar?: () => Promise<Blob>;
  cancelLoading: boolean;
  onReschedule: (lead: PortalOverviewLead) => void;
  onCancel: (lead: PortalOverviewLead) => Promise<void>;
}) {
  const [confirmCancellation, setConfirmCancellation] = useState(false);
  const visit = lead.visit_request;
  if (!visit?.status) return null;
  const appointmentId = visit.appointment_id;
  const confirmed = ["Confirmado", "Reagendado", "Em Andamento"].includes(visit.status);
  const schedule = `${visitDate(visit.date)} · ${visit.time || "Horário não informado"}${visit.end_time ? `–${visit.end_time}` : ""}`;
  const matchedPropertyTitle = visit.property_id
    ? lead.matched_properties?.find((m) => m.property?.id === visit.property_id)?.property?.title
    : undefined;
  const property = visit.property_id && visit.property_id !== lead.recommended_property_id
    ? matchedPropertyTitle || "Imóvel da visita"
    : lead.recommended_property?.title || matchedPropertyTitle || "Imóvel da visita";
  return <div className="w-full flex flex-col gap-2">
    {/* Badge de status da visita — full-width, centralizado */}
    <span className={clsx("w-full inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold", visitStatusClass(visit))}>
      {visitStatusLabel(visit)} · {schedule}
    </span>
    {/* Botões full-width */}
    {isVisitClosed(visit) ? (
      <button type="button" onClick={() => onReschedule(lead)}
        className="w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background hover:bg-muted text-sm font-semibold text-foreground transition-colors">
        Agendar novamente
      </button>
    ) : <>
      <button type="button" onClick={() => onReschedule(lead)} disabled={cancelLoading}
        className="w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background hover:bg-muted text-sm font-semibold text-foreground transition-colors disabled:opacity-60">
        Alterar horário
      </button>
      <button type="button"
        onClick={() => confirmed ? setConfirmCancellation(true) : void onCancel(lead).catch(() => {})}
        disabled={cancelLoading}
        className="w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-status-critical/30 bg-status-critical-soft hover:bg-status-critical/10 text-sm font-semibold text-status-critical transition-colors disabled:opacity-60">
        {cancelLoading ? "Cancelando…" : confirmed ? "Cancelar visita" : "Cancelar solicitação"}
      </button>
    </>}
    {/* AddToCalendar como botão secundário full-width, se houver */}
    {(loadCalendar || dealId) && appointmentId && (
      <AddToCalendarButton
        appointmentId={appointmentId}
        status={visit.status}
        date={visit.date}
        time={visit.time}
        endTime={visit.end_time}
        load={loadCalendar ?? (() => portalService.downloadDealAppointmentCalendar(dealId!, appointmentId))}
      />
    )}
    <ConfirmDialog open={confirmCancellation} title="Cancelar visita confirmada?" variant="warning"
      description={<>{property}<br />{schedule}<br />A visita será cancelada também na agenda da imobiliária. Para mudar o horário, use "Alterar horário".</>}
      confirmLabel="Cancelar visita" cancelLabel="Manter visita"
      onCancel={() => setConfirmCancellation(false)}
      onConfirm={async () => { await onCancel(lead); setConfirmCancellation(false); }} />
  </div>;
}
