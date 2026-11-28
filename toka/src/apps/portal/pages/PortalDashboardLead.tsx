/**
 * PortalDashboardLead — Layout do Dashboard para a persona Lead (sem deal ativo).
 *
 * Foco: imóvel recomendado hero + status do atendimento + visita + atalhos
 */
import { Link } from "react-router";
import { clsx } from "clsx";
import { type PortalOverviewLead } from "../services/portal.service";
import { ChevronRight, ArrowRight } from "lucide-react";
import { NotificationCenter } from "../components/NotificationCenter";
import { SystemNotificationPermissionPrompt } from "../../../shared/components/SystemNotificationPermissionPrompt";
import { RelationshipSwitcher } from "../components/RelationshipSwitcher";
import { AgencyIdentity } from "../components/AgencyIdentity";
import { PortalError, PortalLoading } from "../components/PortalState";
import { AppointmentPickerDialog, type AppointmentPickerValues } from "../components/AppointmentPickerDialog";
import { Button } from "../../../shared/ui/button";
import { PortalPage } from "../shell/PortalPage";
import { isVisitClosed, visitPickerDefaults } from "./portalVisitPresentation";
import {
  effectiveLeadStatus,
  leadJourney,
  leadRelationDate,
  leadStatusLabel,
  nextLeadAction,
  relationshipDateLabel,
  roleLabelForLead,
} from "../lib/portalRelationship";
import type { PortalCopy } from "../lib/portalPersona";
import type { DealDTO } from "../../../shared/services/deal.service";
import { LeadHeroPropertyCard } from "../components/dashboard/LeadHeroPropertyCard";
import { LeadMatchedPropertiesList } from "../components/dashboard/LeadMatchedPropertiesList";
import { LeadQuickActionsGrid } from "../components/dashboard/LeadQuickActionsGrid";

