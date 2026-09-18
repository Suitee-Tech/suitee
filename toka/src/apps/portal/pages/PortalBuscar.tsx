import { useQueryClient } from "@tanstack/react-query";
import { usePortalOverview } from "../hooks/usePortalOverview";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { clsx } from "clsx";
import {
  Bath,
  BedDouble,
  Building2,
  CalendarDays,
  CarFront,
  Heart,
  Home,
  MapPin,
  MessageSquareText,
  Ruler,
  Search as SearchIcon,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { format as formatDateFns } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { portalService, type PortalOverviewLead, type PortalPropertySummary } from "../services/portal.service";
import { PropertyMediaCarousel } from "../components/PropertyMediaCarousel";
import { AppointmentPickerDialog } from "../components/AppointmentPickerDialog";
import { Skeleton } from "../../../shared/ui/skeleton";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { Button } from "../../../shared/ui/button";
import { DealSwitcher } from "../components/DealSwitcher";
import { useCreateDealAppointment, useToggleDealFavorite } from "../hooks/useDealMutations";
import { usePortalDealFavorites } from "../hooks/useDealResources";
import { usePortalDeals } from "../context/PortalDealsContext";
import { portalKeys } from "../hooks/queryKeys";
import { PortalError } from "../components/PortalState";
import { useDebouncedValue } from "../../../shared/hooks/useDebouncedValue";
import { formatCurrencyBRL0 } from "../../../shared/utils/format";
import {
  collectLeadProperties,
  filterLeadProperties,
  propertyLocation,
  propertyMatchLabel,
  summaryToPropertyView,
  type LeadPropertyEntry,
  type PortalPropertyView,
} from "./portalPropertyPresentation";

type SearchPropertyEntry = {
  property: PortalPropertyView;
  leadId?: string;
  recommended?: boolean;
};

function PropertyFacts({ property }: { property: PortalPropertyView }) {
  const facts = [
    property.bedrooms ? { icon: BedDouble, label: `${property.bedrooms} ${property.bedrooms === 1 ? "quarto" : "quartos"}` } : null,
    property.bathrooms ? { icon: Bath, label: `${property.bathrooms} ${property.bathrooms === 1 ? "banheiro" : "banheiros"}` } : null,
    property.parkingSpaces ? { icon: CarFront, label: `${property.parkingSpaces} ${property.parkingSpaces === 1 ? "vaga" : "vagas"}` } : null,
    property.totalAreaM2 ? { icon: Ruler, label: `${Math.round(property.totalAreaM2)} m²` } : null,
  ].filter((fact): fact is { icon: typeof BedDouble; label: string } => fact != null);

  if (facts.length === 0) return null;

  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground" aria-label="Características do imóvel">
      {facts.map(({ icon: Icon, label }) => (
        <li key={label} className="inline-flex items-center gap-1.5">
          <Icon className="size-3.5" aria-hidden="true" />
          {label}
        </li>
      ))}
    </ul>
  );
}

