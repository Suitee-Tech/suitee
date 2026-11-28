import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { portalService, type PortalOverviewLead, type PortalRentalDTO } from "../services/portal.service";
import { collectLeadProperties } from "../pages/portalPropertyPresentation";
import { usePortalDeals } from "../context/PortalDealsContext";
import { usePortalPersona } from "./usePortalPersona";

// ─── Tipos ─────────────────────────────────────────────────────────────────

export interface OverviewPropertyShape {
  id: string;
  title: string;
  neighborhood: string | undefined;
  city: string | undefined;
  state: string | undefined;
  sale_price: number | undefined;
  rent_price: number | undefined;
  listing_type: "sale" | "rent" | undefined;
  media_images: string[];
  thumbnail_url: string | undefined;
  images: Array<{ url: string }>;
  image_url: string | undefined;
}

export interface OverviewProperty {
  property: OverviewPropertyShape;
  score: number | undefined;
  leadId: string;
  tenantId: string | undefined;
  recommended: boolean;
}

// ─── Hook ───────────────────────────────────────────────────────────────────

export interface UsePortalImoveisReturn {
  navigate: ReturnType<typeof useNavigate>;
  copy: ReturnType<typeof usePortalPersona>["copy"];
  items: PortalRentalDTO[];
  loading: boolean;
  error: string | null;
  rentalsLoading: boolean;
  rentalsError: string | null;
  overviewProps: OverviewProperty[];
  overviewLeads: PortalOverviewLead[];
  hasSuggestedProperties: boolean;
  relationGroups: Array<{
    leadId: string;
    lead: PortalOverviewLead | null;
    entries: OverviewProperty[];
  }>;
  reload: () => void;
}

export function usePortalImoveis(): UsePortalImoveisReturn {
  const navigate = useNavigate();
  const { copy } = usePortalPersona();
  const { activeDeal } = usePortalDeals();

  const [items, setItems] = useState<PortalRentalDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rentalsLoading, setRentalsLoading] = useState(false);
  const [rentalsError, setRentalsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [overviewProps, setOverviewProps] = useState<OverviewProperty[]>([]);
  const [overviewLeads, setOverviewLeads] = useState<PortalOverviewLead[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRentalsError(null);
    setItems([]);
    setOverviewProps([]);
    setOverviewLeads([]);

    const load = async () => {
      try {
        // O overview é a fonte dos imóveis do atendimento (lead do site,
        // recomendações e matches). Ele NÃO pode depender das locações: uma
        // falha do financeiro não pode esconder o imóvel que gerou o lead.
        const ov = await portalService.getOverview();
        if (cancelled) return;
        setOverviewLeads(ov ?? []);
        const props: OverviewProperty[] = collectLeadProperties(ov ?? []).map((entry) => ({
          property: {
            id: entry.property.id,
            title: entry.property.title,
            neighborhood: entry.property.neighborhood,
            city: entry.property.city,
            state: entry.property.state,
            sale_price: entry.property.listingType === "sale" ? entry.property.price : undefined,
            rent_price: entry.property.listingType === "rent" ? entry.property.price : undefined,
            listing_type: entry.property.listingType,
            media_images: entry.property.images.map((image) => image.url),
            thumbnail_url: entry.property.imageUrl,
            images: entry.property.images,
            image_url: entry.property.imageUrl,
          },
          score: entry.property.matchScore,
          leadId: entry.leadId,
          tenantId: entry.tenantId,
          recommended: entry.recommended,
        }));
        setOverviewProps(props);

        // "Locações" é vocabulário de proprietário. Para comprador/locatário
        // do lead do site, não chamamos o financeiro (que pode estar lento).
        const ownerFromLead = (ov ?? []).some((lead) => lead.role === "owner");
        const ownerFromDeal = activeDeal?.my_role === "owner";
        if (ownerFromLead || ownerFromDeal) {
          setRentalsLoading(true);
          portalService
            .getMyRentals()
            .then((data) => {
              if (!cancelled) {
                setItems((data ?? []).filter((d) => d.my_role === "owner" || d.my_role === "both"));
              }
            })
            .catch(() => {
              if (!cancelled) {
                setRentalsError(
                  "Não foi possível carregar suas locações agora. Seus imóveis do atendimento continuam disponíveis.",
                );
              }
            })
            .finally(() => {
              if (!cancelled) setRentalsLoading(false);
            });
        }
      } catch {
        if (!cancelled) {
          setError("Não foi possível carregar seus imóveis do atendimento.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [activeDeal?.id, activeDeal?.my_role, reloadKey]);

  const hasSuggestedProperties = copy.recommendationsTitle !== null && overviewProps.length > 0;

  const relationGroups = useMemo(() => {
    const byLead = new Map<string, OverviewProperty[]>();
    for (const entry of overviewProps) {
      const key = entry.leadId || "sem-atendimento";
      byLead.set(key, [...(byLead.get(key) ?? []), entry]);
    }
    return Array.from(byLead.entries()).map(([leadId, entries]) => ({
      leadId,
      lead: overviewLeads.find((lead) => lead.id === leadId) ?? null,
      entries,
    }));
  }, [overviewProps, overviewLeads]);

  const reload = () => setReloadKey((key) => key + 1);

  return {
    navigate,
    copy,
    items,
    loading,
    error,
    rentalsLoading,
    rentalsError,
    overviewProps,
    overviewLeads,
    hasSuggestedProperties,
    relationGroups,
    reload,
  };
}
