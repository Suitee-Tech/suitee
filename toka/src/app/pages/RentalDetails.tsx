import { useParams, useNavigate, Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, Calendar, ChevronRight, DollarSign, FileCheck, Handshake, Home, Loader2, User, UserCheck, Wallet, Wrench } from "lucide-react";
import { clsx } from "clsx";
import { fetchRental, rentalQueryKey } from "../queries/rentals";
import { chargeService, type Charge } from "../services/charge.service";
import { maintenanceService, type MaintenanceTicket } from "../services/maintenance.service";
import { unwrapApiData } from "../services/api";
import { useCRM } from "../context/CRMContext";
import { EmptyState } from "../components/ui/EmptyState";
import { Button } from "../components/ui/button";
import { formatCurrencyBRL0 } from "../utils/format";

/**
 * Phase 4.5 — RentalDetails consolidates a single Rental aggregate so the
 * admin can review a locação at a glance: tenant lead, owner lead,
 * property, charges (cobranças), and maintenance tickets — all linked back
 * to their respective detail pages so navigation stays one click away.
 *
 * Powered by:
 *  - GET /rentals/:id              (toca-financial — RentalDetails service)
 *  - GET /charges?contract_id=...   (already existed, here filtered by deal_id)
 *  - GET /maintenance?rental_id=... (Phase 2.3 added the field; backend still
 *                                    needs to expose the filter — degrades to
 *                                    empty list if not yet wired)
 */
