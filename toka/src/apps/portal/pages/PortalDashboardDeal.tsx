/**
 * PortalDashboardDeal — Layout do Dashboard para a persona com negócio ativo.
 *
 * Layout: progresso → próxima ação → imóvel → atalhos → recomendações
 */
import { Link, useNavigate } from "react-router";
import { NotificationCenter } from "../components/NotificationCenter";
import { SystemNotificationPermissionPrompt } from "../../../shared/components/SystemNotificationPermissionPrompt";
import { RelationshipSwitcher } from "../components/RelationshipSwitcher";
import { AgencyIdentity } from "../components/AgencyIdentity";
import { Button } from "../../../shared/ui/button";
import { PortalPage } from "../shell/PortalPage";
import { DealStageStepper } from "../components/DealStageStepper";
import { getStageMeta } from "../../../shared/deals/dealStages";
import type { PortalCopy, PortalPersona } from "../lib/portalPersona";
import type { DealDTO, ChecklistItemDTO } from "../../../shared/services/deal.service";
import type { PortalPropertySummary, PortalOverviewLead } from "../services/portal.service";
import { DealNextActionCard } from "../components/dashboard/DealNextActionCard";
import { DealPropertyCard } from "../components/dashboard/DealPropertyCard";
import { DealQuickActionsGrid } from "../components/dashboard/DealQuickActionsGrid";
import { getStageProgress } from "../lib/dealDashboardHelpers";
import { DealOtherLeads } from "../components/dashboard/DealOtherLeads";
import { DealRecommendedProperty } from "../components/dashboard/DealRecommendedProperty";
import { PortalSecurityBanner } from "../components/dashboard/PortalSecurityBanner";

export interface PortalDashboardDealProps {
  greeting: string;
  activeDeal: DealDTO;
  copy: PortalCopy;
  persona: PortalPersona;
  deals: DealDTO[];
  activeProperty: PortalPropertySummary | null;
  isPropertyLoading: boolean;
  propertyError: boolean;
  checklist: ChecklistItemDTO[];
  isChecklistLoading: boolean;
  recommendations: PortalPropertySummary[];
  isRecommendationsLoading: boolean;
  recommendationsError: boolean;
  favoriteIds: Set<string>;
  toggleFavoriteMutation: { isPending: boolean };
  chatOpening: boolean;
  cancelLoading: string | null;
  overview: PortalOverviewLead[];
  activeOverviewLead: PortalOverviewLead | null;
  overviewLoading: boolean;
  handleOpenChat: (lead: PortalOverviewLead) => void;
  toggleFavorite: (propertyId: string) => Promise<void>;
  setActiveDealId: (id: string) => void;
  selectOverviewLead: (leadId: string) => void;
  refreshChecklist: (dealId: string) => Promise<void>;
  activeDealId: string | null;
  standaloneLeads: PortalOverviewLead[];
  hasPropertyError: boolean;
  hasRecommendationsError: boolean;
  hasChecklistError: boolean;
  onRetry: () => void;
}

