/**
 * PortalFinance — tela de cobranças/boletos do portal do cliente.
 *
 * Wave XXVI: lógica extraída para usePortalFinance.ts
 *            card de cobrança extraído para components/finance/BillCard.tsx
 * Componente passa a ser puramente presentacional.
 */
import { Link } from "react-router";
import { QrCode, Barcode, Receipt } from "lucide-react";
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
import { BillCard } from "../components/finance/BillCard";
import { usePortalFinance } from "../hooks/usePortalFinance";
import { openSafeExternalUrl } from "../../../shared/utils/sanitizeHtmlUrl";

function formatCurrencyBRL(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function openPayment(paymentUrl: string): void {
  openSafeExternalUrl(paymentUrl, { allowRelative: false });
}

export function PortalFinance() {
  const {
    deals,
    activeDeal,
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

  if (isOwnerView) {
    return <PortalRepassesView title={copy.repassesTitle} />;
  }

  if (isLoading || isChargesLoading) {
    return (
      <PortalPage>
        <PortalLoading rows={4} />
      </PortalPage>
    );
  }

  if (error && deals.length === 0) {
    return (
      <PortalPage className="px-5 pt-8">
        <PortalError onRetry={retry} />
      </PortalPage>
    );
  }

  if (chargesError) {
    return (
      <PortalPage className="px-5 pt-8">
        <PortalError
          title="Não foi possível carregar"
          description="Erro ao carregar dados financeiros. Tente novamente."
          onRetry={chargesRefetch}
        />
      </PortalPage>
    );
  }

  return (
    <PortalPage>
      <PortalPageHeader title={copy.financeTitle} />

      {deals.length > 1 && (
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
      )}

      {nextDue ? (
        <section className="px-5 mt-4">
          <div className="min-w-0 bg-foreground rounded-3xl p-6 shadow-md text-white">
            <p className="text-label text-muted-foreground/70 font-medium mb-1">Próximo vencimento</p>
            <MetricValue
              as="h2"
              value={formatCurrencyBRL(
                Number.isFinite(nextDue.total_amount) ? nextDue.total_amount : nextDue.amount,
              )}
              size="hero"
              wrapperClassName="mb-1"
              className="text-white"
            />
            <p className="text-sm text-muted-foreground/70 mb-4">
              {nextDueLabel} —{" "}
              {formatISODateBR(nextDue.due_date)}
            </p>

            {shouldShowChargeBreakdown(nextDue) && (
              <PortalChargeBreakdown charge={nextDue} tone="dark" className="mb-4" />
            )}

            <p className="text-xs text-muted-foreground/70 leading-relaxed">
              Realize o pagamento conforme as instruções enviadas pela sua imobiliária. O recibo fica disponível aqui assim
              que o pagamento for confirmado.
            </p>

            {nextDue.payment_url && (
              <div className="mt-5 grid grid-cols-2 gap-3">
                <Button
                  onClick={() => openPayment(nextDue.payment_url!)}
                  className="h-11 rounded-xl bg-status-ok hover:bg-status-ok/90 text-white font-semibold text-sm gap-1.5"
                >
                  <QrCode className="w-4 h-4" />
                  Pagar via PIX
                </Button>
                <Button
                  onClick={() => openPayment(nextDue.payment_url!)}
                  variant="outline"
                  className="h-11 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white font-semibold text-sm gap-1.5"
                >
                  <Barcode className="w-4 h-4" />
                  Ver boleto
                </Button>
              </div>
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
          <BillCard key={bill.id} bill={bill} />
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