export function RentalDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { leads, properties } = useCRM();

  const rentalQuery = useQuery({
    queryKey: id ? rentalQueryKey(id) : ['rental', ''] as const,
    queryFn: () => fetchRental(id!),
    enabled: Boolean(id),
    staleTime: 30_000,
  });

  const rental = rentalQuery.data;

  const chargesQuery = useQuery({
    queryKey: ['rental-charges', id, rental?.deal_id],
    queryFn: async () => {
      // Prefer deal_id (denormalized in Phase 2.1); fallback to contract_id.
      const params = rental?.deal_id
        ? { deal_id: rental.deal_id, limit: 50 }
        : { contract_id: rental?.contract_id, limit: 50 };
      const res = await chargeService.getAll(params);
      return unwrapApiData<Charge[]>(res);
    },
    enabled: Boolean(rental?.deal_id || rental?.contract_id),
    staleTime: 60_000,
  });

  const ticketsQuery = useQuery({
    queryKey: ['rental-maintenance', id],
    queryFn: async () => {
      const res = await maintenanceService.getAll({ rental_id: id });
      return unwrapApiData<MaintenanceTicket[]>(res);
    },
    enabled: Boolean(id),
    staleTime: 60_000,
  });

  if (rentalQuery.isLoading) {
    return (
      <div className="p-8 flex items-center justify-center text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin mr-2" />
        Carregando locação…
      </div>
    );
  }

  if (rentalQuery.isError || !rental) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        <p>Locação não encontrada.</p>
        <Button onClick={() => navigate(-1)} className="mt-4">
          Voltar
        </Button>
      </div>
    );
  }

  const tenantLead = leads.find(l => l.id === rental.tenant_lead_id);
  const ownerLead = leads.find(l => l.id === rental.owner_lead_id);
  const property = properties.find(p => p.id === rental.property_id);

  const charges = chargesQuery.data ?? [];
  const tickets = ticketsQuery.data ?? [];

  const monthlyValue = (rental.monthly_value_cents || 0) / 100;
  const startFmt = rental.start_date ? new Date(rental.start_date).toLocaleDateString('pt-BR') : '—';
  const endFmt = rental.end_date ? new Date(rental.end_date).toLocaleDateString('pt-BR') : '—';

  return (
    <div className="flex flex-col h-full bg-muted overflow-auto">
      {/* Header */}
      <div className="flex-none px-6 py-4 lg:px-8 border-b border-border bg-card sticky top-0 z-20">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => navigate(-1)}
              className="shrink-0"
              aria-label="Voltar"
            >
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-foreground truncate">
                Locação #{rental.id.slice(0, 8)}
              </h1>
              <p className="text-xs text-muted-foreground truncate">
                {property?.title || 'Imóvel'} · {formatCurrencyBRL0(monthlyValue)}/mês
              </p>
            </div>
          </div>
          <span className={clsx(
            "px-3 py-1 text-xs font-bold rounded-full shrink-0",
            rental.status === 'ACTIVE' ? "bg-status-ok-soft text-status-ok" :
            rental.status === 'ENDED' ? "bg-muted text-muted-foreground" :
            "bg-status-critical-soft text-status-critical"
          )}>
            {rental.status === 'ACTIVE' ? 'Ativa' : rental.status === 'ENDED' ? 'Encerrada' : 'Rescindida'}
          </span>
        </div>
      </div>

      <div className="flex-1 p-6 lg:p-8">
        <div className="max-w-6xl mx-auto space-y-6">
          {/* Top: 3 participant cards (tenant, owner, property). Each is a
              navigable link to its detail page so the admin can drill in. */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <ParticipantCard
              icon={UserCheck}
              accent="text-status-info"
              accentBg="bg-status-info-soft"
              title="Inquilino"
              name={tenantLead?.name || rental.tenant_lead_id}
              subtitle={tenantLead?.email || tenantLead?.phone}
              to={`/leads/${rental.tenant_lead_id}`}
            />
            <ParticipantCard
              icon={User}
              accent="text-status-warning"
              accentBg="bg-status-warning-soft"
              title="Proprietário"
              name={ownerLead?.name || rental.owner_lead_id}
              subtitle={ownerLead?.email || ownerLead?.phone}
              to={`/leads/${rental.owner_lead_id}`}
            />
            <ParticipantCard
              icon={Building2}
              accent="text-primary-600"
              accentBg="bg-primary-50"
              title="Imóvel"
              name={property?.title || rental.property_id}
              subtitle={property?.address ? formatPropertyAddressShort(property) : undefined}
              to={`/imoveis/${rental.property_id}`}
            />
          </div>

          {/* Meta facts row */}
          <div className="bg-card rounded-2xl border border-border p-5 grid grid-cols-2 md:grid-cols-4 gap-4">
            <Fact icon={Calendar} label="Início" value={startFmt} />
            <Fact icon={Calendar} label="Fim previsto" value={endFmt} />
            <Fact icon={DollarSign} label="Aluguel mensal" value={formatCurrencyBRL0(monthlyValue)} />
            <Fact icon={Handshake} label="Negócio" value={rental.deal_id ? `#${rental.deal_id.slice(0, 8)}` : '—'} to={rental.deal_id ? `/esteira/deals/${rental.deal_id}` : undefined} />
          </div>

          {/* Charges + Maintenance side-by-side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-card rounded-2xl border border-border p-5">
              <h3 className="text-base font-bold text-foreground flex items-center gap-2 mb-4">
                <Wallet className="w-4 h-4 text-primary" /> Cobranças
              </h3>
              {chargesQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Carregando…</p>
              ) : charges.length === 0 ? (
                <EmptyState icon={Wallet} message="Sem cobranças geradas ainda." />
              ) : (
                <ul className="space-y-2 max-h-[420px] overflow-y-auto">
                  {charges.map(c => (
                    <li key={c.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-background/50">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground truncate">{c.description || c.type}</p>
                        <p className="text-xs text-muted-foreground">
                          Vence: {c.due_date ? new Date(c.due_date).toLocaleDateString('pt-BR') : '—'}
                        </p>
                      </div>
                      <span className={clsx(
                        "px-2 py-0.5 text-xs font-bold rounded-full shrink-0",
                        c.status === 'PAID' ? "bg-status-ok-soft text-status-ok" :
                        c.status === 'OVERDUE' ? "bg-status-critical-soft text-status-critical" :
                        c.status === 'CANCELLED' ? "bg-muted text-muted-foreground" :
                        "bg-status-warning-soft text-status-warning"
                      )}>
                        {c.status === 'PAID' ? 'Pago' :
                         c.status === 'OVERDUE' ? 'Vencido' :
                         c.status === 'CANCELLED' ? 'Cancelado' :
                         c.status === 'PARTIALLY_PAID' ? 'Parcial' : 'Pendente'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="bg-card rounded-2xl border border-border p-5">
              <h3 className="text-base font-bold text-foreground flex items-center gap-2 mb-4">
                <Wrench className="w-4 h-4 text-primary" /> Manutenção
              </h3>
              {ticketsQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Carregando…</p>
              ) : tickets.length === 0 ? (
                <EmptyState icon={Wrench} message="Nenhum ticket aberto." />
              ) : (
                <ul className="space-y-2 max-h-[420px] overflow-y-auto">
                  {tickets.map(t => (
                    <li key={t.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-background/50">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground truncate">{t.category || 'Manutenção'}</p>
                        <p className="text-xs text-muted-foreground line-clamp-1">{t.description || '—'}</p>
                      </div>
                      <span className={clsx(
                        "px-2 py-0.5 text-xs font-bold rounded-full shrink-0",
                        t.status === 'Concluído' ? "bg-status-ok-soft text-status-ok" :
                        t.status === 'Em Andamento' ? "bg-status-info-soft text-status-info" :
                        t.status === 'Cancelado' ? "bg-muted text-muted-foreground" :
                        "bg-status-warning-soft text-status-warning"
                      )}>
                        {t.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Linked contract — prominent entry into the full contract page
              (minuta, signatários, PDF assinado). */}
          {rental.contract_id && (
            <Link
              to={`/contratos/${rental.contract_id}`}
              className="bg-card rounded-2xl border border-border p-5 flex items-center gap-4 hover:border-primary-300 hover:shadow-md transition-all group"
            >
              <div className="w-12 h-12 rounded-xl bg-status-ok-soft flex items-center justify-center shrink-0">
                <FileCheck className="w-6 h-6 text-status-ok" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-foreground group-hover:text-primary-700 transition-colors">
                  Contrato vinculado
                </p>
                <p className="text-xs text-muted-foreground">
                  Abrir o contrato desta locação — minuta, assinaturas e PDF assinado.
                </p>
              </div>
              <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

type ParticipantCardProps = {
  icon: typeof Home;
  accent: string;
  accentBg: string;
  title: string;
  name: string;
  subtitle?: string;
  to: string;
};

function ParticipantCard({ icon: Icon, accent, accentBg, title, name, subtitle, to }: ParticipantCardProps) {
  return (
    <Link
      to={to}
      className="bg-card rounded-2xl border border-border p-5 hover:border-primary-300 hover:shadow-md transition-all group block"
    >
      <div className="flex items-center gap-3">
        <div className={clsx("w-10 h-10 rounded-full flex items-center justify-center shrink-0", accentBg)}>
          <Icon className={clsx("w-5 h-5", accent)} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">{title}</p>
          <p className="text-sm font-bold text-foreground truncate group-hover:text-primary-700 transition-colors">{name}</p>
          {subtitle && <p className="text-xs text-muted-foreground truncate mt-0.5">{subtitle}</p>}
        </div>
      </div>
    </Link>
  );
}

type FactProps = {
  icon: typeof Home;
  label: string;
  value: string;
  to?: string;
};

function Fact({ icon: Icon, label, value, to }: FactProps) {
  const content = (
    <>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold mb-1 flex items-center gap-1.5">
        <Icon className="w-3 h-3" /> {label}
      </p>
      <p className="text-sm font-bold text-foreground">{value}</p>
    </>
  );
  if (to) {
    return (
      <Link to={to} className="block hover:text-primary-700 transition-colors">
        {content}
      </Link>
    );
  }
  return <div>{content}</div>;
}

function formatPropertyAddressShort(property: { address?: { street?: string; neighborhood?: string; city?: string } }): string {
  if (!property.address) return '';
  const parts = [property.address.street, property.address.neighborhood, property.address.city].filter(Boolean);
  return parts.join(', ');
}