/** Stepper de jornada do lead */
function LeadJourneyProgress({ lead }: { lead: PortalOverviewLead }) {
  const steps = leadJourney(effectiveLeadStatus(lead));
  const currentIdx = steps.findIndex((s) => s.state === "current");
  const doneCount = steps.filter((s) => s.state === "done").length;

  return (
    <div className="relative">
      {/* Linha de conexão atrás das bolinhas */}
      <div className="absolute top-[14px] left-0 right-0 h-px bg-border" aria-hidden="true" />
      {/* Preenchimento proporcional */}
      <div
        className="absolute top-[14px] left-0 h-px bg-primary transition-all duration-500"
        style={{
          width: currentIdx >= 0
            ? `${((doneCount + 0.5) / steps.length) * 100}%`
            : `${(doneCount / steps.length) * 100}%`,
        }}
        aria-hidden="true"
      />

      {/* Bolinhas + labels */}
      <div className="relative flex justify-between gap-0">
        {steps.map((step, i) => {
          const isDone = step.state === "done";
          const isCurrent = step.state === "current";
          return (
            <div key={step.key} className="flex flex-col items-center gap-1.5" style={{ flex: "1 1 0", minWidth: 0 }}>
              {/* Bolinha */}
              <div
                className={clsx(
                  "relative z-10 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all shrink-0",
                  isDone
                    ? "bg-primary border-primary text-primary-foreground"
                    : isCurrent
                    ? "bg-background border-primary shadow-[0_0_0_3px] shadow-primary/20"
                    : "bg-background border-border",
                )}
              >
                {isDone ? (
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  <span className={clsx("text-[10px] font-bold", isCurrent ? "text-primary" : "text-muted-foreground/50")}>
                    {i + 1}
                  </span>
                )}
              </div>
              {/* Label */}
              <span
                className={clsx(
                  "text-[10px] font-semibold leading-tight text-center w-full px-0.5",
                  isDone || isCurrent ? "text-primary" : "text-muted-foreground/50",
                )}
              >
                {step.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface PortalDashboardLeadProps {
  greeting: string;
  copy: PortalCopy;
  overview: PortalOverviewLead[];
  activeOverviewLead: PortalOverviewLead | null;
  overviewLoading: boolean;
  overviewError: boolean;
  overviewRefetch: () => void;
  deals: DealDTO[];
  visitOpen: boolean;
  setVisitOpen: (v: boolean) => void;
  visitLead: PortalOverviewLead | null;
  cancelLoading: string | null;
  chatOpening: boolean;
  standaloneLeads: PortalOverviewLead[];
  selectOverviewLead: (id: string) => void;
  handleOpenChat: (lead: PortalOverviewLead) => void;
  handleRequestVisit: (values: AppointmentPickerValues) => Promise<void>;
  handleCancelVisit: (lead: PortalOverviewLead) => Promise<void>;
  openVisitPicker: (lead: PortalOverviewLead) => void;
  toggleFavorite: (propertyId: string) => Promise<void>;
  setActiveDealId: (id: string) => void;
  dealIdByLead: Map<string, string>;
}

export function PortalDashboardLead({
  greeting,
  copy,
  overview,
  activeOverviewLead,
  overviewLoading,
  overviewError,
  overviewRefetch,
  deals,
  visitOpen,
  setVisitOpen,
  visitLead,
  cancelLoading,
  chatOpening,
  standaloneLeads: _standaloneLeads,
  selectOverviewLead,
  handleOpenChat,
  handleRequestVisit,
  handleCancelVisit,
  openVisitPicker,
  setActiveDealId,
  dealIdByLead,
}: PortalDashboardLeadProps) {
  // handleCancelVisit from parent takes a full lead; adapter for LeadHeroPropertyCard
  const handleCancelVisitById = (leadId: string, _visitId: string) => {
    const lead = overview.find((l) => l.id === leadId);
    if (lead) void handleCancelVisit(lead);
  };

  return (
    <PortalPage width="xl" className="px-5 pt-6 pb-10 overflow-x-hidden">
      {/* ── Cabeçalho ── */}
      <header className="flex items-start justify-between gap-3 mb-6">
        <div className="min-w-0">
          <h1 className="text-[28px] font-bold tracking-tight text-foreground leading-tight">
            {greeting} 👋
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {copy.journeyBody}
          </p>
        </div>
        <div className="relative mt-1 shrink-0">
          <NotificationCenter />
          <SystemNotificationPermissionPrompt />
        </div>
      </header>

      <div className="space-y-4">
        {activeOverviewLead ? (
          <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
            {/* Header do card: agência + badge colorido */}
            <div className="flex items-center justify-between gap-2 px-5 pt-5 pb-4 border-b border-border">
              <AgencyIdentity tenantId={activeOverviewLead.tenant_id} showSiteLink />
              <span className={clsx(
                "rounded-full px-2.5 py-1 text-caption font-bold shrink-0",
                ["Visita", "Atendimento", "Visita agendada"].some((s) => effectiveLeadStatus(activeOverviewLead).includes(s))
                  ? "bg-status-ok-soft text-status-ok border border-status-ok/20"
                  : effectiveLeadStatus(activeOverviewLead).toLowerCase().includes("contato")
                    ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400"
                    : "bg-primary/10 text-primary",
              )}>
                {leadStatusLabel(effectiveLeadStatus(activeOverviewLead))}
              </span>
            </div>

            <div className="p-5 space-y-4">
              {/* PRÓXIMA AÇÃO — callout visual */}
              <div className="flex items-start gap-3 rounded-xl bg-primary/[0.08] border border-primary/15 p-4">
                <div className="mt-0.5 shrink-0 w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center">
                  <ArrowRight className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-primary mb-0.5">Próxima ação</p>
                  <p className="text-sm font-bold text-foreground leading-snug">{nextLeadAction(activeOverviewLead).title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">{nextLeadAction(activeOverviewLead).description}</p>
                </div>
              </div>

              {/* STEPPER VISUAL de etapas */}
              <LeadJourneyProgress lead={activeOverviewLead} />

              {/* Meta: corretor + data */}
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{roleLabelForLead(activeOverviewLead)}</span>
                {leadRelationDate(activeOverviewLead) && (
                  <span>Atualizado em {relationshipDateLabel(leadRelationDate(activeOverviewLead))}</span>
                )}
              </div>

              {/* CTA: Button outline w-full */}
              <Button variant="outline" className="w-full" asChild>
                <Link to={"/portal/atendimentos/" + activeOverviewLead.id}>
                  Ver atendimento completo
                  <ChevronRight className="ml-1 size-4" />
                </Link>
              </Button>
            </div>
          </div>
        ) : null}

        {/* ── Card: Switcher de atendimentos ── */}
        {overview.length > 1 && (
          <RelationshipSwitcher
            deals={deals}
            leads={overview}
            activeLeadId={activeOverviewLead?.id}
            onSelectDeal={setActiveDealId}
            onSelectLead={selectOverviewLead}
            title="Meus atendimentos"
          />
        )}
        {overviewLoading && <PortalLoading rows={2} header={false} className="px-0 pb-0 pt-0" />}
        {overviewError && !overviewLoading && (
          <PortalError
            title="Não foi possível carregar sua busca"
            description="Você ainda pode explorar os imóveis ou tentar novamente."
            onRetry={overviewRefetch}
            className="py-8"
          />
        )}

        {/* ── Card Hero: Imóvel recomendado ── */}
        {!overviewLoading && activeOverviewLead && (
          <LeadHeroPropertyCard
            lead={activeOverviewLead}
            copy={copy}
            chatOpening={chatOpening}
            cancelLoading={cancelLoading}
            dealIdByLead={dealIdByLead}
            handleOpenChat={handleOpenChat}
            openVisitPicker={openVisitPicker}
            handleCancelVisit={handleCancelVisitById}
          />
        )}

        <AppointmentPickerDialog
          open={visitOpen}
          onOpenChange={setVisitOpen}
          onSubmit={handleRequestVisit}
          propertyLabel={visitLead?.recommended_property?.title}
          mode={visitLead?.visit_request && !isVisitClosed(visitLead.visit_request) ? "reschedule" : "create"}
          defaultValues={visitPickerDefaults(visitLead?.visit_request)}
        />

        {/* ── Imóveis que combinam com você ── */}
        {!overviewLoading && activeOverviewLead && (activeOverviewLead.matched_properties?.length ?? 0) > 0 && (
          <LeadMatchedPropertiesList lead={activeOverviewLead} />
        )}

        {/* ── Atalhos rápidos (grid 2×2) ── */}
        <LeadQuickActionsGrid copy={copy} />

        {/* Texto informativo de quando vai aparecer o negócio */}
        {!activeOverviewLead && (
          <p className="text-xs text-muted-foreground text-center px-4 pb-2">
            Assim que um negócio for aberto para você, ele aparece aqui — acompanhe propostas, imóveis, financeiro e documentos.
          </p>
        )}
      </div>
    </PortalPage>
  );
}
