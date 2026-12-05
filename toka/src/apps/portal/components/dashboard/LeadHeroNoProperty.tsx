/**
 * LeadHeroNoProperty — Ramo A do LeadHeroPropertyCard.
 *
 * Exibido quando o lead não possui imóvel recomendado.
 * Mostra card de visita/contato com ações disponíveis.
 */
import {
  CalendarDays,
  Loader2,
  MessageSquareText,
  UserRound,
} from "lucide-react";
import { portalService, type PortalOverviewLead } from "../../services/portal.service";
import { PortalVisitActions } from "../PortalVisitActions";
import type { PortalCopy } from "../../lib/portalPersona";

export interface LeadHeroNoPropertyProps {
  lead: PortalOverviewLead;
  copy: PortalCopy;
  chatOpening: boolean;
  cancelLoading: string | null;
  dealIdByLead: Map<string, string>;
  handleOpenChat: (lead: PortalOverviewLead) => void;
  openVisitPicker: (lead: PortalOverviewLead) => void;
  handleCancelVisit: (lead: PortalOverviewLead) => Promise<void>;
}

export function LeadHeroNoProperty({
  lead,
  copy,
  chatOpening,
  cancelLoading,
  dealIdByLead,
  handleOpenChat,
  openVisitPicker,
  handleCancelVisit,
}: LeadHeroNoPropertyProps) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center gap-2 mb-3">
        <CalendarDays className="w-4 h-4 text-primary" />
        <h2 className="text-base font-bold text-foreground">{copy.visitsTitle}</h2>
      </div>
      <p className="text-sm text-muted-foreground mb-4">
        {copy.propertyVisitCta
          ? "Visitas agendadas pela imobiliária aparecem aqui. Você pode alterar o horário ou cancelar quando precisar."
          : copy.visitsEmptyBody}
      </p>

      {/* Corretor */}
      {lead.broker_name && (
        <div className="flex items-center gap-2 mb-3 p-3 rounded-xl border border-border bg-muted/50">
          {lead.broker_avatar ? (
            <img src={lead.broker_avatar} alt={lead.broker_name} className="w-8 h-8 rounded-full object-cover" />
          ) : (
            <div className="w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center">
              <UserRound className="w-4 h-4 text-primary" />
            </div>
          )}
          <div>
            <p className="text-caption text-muted-foreground">Seu corretor</p>
            <p className="text-sm font-semibold text-foreground">{lead.broker_name}</p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => handleOpenChat(lead)}
          disabled={chatOpening}
          className="inline-flex items-center gap-2 rounded-xl border border-border bg-muted hover:bg-muted/60 px-4 py-2.5 text-sm font-semibold text-foreground transition-colors disabled:opacity-60"
        >
          {chatOpening ? (
            <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
          ) : (
            <MessageSquareText className="w-4 h-4 text-muted-foreground" />
          )}
          Falar com meu corretor
        </button>
        {lead.visit_request?.status ? (
          <PortalVisitActions
            lead={lead}
            dealId={dealIdByLead.get(lead.id)}
            loadCalendar={() => portalService.downloadLeadVisitCalendar(lead.id)}
            cancelLoading={cancelLoading === lead.id}
            onReschedule={openVisitPicker}
            onCancel={handleCancelVisit}
          />
        ) : (
          <p className="text-sm text-muted-foreground self-center">{copy.visitsEmptyBody}</p>
        )}
      </div>
    </div>
  );
}
