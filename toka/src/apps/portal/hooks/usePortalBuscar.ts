import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { format as formatDateFns } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { portalService, type PortalPropertySummary } from "../services/portal.service";
import { useCreateDealAppointment, useToggleDealFavorite } from "./useDealMutations";
import { usePortalDealFavorites } from "./useDealResources";
import { usePortalDeals } from "../context/PortalDealsContext";
import { portalKeys } from "./queryKeys";
import { useDebouncedValue } from "../../../shared/hooks/useDebouncedValue";
import {
  collectLeadProperties,
  filterLeadProperties,
  summaryToPropertyView,
  type LeadPropertyEntry,
  type PortalPropertyView,
} from "../pages/portalPropertyPresentation";
import { notifyApiError } from "../../../shared/services/errorToast";
import { usePortalOverview } from "./usePortalOverview";

export type SearchPropertyEntry = {
  property: PortalPropertyView;
  leadId?: string;
  recommended?: boolean;
};

export function usePortalBuscar() {
  const { deals, activeDeal, activeDealId, isLoading, setActiveDealId } = usePortalDeals();
  const dealId = activeDeal?.id;
  const createAppointment = useCreateDealAppointment(dealId);
  const toggleFavoriteMutation = useToggleDealFavorite(dealId);

  const dealListingType: "rent" | "sale" | null =
    activeDeal?.type === "RENT" ? "rent" : activeDeal?.type === "SALE" ? "sale" : null;

  const [listingType, setListingType] = useState<"rent" | "sale">("rent");
  const [query, setQuery] = useState("");
  const [propertyType, setPropertyType] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [isScheduling, setIsScheduling] = useState(false);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [selectedProperty, setSelectedProperty] = useState<SearchPropertyEntry | null>(null);

  const normalizedQuery = useDebouncedValue(query.trim(), 300);
  const leadOverview = usePortalOverview(!isLoading && !dealId).data;

  useEffect(() => {
    if (activeDeal?.type) {
      setListingType(activeDeal.type === "SALE" ? "sale" : "rent");
      return;
    }
    const role = leadOverview?.[0]?.role;
    if (role === "buyer") setListingType("sale");
    else if (role === "tenant") setListingType("rent");
  }, [activeDeal?.id, activeDeal?.type, leadOverview]);

  const searchQuery = useQuery<PortalPropertySummary[]>({
    queryKey: dealId
      ? portalKeys.dealPropertySearch(dealId, listingType, normalizedQuery)
      : [...portalKeys.all(), "deal", "", "properties", listingType, normalizedQuery],
    queryFn: async () => {
      const properties = dealId
        ? await portalService.searchProperties(dealId, {
            q: normalizedQuery || undefined,
            listing_type: listingType,
            limit: 30,
          })
        : await portalService.listAvailableProperties({ listing_type: listingType, limit: 30 });
      return Array.isArray(properties) ? properties : [];
    },
    enabled: !isLoading,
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

    const vitrine: SearchPropertyEntry[] = (Array.isArray(searchQuery.data) ? searchQuery.data : []).map(
      (property) => ({ property: summaryToPropertyView(property) }),
    );
    const leadEntries: LeadPropertyEntry[] = collectLeadProperties(leadOverviewQuery.data ?? []);
    const seen = new Set(vitrine.map((entry) => entry.property.id));
    const sugestoes = leadEntries.filter((entry) => !seen.has(entry.property.id));
    const merged: LeadPropertyEntry[] = [
      ...sugestoes,
      ...vitrine.map((entry) => ({ property: entry.property, leadId: "", recommended: false })),
    ];
    return normalizedQuery ? filterLeadProperties(merged, query) : merged;
  }, [dealId, leadOverviewQuery.data, normalizedQuery, query, searchQuery.data]);

  const filteredResults = useMemo(() => {
    const city = cityFilter.trim().toLocaleLowerCase("pt-BR");
    const ceiling = Number(maxPrice);
    return results.filter(({ property }) => {
      if (propertyType && property.propertyType !== propertyType) return false;
      if (city && ![property.city, property.neighborhood, property.address].filter(Boolean).some((value) => value!.toLocaleLowerCase("pt-BR").includes(city))) return false;
      if (Number.isFinite(ceiling) && ceiling > 0 && property.price > ceiling) return false;
      return true;
    });
  }, [cityFilter, maxPrice, propertyType, results]);

  const hasLocalFilters = Boolean(propertyType || cityFilter.trim() || maxPrice);

  const clearLocalFilters = () => {
    setPropertyType("");
    setCityFilter("");
    setMaxPrice("");
  };

  const isResultsLoading = dealId
    ? searchQuery.isPending
    : searchQuery.isPending || leadOverviewQuery.isPending;
  const isResultsFetching = searchQuery.isFetching || leadOverviewQuery.isFetching;
  const isResultsError = dealId ? searchQuery.isError : searchQuery.isError && leadOverviewQuery.isError;

  const retryResults = () => {
    void searchQuery.refetch();
    if (!dealId) void leadOverviewQuery.refetch();
  };

  const canSchedule = (entry: SearchPropertyEntry) => Boolean(dealId || entry.leadId);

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
    } catch (error: unknown) {
      notifyApiError(error, { context: "Solicitar visita" });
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

  return {
    // Context / deal
    deals,
    activeDeal,
    activeDealId,
    isLoading,
    setActiveDealId,
    dealId,
    dealListingType,
    // Filter state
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
    // Results
    results,
    filteredResults,
    isResultsLoading,
    isResultsFetching,
    isResultsError,
    retryResults,
    // Favorites
    favoriteIds,
    isTogglingFavorite,
    toggleFavorite,
    // Scheduling
    isScheduling,
    scheduleModalOpen,
    setScheduleModalOpen,
    selectedProperty,
    setSelectedProperty,
    canSchedule,
    handleScheduleClick,
    handleScheduleSubmit,
  };
}