export function PortalDashboardDeal({
  greeting,
  activeDeal,
  copy,
  persona,
  deals,
  activeProperty,
  isPropertyLoading,
  propertyError,
  checklist,
  isChecklistLoading,
  recommendations,
  isRecommendationsLoading,
  recommendationsError,
  favoriteIds,
  toggleFavoriteMutation,
  overview,
  activeOverviewLead,
  overviewLoading,
  standaloneLeads,
  selectOverviewLead,
  setActiveDealId,
  activeDealId,
  refreshChecklist,
  toggleFavorite,
  hasPropertyError,
  hasRecommendationsError,
  hasChecklistError,
  onRetry,
}: PortalDashboardDealProps) {
  const navigate = useNavigate();
  const progress = getStageProgress(activeDeal.status);
  const pendingDocs = checklist.filter((c) => c.status === "PENDING" || c.status === "REJECTED").length;
  const rejectedDocs = checklist.filter((c) => c.status === "REJECTED").length;
  const cityLine = activeProperty
    ? (activeProperty.neighborhood || "") +
      (activeProperty.neighborhood ? ", " : "") +
      (activeProperty.city || "") +
      (activeProperty.city ? ", " : "") +
      (activeProperty.state || "")
    : "";

  const stageMeta = getStageMeta(activeDeal.status);

  return (
    <PortalPage width="xl" className="overflow-x-hidden">
      {/* ── Cabeçalho com saudação ── */}
      <header className="relative flex items-start justify-between gap-4 px-5 pb-5 pt-6 sm:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold text-primary uppercase tracking-wide mb-1">{copy.overviewEyebrow}</p>
          <h1 className="text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-3xl">
            {greeting}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
            {copy.stageHeadline[activeDeal.status] ?? "Acompanhe aqui as etapas do seu negócio."}
          </p>
          <div className="mt-3">
            <AgencyIdentity tenantId={activeDeal.tenant_id} showSiteLink />
          </div>
        </div>
        <div className="relative mt-1 shrink-0">
          <NotificationCenter />
          <SystemNotificationPermissionPrompt />
        </div>
      </header>

      {/* ── Switcher de relações ── */}
      <div className="mb-4 px-5 sm:px-8">
        <RelationshipSwitcher
          deals={deals}
          leads={overview}
          activeDealId={activeDealId}
          activeLeadId={null}
          onSelectDeal={setActiveDealId}
          onSelectLead={(leadId) => navigate("/portal/atendimentos/" + leadId)}
          title="Minhas relações"
        />
      </div>

      {/* ── Alerta de erro parcial ── */}
      {(hasPropertyError || hasRecommendationsError || hasChecklistError) && (
        <div
          role="status"
          className="mx-5 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-warning/25 bg-status-warning-soft/60 p-4 sm:mx-8"
        >
          <p className="text-sm text-muted-foreground">Algumas informações não foram atualizadas. Tente novamente.</p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Tentar novamente
          </Button>
        </div>
      )}

      <div className="px-5 sm:px-8 space-y-4 pb-6">
        <PortalSecurityBanner />

        {/* ── Card Progresso: stepper horizontal ── */}
        <DealStageStepper status={activeDeal.status} />

        {/* ── Card Próxima Ação ── */}
        <DealNextActionCard
          activeDeal={activeDeal}
          pendingDocs={pendingDocs}
          rejectedDocs={rejectedDocs}
          isChecklistLoading={isChecklistLoading}
          refreshChecklist={refreshChecklist}
        />

        {/* ── Card Imóvel do negócio ── */}
        <DealPropertyCard
          activeDeal={activeDeal}
          activeProperty={activeProperty}
          isPropertyLoading={isPropertyLoading}
          propertyError={propertyError}
          progress={progress}
          stageMeta={stageMeta}
          persona={persona}
          copy={copy}
          cityLine={cityLine}
          onRetry={onRetry}
        />

        {/* ── Atalhos rápidos (grid 2×2) ── */}
        <DealQuickActionsGrid
          copy={copy}
          persona={persona}
          activeDeal={activeDeal}
        />

        {/* ── Outros atendimentos (leads sem deal) ── */}
        {standaloneLeads.length > 0 && (
          <DealOtherLeads standaloneLeads={standaloneLeads} />
        )}

        {/* ── Recomendações do deal (carousel horizontal) ── */}
        {copy.recommendationsTitle && (isRecommendationsLoading || recommendationsError || recommendations.length > 0) && (
          <DealRecommendedProperty
            title={copy.recommendationsTitle}
            recommendations={recommendations}
            isRecommendationsLoading={isRecommendationsLoading}
            recommendationsError={recommendationsError}
            favoriteIds={favoriteIds}
            toggleFavoriteMutation={toggleFavoriteMutation}
            toggleFavorite={toggleFavorite}
            onRetry={onRetry}
          />
        )}
      </div>
    </PortalPage>
  );
}
