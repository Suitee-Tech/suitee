/**
 * PortalDashboard — Home principal do Portal do Cliente.
 *
 * Dois layouts distintos por persona:
 *   • Lead (sem deal ativo): delegado a PortalDashboardLead
 *   • Negócio ativo (NEGOTIATION→CONTRACT): delegado a PortalDashboardDeal
 *
 * Wave XXV: lógica extraída para usePortalDashboard.ts
 * Componente passa a ser puramente orquestrador de sub-layouts.
 */
import { usePortalDashboard } from "../hooks/usePortalDashboard";
import { PortalLoading, PortalError } from "../components/PortalState";
import { PortalPage } from "../shell/PortalPage";
import { PortalDashboardLead } from "./PortalDashboardLead";
import { PortalDashboardDeal } from "./PortalDashboardDeal";

export function PortalDashboard() {
  const {
    greeting,
    deals,
    activeDeal,
    activeDealId,
    isLoading,
    error,
    retry,
    setActiveDealId,
    activeProperty,
    checklist,
    recommendations,
    isChecklistLoading,
    isPropertyLoading,
    isRecommendationsLoading,
    propertyError,
    recommendationsError,
    hasPropertyError,
    hasRecommendationsError,
    hasChecklistError,
    overview,
    overviewLoading,
    overviewError,
    activeOverviewLead,
    standaloneLeads,
    visitLead,
    dealIdByLead,
    persona,
    copy,
    visitOpen,
    setVisitOpen,
    cancelLoading,
    favoriteIds,
    toggleFavoriteMutation,
    chatOpening,
    selectOverviewLead,
    openVisitPicker,
    handleRequestVisit,
    handleOpenChat,
    handleCancelVisit,
    toggleFavorite,
    refreshChecklist,
    retryOverview,
    overviewRefetch,
  } = usePortalDashboard();

  if (isLoading) {
    return <PortalLoading rows={4} />;
  }

  if (error && deals.length === 0) {
    return (
      <PortalPage width="xl" className="px-5 pt-8 overflow-x-hidden">
        <header>
          <h1 className="text-[24px] font-bold text-foreground tracking-tight">{greeting}</h1>
        </header>
        <div className="mt-6">
          <PortalError onRetry={retry} />
        </div>
      </PortalPage>
    );
  }

  /* ─────────────────────────────────────────────────────────────────────
     PERSONA: LEAD (sem deal ativo na esteira)
  ───────────────────────────────────────────────────────────────────────*/
  if (!activeDeal) {
    return (
      <PortalDashboardLead
        greeting={greeting}
        copy={copy}
        overview={overview}
        activeOverviewLead={activeOverviewLead}
        overviewLoading={overviewLoading}
        overviewError={overviewError}
        overviewRefetch={overviewRefetch}
        deals={deals}
        visitOpen={visitOpen}
        setVisitOpen={setVisitOpen}
        visitLead={visitLead}
        cancelLoading={cancelLoading}
        chatOpening={chatOpening}
        favoriteIds={favoriteIds}
        toggleFavoriteMutation={toggleFavoriteMutation}
        recommendations={recommendations}
        isRecommendationsLoading={isRecommendationsLoading}
        recommendationsError={recommendationsError}
        standaloneLeads={standaloneLeads}
        selectOverviewLead={selectOverviewLead}
        handleOpenChat={handleOpenChat}
        handleRequestVisit={handleRequestVisit}
        handleCancelVisit={handleCancelVisit}
        openVisitPicker={openVisitPicker}
        toggleFavorite={toggleFavorite}
        setActiveDealId={setActiveDealId}
        dealIdByLead={dealIdByLead}
      />
    );
  }

  /* ─────────────────────────────────────────────────────────────────────
     PERSONA: NEGÓCIO ATIVO (NEGOTIATION → CONTRACT → CONVERTED)
  ───────────────────────────────────────────────────────────────────────*/
  return (
    <PortalDashboardDeal
      greeting={greeting}
      activeDeal={activeDeal}
      copy={copy}
      persona={persona}
      deals={deals}
      activeProperty={activeProperty}
      isPropertyLoading={isPropertyLoading}
      propertyError={propertyError}
      checklist={checklist}
      isChecklistLoading={isChecklistLoading}
      recommendations={recommendations}
      isRecommendationsLoading={isRecommendationsLoading}
      recommendationsError={recommendationsError}
      favoriteIds={favoriteIds}
      toggleFavoriteMutation={toggleFavoriteMutation}
      chatOpening={chatOpening}
      cancelLoading={cancelLoading}
      overview={overview}
      activeOverviewLead={activeOverviewLead}
      overviewLoading={overviewLoading}
      handleOpenChat={handleOpenChat}
      toggleFavorite={toggleFavorite}
      setActiveDealId={setActiveDealId}
      selectOverviewLead={selectOverviewLead}
      refreshChecklist={refreshChecklist}
      activeDealId={activeDealId}
      standaloneLeads={standaloneLeads}
      hasPropertyError={hasPropertyError}
      hasRecommendationsError={hasRecommendationsError}
      hasChecklistError={hasChecklistError}
      onRetry={retryOverview}
    />
  );
}
