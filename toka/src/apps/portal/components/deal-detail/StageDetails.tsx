import { portalService, PortalAppointment, PortalSignatureView, PortalPartyFieldsUpdateRequest } from "../../services/portal.service";
import { DealDTO, DealStatus, ChecklistItemDTO } from "../../../../shared/services/deal.service";
import { canAddToCalendar } from "../../../../shared/components/AddToCalendarButton";
import type { PortalVisitCopy } from "../../lib/portalPersona";
import { StageNegotiation } from "./StageNegotiation";
import { StageProposal } from "./StageProposal";
import { StageAnalysis } from "./StageAnalysis";
import { StageContract } from "./StageContract";

/** Status em que a visita já não aceita alteração nem cancelamento pelo cliente. */
export const CLOSED_APPOINTMENT_STATUSES = ["Cancelado", "Concluido", "Concluído", "Em Andamento"];

/** A visita ainda pode ser alterada/cancelada pelo próprio cliente. */
export function canManageAppointment(appt: PortalAppointment): boolean {
  return Boolean(appt.can_manage && appt.updated_at && !CLOSED_APPOINTMENT_STATUSES.includes(appt.status));
}

/**
 * O cartão mostra a linha de ações quando o cliente pode gerir a visita OU
 * quando o compromisso marcado já pode virar arquivo de calendário.
 */
export function showsAppointmentActions(appt: PortalAppointment): boolean {
  return (
    canManageAppointment(appt) ||
    canAddToCalendar({ status: appt.status, date: appt.date, time: appt.time, endTime: appt.end_time })
  );
}

export function StageDetails({
  stageKey,
  deal,
  checklist,
  appointments,
  checklistError,
  appointmentsError,
  onRetry,
  onUpload,
  onUpdatePartyFields,
  onCreateAppointment,
  onRescheduleAppointment,
  onCancelAppointment,
  busyAppointmentId,
  onOpenChat,
  isChatLoading,
  onAcceptProposal,
  onRejectProposal,
  userEmail,
  isSubmittingProposal,
  signatureRealtimeNonce,
  signatureView,
  appointmentPropertyLabel,
  visits,
}: {
  stageKey: DealStatus;
  deal: DealDTO;
  checklist: ChecklistItemDTO[];
  appointments: PortalAppointment[];
  checklistError: boolean;
  appointmentsError: boolean;
  onRetry: () => void;
  onUpload: (id: string, file: File) => void;
  onUpdatePartyFields: (id: string, req: PortalPartyFieldsUpdateRequest) => Promise<void>;
  onCreateAppointment: () => void;
  onRescheduleAppointment: (a: PortalAppointment) => void;
  onCancelAppointment: (a: PortalAppointment) => void;
  busyAppointmentId: string | null;
  onOpenChat: () => void;
  isChatLoading: boolean;
  onAcceptProposal: (id: string) => void;
  onRejectProposal: (id: string) => void;
  userEmail?: string;
  isSubmittingProposal: boolean;
  signatureRealtimeNonce?: number;
  signatureView?: PortalSignatureView | null;
  appointmentPropertyLabel?: string;
  /** Quem pode agendar visita neste negócio (a fonte é o dicionário por persona). */
  visits: PortalVisitCopy;
}) {
  if (stageKey === "NEGOTIATION") {
    return (
      <StageNegotiation
        deal={deal}
        appointments={appointments}
        appointmentsError={appointmentsError}
        onRetry={onRetry}
        onCreateAppointment={onCreateAppointment}
        onRescheduleAppointment={onRescheduleAppointment}
        onCancelAppointment={onCancelAppointment}
        busyAppointmentId={busyAppointmentId}
        onOpenChat={onOpenChat}
        isChatLoading={isChatLoading}
        appointmentPropertyLabel={appointmentPropertyLabel}
        visits={visits}
      />
    );
  }

  if (stageKey === "PROPOSAL") {
    return (
      <StageProposal
        deal={deal}
        onAcceptProposal={onAcceptProposal}
        onRejectProposal={onRejectProposal}
        isSubmittingProposal={isSubmittingProposal}
      />
    );
  }

  if (stageKey === "ANALYSIS") {
    return (
      <StageAnalysis
        deal={deal}
        checklist={checklist}
        checklistError={checklistError}
        onRetry={onRetry}
        onUpload={onUpload}
        onUpdatePartyFields={onUpdatePartyFields}
      />
    );
  }

  if (stageKey === "CONTRACT") {
    return (
      <StageContract
        deal={deal}
        userEmail={userEmail}
        signatureRealtimeNonce={signatureRealtimeNonce}
        signatureView={signatureView}
      />
    );
  }

  const historyEntry = deal.history?.slice().reverse().find((h) => h.status === stageKey);
  if (historyEntry?.notes) {
    return (
      <div className="mt-3 p-3 bg-muted/50 rounded-2xl">
        <p className="text-label text-muted-foreground">{historyEntry.notes}</p>
      </div>
    );
  }

  return null;
}

// Re-export portalService so StageNegotiation can use it without direct import loops
export { portalService };
