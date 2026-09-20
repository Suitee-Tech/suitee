import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ArrowLeft, CalendarDays, Eye, Heart, Home, Loader2, MessageSquareText, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../../shared/ui/button";
import { portalService } from "../services/portal.service";
import { PropertyMediaCarousel } from "../components/PropertyMediaCarousel";
import { PortalError } from "../components/PortalState";
import { format as formatDate } from "date-fns";
import { AppointmentPickerDialog, type AppointmentPickerValues } from "../components/AppointmentPickerDialog";
import { usePortalOverview } from "../hooks/usePortalOverview";
import { usePortalDeals } from "../context/PortalDealsContext";
import { useQuery } from "@tanstack/react-query";
import { portalKeys } from "../hooks/queryKeys";
import { visitStatusLabel } from "./portalVisitPresentation";
import { formatCurrencyBRL } from "../../../shared/utils/format";
import { describeListingPrice, isRentListing } from "../../../shared/utils/listingPrice";

function formatBRDate(iso?: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}
function matchLabel(score?: number) {
  if (typeof score !== "number") return "Selecionado para você";
  if (score >= 80) return "Excelente combinação";
  if (score >= 60) return "Boa combinação";
  return "Combinação possível";
}
function matchReason(property: any) {
  const reasons = property?.match_reasons;
  if (!reasons) return "Escolhido com base no seu interesse";
  const matches = [
    { value: reasons.business ?? 0, weight: reasons.used_weights?.business ?? 0, label: "tipo de negócio" },
    { value: reasons.price ?? 0, weight: reasons.used_weights?.price ?? 0, label: "orçamento" },
    { value: reasons.location ?? 0, weight: reasons.used_weights?.location ?? 0, label: "região" },
    { value: reasons.bedrooms ?? 0, weight: reasons.used_weights?.bedrooms ?? 0, label: "quartos" },
  ].filter((i) => i.weight > 0).sort((a, b) => b.value / b.weight - a.value / a.weight);
  const best = matches[0];
  if (!best) return "Escolhido com base no seu interesse";
  return `Combina com seu interesse por ${best.label}`;
}

type PortalImovelDetailState = {
  property?: { id?: string } & Record<string, any>;
  leadId?: string;
  dealId?: string;
} | null;

