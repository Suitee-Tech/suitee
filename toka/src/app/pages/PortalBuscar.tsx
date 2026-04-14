import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { clsx } from "clsx";
import { Heart, Search as SearchIcon } from "lucide-react";
import { Toaster, toast } from "sonner";
import { DealDTO } from "../services/deal.service";
import { portalService, PortalPropertySummary } from "../services/portal.service";
import { toGatewayUrl } from "../services/api";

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
  const [deals, setDeals] = useState<DealDTO[]>([]);
  const [activeDeal, setActiveDeal] = useState<DealDTO | null>(null);
  const [listingType, setListingType] = useState<"rent" | "sale">("rent");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PortalPropertySummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isScheduling, setIsScheduling] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const d = await portalService.getDeals();
        const list = Array.isArray(d) ? d : [];
        setDeals(list);
        const open = list.find((x) => x.status !== "CONVERTED" && x.status !== "CANCELLED") || list[0] || null;
        setActiveDeal(open);
      } catch {
        toast.error("Não foi possível carregar seus negócios.");
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const handleScheduleVisit = async (propertyId: string) => {
    if (!activeDeal?.id) return;
    try {
      setIsScheduling(true);
      const scheduledAt = new Date();
      scheduledAt.setDate(scheduledAt.getDate() + 2);
      await portalService.scheduleAppointment(activeDeal.id, {
        scheduled_at: scheduledAt.toISOString(),
        type: "VISIT",
        property_id: propertyId,
      });
      toast.success("Visita agendada com sucesso! O corretor entrará em contato.");
    } catch {
      toast.error("Erro ao agendar visita. Tente novamente.");
    } finally {
      setIsScheduling(false);
    }
  };

  useEffect(() => {
    if (!activeDeal?.id) return;
    (async () => {
      try {
        const props = await portalService.searchProperties(activeDeal.id, {
          q: query || undefined,
          listing_type: listingType,
          limit: 30,
        });
        setResults(Array.isArray(props) ? props : []);
      } catch {
        setResults([]);
      }
    })();
  }, [activeDeal?.id, listingType, query]);

  const normalizedResults = useMemo(() => (Array.isArray(results) ? results : []), [results]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#fafafa]">
        <div className="w-10 h-10 border-4 border-emerald-200 border-t-emerald-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (!activeDeal) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8">
        <Toaster position="top-center" richColors />
        <h1 className="text-[22px] font-bold text-slate-800 tracking-tight">Buscar</h1>
        <p className="text-sm text-slate-500 mt-2">Nenhum negócio encontrado para esta conta.</p>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
      <Toaster position="top-center" richColors />

      <div className="px-5 pt-6">
        <div className="relative">
          <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por bairro, cidade..."
            className="w-full h-12 pl-11 pr-4 rounded-2xl border border-slate-100 bg-white text-sm outline-none"
          />
        </div>

        <div className="flex items-center gap-2 mt-4">
          <button
            onClick={() => setListingType("rent")}
            className={clsx(
              "px-4 py-2 rounded-full text-sm font-semibold transition-colors",
              listingType === "rent" ? "bg-slate-900 text-white" : "bg-white border border-slate-100 text-slate-600"
            )}
          >
            Aluguel
          </button>
          <button
            onClick={() => setListingType("sale")}
            className={clsx(
              "px-4 py-2 rounded-full text-sm font-semibold transition-colors",
              listingType === "sale" ? "bg-slate-900 text-white" : "bg-white border border-slate-100 text-slate-600"
            )}
          >
            Compra
          </button>
        </div>
      </div>

      <div className="px-5 mt-5 space-y-4">
        {normalizedResults.map((prop) => {
          const cityLine = `${prop.neighborhood || ""}${prop.neighborhood ? " · " : ""}${prop.city || ""}`;
          return (
            <div key={prop.id} className="bg-white border border-slate-100 rounded-3xl shadow-sm overflow-hidden">
              <div className="relative h-40 bg-slate-200">
                {prop.image_url ? (
                  <img src={toGatewayUrl(prop.image_url)} alt={prop.title || "Imóvel"} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-slate-200 to-slate-100" />
                )}
                <button className="absolute top-3 right-3 w-9 h-9 bg-white/90 rounded-full flex items-center justify-center">
                  <Heart className="w-4 h-4 text-slate-400" />
                </button>
              </div>
              <div className="p-5">
                <p className="text-[12px] text-slate-500 mb-1">{cityLine}</p>
                <h3 className="text-[16px] font-bold text-slate-800 tracking-tight">{buildPropertyTitle(prop)}</h3>
                <p className="text-[18px] font-bold text-slate-800 mt-2">
                  {formatCurrencyBRL(prop.price)}{" "}
                  {prop.listing_type === "rent" && <span className="text-[11px] font-normal text-slate-500">/mês</span>}
                </p>

                <div className="flex gap-3 mt-5">
                  <button
                    onClick={() => handleScheduleVisit(prop.id)}
                    disabled={isScheduling}
                    className="flex-1 h-11 rounded-xl border border-slate-200 text-slate-800 font-semibold text-sm flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isScheduling ? "Agendando..." : "Agendar visita"}
                  </button>
                  <Link
                    to={`/portal/deals/${activeDeal.id}`}
                    className="flex-1 h-11 rounded-xl bg-slate-900 text-white font-semibold text-sm flex items-center justify-center"
                  >
                    Ver detalhes
                  </Link>
                </div>
              </div>
            </div>
          );
        })}

        {normalizedResults.length === 0 && (
          <p className="text-center text-sm text-slate-500 mt-10">Nenhum imóvel encontrado para esta busca.</p>
        )}
      </div>
    </div>
  );
}