export function PortalBuscar() {
  const { deals, activeDeal, activeDealId, isLoading, setActiveDealId } = usePortalDeals();
  const dealId = activeDeal?.id;
  const createAppointment = useCreateDealAppointment(dealId);
  const toggleFavoriteMutation = useToggleDealFavorite(dealId);
  const [listingType, setListingType] = useState<"rent" | "sale">("rent");
  const [query, setQuery] = useState("");
  const [isScheduling, setIsScheduling] = useState(false);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [selectedProperty, setSelectedProperty] = useState<SearchPropertyEntry | null>(null);
  const normalizedQuery = useDebouncedValue(query.trim(), 300);

  useEffect(() => {
    if (!activeDeal?.type) return;
    setListingType(activeDeal.type === "SALE" ? "sale" : "rent");
  }, [activeDeal?.id, activeDeal?.type]);

  const searchQuery = useQuery<PortalPropertySummary[]>({
    queryKey: dealId
      ? portalKeys.dealPropertySearch(dealId, listingType, normalizedQuery)
      : [...portalKeys.all(), "deal", "", "properties", listingType, normalizedQuery],
    queryFn: async () => {
      const properties = await portalService.searchProperties(dealId!, {
        q: normalizedQuery || undefined,
        listing_type: listingType,
        limit: 30,
      });
      return Array.isArray(properties) ? properties : [];
    },
    enabled: Boolean(dealId),
  });

  const queryClient = useQueryClient();
  const leadOverviewQuery = usePortalOverview(!isLoading && !dealId);

  const favoritesQuery = usePortalDealFavorites(dealId);
  const favoriteIds = useMemo(() => new Set(favoritesQuery.data ?? []), [favoritesQuery.data]);
  const isTogglingFavorite = toggleFavoriteMutation.isPending
    ? toggleFavoriteMutation.variables?.propertyId ?? null
    : null;

  const results = useMemo<SearchPropertyEntry[]>(() => {
    if (dealId) {
      return (Array.isArray(searchQuery.data) ? searchQuery.data : []).map((property) => ({
        property: summaryToPropertyView(property),
      }));
    }

    const leadEntries: LeadPropertyEntry[] = collectLeadProperties(leadOverviewQuery.data ?? []);
    return filterLeadProperties(leadEntries, query);
  }, [dealId, leadOverviewQuery.data, query, searchQuery.data]);

  const isResultsLoading = dealId ? searchQuery.isPending : leadOverviewQuery.isPending;
  const isResultsFetching = dealId ? searchQuery.isFetching : leadOverviewQuery.isFetching;
  const isResultsError = dealId ? searchQuery.isError : leadOverviewQuery.isError;

  const retryResults = () => {
    if (dealId) void searchQuery.refetch();
    else void leadOverviewQuery.refetch();
  };

  const handleScheduleClick = (entry: SearchPropertyEntry) => {
    setSelectedProperty(entry);
    setScheduleModalOpen(true);
  };

  const handleScheduleSubmit = async (data: { date: Date; startTime: string; endTime: string; note?: string }) => {
    if (!selectedProperty) return;

    setIsScheduling(true);
    try {
      const date = formatDateFns(data.date, "yyyy-MM-dd");
      if (dealId) {
        const context = `Imóvel: ${selectedProperty.property.title} (${selectedProperty.property.id})`;
        await createAppointment.mutateAsync({
          date,
          time: data.startTime,
          end_time: data.endTime,
          type: "VISIT",
          property_id: selectedProperty.property.id,
          title: `Visita · ${selectedProperty.property.title}`,
          description: [context, data.note?.trim()].filter(Boolean).join("\n"),
        });
      } else if (selectedProperty.leadId) {
        await portalService.requestLeadVisit(selectedProperty.leadId, {
          property_id: selectedProperty.property.id,
          date,
          time: data.startTime,
          end_time: data.endTime,
          note: data.note?.trim(),
        });
        void queryClient.invalidateQueries({ queryKey: portalKeys.overview() });
      } else {
        throw new Error("Não foi possível identificar a oportunidade desta visita.");
      }

      toast.success("Visita solicitada. A imobiliária confirmará o horário com você.");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Não foi possível solicitar a visita. Tente novamente.");
      throw error;
    } finally {
      setIsScheduling(false);
    }
  };

  const toggleFavorite = async (propertyId: string) => {
    if (!dealId || toggleFavoriteMutation.isPending) return;
    const isFavorite = favoriteIds.has(propertyId);
    try {
      await toggleFavoriteMutation.mutateAsync({ propertyId, favorite: !isFavorite });
      toast.success(isFavorite ? "Imóvel removido dos favoritos." : "Imóvel salvo nos favoritos.");
    } catch {
      toast.error("Não foi possível atualizar seus favoritos.");
    }
  };

  if (isLoading) {
    return (
      <main className="mx-auto min-h-screen max-w-6xl bg-muted px-5 py-6 overflow-x-hidden" aria-busy="true" aria-label="Carregando busca de imóveis">
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="mt-5 h-12 w-full rounded-2xl" />
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="h-96 rounded-3xl" />)}
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl bg-muted pb-24 overflow-x-hidden">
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
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Encontre seu próximo imóvel</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground sm:text-base">
            {dealId
              ? "Explore as opções da imobiliária, salve seus favoritos e solicite uma visita."
              : "Veja os imóveis selecionados a partir das suas preferências e avance com seu corretor."}
          </p>
        </div>

        <div className="mt-5 max-w-2xl">
          <label htmlFor="portal-property-search" className="sr-only">Buscar imóveis</label>
          <div className="relative">
            <SearchIcon className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              id="portal-property-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={dealId ? "Buscar pelo nome do imóvel" : "Buscar por imóvel, bairro ou cidade"}
              autoComplete="off"
              className="h-12 w-full rounded-2xl border border-border bg-card pl-11 pr-11 text-sm text-foreground shadow-sm outline-none transition focus:border-primary-500 focus:ring-4 focus:ring-primary-500/10"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                aria-label="Limpar busca"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {dealId && (
          <div className="mt-4 inline-flex rounded-full border border-border bg-card p-1 shadow-sm" role="group" aria-label="Finalidade do imóvel">
            {([{"value":"rent","label":"Para alugar"},{"value":"sale","label":"Para comprar"}] as const).map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setListingType(option.value)}
                aria-pressed={listingType === option.value}
                className={clsx(
                  "rounded-full px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500",
                  listingType === option.value
                    ? "bg-foreground text-background shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="px-5 pt-6 sm:px-6" aria-labelledby="property-results-heading" aria-busy={isResultsLoading || isResultsFetching}>
        <div className="mb-4 flex min-h-6 items-center justify-between gap-3">
          <h2 id="property-results-heading" className="text-sm font-bold text-foreground">
            {isResultsLoading ? "Buscando imóveis…" : `${results.length} ${results.length === 1 ? "imóvel encontrado" : "imóveis encontrados"}`}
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

        {!isResultsLoading && !isResultsError && results.length > 0 && (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {results.map((entry) => {
              const { property } = entry;
              const isFavorite = favoriteIds.has(property.id);
              const detailState = { property, leadId: entry.leadId, dealId };

              return (
                <article key={property.id} className="group overflow-hidden rounded-3xl border border-border bg-card shadow-sm transition hover:-translate-y-0.5 hover:border-primary-300 hover:shadow-md">
                  <div className="relative h-48 overflow-hidden bg-muted">
                    <Link to={`/portal/imoveis/${property.id}`} state={detailState} className="block h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500" aria-label={`Ver detalhes de ${property.title}`}>
                      {property.images.length > 0 || property.imageUrl ? (
                        <PropertyMediaCarousel
                          images={property.images}
                          fallbackUrl={property.imageUrl}
                          alt={property.title}
                          className="h-full w-full"
                          imgClassName="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-muted-foreground">
                          <Home className="size-8" aria-hidden="true" />
                          <span className="sr-only">Imagem indisponível</span>
                        </div>
                      )}
                    </Link>

                    {entry.recommended && (
                      <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-primary-600/95 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm">
                        <Sparkles className="size-3" aria-hidden="true" /> Sugestão do corretor
                      </span>
                    )}

                    {dealId && (
                      <button
                        type="button"
                        onClick={() => void toggleFavorite(property.id)}
                        disabled={isTogglingFavorite === property.id}
                        aria-label={isFavorite ? `Remover ${property.title} dos favoritos` : `Salvar ${property.title} nos favoritos`}
                        aria-pressed={isFavorite}
                        className="absolute right-3 top-3 inline-flex size-10 items-center justify-center rounded-full bg-card/95 text-muted-foreground shadow-sm backdrop-blur transition hover:scale-105 hover:text-primary-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 disabled:opacity-60"
                      >
                        <Heart className={clsx("size-4", isFavorite && "fill-primary-600 text-primary-600")} aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <div className="p-5">
                    {propertyLocation(property) && (
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{propertyLocation(property)}</span>
                      </p>
                    )}
                    <h3 className="mt-1.5 text-base font-bold leading-6 text-foreground">
                      <Link to={`/portal/imoveis/${property.id}`} state={detailState} className="rounded-sm hover:text-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
                        {property.title}
                      </Link>
                    </h3>
                    <p className="mt-2 text-lg font-bold tabular-nums text-foreground">
                      {property.price > 0 ? formatCurrencyBRL0(property.price) : "Preço sob consulta"}
                      {property.listingType === "rent" && property.price > 0 && <span className="ml-1 text-xs font-normal text-muted-foreground">/mês</span>}
                    </p>

                    <PropertyFacts property={property} />

                    {typeof property.matchScore === "number" && (
                      <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-status-ok-soft px-2.5 py-1 text-xs font-bold text-status-ok">
                        <Sparkles className="size-3" aria-hidden="true" />
                        {Math.round(property.matchScore)}% · {propertyMatchLabel(property.matchScore)}
                      </p>
                    )}

                    <div className="mt-5 grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => handleScheduleClick(entry)}
                        disabled={isScheduling && selectedProperty?.property.id === property.id}
                        className="h-11 rounded-xl px-3 text-sm font-semibold"
                      >
                        <CalendarDays className="mr-1.5 size-4" aria-hidden="true" />
                        Agendar
                      </Button>
                      <Button asChild className="h-11 rounded-xl px-3 text-sm font-semibold">
                        <Link to={`/portal/imoveis/${property.id}`} state={detailState}>Ver detalhes</Link>
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {!isResultsLoading && !isResultsError && results.length === 0 && (
          <div className="rounded-3xl border border-dashed border-border bg-card px-5 py-10">
            <EmptyState
              icon={query ? SearchIcon : Sparkles}
              title={query ? "Nenhum imóvel para esta busca" : dealId ? "Nenhum imóvel disponível agora" : "Novas sugestões a caminho"}
              message={query
                ? "Tente outro nome ou limpe a busca para ver todas as opções."
                : dealId
                  ? "A imobiliária ainda não publicou opções para este perfil. Tente novamente mais tarde."
                  : "Seu corretor ainda está preparando uma seleção com base nas suas preferências."}
              action={query ? (
                <Button type="button" variant="outline" onClick={() => setQuery("")}>
                  Limpar busca
                </Button>
              ) : undefined}
            />
            {!query && !dealId && (
              <div className="mt-4 flex justify-center">
                <Button asChild variant="outline" className="rounded-xl">
                  <Link to="/portal/mensagens"><MessageSquareText className="mr-2 size-4" aria-hidden="true" /> Falar com meu corretor</Link>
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
    </main>
  );
}
