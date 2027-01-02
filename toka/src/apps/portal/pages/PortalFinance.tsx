/**
 * PortalFinance — tela de cobranças/boletos do portal do cliente.
 *
 * Wave XXVI: lógica extraída para usePortalFinance.ts
 *            card de cobrança extraído para components/finance/BillCard.tsx
 * Componente passa a ser puramente presentacional.
 */
import { Link } from "react-router";
import { Receipt } from "lucide-react";
import { clsx } from "clsx";
import { EmptyState } from "../../../shared/ui/EmptyState";
import { PortalError, PortalLoading } from "../components/PortalState";
import { RelationshipSwitcher } from "../components/RelationshipSwitcher";
import { Button } from "../../../shared/ui/button";
import { MetricValue } from "../../../shared/ui/metric-value";
import { PortalRepassesView } from "../components/PortalRepassesView";
import { PortalChargeBreakdown, shouldShowChargeBreakdown } from "../components/PortalChargeBreakdown";
import { formatISODateBR } from "../../../shared/utils/format";
import { PortalPage } from "../shell/PortalPage";
import { PortalPageHeader } from "../shell/PortalPageHeader";
import {
  BillCard,
  formatCurrencyBRL,
  getPortalPaymentCta,
  getPortalRemainingAmount,
  openSafePaymentUrl,
} from "../components/finance/BillCard";
import { usePortalFinance } from "../hooks/usePortalFinance";

