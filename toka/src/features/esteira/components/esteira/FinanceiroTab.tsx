import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Info, Loader2, ShieldCheck } from "lucide-react";
import { DealDTO } from "../../../../shared/services/deal.service";
import { contractService } from "../../../../shared/services/contract.service";
import { contractsKeys } from "../../../../shared/contracts/queries";
import { selectPrimaryEsteiraContract } from "../../../../shared/contracts/contractSelection";
import { useOptionalAuth } from "../../../../shared/context/AuthContext";
import { useDealGuarantee } from "../../../../shared/hooks/useDealGuarantee";
import {
  formatGuaranteePayoutLabel,
  formatGuaranteeTypeLabel,
} from "../../../../shared/components/contracts/ContractGuaranteeCard";
import { formatCurrencyBRL } from "../../../../shared/utils/format";
import { FinancialAccessRestricted, FinancialPreviewCard } from "./FinancialPreviewCard";
import { usePermissionsContext } from "../../../../shared/context/PermissionsContext";
import { Button } from "../../../../shared/ui/button";

interface FinanceiroTabProps {
  dealDetails: DealDTO | null;
  onRefresh: () => void;
  onGoToContract?: () => void;
}

/**
 * FinanceiroTab — visão financeira do deal no modelo manual de
 * liquidação (os recebíveis nascem PENDING e não possuem gateway).
 *
 * Resolve o contrato via `contractsKeys.byDeal` (evita depender do contexto
 * global de contratos) e destaca o impacto da garantia locatícia (repasse
 * garantido vs. carteira própria e total mensal do inquilino).
 */
export function FinanceiroTab({ dealDetails, onGoToContract }: FinanceiroTabProps) {
  const isConverted = dealDetails?.status === "CONVERTED";
  const isRental = dealDetails?.type === "RENT";
  const tenantId = useOptionalAuth()?.user?.current_company_id;
  const { can, isLoading: isLoadingPermissions } = usePermissionsContext();

  const contractsQuery = useQuery({
    queryKey: contractsKeys.byDeal(dealDetails?.id ?? "", tenantId),
    queryFn: () => contractService.listByDeal(dealDetails!.id),
    enabled: Boolean(dealDetails?.id),
    staleTime: 30_000,
  });

  const contractId = dealDetails
    ? selectPrimaryEsteiraContract(contractsQuery.data ?? [])?.id
    : undefined;

  const guaranteeQuery = useDealGuarantee(dealDetails?.id, Boolean(isRental && dealDetails?.id));
  const activeGuarantee = guaranteeQuery.data?.active ?? null;

  if (!dealDetails) {
    return <div className="p-6 text-sm text-muted-foreground">Carregando deal...</div>;
  }

  if (isLoadingPermissions) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Verificando acesso à área financeira...
      </div>
    );
  }

  // A guia permanece visível para explicar a restrição, mas não dispara uma
  // requisição que o servidor já recusará para perfis sem finance:read.
  if (!can("finance:read")) {
    return <FinancialAccessRestricted />;
  }

  return (
    <div className="space-y-4">
      {isConverted ? (
        <div className="flex items-start gap-2 rounded-2xl border border-border bg-card p-4 text-sm">
          <CheckCircle2 className="w-4 h-4 text-status-ok mt-0.5 flex-shrink-0" />
          <div>
            <p className="font-medium text-foreground">Provisionamentos criados na assinatura</p>
            <p className="text-xs text-muted-foreground mt-1">
              Recebíveis, comissões e repasses foram registrados como <span className="font-medium">pendentes</span>.
              O pagamento e a conciliação são registrados manualmente na plataforma, sem checkout de gateway.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-2 rounded-2xl border border-border bg-card p-4 text-sm">
          <Info className="w-4 h-4 text-primary-500 mt-0.5 flex-shrink-0" />
          <div>
            <p className="font-medium text-foreground">Prévia financeira e classificação contábil</p>
            <p className="text-xs text-muted-foreground mt-1">
              A prévia separa o que o cliente deve, a receita própria e cada obrigação com terceiros. Os registros só
              serão materializados na assinatura e começarão pendentes para liquidação manual.
            </p>
            {onGoToContract && (
              <Button variant="link" size="sm" onClick={onGoToContract} className="mt-2 h-auto gap-1 p-0 text-xs font-bold">
                Revisar plano antes da minuta <ArrowRight className="size-3.5" />
              </Button>
            )}
          </div>
        </div>
      )}

      {isRental && activeGuarantee && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-xs">
          <div className="flex items-start gap-2.5 min-w-0">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            <div>
              <p className="font-bold text-foreground">
                {formatGuaranteeTypeLabel(activeGuarantee.type, activeGuarantee.subtype)} ·{" "}
                {formatGuaranteePayoutLabel(activeGuarantee.payout_mode)}
              </p>
              <p className="text-muted-foreground mt-0.5">
                {activeGuarantee.payout_mode === "GUARANTEED_PAYOUT"
                  ? "Em inadimplência, o acionamento segue para a seguradora/garantidora."
                  : "Em inadimplência, a cobrança segue na carteira própria (régua direta)."}
                {activeGuarantee.charge_monthly && activeGuarantee.billing_channel === "BOLETO"
                  ? " Prêmio no boleto vai para liquidação direta (conta 2.1.09)."
                  : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 shrink-0">
            {activeGuarantee.tenant_total_monthly_cents > 0 && (
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Total mensal</span>
                <span className="font-bold text-foreground">
                  {formatCurrencyBRL(activeGuarantee.tenant_total_monthly_cents / 100)}
                </span>
              </div>
            )}
            {activeGuarantee.commission_cents > 0 && (
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Comissão (3.1.05)</span>
                <span className="font-bold text-status-ok">
                  {formatCurrencyBRL(activeGuarantee.commission_cents / 100)}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      <FinancialPreviewCard dealId={dealDetails.id} contractId={contractId} />
    </div>
  );
}
