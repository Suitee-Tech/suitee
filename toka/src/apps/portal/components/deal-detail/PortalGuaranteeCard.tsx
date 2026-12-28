import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Info, RefreshCw, ShieldCheck } from "lucide-react";
import { clsx } from "clsx";
import { Button } from "../../../../shared/ui/button";
import { portalService, type PortalGuaranteeView } from "../../services/portal.service";
import { formatBillingChannelLabel } from "../../../../shared/components/contracts/ContractGuaranteeCard";
import { formatCurrencyBRL, formatISODateBR } from "../../../../shared/utils/format";

export function PortalGuaranteeCard({
  dealId,
  myRole,
  onLoaded,
}: {
  dealId: string;
  myRole?: string;
  onLoaded?: (view: PortalGuaranteeView | null) => void;
}) {
  const [guarantee, setGuarantee] = useState<PortalGuaranteeView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setLoadError(false);
    portalService
      .getMyDealGuarantee(dealId)
      .then((view) => {
        if (!cancelled) {
          setGuarantee(view);
          setLoaded(true);
          onLoaded?.(view);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGuarantee(null);
          setLoadError(true);
          setLoaded(true);
          onLoaded?.(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [dealId, retryKey, onLoaded]);

  if (!loaded) return null;
  if (loadError) {
    return (
      <section
        aria-label="Garantia locatícia"
        className="rounded-2xl border border-status-warning/30 bg-status-warning-soft/50 p-4 flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <AlertTriangle className="h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
          <p className="text-xs font-medium text-foreground">
            Não foi possível carregar os dados da garantia locatícia.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setRetryKey((k) => k + 1)}
          className="shrink-0 bg-card"
        >
          <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
          Tentar novamente
        </Button>
      </section>
    );
  }
  if (!guarantee) return null;

  const billingLabel = formatBillingChannelLabel(guarantee.billing_channel);
  const isOk = guarantee.workflow_status === "GARANTIA_ATIVA" || guarantee.workflow_status === "APROVADA";
  const isAlert =
    guarantee.workflow_status === "RECUSADA" || guarantee.workflow_status === "GARANTIA_DESCOBERTA";
  const isPending =
    guarantee.workflow_status === "PENDING_POST_SIGN" ||
    guarantee.workflow_status === "EXIGENCIA_DOCUMENTAL" ||
    guarantee.workflow_status === "APROVADA_COM_RESSALVA";
  const StatusIcon = isOk ? CheckCircle2 : isAlert || isPending ? AlertTriangle : Clock;

  const hasPriceBreakdown =
    (guarantee.base_rent_cents ?? 0) > 0 ||
    (guarantee.package_cents ?? 0) > 0 ||
    (guarantee.tenant_total_monthly_cents ?? 0) > 0;

  return (
    <section
      aria-label="Garantia locatícia"
      className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-foreground">Garantia locatícia</h2>
            <p className="text-xs text-muted-foreground">
              {guarantee.label}
              {guarantee.provider_name ? ` · ${guarantee.provider_name}` : ""}
            </p>
          </div>
        </div>
        <span
          className={clsx(
            "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-caption font-bold uppercase tracking-wide",
            isOk
              ? "border-status-ok/25 bg-status-ok-soft text-status-ok"
              : isAlert
                ? "border-status-critical/25 bg-status-critical-soft text-status-critical"
                : isPending
                  ? "border-status-warning/25 bg-status-warning-soft text-status-warning"
                  : "border-border bg-muted text-muted-foreground",
          )}
        >
          <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {guarantee.status_label}
        </span>
      </div>

      {guarantee.public_message && (
        <div
          className={clsx(
            "flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs text-foreground",
            isAlert
              ? "border-status-critical/25 bg-status-critical-soft"
              : "border-status-warning/25 bg-status-warning-soft",
          )}
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">{guarantee.public_message}</p>
        </div>
      )}

      {hasPriceBreakdown && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(guarantee.base_rent_cents ?? 0) > 0 && (
            <div className="rounded-xl border border-border bg-muted/30 p-3">
              <p className="text-micro uppercase tracking-wide text-muted-foreground">Aluguel puro</p>
              <p className="mt-0.5 text-sm font-bold text-foreground tabular-nums">
                {formatCurrencyBRL((guarantee.base_rent_cents ?? 0) / 100)}
              </p>
            </div>
          )}
          {(guarantee.package_cents ?? 0) > 0 && (
            <div className="rounded-xl border border-border bg-muted/30 p-3">
              <p className="text-micro uppercase tracking-wide text-muted-foreground">Pacote base</p>
              <p className="mt-0.5 text-sm font-bold text-foreground tabular-nums">
                {formatCurrencyBRL((guarantee.package_cents ?? 0) / 100)}
              </p>
            </div>
          )}
          {(guarantee.tenant_total_monthly_cents ?? 0) > 0 && (
            <div className="rounded-xl border border-primary/25 bg-primary/5 p-3">
              <p className="text-micro uppercase tracking-wide text-muted-foreground">Total mensal</p>
              <p className="mt-0.5 text-sm font-bold text-foreground tabular-nums">
                {formatCurrencyBRL((guarantee.tenant_total_monthly_cents ?? 0) / 100)}
              </p>
            </div>
          )}
          {(guarantee.move_in_cents ?? 0) > 0 && (
            <div className="rounded-xl border border-border bg-muted/30 p-3">
              <p className="text-micro uppercase tracking-wide text-muted-foreground">Entrada estimada</p>
              <p className="mt-0.5 text-sm font-bold text-foreground tabular-nums">
                {formatCurrencyBRL((guarantee.move_in_cents ?? 0) / 100)}
              </p>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {billingLabel && <span>{billingLabel}</span>}
        {(guarantee.installment_cents ?? 0) > 0 && (
          <span>
            Parcela: <strong className="text-foreground">{formatCurrencyBRL((guarantee.installment_cents ?? 0) / 100)}</strong>
            {guarantee.installments ? ` (${guarantee.installments}×)` : ""}
          </span>
        )}
        {guarantee.valid_until && (
          <span>
            Vigência até <strong className="text-foreground">{formatISODateBR(guarantee.valid_until)}</strong>
          </span>
        )}
      </div>

      {myRole === "guarantor" && (
        <p className="rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">
          Como <strong>fiador(a)</strong>, você acompanha apenas os seus documentos e a assinatura do contrato. Boletos mensais regulares do inquilino não são exibidos — apenas eventuais notificações formais de garantia.
        </p>
      )}
    </section>
  );
}
