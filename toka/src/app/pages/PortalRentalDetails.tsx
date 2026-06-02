export { PortalRentalDetails } from "../../apps/portal/pages/PortalRentalDetails";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, Building2, Calendar, DollarSign, Home, Loader2, Wallet, Wrench } from "lucide-react";
import { clsx } from "clsx";
import { portalService, type PortalRental, type PortalRentalDTO } from "../services/portal.service";
import { PortalEmpty, PortalError } from "../components/portal/PortalState";
import { formatCurrencyBRL0 } from "../utils/format";
import { Button } from "../components/ui/button";

/**
 * Phase 5.3 — PortalRentalDetails.tsx
 *
 * Detail view for a single rental on the client portal. Shows the
 * consolidated triad (rental + charges + maintenance) with the same
 * navigation idiom as the admin RentalDetails — charges link into
 * /portal/finance and maintenance links into /portal/chamados, so the
 * existing portal flows aren't duplicated.
 *
 * The rental data is filtered by the same `/client-portal/rentals` query
 * we hydrate on PortalRentals. Loading the detail uses the same endpoint
 * and picks the matching id in-memory — for v1 we don't need an extra
 * server roundtrip, and it guarantees the user only sees rentals that
 * belong to them (no separate authorization check needed).
 */
function PortalRentalDetailsApp() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [item, setItem] = useState<PortalRentalDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    portalService
      .getMyRentals()
      .then((data) => {
        if (cancelled) return;
        const found = (data ?? []).find(d => d.rental.id === id);
        setItem(found ?? null);
        setLoading(false);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Erro ao carregar locação");
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [id]);

  if (loading) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8">
        <PortalError description={error} />
      </div>
    );
  }

  if (!item) {
    return (
      <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen px-5 pt-8">
        <PortalEmpty
          icon={Home}
          title="Locação não encontrada"
          description="Esta locação não está vinculada à sua conta."
        />
      </div>
    );
  }

  const { rental: r, my_role } = item;
  const isOwner = my_role === "owner" || my_role === "both";
  const isTenant = my_role === "tenant" || my_role === "both";

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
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
        <div className="min-w-0">
          <h1 className="text-base font-bold text-foreground truncate">Locação #{r.id.slice(0, 8)}</h1>
          <p className="text-xs text-muted-foreground">
            {isTenant && isOwner ? "Inquilino e proprietário" : isTenant ? "Você é o inquilino" : "Você é o proprietário"}
          </p>
        </div>
      </header>

      <div className="px-5 pt-4 space-y-4">
        <RentalSummaryCard rental={r} />

        {/* Cobranças */}
        <Link
          to={`/portal/finance?rental_id=${r.id}`}
          className="block bg-card rounded-2xl border border-border p-4 hover:border-primary-300 transition-all"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary-50 flex items-center justify-center">
              <Wallet className="w-5 h-5 text-primary-600" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-foreground">Cobranças</p>
              <p className="text-xs text-muted-foreground">Ver boletos, vencimentos e pagamentos</p>
            </div>
            <span className="text-muted-foreground">›</span>
          </div>
        </Link>

        {/* Manutenção */}
        <Link
          to={`/portal/chamados?rental_id=${r.id}`}
          className="block bg-card rounded-2xl border border-border p-4 hover:border-primary-300 transition-all"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary-50 flex items-center justify-center">
              <Wrench className="w-5 h-5 text-primary-600" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-foreground">Manutenção</p>
              <p className="text-xs text-muted-foreground">Solicitações e tickets do imóvel</p>
            </div>
            <span className="text-muted-foreground">›</span>
          </div>
        </Link>

        {/* Negócio relacionado */}
        {r.deal_id && (
          <Link
            to={`/portal/deals/${r.deal_id}`}
            className="block bg-card rounded-2xl border border-border p-4 hover:border-primary-300 transition-all"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary-50 flex items-center justify-center">
                <Building2 className="w-5 h-5 text-primary-600" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-foreground">Negócio</p>
                <p className="text-xs text-muted-foreground">Detalhes da negociação que originou esta locação</p>
              </div>
              <span className="text-muted-foreground">›</span>
            </div>
          </Link>
        )}
      </div>
    </div>
  );
}

function RentalSummaryCard({ rental: r }: { rental: PortalRental }) {
  const monthly = (r.monthly_value_cents || 0) / 100;
  return (
    <div className="bg-card rounded-2xl border border-border p-5">
      <div className="flex items-center justify-between mb-4">
        <p className="text-sm font-bold text-foreground uppercase tracking-wide">Resumo</p>
        <span className={clsx(
          "px-2.5 py-1 text-xs font-bold rounded-full",
          r.status === 'ACTIVE' ? "bg-status-ok-soft text-status-ok" :
          r.status === 'ENDED' ? "bg-muted text-muted-foreground" :
          "bg-status-critical-soft text-status-critical"
        )}>
          {r.status === 'ACTIVE' ? 'Ativa' : r.status === 'ENDED' ? 'Encerrada' : 'Rescindida'}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field icon={DollarSign} label="Aluguel" value={formatCurrencyBRL0(monthly)} />
        <Field icon={Calendar} label="Início" value={r.start_date ? new Date(r.start_date).toLocaleDateString('pt-BR') : '—'} />
        <Field icon={Calendar} label="Fim previsto" value={r.end_date ? new Date(r.end_date).toLocaleDateString('pt-BR') : '—'} />
        <Field icon={Building2} label="Imóvel" value={`#${r.property_id.slice(0, 8)}`} />
      </div>
    </div>
  );
}

function Field({ icon: Icon, label, value }: { icon: typeof Home; label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold mb-0.5 flex items-center gap-1">
        <Icon className="w-3 h-3" /> {label}
      </p>
      <p className="text-sm font-bold text-foreground">{value}</p>
    </div>
  );
}

void PortalRentalDetailsApp;
