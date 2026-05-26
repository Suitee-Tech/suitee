import { useState, useMemo } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, QrCode, FileText, Receipt } from "lucide-react";
import { clsx } from "clsx";
import { PortalCharge } from "../services/portal.service";
import { format, differenceInDays } from "date-fns";
import { EmptyState } from "../components/ui/EmptyState";
import { PortalError, PortalLoading } from "../components/portal/PortalState";
import { usePortalDeals } from "../context/PortalDealsContext";
import { DealSwitcher } from "../components/portal/DealSwitcher";
import { usePortalDealCharges } from "../hooks/portal/useDealResources";
import { Button } from "../components/ui/button";
import { PortalRepassesView } from "../components/portal/PortalRepassesView";
import { ChargePaymentSheet } from "../components/ChargePaymentSheet";
import { PDFDownloadButton } from "../components/PDFDownloadButton";

function formatCurrencyBRL(value: number) {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function PortalFinance() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<"ALL" | "OPEN" | "PAID">("ALL");
  const { deals, activeDeal, activeDealId, isLoading, error, retry, setActiveDealId } = usePortalDeals();
  const chargesQuery = usePortalDealCharges(activeDeal?.id);
  const charges: PortalCharge[] = useMemo(() => chargesQuery.data ?? [], [chargesQuery.data]);
  const isChargesLoading = chargesQuery.isPending && Boolean(activeDeal?.id);
  const chargesError = chargesQuery.error;

  // Issue #457 — Roteia para a tela de Repasses quando o usuário é
  // proprietário no deal ativo (e não tem outro papel além de owner em
  // nenhum deal). Para usuários owner-only, a tela de cobranças não
  // faz sentido — eles recebem dinheiro, não pagam aluguel. Quando o
  // usuário tem deals como inquilino+proprietário, a DealSwitcher
  // controla qual contexto está ativo e a tela troca em runtime.
  const isOwnerView = useMemo(() => {
    if (!activeDeal) return false;
    return activeDeal.my_role === "owner";
  }, [activeDeal]);

  if (isOwnerView) {
    return <PortalRepassesView />;
  }

  const filteredBills = charges.filter(bill => {
    if (filter === "OPEN") return bill.status === "PENDING" || bill.status === "OVERDUE";
    if (filter === "PAID") return bill.status === "PAID" || bill.status === "PARTIALLY_PAID";
    return true;
  });

  const nextDue = useMemo(() => {
    const open = charges.filter(c => c.status === "PENDING" || c.status === "OVERDUE");
    if (open.length === 0) return null;
    return open.reduce((prev, curr) => 
      new Date(prev.due_date) < new Date(curr.due_date) ? prev : curr
    );
  }, [charges]);

  const [paymentCharge, setPaymentCharge] = useState<PortalCharge | null>(null);

  const openPayment = (charge: PortalCharge) => {
    if (!charge.payment_url) return;
    // Phase 6 — substitui window.open por bottom-sheet com QR PIX inline.
    setPaymentCharge(charge);
  };

  if (isLoading || isChargesLoading) {
    return (
      <div className="bg-[#fafafa] min-h-screen">
        <PortalLoading rows={4} />
      </div>
    );
  }

  if (error && deals.length === 0) {
    return (
      <div className="bg-[#fafafa] min-h-screen px-5 pt-8">
        <PortalError onRetry={retry} />
      </div>
    );
  }

  if (chargesError) {
    return (
      <div className="bg-[#fafafa] min-h-screen px-5 pt-8">
        <PortalError
          title="Não foi possível carregar"
          description="Erro ao carregar dados financeiros. Tente novamente."
          onRetry={() => chargesQuery.refetch()}
        />
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-[#fafafa] px-5 pt-8 pb-4 flex items-center gap-4">
        <Button onClick={() => navigate("/portal")} variant="ghost" size="icon" className="size-10 rounded-full bg-muted text-muted-foreground">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <h1 className="text-section font-bold text-foreground tracking-tight">Financeiro</h1>
      </header>

      {deals.length > 1 && (
        <div className="px-5 mt-2">
          <DealSwitcher deals={deals} activeDealId={activeDealId} onSelect={setActiveDealId} title="Selecionar transação (financeiro)" />
        </div>
      )}

      {/* Next Due Card */}
      {nextDue ? (
        <section className="px-5 mt-4">
          <div className="bg-[#1f232b] rounded-3xl p-6 shadow-md text-white">
            <p className="text-label text-muted-foreground/70 font-medium mb-1">Próximo vencimento</p>
            <h2 className="text-[36px] font-bold tracking-tight leading-tight mb-1">{formatCurrencyBRL(nextDue.total_amount || nextDue.amount)}</h2>
            <p className="text-sm text-muted-foreground/70 mb-6">
              Vence em {differenceInDays(new Date(nextDue.due_date), new Date())} dias — {format(new Date(nextDue.due_date), "dd/MM/yyyy")}
            </p>
            
            <div className="flex gap-3">
              <button
                onClick={() => openPayment(nextDue)}
                disabled={!nextDue.payment_url}
                className="flex-1 flex items-center justify-center gap-2 py-3 bg-card/10 hover:bg-card/20 rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 disabled:hover:bg-card/10"
              >
                <QrCode className="w-4 h-4" />
                Pagar via PIX
              </button>
              <button
                onClick={() => openPayment(nextDue)}
                disabled={!nextDue.payment_url}
                className="flex-1 flex items-center justify-center gap-2 py-3 bg-card/10 hover:bg-card/20 rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 disabled:hover:bg-card/10"
              >
                <FileText className="w-4 h-4" />
                Ver boleto
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="px-5 mt-4">
          <div className="bg-muted rounded-3xl p-6 text-center text-muted-foreground">
            <p>Você não tem cobranças pendentes.</p>
          </div>
        </section>
      )}

      {/* Filters */}
      <div className="flex items-center gap-2 mt-8 px-5">
        <button
          onClick={() => setFilter("OPEN")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            filter === "OPEN"
              ? "bg-[#1f232b] text-white"
              : "bg-card border border-border text-muted-foreground"
          )}
        >
          Em aberto
        </button>
        <button
          onClick={() => setFilter("PAID")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            filter === "PAID"
              ? "bg-[#1f232b] text-white"
              : "bg-card border border-border text-muted-foreground"
          )}
        >
          Pagos
        </button>
        <button
          onClick={() => setFilter("ALL")}
          className={clsx(
            "px-5 py-2 rounded-full text-sm font-medium transition-colors",
            filter === "ALL"
              ? "bg-[#1f232b] text-white"
              : "bg-card border border-border text-muted-foreground"
          )}
        >
          Todos
        </button>
      </div>

      {/* List */}
      <section className="px-5 mt-6 space-y-4">
        {filteredBills.map((bill) => (
          <div key={bill.id} className="bg-card border border-border rounded-3xl p-5 shadow-sm">
            <div className="flex items-start justify-between mb-3">
              <div>
                <h3 className="text-title font-bold text-foreground">{bill.description || "Cobrança"}</h3>
                <p className="text-label text-muted-foreground mt-0.5">Vencimento: {format(new Date(bill.due_date), "dd/MM/yyyy")}</p>
              </div>
              <span className={clsx(
                "px-2.5 py-1 rounded-md text-caption font-semibold tracking-wide",
                (bill.status === "PENDING" || bill.status === "OVERDUE") ? "bg-muted text-muted-foreground" : "bg-status-ok-soft text-status-ok"
              )}>
                {(bill.status === "PENDING" || bill.status === "OVERDUE") ? "Em aberto" : "Pago"}
              </span>
            </div>
            
            <p className="text-[18px] font-bold text-foreground mb-4">{formatCurrencyBRL(bill.total_amount || bill.amount)}</p>
            
            <div className="flex items-center gap-4 flex-wrap">
              {(bill.status === "PENDING" || bill.status === "OVERDUE") && (
                <button
                  onClick={() => openPayment(bill)}
                  disabled={!bill.payment_url}
                  className="text-label font-bold text-status-ok hover:text-status-ok disabled:text-muted-foreground/60 disabled:hover:text-muted-foreground/60"
                >
                  Pagar via PIX
                </button>
              )}
              {bill.status === "PAID" && (
                <PDFDownloadButton
                  url={`/client-portal/charges/${bill.id}/receipt`}
                  filename={`recibo-${bill.id}.pdf`}
                  label="Baixar recibo"
                  variant="ghost"
                  size="sm"
                />
              )}
            </div>
          </div>
        ))}
        {filteredBills.length === 0 && (
          <div className="mt-8">
            <EmptyState
                icon={Receipt}
                title="Nenhuma cobrança"
                message="Nenhuma cobrança encontrada para este filtro."
              />
          </div>
        )}
      </section>

      <div className="h-4" />

      <ChargePaymentSheet
        charge={paymentCharge as any}
        open={paymentCharge !== null}
        onClose={() => setPaymentCharge(null)}
      />
    </div>
  );
}
