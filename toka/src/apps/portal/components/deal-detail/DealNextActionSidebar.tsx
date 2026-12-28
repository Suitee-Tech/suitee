import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Loader2,
  MessageSquareText,
} from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../../../../shared/ui/button";
import { PortalSection } from "../PortalState";
import { PortalAgencySiteCard } from "../PortalAgencySiteCard";
import {
  PORTAL_DEAL_STAGES,
  formatPortalDateTime,
  getChecklistProgress,
  getPortalDealNextAction,
  getPortalDealStatus,
} from "../../pages/PortalDealDetail.presentation";
import { TONE_STYLES } from "./dealDetailStyles";
import { usePortalDealDetail } from "../../hooks/usePortalDealDetail";
import type { PortalAppointment } from "../../services/portal.service";

type DealDetailReturn = ReturnType<typeof usePortalDealDetail>;
type PortalDeal = NonNullable<DealDetailReturn["deal"]>;

export interface DealNextActionSidebarProps {
  deal: PortalDeal;
  nextAction: ReturnType<typeof getPortalDealNextAction>;
  checklistProgress: ReturnType<typeof getChecklistProgress>;
  appointments: PortalAppointment[];
  chatLoadingDeal: boolean;
  canScheduleVisit?: boolean;
  onNextAction: () => void;
  onOpenChat: () => void;
  onScrollToNegotiation: () => void;
  onOpenSchedule: () => void;
}

export function DealNextActionSidebar({
  deal,
  nextAction,
  checklistProgress,
  appointments,
  chatLoadingDeal,
  canScheduleVisit,
  onNextAction,
  onOpenChat,
  onScrollToNegotiation,
  onOpenSchedule,
}: DealNextActionSidebarProps) {
  const dealStatus = getPortalDealStatus(deal.status);

  return (
    <aside className="space-y-4 min-w-0 lg:sticky lg:top-24 lg:col-start-2 lg:row-start-1">
      {/* Card próxima ação */}
      <div className={clsx("rounded-3xl border p-5 shadow-sm", TONE_STYLES[nextAction.tone].card)}>
        <div
          className={clsx(
            "mb-4 flex h-10 w-10 items-center justify-center rounded-2xl",
            TONE_STYLES[nextAction.tone].icon,
          )}
        >
          {nextAction.tone === "warning" || nextAction.tone === "critical" ? (
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          ) : nextAction.tone === "success" ? (
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          ) : (
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          )}
        </div>
        <p className="text-caption font-bold uppercase tracking-wide text-muted-foreground">
          Próxima ação
        </p>
        <h2 className="mt-1 text-lg font-bold text-foreground">{nextAction.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {nextAction.description}
        </p>
        {nextAction.label && (
          <Button
            type="button"
            onClick={onNextAction}
            className="mt-5 h-11 w-full rounded-xl font-bold"
          >
            {nextAction.label}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
      </div>

      <PortalAgencySiteCard tenantId={deal.tenant_id} />

      {/* Acesso rápido */}
      <PortalSection title="Acesso rápido" subtitle="Resolva tudo sem sair da sua jornada">
        <div className="grid gap-2">
          <Button
            variant="outline"
            onClick={onOpenChat}
            disabled={chatLoadingDeal}
            className="h-11 justify-start rounded-xl"
          >
            {chatLoadingDeal ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <MessageSquareText className="h-4 w-4" />
            )}
            Falar com a imobiliária
          </Button>
          <Button
            variant="outline"
            onClick={onScrollToNegotiation}
            className="h-11 justify-start rounded-xl"
          >
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            Ver agendamentos{appointments.length > 0 ? " (" + appointments.length + ")" : ""}
          </Button>
          {(canScheduleVisit ?? (deal.my_role !== "owner" && deal.my_role !== "guarantor" && deal.my_role !== "witness")) &&
            deal.status !== "CANCELLED" &&
            deal.status !== "CONVERTED" && (
            <Button
              variant="outline"
              onClick={onOpenSchedule}
              className="h-11 justify-start rounded-xl"
            >
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              Solicitar visita
            </Button>
          )}
        </div>
      </PortalSection>

      {/* Resumo do processo */}
      <PortalSection title="Resumo do processo">
        <dl className="space-y-3 text-sm">
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted-foreground flex-shrink-0">Etapa atual</dt>
            <dd className="text-right font-semibold text-foreground min-w-0 truncate max-w-[60%]">
              {PORTAL_DEAL_STAGES.find((stage) => stage.key === deal.status)?.label ??
                dealStatus.label}
            </dd>
          </div>
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted-foreground flex-shrink-0">Início</dt>
            <dd className="text-right font-semibold text-foreground min-w-0 tabular-nums">
              {formatPortalDateTime(deal.created_at) ?? "Não informado"}
            </dd>
          </div>
          {checklistProgress.total > 0 && (
            <div className="flex items-start justify-between gap-4">
              <dt className="text-muted-foreground">Documentos</dt>
              <dd className="text-right font-semibold text-foreground">
                {checklistProgress.percent}% enviados
              </dd>
            </div>
          )}
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted-foreground">Identificação</dt>
            <dd className="text-right font-semibold text-foreground">
              {deal.display_id || "#" + deal.id.slice(0, 8)}
            </dd>
          </div>
        </dl>
      </PortalSection>
    </aside>
  );
}
