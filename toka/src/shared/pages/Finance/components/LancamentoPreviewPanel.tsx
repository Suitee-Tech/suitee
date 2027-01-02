import { FileText, X, Clock, Check } from "lucide-react";
import { Button } from "../../../ui/button";
import { formatCurrency } from "../presentation";

export function LancamentoPreviewPanel({
  lancamentoTipo,
  lancamentoOrigem,
  selectedContract,
  selectedContractId,
  selectedBeneficiaryName,
  baseValue,
  commissionPercent,
  totalCommissionValue,
  commissionAllocationPreview,
  ownerSalePreviewCents,
  isRentReceipt,
  adminFeePreviewCents,
  ownerRentPreviewCents,
  tenantDefaults,
  distributeCommission,
  payableCommissionParticipants,
  commissionDistribution,
  saldoRestante,
  manualPostingSaving,
  handleManualPosting,
  setShowPreview,
}: {
  lancamentoTipo: "recebimento" | "comissao";
  lancamentoOrigem: "venda" | "locacao";
  selectedContract: { id: string; client?: string; property_title?: string } | undefined;
  selectedContractId: string;
  selectedBeneficiaryName: string;
  baseValue: number;
  commissionPercent: number;
  totalCommissionValue: number;
  commissionAllocationPreview: { brokerPoolCents: number; brokerCents: number[]; agencyCents: number };
  ownerSalePreviewCents: number;
  isRentReceipt: boolean;
  adminFeePreviewCents: number;
  ownerRentPreviewCents: number;
  tenantDefaults: { rent: number; sale: number; adminFeePct: number };
  distributeCommission: boolean;
  payableCommissionParticipants: Array<{ id: number; role: string; name: string; percent: number; brokerId?: string }>;
  commissionDistribution: { totalPercentage: number; brokerPercentage: number; agencyPercentage: number; invalid: boolean; overallocated: boolean };
  saldoRestante: number;
  manualPostingSaving: boolean;
  handleManualPosting: () => Promise<void>;
  setShowPreview: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  return (
    <div className="bg-primary-50/50 border border-primary-200 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-1.5 bg-primary-100 rounded-lg">
            <FileText className="w-4 h-4 text-primary-600" />
          </div>
          <h4 className="font-bold text-foreground">Resumo do Lançamento</h4>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setShowPreview(false)}
          className="size-8"
          aria-label="Fechar resumo"
        >
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="bg-card rounded-xl border border-border divide-y divide-border">
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-xs font-medium text-muted-foreground">Tipo</span>
          <span className="text-sm font-bold text-foreground">
            {lancamentoTipo === "recebimento" ? "Recebimento" : "Comissionamento"}
          </span>
        </div>
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-xs font-medium text-muted-foreground">Origem</span>
          <span className="text-sm font-bold text-foreground">
            {lancamentoOrigem === "venda" ? "Venda de Imóvel" : "Locação"}
          </span>
        </div>
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-xs font-medium text-muted-foreground">Contrato</span>
          <span className="text-sm font-bold text-foreground">
            {selectedContract
              ? `${selectedContractId} - ${selectedContract.property_title}`
              : selectedContractId}
          </span>
        </div>
        {selectedContract && (
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-xs font-medium text-muted-foreground">Cliente</span>
            <span className="text-sm font-medium text-foreground">{selectedContract.client}</span>
          </div>
        )}
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-xs font-medium text-muted-foreground">Valor Principal</span>
          <span className="text-sm font-bold text-foreground">
            {lancamentoTipo === "comissao"
              ? formatCurrency(totalCommissionValue)
              : formatCurrency(baseValue)}
          </span>
        </div>
        {/* Preview específico para comissão avulsa standalone */}
        {lancamentoTipo === "comissao" && (
          <>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-xs font-medium text-muted-foreground">Base de Cálculo</span>
              <span className="text-sm font-medium text-foreground">
                {formatCurrency(baseValue)}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-xs font-medium text-muted-foreground">Percentual</span>
              <span className="text-sm font-medium text-foreground">{commissionPercent}%</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-xs font-medium text-muted-foreground">Beneficiário</span>
              <span className="text-sm font-bold text-foreground">
                {selectedBeneficiaryName || "Não selecionado"}
              </span>
            </div>
          </>
        )}
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-xs font-medium text-muted-foreground">Status Inicial</span>
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-status-warning-soft text-status-warning border border-status-warning/30">
            <Clock className="w-3 h-3 mr-1" /> Pendente
          </span>
        </div>
      </div>

      {lancamentoTipo === "recebimento" && lancamentoOrigem === "venda" && (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="px-4 py-3 bg-muted border-b border-border flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Destinos do valor
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                A baixa criará a obrigação de repasse ao proprietário.
              </p>
            </div>
            <span className="text-xs font-bold text-primary-700 bg-primary-50 border border-primary-200 rounded-full px-2.5 py-1">
              Venda
            </span>
          </div>
          <div className="divide-y divide-border">
            <div className="flex items-center justify-between px-4 py-2.5 gap-4">
              <span className="text-sm text-muted-foreground">Valor recebido</span>
              <span className="text-sm font-bold text-foreground tabular-nums">
                {formatCurrency(baseValue)}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5 gap-4">
              <span className="text-sm text-muted-foreground">
                Comissão total ({commissionPercent}%)
              </span>
              <span className="text-sm font-bold text-foreground tabular-nums">
                {formatCurrency(totalCommissionValue)}
              </span>
            </div>
            {commissionAllocationPreview.brokerPoolCents > 0 && (
              <div className="flex items-center justify-between px-4 py-2.5 gap-4">
                <span className="text-sm text-muted-foreground">Comissões a corretores</span>
                <span className="text-sm font-bold text-status-critical tabular-nums">
                  −{formatCurrency(commissionAllocationPreview.brokerPoolCents / 100)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between px-4 py-2.5 gap-4">
              <span className="text-sm text-muted-foreground">
                Receita efetiva da imobiliária
              </span>
              <span className="text-sm font-bold text-status-ok tabular-nums">
                {formatCurrency(commissionAllocationPreview.agencyCents / 100)}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3 gap-4 bg-status-ok-soft/50">
              <span className="text-sm font-bold text-foreground">
                Obrigação ao proprietário
              </span>
              <span className="text-base font-bold text-status-ok tabular-nums">
                {formatCurrency(ownerSalePreviewCents / 100)}
              </span>
            </div>
          </div>
        </div>
      )}

      {isRentReceipt && (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="px-4 py-3 bg-muted border-b border-border flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Destinos do valor
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                A baixa criará a obrigação de repasse ao proprietário.
              </p>
            </div>
            <span className="text-xs font-bold text-primary-700 bg-primary-50 border border-primary-200 rounded-full px-2.5 py-1">
              Locação
            </span>
          </div>
          <div className="divide-y divide-border">
            <div className="flex items-center justify-between px-4 py-2.5 gap-4">
              <span className="text-sm text-muted-foreground">Valor recebido</span>
              <span className="text-sm font-bold text-foreground tabular-nums">
                {formatCurrency(baseValue)}
              </span>
            </div>
            {adminFeePreviewCents > 0 && (
              <div className="flex items-center justify-between px-4 py-2.5 gap-4">
                <span className="text-sm text-muted-foreground">
                  Taxa de administração ({tenantDefaults.adminFeePct}%)
                </span>
                <span className="text-sm font-bold text-status-critical tabular-nums">
                  −{formatCurrency(adminFeePreviewCents / 100)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between px-4 py-3 gap-4 bg-status-ok-soft/50">
              <div>
                <p className="text-sm font-bold text-foreground">Obrigação ao proprietário</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  A corretagem (intermediação) é financiada automaticamente na baixa.
                </p>
              </div>
              <span className="text-base font-bold text-status-ok tabular-nums">
                {formatCurrency(ownerRentPreviewCents / 100)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Commission split preview */}
      {lancamentoTipo === "recebimento" &&
        lancamentoOrigem === "venda" &&
        distributeCommission &&
        payableCommissionParticipants.length > 0 && (
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <div className="px-4 py-3 bg-muted border-b border-border">
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Distribuição da Comissão
              </p>
            </div>
            <div className="divide-y divide-border">
              {payableCommissionParticipants.map((p) => {
                const pValue = totalCommissionValue * (p.percent / 100);
                return (
                  <div key={p.id} className="flex items-center justify-between px-4 py-2.5">
                    <div>
                      <p className="text-sm font-medium text-foreground">{p.name}</p>
                      <p className="text-micro text-muted-foreground uppercase">
                        {p.role} - {p.percent}%
                      </p>
                    </div>
                    <span className="text-sm font-bold text-status-critical">
                      -{formatCurrency(pValue)}
                    </span>
                  </div>
                );
              })}
              {saldoRestante > 0 &&
                !commissionDistribution.overallocated &&
                !commissionDistribution.invalid && (
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <div>
                      <p className="text-sm font-medium text-foreground">Imobiliária</p>
                      <p className="text-micro text-muted-foreground uppercase">
                        Restante automático · {saldoRestante}% · sem contraparte
                      </p>
                    </div>
                    <span className="text-sm font-bold text-status-ok">
                      {formatCurrency(totalCommissionValue * (saldoRestante / 100))}
                    </span>
                  </div>
                )}
            </div>
            <div className="px-4 py-3 bg-muted border-t border-border flex items-center justify-between">
              <span className="text-xs font-bold text-muted-foreground">
                Total para corretores
              </span>
              <span className="text-sm font-bold text-status-critical">
                -
                {formatCurrency(
                  payableCommissionParticipants.reduce(
                    (a, p) => a + totalCommissionValue * (p.percent / 100),
                    0,
                  ),
                )}
              </span>
            </div>
          </div>
        )}

      <div className="flex items-center justify-between gap-3 pt-1">
        <p className="text-caption text-muted-foreground">
          {lancamentoTipo === "recebimento" && lancamentoOrigem === "venda"
            ? `Será gerado 1 recebimento${payableCommissionParticipants.length > 0 ? ` + ${payableCommissionParticipants.length} ${payableCommissionParticipants.length > 1 ? "comissões" : "comissão"}` : ""}; o repasse do proprietário nasce somente na baixa`
            : lancamentoTipo === "recebimento" &&
                distributeCommission &&
                payableCommissionParticipants.length > 0
              ? `Serão gerados ${1 + payableCommissionParticipants.length} lançamentos no total; o restante da imobiliária é retido automaticamente`
              : "Será gerado 1 lançamento"}
        </p>
        <Button
          disabled={manualPostingSaving}
          onClick={() => void handleManualPosting()}
        >
          <Check className="w-4 h-4" /> {manualPostingSaving ? "Gerando..." : "Confirmar e Gerar"}
        </Button>
      </div>
    </div>
  );
}
