import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, CalendarDays, Eye, Heart, Home, Loader2, MessageSquareText, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { portalService } from "../services/portal.service";
import { PropertyMediaCarousel } from "../components/PropertyMediaCarousel";
import { PortalError } from "../components/PortalState";
import { format as formatDate } from "date-fns";
import { AppointmentPickerDialog, type AppointmentPickerValues } from "../components/AppointmentPickerDialog";
import { usePortalOverview } from "../hooks/usePortalOverview";
import { visitStatusLabel } from "./portalVisitPresentation";
import { formatCurrencyBRL } from "../../../shared/utils/format";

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

export function PortalImovelDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const overviewQuery = usePortalOverview();
  const lead = overviewQuery.data?.find((item) => item.recommended_property_id === id || item.matched_properties?.some((match) => match.property.id === id)) ?? null;
  const loading = overviewQuery.isPending;
  const error = overviewQuery.isError ? "Não foi possível carregar os dados da visita." : null;
  const [visitOpen, setVisitOpen] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);

  const recMatch = useMemo(() => (lead?.matched_properties || []).find((m) => m.property.id === id), [lead, id]);
  const rec = (lead?.recommended_property_id === id ? lead?.recommended_property : undefined) || recMatch?.property;
  const price = rec ? rec.sale_price || rec.rent_price || 0 : 0;

  const handleScheduleVisit = async (values: AppointmentPickerValues) => {
    if (!lead) throw new Error("Oportunidade não encontrada.");
    try {
      await portalService.requestLeadVisit(lead.id, {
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
    if (!lead) return;
    setChatLoading(true);
    try {
      const res = await portalService.openDirectChannel(lead.id);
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
    <div className="max-w-lg mx-auto bg-[#fafafa] h-dvh flex items-center justify-center">
      <p className="text-sm text-muted-foreground">Imóvel não encontrado.</p>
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
            <p className="text-2xl font-bold text-foreground tabular-nums">{price > 0 ? formatCurrencyBRL(price) : "Preço sob consulta"}</p>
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
