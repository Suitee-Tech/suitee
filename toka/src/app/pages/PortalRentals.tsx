export { PortalRentals } from "../../apps/portal/pages/PortalRentals";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowLeft, Calendar, DollarSign, Home, Loader2 } from "lucide-react";
import { clsx } from "clsx";
import { portalService, type PortalRentalDTO } from "../services/portal.service";
import { PortalEmpty, PortalError } from "../components/portal/PortalState";
import { formatCurrencyBRL0 } from "../utils/format";
import { Button } from "../components/ui/button";

/**
 * Phase 5.3 — PortalRentals.tsx
 *
 * Lists every rental the logged-in client is part of, split into two
 * sections:
 *  - "Minhas Locações" — rentals where my_role = "tenant".
 *  - "Imóveis alugados" — rentals where my_role = "owner".
 *  - "both" rentals (rare, e.g. testing) appear in both buckets.
 *
 * Each card links to /portal/locacao/:id. The portal auth is resolved
 * server-side via the JWT, so the user never sees lead_ids of other
 * clients — the API returns nothing for them.
 */
function PortalRentalsApp() {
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
        if (!cancelled) {
          setItems(data ?? []);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Erro ao carregar locações");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const tenantOf = items.filter(i => i.my_role === "tenant" || i.my_role === "both");
  const ownerOf = items.filter(i => i.my_role === "owner" || i.my_role === "both");

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
      {/* Header */}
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
        <h1 className="text-lg font-bold text-foreground">Minhas Locações</h1>
      </header>

      <div className="px-5 pt-4 space-y-6">
        {loading && (
          <div className="flex items-center justify-center py-10 text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin mr-2" /> Carregando…
          </div>
        )}

        {error && <PortalError description={error} />}

        {!loading && !error && items.length === 0 && (
          <PortalEmpty
            icon={Home}
            title="Sem locações"
            description="Você ainda não tem locações vinculadas à sua conta."
          />
        )}

        {tenantOf.length > 0 && (
          <RentalSection
            title="Como inquilino"
            subtitle="Locações em que você mora ou usa o imóvel"
            items={tenantOf}
            roleLabel="Inquilino"
          />
        )}

        {ownerOf.length > 0 && (
          <RentalSection
            title="Como proprietário"
            subtitle="Imóveis seus que estão alugados"
            items={ownerOf}
            roleLabel="Proprietário"
          />
        )}
      </div>
    </div>
  );
}

void PortalRentalsApp;

function RentalSection({
  title,
  subtitle,
  items,
  roleLabel,
}: {
  title: string;
  subtitle: string;
  items: PortalRentalDTO[];
  roleLabel: string;
}) {
  return (
    <section>
      <div className="mb-3">
        <h2 className="text-sm font-bold text-foreground uppercase tracking-wide">{title}</h2>
        <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
      </div>
      <div className="space-y-3">
        {items.map(({ rental: r }) => (
          <Link
            key={r.id}
            to={`/portal/locacao/${r.id}`}
            className="block bg-card rounded-2xl border border-border p-4 hover:border-primary-300 hover:shadow-md transition-all"
          >
            <div className="flex items-center justify-between gap-3 mb-3">
              <div className="min-w-0 flex-1">
                <p className="text-base font-bold text-foreground truncate">
                  Locação #{r.id.slice(0, 8)}
                </p>
                <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-bold mt-0.5">
                  {roleLabel}
                </p>
              </div>
              <span className={clsx(
                "px-2.5 py-1 text-xs font-bold rounded-full shrink-0",
                r.status === 'ACTIVE' ? "bg-status-ok-soft text-status-ok" :
                r.status === 'ENDED' ? "bg-muted text-muted-foreground" :
                "bg-status-critical-soft text-status-critical"
              )}>
                {r.status === 'ACTIVE' ? 'Ativa' : r.status === 'ENDED' ? 'Encerrada' : 'Rescindida'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <Fact icon={DollarSign} label="Aluguel mensal" value={formatCurrencyBRL0((r.monthly_value_cents || 0) / 100)} />
              <Fact icon={Calendar} label="Início" value={r.start_date ? new Date(r.start_date).toLocaleDateString('pt-BR') : '—'} />
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof Home; label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold mb-0.5 flex items-center gap-1">
        <Icon className="w-3 h-3" /> {label}
      </p>
      <p className="text-sm font-bold text-foreground truncate">{value}</p>
    </div>
  );
}
