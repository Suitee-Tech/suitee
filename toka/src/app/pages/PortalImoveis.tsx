import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowLeft, Building2, DollarSign, Home, Loader2 } from "lucide-react";
import { clsx } from "clsx";
import { portalService, type PortalRentalDTO } from "../services/portal.service";
import { PortalEmpty, PortalError } from "../components/portal/PortalState";
import { formatCurrencyBRL0 } from "../utils/format";

/**
 * Phase 5.4 — PortalImoveis.tsx
 *
 * Owner-facing list of properties the logged-in client is a proprietor of.
 * In v1 we derive the list from active rentals (where my_role=owner) — that
 * covers properties that have already gone through contract.signed and have
 * a Rental aggregate. Properties still in `prospecting`/`in_portfolio`
 * (i.e. captação ongoing, never rented) need a separate `/client-portal/
 * properties` endpoint we'll add in a future iteration. For now we show
 * a hint at the bottom so owners know they're not seeing the full picture
 * if they have un-rented listings.
 */
export function PortalImoveis() {
  const navigate = useNavigate();
  const [items, setItems] = useState<PortalRentalDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    portalService
      .getMyRentals()
      .then((data) => {
        if (cancelled) return;
        setItems((data ?? []).filter(d => d.my_role === "owner" || d.my_role === "both"));
        setLoading(false);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Erro ao carregar imóveis");
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
      <header className="sticky top-0 z-20 bg-card border-b border-border px-5 py-4 flex items-center gap-3">
        <button
          onClick={() => navigate(-1)}
          className="p-2 -ml-2 text-muted-foreground hover:bg-muted rounded-lg transition-colors"
          aria-label="Voltar"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-lg font-bold text-foreground">Meus Imóveis</h1>
      </header>

      <div className="px-5 pt-4 space-y-4">
        {loading && (
          <div className="flex items-center justify-center py-10 text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin mr-2" /> Carregando…
          </div>
        )}

        {error && <PortalError description={error} />}

        {!loading && !error && items.length === 0 && (
          <PortalEmpty
            icon={Building2}
            title="Sem imóveis cadastrados"
            description="Os imóveis que você captou pelo nosso sistema aparecerão aqui."
          />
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
                <p className="text-base font-bold text-foreground truncate">
                  Imóvel #{r.property_id.slice(0, 8)}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Locação ativa desde {r.start_date ? new Date(r.start_date).toLocaleDateString('pt-BR') : '—'}
                </p>
              </div>
              <span className={clsx(
                "px-2.5 py-1 text-xs font-bold rounded-full shrink-0",
                r.status === 'ACTIVE' ? "bg-status-ok-soft text-status-ok" :
                r.status === 'ENDED' ? "bg-muted text-muted-foreground" :
                "bg-status-critical-soft text-status-critical"
              )}>
                {r.status === 'ACTIVE' ? 'Locado' : r.status === 'ENDED' ? 'Encerrado' : 'Rescindido'}
              </span>
            </div>
            <div className="bg-primary-50 rounded-xl px-3 py-2 flex items-center gap-2 text-sm">
              <DollarSign className="w-4 h-4 text-primary-600" />
              <span className="text-xs text-muted-foreground">Aluguel mensal:</span>
              <span className="font-bold text-foreground ml-auto">{formatCurrencyBRL0((r.monthly_value_cents || 0) / 100)}</span>
            </div>
          </Link>
        ))}

        {!loading && !error && items.length > 0 && (
          <p className="text-xs text-muted-foreground text-center pt-2">
            <Home className="w-3 h-3 inline mr-1" />
            Imóveis ainda em captação aparecerão aqui em breve.
          </p>
        )}
      </div>
    </div>
  );
}
