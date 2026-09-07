import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowLeft, Building2, DollarSign, Loader2 } from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../../../shared/ui/button";
import { PortalEmpty, PortalError } from "../components/PortalState";
import { portalService, type PortalRentalDTO } from "../services/portal.service";
import { formatCurrencyBRL0 } from "../../../shared/utils/format";

export function PortalImoveis() {
  const navigate = useNavigate();
  const [items, setItems] = useState<PortalRentalDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [overviewProps, setOverviewProps] = useState<any[]>([]);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    // Para LEAD sem negócio, mostra os imóveis combinados/recomendados (overview)
    portalService.getOverview().then((ov) => {
      if (cancelled) return;
      const lead = ov?.[0];
      const props: any[] = [];
      if (lead?.recommended_property) props.push({ property: lead.recommended_property, score: 100, recommended: true });
      (lead?.matched_properties || []).forEach((m: any) => props.push({ property: m.property, score: m.score }));
      if (props.length > 0) setOverviewProps(props);
    }).catch(() => {});
    portalService
      .getMyRentals()
      .then((data) => {
        if (cancelled) return;
        setItems((data ?? []).filter((d) => d.my_role === "owner" || d.my_role === "both"));
        setLoading(false);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Erro ao carregar imóveis");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20 overflow-x-hidden">
      <header className="sticky top-0 z-20 bg-card border-b border-border px-5 py-4 flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => navigate(-1)}
          className="-ml-2 size-9 text-muted-foreground"
          aria-label="Voltar"
        >
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <h1 className="text-lg font-bold text-foreground">Meus Imóveis</h1>
      </header>

      <div className="px-5 pt-4 space-y-4">
        {loading && (
          <div className="flex items-center justify-center py-10 text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin mr-2" /> Carregando…
          </div>
        )}

        {error && <PortalError description={error} />}

        {!loading && !error && items.length === 0 && overviewProps.length === 0 && (
          <PortalEmpty icon={Building2} title="Sem imóveis cadastrados" description="Os imóveis que você captou pelo nosso sistema aparecerão aqui." />
        )}

        {!loading && !error && overviewProps.length > 0 && (
          <div className="space-y-4">
            {overviewProps.map(({ property: p, score, recommended }, i) => {
              const price = (p as any).sale_price || (p as any).rent_price || 0;
              return (
                <Link
                  key={(p as any).id || i}
                  to={`/portal/imoveis/${(p as any).id}`}
                  className="block bg-card rounded-2xl border border-border p-4 hover:border-primary-300 hover:shadow-md transition-all"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-20 h-16 rounded-xl overflow-hidden shrink-0 bg-muted flex items-center justify-center text-muted-foreground">
                      {(p as any).media_images?.length > 0 ? (
                        <img src={(p as any).media_images[0]} alt={(p as any).title || "Imóvel"} className="w-full h-full object-cover" />
                      ) : (p as any).thumbnail_url ? (
                        <img src={(p as any).thumbnail_url} alt={(p as any).title || "Imóvel"} className="w-full h-full object-cover" />
                      ) : (
                        <Building2 className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-foreground truncate">{(p as any).title || "Imóvel"}</p>
                        {recommended && <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-primary-500/10 text-primary-600 flex-shrink-0">Sugestão do corretor</span>}
                      </div>
                      {((p as any).neighborhood || (p as any).city) && (
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">{[ (p as any).neighborhood, (p as any).city ].filter(Boolean).join(", ")}</p>
                      )}
                      <div className="flex items-center justify-between mt-2">
                        <span className="text-sm font-bold text-foreground tabular-nums">{price > 0 ? formatCurrencyBRL0(price) : "Preço sob consulta"}</span>
                        {typeof score === "number" && <span className="text-[10px] font-bold text-status-ok">{(score).toFixed(0)}% compatível</span>}
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {items.map(({ rental: r }) => (
          <Link
            key={r.id}
            to={`/portal/locacao/${r.id}`}
            className="block bg-card rounded-2xl border border-border p-4 hover:border-primary-300 hover:shadow-md transition-all"
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="w-12 h-12 rounded-xl bg-primary-50 flex items-center justify-center shrink-0">
                <Building2 className="w-6 h-6 text-primary-600" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-base font-bold text-foreground truncate">Imóvel #{r.property_id.slice(0, 8)}</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Locação ativa desde {r.start_date ? new Date(r.start_date).toLocaleDateString("pt-BR") : "—"}
                </p>
              </div>
              <span
                className={clsx(
                  "px-2.5 py-1 text-xs font-bold rounded-full shrink-0",
                  r.status === "ACTIVE"
                    ? "bg-status-ok-soft text-status-ok"
                    : r.status === "ENDED"
                      ? "bg-muted text-muted-foreground"
                      : "bg-status-critical-soft text-status-critical",
                )}
              >
                {r.status === "ACTIVE" ? "Locado" : r.status === "ENDED" ? "Encerrado" : "Rescindido"}
              </span>
            </div>
            <div className="bg-primary-50 rounded-xl px-3 py-2 flex items-center gap-2 text-sm">
              <DollarSign className="w-4 h-4 text-primary-600" />
              <span className="text-xs text-muted-foreground">Aluguel mensal:</span>
              <span className="font-bold text-foreground ml-auto">{formatCurrencyBRL0((r.monthly_value_cents || 0) / 100)}</span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