export function PortalFinance() {
  const {
    deals,
    activeDealId,
    isLoading,
    error,
    retry,
    setActiveDealId,
    filteredBills,
    chargesError,
    isChargesLoading,
    chargesRefetch,
    filter,
    selectFilter,
    nextDue,
    nextDueLabel,
    copy,
    isOwnerView,
  } = usePortalFinance();

  const switcher =
    deals.length > 1 ? (
      <div className="px-5 mt-2">
        <RelationshipSwitcher
          deals={deals}
          leads={[]}
          activeDealId={activeDealId}
          onSelectDeal={setActiveDealId}
          onSelectLead={() => undefined}
          title="Selecionar transação (financeiro)"
        />
      </div>
    ) : null;

  if (isOwnerView) {
    return <PortalRepassesView title={copy.repassesTitle} headerExtra={switcher} />;
  }

  if (isLoading || isChargesLoading) {
    return (
      <PortalPage>
        <PortalPageHeader title={copy.financeTitle} />
        {switcher}
        <PortalLoading rows={4} />
      </PortalPage>
    );
  }

  if (error && deals.length === 0) {
    return (
      <PortalPage>
        <PortalPageHeader title={copy.financeTitle} />
        <div className="px-5 pt-4">
          <PortalError onRetry={retry} />
        </div>
      </PortalPage>
    );
  }

  if (chargesError) {
    return (
      <PortalPage>
        <PortalPageHeader title={copy.financeTitle} />
        {switcher}
        <div className="px-5 pt-4">
          <PortalError
            title="Não foi possível carregar"
            description="Erro ao carregar dados financeiros. Tente novamente."
            onRetry={chargesRefetch}
          />
        </div>
      </PortalPage>
    );
  }

  const nextDueCta = nextDue ? getPortalPaymentCta(nextDue.enabled_methods) : null;
  const NextDueIcon = nextDueCta?.Icon;

  return (
    <PortalPage>
      <PortalPageHeader title={copy.financeTitle} />

      {switcher}

      {nextDue ? (
        <section className="px-5 mt-4">
          <div className="min-w-0 bg-foreground rounded-3xl p-6 shadow-md text-background">
            <p className="text-label text-background/80 font-medium mb-1">
              {nextDue.status === "PARTIALLY_PAID" ? "Saldo pendente" : "Próximo vencimento"}
              {nextDue.agency_name ? ` · ${nextDue.agency_name}` : ""}
            </p>
            <MetricValue
              as="h2"
              value={formatCurrencyBRL(
                nextDue.status === "PARTIALLY_PAID"
                  ? getPortalRemainingAmount(nextDue)
                  : Number.isFinite(nextDue.total_amount)
                    ? nextDue.total_amount
                    : nextDue.amount,
              )}
              size="hero"
              wrapperClassName="mb-1"
              className="text-background"
            />
            <p className="text-sm text-background/80 mb-4">
              {nextDueLabel} — {formatISODateBR(nextDue.due_date)}
            </p>

            {shouldShowChargeBreakdown(nextDue) && (
              <PortalChargeBreakdown charge={nextDue} tone="dark" className="mb-4" />
            )}

            <p className="text-xs text-background/80 leading-relaxed">
              Realize o pagamento conforme as instruções enviadas pela sua imobiliária. O recibo fica disponível aqui assim
              que o pagamento for confirmado.
            </p>

            {nextDue.payment_url && !nextDue.stale_payment_link && nextDue.payment_link_state !== "updating" && nextDue.payment_link_state !== "expired" && nextDueCta && NextDueIcon && (
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Button
                  onClick={() => openSafePaymentUrl(nextDue.payment_url!)}
                  className="h-11 rounded-xl bg-status-ok hover:bg-status-ok/90 text-status-ok-foreground font-semibold text-sm gap-1.5"
                >
                  <NextDueIcon className="w-4 h-4" aria-hidden="true" />
                  {nextDueCta.label}
                </Button>
                {nextDue.payment_expires_at && !nextDue.payment_expires_at.startsWith("0001-") && (
                  <span className="text-xs text-background/80">
                    Válido até {formatISODateBR(nextDue.payment_expires_at)}
                  </span>
                )}
              </div>
            )}
            {(nextDue.stale_payment_link || nextDue.payment_link_state === "updating" || nextDue.payment_link_state === "expired") && (
              <p className="mt-4 text-xs text-background/90 font-medium">
                {nextDue.payment_link_state === "expired"
                  ? "O link de pagamento expirou. Solicite um novo link no cartão da cobrança abaixo."
                  : "O link de pagamento está em atualização pela imobiliária."}
              </p>
            )}
          </div>
        </section>
      ) : (
        <section className="px-5 mt-4">
          <div className="bg-muted rounded-3xl p-6 text-center text-muted-foreground">
            <p>Você não tem cobranças pendentes.</p>
          </div>
        </section>
      )}

      <div className="flex items-center gap-2 mt-8 px-5">
        <button
          type="button"
          aria-pressed={filter === "OPEN"}
          onClick={() => selectFilter("OPEN")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            filter === "OPEN" ? "bg-primary text-primary-foreground" : "bg-card border border-border text-muted-foreground",
          )}
        >
          Em aberto
        </button>
        <button
          type="button"
          aria-pressed={filter === "PAID"}
          onClick={() => selectFilter("PAID")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            filter === "PAID" ? "bg-primary text-primary-foreground" : "bg-card border border-border text-muted-foreground",
          )}
        >
          Pagos
        </button>
        <button
          type="button"
          aria-pressed={filter === "ALL"}
          onClick={() => selectFilter("ALL")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            filter === "ALL" ? "bg-primary text-primary-foreground" : "bg-card border border-border text-muted-foreground",
          )}
        >
          Todos
        </button>
      </div>

      <section className="px-5 mt-6 space-y-4">
        {filteredBills.map((bill) => (
          <BillCard key={bill.id} bill={bill} onRefresh={chargesRefetch} />
        ))}
        {filteredBills.length === 0 && (
          <div className="mt-8">
            <EmptyState icon={Receipt} title="Nenhuma cobrança" message="Nenhuma cobrança encontrada para este filtro." />
            <Button variant="outline" size="sm" className="mt-3 w-full" asChild>
              <Link to="/portal/mensagens">Falar com o corretor</Link>
            </Button>
          </div>
        )}
      </section>

      <div className="h-4" />
    </PortalPage>
  );
}
