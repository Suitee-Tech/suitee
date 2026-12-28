import { Link } from "react-router";
import { Building2, MessageSquareText, Search as SearchIcon, Sparkles } from "lucide-react";
import { Skeleton } from "../../../shared/ui/skeleton";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Button } from "../../../shared/ui/button";
import { DealSwitcher } from "../components/DealSwitcher";
import { PortalError } from "../components/PortalState";
import { AppointmentPickerDialog } from "../components/AppointmentPickerDialog";
import { PortalPage } from "../shell/PortalPage";
import { PortalPageHeader } from "../shell/PortalPageHeader";
import { usePortalBuscar } from "../hooks/usePortalBuscar";
import { usePortalPersona } from "../hooks/usePortalPersona";
import { PropertyCard } from "../components/buscar/PropertyCard";
import { PropertySearchFilters } from "../components/buscar/PropertySearchFilters";

export function PortalBuscar() {
  const { persona } = usePortalPersona();
  const {
    deals,
    activeDealId,
    isLoading,
    setActiveDealId,
    dealId,
    dealListingType,
    listingType,
    setListingType,
    query,
    setQuery,
    propertyType,
    setPropertyType,
    cityFilter,
    setCityFilter,
    maxPrice,
    setMaxPrice,
    hasLocalFilters,
    clearLocalFilters,
    filteredResults,
    isResultsLoading,
    isResultsFetching,
    isResultsError,
    retryResults,
    favoriteIds,
    isTogglingFavorite,
    toggleFavorite,
    isScheduling,
    scheduleModalOpen,
    setScheduleModalOpen,
    selectedProperty,
    setSelectedProperty,
    canSchedule,
    handleScheduleClick,
    handleScheduleSubmit,
  } = usePortalBuscar();

  if (isLoading) {
    return (
      <PortalPage width="wide" className="bg-muted px-5 py-6 overflow-x-hidden" aria-busy="true" aria-label="Carregando busca de imóveis">
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="mt-5 h-12 w-full rounded-2xl" />
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="h-96 rounded-3xl" />)}
        </div>
      </PortalPage>
    );
  }

  if (
    persona.isOwnerSide ||
    persona.actor === "guarantor" ||
    persona.actor === "witness"
  ) {
    return (
      <PortalPage width="xl" className="px-5 py-8">
        <PortalPageHeader title="Imóveis" />
        <div className="mt-6">
          <EmptyState
            icon={Building2}
            title="Busca disponível apenas para quem procura imóvel"
            description="Para acompanhar os imóveis vinculados ao seu atendimento ou contrato, acesse Meus imóveis."
            action={
              <Button asChild>
                <Link to="/portal/imoveis">Ir para meus imóveis</Link>
              </Button>
            }
          />
        </div>
      </PortalPage>
    );
  }

  return (
    <PortalPage width="wide" className="overflow-x-hidden">
      <PortalPageHeader title="Imóveis" />
      <section className="px-5 pt-6 sm:px-6 sm:pt-8">
        {deals.length > 1 && (
          <div className="mb-5 max-w-xl">
            <DealSwitcher
              deals={deals}
              activeDealId={activeDealId}
              onSelect={setActiveDealId}
              title="Escolha a negociação para pesquisar"
            />
          </div>
        )}

        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary-600">
            {dealId ? <Building2 className="size-3.5" aria-hidden="true" /> : <Sparkles className="size-3.5" aria-hidden="true" />}
            {dealId ? "Sua busca" : "Seleções para você"}
          </span>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Encontre seu próximo imóvel</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base">
            {dealId
              ? "Explore as opções da imobiliária, salve seus favoritos e solicite uma visita."
              : "Veja os imóveis selecionados a partir das suas preferências e avance com seu corretor."}
          </p>
        </div>

        <PropertySearchFilters
          query={query}
          onQueryChange={setQuery}
          propertyType={propertyType}
          onPropertyTypeChange={setPropertyType}
          cityFilter={cityFilter}
          onCityFilterChange={setCityFilter}
          maxPrice={maxPrice}
          onMaxPriceChange={setMaxPrice}
          listingType={listingType}
          onListingTypeChange={setListingType}
          hasLocalFilters={hasLocalFilters}
          onClearLocalFilters={clearLocalFilters}
          dealId={dealId}
        />
      </section>

      <section className="px-5 pt-6 sm:px-6" aria-labelledby="property-results-heading" aria-busy={isResultsLoading || isResultsFetching}>
        <div className="mb-4 flex min-h-6 items-center justify-between gap-3">
          <h2 id="property-results-heading" className="text-sm font-bold text-foreground">
            {isResultsLoading ? "Buscando imóveis…" : `${filteredResults.length} ${filteredResults.length === 1 ? "imóvel encontrado" : "imóveis encontrados"}`}
          </h2>
          {isResultsFetching && !isResultsLoading && <span className="text-xs text-muted-foreground" role="status">Atualizando…</span>}
        </div>

        {isResultsLoading && (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="overflow-hidden rounded-3xl border border-border bg-card">
                <Skeleton className="h-48 w-full rounded-none" />
                <div className="space-y-3 p-5">
                  <Skeleton className="h-3 w-32" />
                  <Skeleton className="h-5 w-4/5" />
                  <Skeleton className="h-6 w-28" />
                  <Skeleton className="h-11 w-full rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        )}

        {isResultsError && (
          <PortalError
            title="Não foi possível carregar os imóveis"
            description="Verifique sua conexão e tente novamente. Sua busca foi preservada."
            onRetry={retryResults}
          />
        )}

        {!isResultsLoading && !isResultsError && filteredResults.length > 0 && (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredResults.map((entry) => (
              <PropertyCard
                key={entry.property.id}
                entry={entry}
                dealId={dealId}
                isFavorite={favoriteIds.has(entry.property.id)}
                isTogglingFavorite={isTogglingFavorite === entry.property.id}
                dealListingType={dealListingType}
                listingType={listingType}
                onSchedule={handleScheduleClick}
                onToggleFavorite={(propertyId) => void toggleFavorite(propertyId)}
                canSchedule={canSchedule}
                isScheduling={isScheduling}
                selectedPropertyId={selectedProperty?.property.id}
              />
            ))}
          </div>
        )}

        {!isResultsLoading && !isResultsError && filteredResults.length === 0 && (
          <div className="rounded-3xl border border-dashed border-border bg-card px-5 py-10">
            <EmptyState
              icon={query ? SearchIcon : Sparkles}
              title={query || hasLocalFilters ? "Nenhum imóvel para esta busca" : dealId ? "Nenhum imóvel disponível agora" : "Novas sugestões a caminho"}
              message={query || hasLocalFilters
                ? "Tente outro nome ou limpe os filtros para ver todas as opções."
                : dealId
                  ? "A imobiliária ainda não publicou opções para este perfil. Tente novamente mais tarde."
                  : "Seu corretor ainda está preparando uma seleção com base nas suas preferências."}
              action={query || hasLocalFilters ? (
                <Button type="button" variant="outline" onClick={() => { setQuery(""); clearLocalFilters(); }}>
                  Limpar busca
                </Button>
              ) : undefined}
            />
            {!query && !dealId && (
              <div className="mt-4 flex justify-center">
                <Button asChild variant="outline" className="rounded-xl">
                  <Link to="/portal/mensagens?contact=1"><MessageSquareText className="mr-2 size-4" aria-hidden="true" /> Falar com meu corretor</Link>
                </Button>
              </div>
            )}
          </div>
        )}
      </section>

      <AppointmentPickerDialog
        open={scheduleModalOpen}
        onOpenChange={(open) => {
          setScheduleModalOpen(open);
          if (!open && !isScheduling) setSelectedProperty(null);
        }}
        onSubmit={handleScheduleSubmit}
        propertyLabel={selectedProperty?.property.title}
      />
    </PortalPage>
  );
}
