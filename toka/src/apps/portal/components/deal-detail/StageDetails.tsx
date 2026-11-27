import { clsx } from "clsx";
import {
  AlertTriangle,
  CalendarDays,
  Clock,
  Loader2,
  MessageSquareText,
} from "lucide-react";
import { Button } from "../../../../shared/ui/button";
import { AddToCalendarButton, canAddToCalendar } from "../../../../shared/components/AddToCalendarButton";
import { portalService, PortalAppointment, PortalSignatureView, PortalPartyFieldsUpdateRequest } from "../../services/portal.service";
import { DealDTO, DealStatus, ChecklistItemDTO } from "../../../../shared/services/deal.service";
import { DealSignersList } from "../DealPartiesSection";
import { ChecklistRow } from "./ChecklistRow";
import { ClientSignaturePanel } from "./ClientSignaturePanel";
import {
  formatAppointmentDate,
  sortAppointments,
} from "../../pages/PortalDealDetail.presentation";
import type { PortalVisitCopy } from "../../lib/portalPersona";

/** Status em que a visita já não aceita alteração nem cancelamento pelo cliente. */
export const CLOSED_APPOINTMENT_STATUSES = ["Cancelado", "Concluido", "Concluído", "Em Andamento"];

/** A visita ainda pode ser alterada/cancelada pelo próprio cliente. */
export function canManageAppointment(appt: PortalAppointment): boolean {
  return Boolean(appt.can_manage && appt.updated_at && !CLOSED_APPOINTMENT_STATUSES.includes(appt.status));
}

/**
 * O cartão mostra a linha de ações quando o cliente pode gerir a visita OU
 * quando o compromisso marcado já pode virar arquivo de calendário — baixar o
 * `.ics` é leitura, não depende de `can_manage` (compromisso de outro tipo, como
 * vistoria, também entra).
 */
