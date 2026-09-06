import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, CalendarDays, Eye, Heart, Home, Loader2, MessageSquareText, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { portalService, type PortalOverviewLead } from "../services/portal.service";
import { PropertyMediaCarousel } from "../components/PropertyMediaCarousel";
import { PortalError } from "../components/PortalState";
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
  const [lead, setLead] = useState<PortalOverviewLead | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [visitOpen, setVisitOpen] = useState(false);
  const [visitReq, setVisitReq] = useState({ date: "", time: "" });
  const [visitLoading, setVisitLoading] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    portalService.getOverview()
      .then((ov) => { if (!cancelled) setLead(ov?.[0] ?? null); })
      .catch((e) => { if (!cancelled) setError(e?.response?.data?.message || "Não foi possível carregar."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const recMatch = useMemo(() => (lead?.matched_properties || []).find((m) => m.property.id === id), [lead, id]);
  const rec = (lead?.recommended_property_id === id ? lead?.recommended_property : undefined) || recMatch?.property;
  const price = rec ? rec.sale_price || rec.rent_price || 0 : 0;

  const handleScheduleVisit = async () => {
    if (!lead || !visitReq.date || !visitReq.time) { toast.error("Informe a data e o horário."); return; }
    setVisitLoading(true);
    try {
      await portalService.requestLeadVisit(lead.id, { property_id: id, date: visitReq.date, time: visitReq.time });
      toast.success("Visita solicitada! Seu corretor confirmará o horário.");
      setVisitOpen(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Não foi possível solicitar a visita.");
    } finally { setVisitLoading(false); }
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

          {lead?.visit_request?.status && (
            <p className="text-xs font-bold text-status-ok mt-4">
              {lead.visit_request.status === "Cancelado" ? "Visita cancelada" : `Visita ${lead.visit_request.status === "Confirmado" ? "confirmada" : "solicitada"} · ${formatBRDate(lead.visit_request.date)} ${lead.visit_request.time}`}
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

      {visitOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-lg">
            <h3 className="text-base font-bold text-foreground flex items-center gap-2"><CalendarDays className="w-4 h-4 text-primary-600" /> Agendar visita</h3>
            <p className="text-sm text-muted-foreground mt-1">Escolha a data e o horário para visitar este imóvel.</p>
            <div className="mt-4 space-y-3">
              <label className="block"><span className="text-xs font-bold text-foreground mb-1 block">Data</span>
                <input type="date" value={visitReq.date} onChange={(e) => setVisitReq((v) => ({ ...v, date: e.target.value }))} className="w-full bg-muted border border-border text-foreground text-sm rounded-xl px-4 py-2.5 outline-none focus:border-primary-500" />
              </label>
              <label className="block"><span className="text-xs font-bold text-foreground mb-1 block">Horário</span>
                <input type="time" value={visitReq.time} onChange={(e) => setVisitReq((v) => ({ ...v, time: e.target.value }))} className="w-full bg-muted border border-border text-foreground text-sm rounded-xl px-4 py-2.5 outline-none focus:border-primary-500" />
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setVisitOpen(false)} className="px-4 py-2 rounded-lg border border-border text-sm font-semibold text-muted-foreground">Cancelar</button>
              <button onClick={handleScheduleVisit} disabled={visitLoading} className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-60">{visitLoading ? "Solicitando…" : "Solicitar visita"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
