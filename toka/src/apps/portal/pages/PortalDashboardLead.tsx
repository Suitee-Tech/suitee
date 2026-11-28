/**
 * PortalDashboardLead — Layout do Dashboard para a persona Lead (sem deal ativo).
 *
 * Foco: imóvel recomendado hero + status do atendimento + visita + atalhos
 */
import { type PortalOverviewLead } from "../services/portal.service";
import { NotificationCenter } from "../components/NotificationCenter";
import { SystemNotificationPermissionPrompt } from "../../../shared/components/SystemNotificationPermissionPrompt";
import { RelationshipSwitcher } from "../components/RelationshipSwitcher";
import { PortalError, PortalLoading } from "../components/PortalState";
import { AppointmentPickerDialog, type AppointmentPickerValues } from "../components/AppointmentPickerDialog";
import { PortalPage } from "../shell/PortalPage";
import { isVisitClosed, visitPickerDefaults } from "./portalVisitPresentation";
import type { PortalCopy } from "../lib/portalPersona";
import type { DealDTO } from "../../../shared/services/deal.service";
import { LeadHeroPropertyCard } from "../components/dashboard/LeadHeroPropertyCard";
import { LeadMatchedPropertiesList } from "../components/dashboard/LeadMatchedPropertiesList";
import { LeadQuickActionsGrid } from "../components/dashboard/LeadQuickActionsGrid";
import { LeadMainCard } from "../components/dashboard/LeadMainCard";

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
          <LeadMainCard lead={activeOverviewLead} />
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
