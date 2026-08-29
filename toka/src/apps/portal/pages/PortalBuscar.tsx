import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { clsx } from "clsx";
import { Heart, Search as SearchIcon } from "lucide-react";
import { toast } from "sonner";
import { format as formatDateFns } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { portalService, type PortalPropertySummary } from "../services/portal.service";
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

function formatCurrencyBRL(value: number) {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function buildPropertyTitle(p: PortalPropertySummary) {
  const parts: string[] = [];
  if (p.title) parts.push(p.title);
  const meta: string[] = [];
  if (p.bedrooms) meta.push(`${p.bedrooms} quartos`);
  if (p.total_area_m2) meta.push(`${Math.round(p.total_area_m2)}m²`);
  if (meta.length > 0) parts.push(meta.join(" • "));
  return parts.join(" • ");
}

export function PortalBuscar() {
  const { deals, activeDeal, activeDealId, isLoading, setActiveDealId } = usePortalDeals();
  const createAppointment = useCreateDealAppointment(activeDeal?.id);
  const toggleFavoriteMutation = useToggleDealFavorite(activeDeal?.id);
  const [listingType, setListingType] = useState<"rent" | "sale">("rent");
  const [query, setQuery] = useState("");
  const [isScheduling, setIsScheduling] = useState(false);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const dealId = activeDeal?.id;
  const normalizedQuery = useDebouncedValue(query.trim(), 300);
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
  const favoritesQuery = usePortalDealFavorites(dealId);
  const favoriteIds = useMemo(() => new Set(favoritesQuery.data ?? []), [favoritesQuery.data]);
  const isTogglingFavorite = toggleFavoriteMutation.isPending
    ? toggleFavoriteMutation.variables?.propertyId ?? null
    : null;

  const handleScheduleClick = (propertyId: string) => {
    setSelectedPropertyId(propertyId);
    setScheduleModalOpen(true);
  };

  const handleScheduleSubmit = async (data: { date: Date; startTime: string; endTime: string; note?: string }) => {
    if (!activeDeal?.id || !selectedPropertyId) return;
    try {
      setIsScheduling(true);
      const dateStr = formatDateFns(data.date, "yyyy-MM-dd");

      await createAppointment.mutateAsync({
        date: dateStr,
        time: data.startTime,
        end_time: data.endTime,
        type: "VISIT",
        title: "Visita ao imóvel",
        description: data.note || "Agendado via portal (Busca)",
      });
      toast.success("Visita agendada com sucesso! O corretor entrará em contato.");
    } catch {
      toast.error("Erro ao agendar visita. Tente novamente.");
    } finally {
      setIsScheduling(false);
    }
  };

  useEffect(() => {
    if (!searchQuery.isError) return;
    toast.error("Erro ao buscar imóveis.");
  }, [searchQuery.error, searchQuery.isError]);

  const toggleFavorite = async (propertyId: string) => {
    if (!dealId || toggleFavoriteMutation.isPending) return;
    const isFav = favoriteIds.has(propertyId);
    try {
      await toggleFavoriteMutation.mutateAsync({ propertyId, favorite: !isFav });
    } catch {
      toast.error("Não foi possível atualizar favoritos.");
    }
  };

  const normalizedResults = useMemo(
    () => (Array.isArray(searchQuery.data) ? searchQuery.data : []),
    [searchQuery.data],
  );

  if (isLoading) {
    return (
      <div className="flex flex-col gap-3 p-5 min-h-screen bg-[#fafafa]">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
      </div>
    );
  }

  if (!activeDeal) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8">
        <h1 className="text-section font-bold text-foreground tracking-tight">Buscar</h1>
        <div className="mt-8">
          <EmptyState icon={SearchIcon} title="Nenhum negócio encontrado" message="Nenhum negócio encontrado para esta conta." />
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
      <div className="px-5 pt-6">
        {deals.length > 1 && (
          <div className="mb-4">
            <DealSwitcher deals={deals} activeDealId={activeDealId} onSelect={setActiveDealId} title="Selecionar transação (buscar)" />
          </div>
        )}
        <div className="relative">
          <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/70" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por bairro, cidade..."
            className="w-full h-12 pl-11 pr-4 rounded-2xl border border-border bg-card text-sm outline-none"
          />
        </div>

        <div className="flex items-center gap-2 mt-4">
          <button
            onClick={() => setListingType("rent")}
            className={clsx(
              "px-4 py-2 rounded-full text-sm font-semibold transition-colors",
              listingType === "rent" ? "bg-foreground text-white" : "bg-card border border-border text-muted-foreground",
            )}
          >
            Aluguel
          </button>
          <button
            onClick={() => setListingType("sale")}
            className={clsx(
              "px-4 py-2 rounded-full text-sm font-semibold transition-colors",
              listingType === "sale" ? "bg-foreground text-white" : "bg-card border border-border text-muted-foreground",
            )}
          >
            Compra
          </button>
        </div>
      </div>

      <div className="px-5 mt-5 space-y-4">
        {(searchQuery.isPending || searchQuery.isFetching) &&
          Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="bg-card border border-border rounded-3xl shadow-sm overflow-hidden" aria-hidden="true">
              <Skeleton className="h-40 w-full rounded-none" />
              <div className="p-5 space-y-3">
                <Skeleton className="h-3 w-32" />
                <Skeleton className="h-5 w-4/5" />
                <Skeleton className="h-6 w-28" />
                <Skeleton className="h-11 w-full rounded-xl" />
              </div>
            </div>
          ))}

        {searchQuery.isError && (
          <PortalError
            title="Não foi possível buscar imóveis"
            description="Revise sua conexão e tente novamente."
            onRetry={() => {
              void searchQuery.refetch();
            }}
          />
        )}

        {!searchQuery.isPending && !searchQuery.isFetching && !searchQuery.isError && normalizedResults.map((prop) => {
          const cityLine = `${prop.neighborhood || ""}${prop.neighborhood ? " · " : ""}${prop.city || ""}`;
          return (
            <div key={prop.id} className="bg-card border border-border rounded-3xl shadow-sm overflow-hidden">
              <div className="relative h-40 bg-border">
                {(prop as any)?.media?.images?.length || prop.image_url ? (
                  <PropertyMediaCarousel
                    images={(prop as any)?.media?.images}
                    fallbackUrl={prop.image_url}
                    alt={prop.title || "Imóvel"}
                    className="w-full h-full"
                    imgClassName="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-slate-200 to-slate-100" />
                )}
                <button
                  onClick={() => toggleFavorite(prop.id)}
                  disabled={isTogglingFavorite === prop.id}
                  className="absolute top-3 right-3 w-9 h-9 bg-card/90 rounded-full flex items-center justify-center disabled:opacity-60"
                >
                  <Heart
                    className={clsx(
                      "w-4 h-4",
                      favoriteIds.has(prop.id) ? "text-status-ok fill-emerald-600" : "text-muted-foreground/70",
                    )}
                  />
                </button>
              </div>
              <div className="p-5">
                <p className="text-xs text-muted-foreground mb-1">{cityLine}</p>
                <h3 className="text-[16px] font-bold text-foreground tracking-tight">{buildPropertyTitle(prop)}</h3>
                <p className="text-[18px] font-bold text-foreground mt-2">
                  {formatCurrencyBRL(prop.price)}{" "}
                  {prop.listing_type === "rent" && <span className="text-caption font-normal text-muted-foreground">/mês</span>}
                </p>

                <div className="flex gap-3 mt-5">
                  <Button
                    variant="outline"
                    onClick={() => handleScheduleClick(prop.id)}
                    disabled={isScheduling && selectedPropertyId === prop.id}
                    className="flex-1 h-11 rounded-xl font-semibold text-sm"
                  >
                    {isScheduling && selectedPropertyId === prop.id ? "Agendando..." : "Agendar visita"}
                  </Button>
                  <Button asChild className="flex-1 h-11 rounded-xl bg-foreground text-white font-semibold text-sm">
                    <Link to={`/portal/deals/${activeDeal.id}`}>Ver detalhes</Link>
                  </Button>
                </div>
              </div>
            </div>
          );
        })}

        {!searchQuery.isPending && !searchQuery.isFetching && !searchQuery.isError && normalizedResults.length === 0 && (
          <div className="mt-10">
            <EmptyState icon={SearchIcon} title="Nenhum imóvel" message="Nenhum imóvel encontrado para esta busca." />
          </div>
        )}
      </div>

      <AppointmentPickerDialog open={scheduleModalOpen} onOpenChange={setScheduleModalOpen} onSubmit={handleScheduleSubmit} />
    </div>
  );
}
