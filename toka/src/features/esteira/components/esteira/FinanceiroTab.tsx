import { useMemo } from "react";
import { CheckCircle2, Info } from "lucide-react";
import { DealDTO } from "../../../../shared/services/deal.service";
import { FinancialPreviewCard } from "./FinancialPreviewCard";
import { useContractsContext } from "../../../../shared/context/ContractsContext";

interface FinanceiroTabProps {
  dealDetails: DealDTO | null;
  onRefresh: () => void;
}

/**
 * FinanceiroTab — visão financeira do deal no modelo manual de
 * provisionamento (sem emissão de cobrança e sem gateway de pagamento).
 *
 * Mostra a projeção financeira do deal — comissões de corretor, repasse
 * ao proprietário e payouts — via FinancialPreviewCard. Ao assinar o
 * contrato, esses provisionamentos são CRIADOS (status PENDENTE) a partir
 * do valor do contrato; a liquidação é feita manualmente nos módulos
 * Financeiro (comissões) e Repasses (proprietário / payouts), fora da
 * plataforma. Nenhuma cobrança é emitida ao cliente aqui.
 */
export function FinanceiroTab({ dealDetails }: FinanceiroTabProps) {
  const isConverted = dealDetails?.status === "CONVERTED";
  const { contracts: crmContracts } = useContractsContext();

  // Resolve o contract id a partir do CRM context (indexa por dealId).
  const contractId = useMemo(() => {
    if (!dealDetails) return undefined;
    const found = crmContracts.find(
      (c: any) => c.deal_id === dealDetails.id || c.dealId === dealDetails.id,
    );
    return found?.id;
  }, [dealDetails, crmContracts]);

  if (!dealDetails) {
    return <div className="p-6 text-sm text-muted-foreground">Carregando deal...</div>;
  }

  return (
    <div className="space-y-4">
      {isConverted ? (
        <div className="flex items-start gap-2 rounded-2xl border border-border bg-card p-4 text-sm">
          <CheckCircle2 className="w-4 h-4 text-status-ok mt-0.5 flex-shrink-0" />
          <div>
            <p className="font-medium text-foreground">Provisionamentos criados na assinatura</p>
            <p className="text-xs text-muted-foreground mt-1">
              Comissões, repasse ao proprietário e payouts foram registrados como{" "}
              <span className="font-medium">pendentes</span>. A liquidação é manual (sem cobrança
              ao cliente e sem gateway) e é concluída nos módulos{" "}
              <span className="font-medium">Financeiro</span> e{" "}
              <span className="font-medium">Repasses</span>.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-2 rounded-2xl border border-border bg-card p-4 text-sm">
          <Info className="w-4 h-4 text-primary-500 mt-0.5 flex-shrink-0" />
          <div>
            <p className="font-medium text-foreground">Projeção financeira</p>
            <p className="text-xs text-muted-foreground mt-1">
              Ao assinar, estes provisionamentos serão criados para liquidação manual — sem
              emissão de cobrança e sem gateway de pagamento.
            </p>
          </div>
        </div>
      )}

      <FinancialPreviewCard dealId={dealDetails.id} contractId={contractId} />
    </div>
  );
}