export function PortalImovelDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const overviewQuery = usePortalOverview();
  const { activeDeal } = usePortalDeals();

  // O imóvel chega por TRÊS caminhos, e o detalhe precisa aceitar todos:
  //
  //  1. estado da navegação — quem lista (Busca, Meus Imóveis, Dashboard) já
  //     tem o objeto em mãos e o entrega no `state`;
  //  2. busca do negócio (`/client-portal/deals/:id/properties`) — cobre o
  //     RECARREGAMENTO da página, quando o estado da navegação se perde;
  //  3. overview do portal — recomendação/match do lead, para quem chega por
  //     link direto sem negócio ativo.
  //
  // Antes só o caminho 3 existia: abrir pelo Buscar e recarregar (ou abrir um
  // imóvel que não é o recomendado/match do lead) mostrava "Imóvel não
  // encontrado." mesmo com o imóvel existindo e tendo acabado de ser listado.
  const navigationProperty = (() => {
    const state = location.state as PortalImovelDetailState;
    const property = state?.property;
    if (property && (!property.id || property.id === id)) return property;
    return null;
  })();
  const dealId = (location.state as PortalImovelDetailState)?.dealId || activeDeal?.id || null;
  const stateLeadId = (location.state as PortalImovelDetailState)?.leadId;

  const dealPropertyQuery = useQuery({
    queryKey: portalKeys.detailProperty(id ?? ""),
    enabled: Boolean(dealId && id && !navigationProperty),
    queryFn: async () => {
      const properties = await portalService.searchProperties(dealId!, {});
      return properties.find((property) => property.id === id) ?? null;
    },
  });

  const lead = overviewQuery.data?.find((item) => item.recommended_property_id === id || item.matched_properties?.some((match) => match.property.id === id)) ?? null;
  const [visitOpen, setVisitOpen] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);

  const recMatch = useMemo(() => (lead?.matched_properties || []).find((m) => m.property.id === id), [lead, id]);
  const rec = navigationProperty || dealPropertyQuery.data || (lead?.recommended_property_id === id ? lead?.recommended_property : undefined) || recMatch?.property;
  // Valor pela finalidade do imóvel — nunca o preço da outra finalidade.
  const valor = describeListingPrice(
    rec ? (isRentListing((rec as any).listing_type) ? (rec as any).rent_price : (rec as any).sale_price) : 0,
    (rec as any)?.listing_type,
  );
  const leadForActions = lead ?? (stateLeadId ? ({ id: stateLeadId } as any) : null);

  // Consulta DESABILITADA fica `isPending` para sempre no React Query: sem
  // negócio ativo, esperar a busca do negócio travaria a tela no spinner.
  const awaitingDealSearch = Boolean(dealId && id) && !navigationProperty && dealPropertyQuery.isPending;
  const loading = !navigationProperty && !rec && (overviewQuery.isPending || awaitingDealSearch);
  // Falha do overview só importa quando NENHUMA outra fonte entregou o imóvel.
  const error = !rec && overviewQuery.isError && !awaitingDealSearch ? "Não foi possível carregar os dados da visita." : null;

  const handleScheduleVisit = async (values: AppointmentPickerValues) => {
    if (!leadForActions) throw new Error("Oportunidade não encontrada.");
    try {
      await portalService.requestLeadVisit(leadForActions.id, {
        property_id: id, date: formatDate(values.date, "yyyy-MM-dd"),
        time: values.startTime, end_time: values.endTime, note: values.note?.trim(),
      });
      toast.success("Visita solicitada! Seu corretor confirmará o horário.");
      void overviewQuery.refetch();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Não foi possível solicitar a visita.");
      throw err;
    }
  };

  const handleOpenChat = async () => {
    // Entrada pela vitrine não tem lead vinculado (o imóvel não é de um
    // atendimento): abrir canal exige lead com dono, então vamos para a lista
    // de conversas, que o servidor resolve por participante.
    if (!leadForActions?.id) {
      navigate("/portal/mensagens");
      return;
    }
    setChatLoading(true);
    try {
      const res = await portalService.openDirectChannel(leadForActions.id);
      const channelId = res?.channel_id;
      window.location.href = `/portal/mensagens${channelId ? '?channel=' + encodeURIComponent(channelId) : ''}`;
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Não foi possível abrir o chat.");
      setChatLoading(false);
    }
  };

  if (loading) return <div className="max-w-lg mx-auto bg-[#fafafa] h-dvh flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  if (error) return <div className="max-w-lg mx-auto bg-[#fafafa] h-dvh px-5 pt-8"><PortalError description={error} /></div>;
  if (!rec) return (
    <div className="max-w-lg mx-auto bg-[#fafafa] h-dvh flex flex-col items-center justify-center gap-3 px-8 text-center">
      <p className="text-sm text-muted-foreground">Imóvel não encontrado.</p>
      <p className="text-xs text-muted-foreground">
        Ele pode ter saído da carteira ou não faz parte das sugestões do seu atendimento.
      </p>
      <Button variant="outline" size="sm" onClick={() => navigate("/portal/buscar")}>
        Ver imóveis disponíveis
      </Button>
    </div>
  );

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] flex flex-col overflow-hidden">
      <header className="flex items-center gap-3 px-4 py-4 border-b bg-card flex-shrink-0">
        <button onClick={() => navigate(-1)} className="p-1.5 rounded-lg hover:bg-muted" aria-label="Voltar">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-bold text-foreground truncate">Imóvel</h1>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {/* Imagem cover em tela cheia */}
        <div className="relative w-full h-56 bg-muted overflow-hidden">
          {(rec as any).media_images?.length > 0 ? (
            <PropertyMediaCarousel images={(rec as any).media_images.map((u: string) => ({ url: u }))} fallbackUrl={(rec as any).thumbnail_url} alt={rec.title} className="w-full h-full" imgClassName="w-full h-full object-cover" />
          ) : (rec as any).thumbnail_url ? (
            <img src={(rec as any).thumbnail_url} alt={rec.title} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-muted-foreground"><Home className="w-8 h-8" /></div>
          )}
          {typeof recMatch?.score === "number" && (
            <span className="absolute top-3 right-3 bg-primary-600/90 text-white text-[11px] font-bold px-2.5 py-1 rounded-full backdrop-blur-sm">
              {(recMatch.score).toFixed(0)}% compatível
            </span>
          )}
        </div>

        <div className="p-5">
          <h2 className="text-xl font-bold text-foreground flex items-center gap-2">
            <Heart className="w-5 h-5 text-primary-600" /> {rec.title}
          </h2>
          <p className="text-sm text-muted-foreground mt-1">{[rec.neighborhood, rec.city, rec.state].filter(Boolean).join(", ")}</p>
          <div className="flex items-center justify-between mt-3">
            <p className="flex items-baseline gap-2 text-2xl font-bold text-foreground tabular-nums">
              {valor.label && <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{valor.label}</span>}
              <span>{valor.amount}</span>
              {valor.period && <span className="text-sm font-normal text-muted-foreground">{valor.period}</span>}
            </p>
            {typeof recMatch?.score === "number" && <span className="text-xs font-bold text-status-ok">{matchLabel(recMatch.score)}</span>}
          </div>
          <p className="text-xs text-muted-foreground mt-3 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-primary-600" /> {matchReason(rec)}
          </p>

          {lead?.broker_name && (
            <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
              {lead.broker_avatar ? (
                <img src={lead.broker_avatar} alt={lead.broker_name} className="w-7 h-7 rounded-full object-cover" />
              ) : (
                <div className="w-7 h-7 rounded-full bg-primary/15 text-primary text-[11px] font-bold flex items-center justify-center">C</div>
              )}
              Corretor: <strong className="text-foreground">{lead.broker_name}</strong>
            </div>
          )}

          {lead?.visit_request?.status && lead.visit_request.property_id === id && (
            <p className="text-xs font-bold text-status-ok mt-4">
              {`${visitStatusLabel(lead.visit_request)} · ${formatBRDate(lead.visit_request.date)} ${lead.visit_request.time}${lead.visit_request.end_time ? `–${lead.visit_request.end_time}` : ""}`}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2 mt-4">
            <button onClick={handleOpenChat} disabled={chatLoading} className="h-11 rounded-xl bg-primary hover:bg-primary-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60">
              {chatLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageSquareText className="w-4 h-4" />} Falar com corretor
            </button>
            <button onClick={() => setVisitOpen(true)} className="h-11 rounded-xl bg-status-ok hover:bg-status-ok/90 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5">
              <CalendarDays className="w-4 h-4" /> Agendar visita
            </button>
          </div>
        </div>
      </div>

      <AppointmentPickerDialog
        open={visitOpen} onOpenChange={setVisitOpen}
        propertyLabel={rec.title} onSubmit={handleScheduleVisit}
      />
    </div>
  );
}