export function showsAppointmentActions(appt: PortalAppointment): boolean {
  return canManageAppointment(appt)
    || canAddToCalendar({ status: appt.status, date: appt.date, time: appt.time, endTime: appt.end_time });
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
    const statusConfig: Record<string, string> = {
      Agendado: "bg-muted text-muted-foreground",
      Confirmado: "bg-status-ok-soft text-status-ok",
      Concluido: "bg-status-info-soft text-status-info",
      "Concluído": "bg-status-info-soft text-status-info",
      Cancelado: "bg-status-critical-soft text-status-critical",
      Reagendado: "bg-status-warning-soft text-status-warning",
      Pendente: "bg-muted text-muted-foreground",
    };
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
              <div key={appt.id} className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-3 p-3 bg-card border border-border rounded-xl shadow-sm sm:grid-cols-[2.5rem_minmax(0,1fr)_auto]">
                <div className="w-10 h-10 rounded-full bg-status-ok-soft flex items-center justify-center text-status-ok flex-shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-foreground">{appt.title || "Visita Agendada"}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatAppointmentDate(appt.date)} · {appt.time}{appt.end_time ? `–${appt.end_time}` : ""}
                  </p>
                  {(appt.property || appointmentPropertyLabel) && (
                    <p className="text-xs text-muted-foreground mt-1 truncate">{appt.property || appointmentPropertyLabel}</p>
                  )}

                </div>
                <span
                  className={clsx(
                    "col-start-2 justify-self-start px-2 py-1 rounded-full text-caption font-bold whitespace-nowrap sm:col-start-3 sm:row-start-1",
                    statusConfig[appt.status] || "bg-muted text-muted-foreground",
                  )}
                >
                  {/* "Concluido" (sem acento) vem da API; exibimos sempre com acento */}
                  {appt.status === "Pendente" ? "Aguardando confirmação" : appt.status === "Concluido" ? "Concluído" : appt.status}
                </span>
                  {showsAppointmentActions(appt) && (
                    <div className="col-span-2 flex flex-wrap gap-2 sm:col-span-1 sm:col-start-2">
                      {canManageAppointment(appt) && (
                        <>
                          <Button type="button" size="sm" variant="outline" disabled={Boolean(busyAppointmentId)} onClick={() => onRescheduleAppointment(appt)}>Alterar horário</Button>
                          <Button type="button" size="sm" variant="outline" className="text-status-critical" disabled={Boolean(busyAppointmentId)} onClick={() => onCancelAppointment(appt)}>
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

  if (stageKey === "PROPOSAL") {
    const latestProposal = deal.proposals && deal.proposals.length > 0 ? deal.proposals[deal.proposals.length - 1] : null;
    const proposals = deal.proposals || [];
    const proposalStatusConfig = {
      DRAFT: { label: "Rascunho", className: "bg-muted text-foreground/80" },
      SENT: { label: "Enviada", className: "bg-status-info-soft text-status-info" },
      ACCEPTED: { label: "Aceita", className: "bg-status-ok-soft text-status-ok" },
      REJECTED: { label: "Rejeitada", className: "bg-status-critical-soft text-status-critical" },
      COUNTER_OFFER: { label: "Contraproposta", className: "bg-status-warning-soft text-status-warning" },
    } as const;

    return (
      <div className="mt-3 p-4 bg-muted/50 border border-border rounded-2xl">
        {latestProposal ? (
          <div className="bg-card border border-border rounded-xl p-4 shadow-sm">
            <h4 className="text-sm font-bold text-foreground mb-2">Proposta Atual</h4>
            <div className="space-y-1 mb-4">
              <p className="text-label text-muted-foreground flex justify-between">
                <span>Valor:</span>
                <span className="font-semibold text-foreground">
                  {latestProposal.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                </span>
              </p>
              <p className="text-label text-muted-foreground flex justify-between">
                <span>Pagamento:</span>
                <span className="font-semibold text-foreground">{latestProposal.payment_method}</span>
              </p>
              <p className="text-label text-muted-foreground flex justify-between">
                <span>Status:</span>
                <span
                  className={clsx(
                    "text-caption font-bold px-2 py-0.5 rounded",
                    proposalStatusConfig[latestProposal.status]?.className ?? "bg-muted text-foreground/80",
                  )}
                >
                  {proposalStatusConfig[latestProposal.status]?.label ?? latestProposal.status}
                </span>
              </p>
              {latestProposal.status === "COUNTER_OFFER" && latestProposal.counter_value != null && (
                <p className="text-label text-muted-foreground flex justify-between">
                  <span>Contraproposta:</span>
                  <span className="font-semibold text-status-warning">
                    {latestProposal.counter_value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                  </span>
                </p>
              )}
              {latestProposal.notes && (
                <p className="text-xs text-muted-foreground mt-2 bg-muted/50 p-2 rounded-xl italic">"{latestProposal.notes}"</p>
              )}
            </div>

            {latestProposal.status === "ACCEPTED" ? (
              <div className="p-3 rounded-xl bg-status-ok-soft text-status-ok text-label font-semibold">
                Proposta aceita. A equipe foi notificada.
              </div>
            ) : latestProposal.status === "REJECTED" ? (
              <div className="p-3 rounded-xl bg-status-critical-soft text-status-critical text-label font-semibold">
                Proposta rejeitada. A equipe foi notificada.
              </div>
            ) : latestProposal.status === "SENT" || latestProposal.status === "COUNTER_OFFER" ? (
              <div className="flex gap-2">
                <Button
                  onClick={() => onAcceptProposal(latestProposal.id)}
                  disabled={isSubmittingProposal}
                  className="flex-1 h-10 text-label font-bold text-white bg-status-ok rounded-xl hover:bg-status-ok/90 transition-colors"
                >
                  {isSubmittingProposal ? "Aguarde..." : "Aceitar"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => onRejectProposal(latestProposal.id)}
                  disabled={isSubmittingProposal}
                  className="flex-1 h-10 text-label font-bold text-foreground/80 rounded-xl border-border hover:bg-muted/50 transition-colors"
                >
                  Contraproposta
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-label text-muted-foreground">Aguardando o envio da primeira proposta.</p>
        )}

        {proposals.length > 0 && (
          <div className="mt-3 space-y-2">
            <p className="text-xs font-bold text-foreground/80">Histórico</p>
            <div className="space-y-2">
              {proposals
                .slice()
                .reverse()
                .map((p, idx) => (
                  <div key={p.id ?? idx} className="bg-card border border-border rounded-xl p-3 shadow-sm">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-label font-bold text-foreground">
                        {p.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                      </p>
                      <span
                        className={clsx(
                          "text-caption font-bold px-2 py-0.5 rounded",
                          proposalStatusConfig[p.status]?.className ?? "bg-muted text-foreground/80",
                        )}
                      >
                        {proposalStatusConfig[p.status]?.label ?? p.status}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {p.payment_method} · {formatDate(p.created_at)}
                    </p>
                    {p.status === "COUNTER_OFFER" && p.counter_value != null && (
                      <p className="text-xs font-semibold text-status-warning mt-1">
                        Contraproposta: {p.counter_value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                      </p>
                    )}
                    {p.notes && <p className="text-xs text-muted-foreground mt-1 italic">"{p.notes}"</p>}
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (stageKey === "ANALYSIS") {
    if (checklistError) {
      return (
        <div className="mt-3 flex items-start justify-between gap-3 rounded-2xl border border-status-warning/25 bg-status-warning-soft/60 p-4">
          <div className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-foreground">Documentos indisponíveis</p>
              <p className="mt-0.5 text-label text-muted-foreground">Não foi possível carregar as pendências desta análise.</p>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onRetry} className="shrink-0 bg-card">
            Tentar novamente
          </Button>
        </div>
      );
    }
    const myPartyId = deal.my_party_id;
    const relevantItems = checklist
      .filter((c) => c.category === "financeiro" || c.category === "pessoal" || c.category === "imovel" || c.category === "juridico" || c.category === "outros")
      .filter((c) => !c.party_id || !myPartyId || c.party_id === myPartyId);
    if (relevantItems.length === 0) {
      return (
        <div className="mt-3 p-3 bg-muted/50 rounded-2xl">
          <p className="text-label text-muted-foreground">
            {deal.due_diligence?.status === "APPROVED"
              ? "Análise aprovada com sucesso."
              : deal.due_diligence?.score_serasa
                ? `Score Serasa: ${deal.due_diligence.score_serasa}`
                : "Aguardando documentos para iniciar a análise."}
          </p>
        </div>
      );
    }
    return (
      <div className="mt-3 space-y-2">
        {relevantItems.map((item) => (
          <ChecklistRow key={item.id} item={item} onUpload={onUpload} onUpdatePartyFields={onUpdatePartyFields} dealParties={deal.parties} />
        ))}
      </div>
    );
  }

  if (stageKey === "CONTRACT") {
    if (deal.status !== "CONTRACT" && deal.status !== "CONVERTED") {
      return (
        <div className="mt-3 p-3 bg-muted/50 rounded-2xl">
          <p className="text-label text-muted-foreground">O contrato será gerado após a aprovação da análise.</p>
        </div>
      );
    }

    const mySignerInfo = deal.signers?.find((s) => s.email === userEmail);

    return (
      <div className="mt-3 p-4 bg-muted/50 border border-border rounded-2xl space-y-4">
        <p className="text-label text-muted-foreground">O contrato está pronto para assinatura digital.</p>

        {mySignerInfo && (
          <ClientSignaturePanel dealId={deal.id} userEmail={userEmail} mySignerInfo={mySignerInfo} realtimeNonce={signatureRealtimeNonce} />
        )}

        <DealSignersList signers={deal.signers} myEmail={userEmail} signatureSnapshot={signatureView ?? undefined} />
      </div>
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

function formatDate(date: string | Date | undefined): string {
  if (!date) return "";
  try {
    const d = new Date(date);
    return d.toLocaleDateString("pt-BR");
  } catch {
    return String(date);
  }
}
