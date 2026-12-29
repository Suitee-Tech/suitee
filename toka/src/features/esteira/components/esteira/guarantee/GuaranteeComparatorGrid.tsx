import { AlertCircle, Check, Info } from "lucide-react";
import { clsx } from "clsx";
import type { GuaranteeType } from "../../../../../shared/services/guarantee.service";
import type { GuaranteeCatalogItem, PackagePriceSimulation } from "../../../../../shared/lib/guaranteePricing";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../../../shared/ui/tooltip";
import { formatCurrencyBRL } from "../../../../../shared/utils/format";
import { formatMoveInDisplay, toCents } from "./guaranteeFormState";

interface ComparatorItem {
  option: GuaranteeCatalogItem;
  sim: PackagePriceSimulation;
  isSelected: boolean;
}

interface GuaranteeComparatorGridProps {
  items: ComparatorItem[];
  noAcceptedOverlap: boolean;
  canWrite: boolean;
  totalAmount: number | undefined;
  installmentAmount: number | undefined;
  onPickType: (type: GuaranteeType) => void;
}

export function GuaranteeComparatorGrid({
  items,
  noAcceptedOverlap,
  canWrite,
  totalAmount,
  installmentAmount,
  onPickType,
}: GuaranteeComparatorGridProps) {
  return (
    <div>
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
          Escolha a modalidade (comparativo lado a lado)
        </h4>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="inline-flex cursor-help items-center gap-1 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-xs text-muted-foreground hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              <Info className="size-3.5 shrink-0" aria-hidden="true" />
              Faixas referenciais sem cotação
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-xs leading-relaxed">
            Enquanto não há cotação formal da seguradora/garantidora ou valor negociado no formulário, os cards exibem faixas referenciais de mercado ou limites legais. Ao preencher o formulário, o card selecionado atualiza imediatamente com o valor informado.
          </TooltipContent>
        </Tooltip>
      </div>
      {noAcceptedOverlap && (
        <div className="mb-3 flex items-start gap-2.5 rounded-xl border border-status-critical/30 bg-status-critical-soft px-3.5 py-2.5 text-xs text-status-critical">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            Nenhuma modalidade de garantia em comum entre a política da imobiliária e as garantias aceitas deste imóvel. Ajuste as modalidades em{" "}
            <strong>Configurações → Locação</strong> ou no cadastro do imóvel.
          </span>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2 @5xl:grid-cols-4">
        {items.map(({ option, sim, isSelected }) => {
          const isQuoted =
            isSelected &&
            sim.estimateSource === "QUOTED" &&
            (toCents(totalAmount) > 0 || toCents(installmentAmount) > 0);
          return (
            <div
              key={option.type}
              className={clsx(
                "group flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all",
                !canWrite && "opacity-70",
                isSelected
                  ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                  : "border-border bg-card hover:border-primary/40 hover:bg-muted/30",
              )}
            >
              <button
                type="button"
                aria-pressed={isSelected}
                disabled={!canWrite}
                onClick={() => onPickType(option.type)}
                className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 rounded-lg disabled:cursor-not-allowed"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-bold text-foreground">{option.shortLabel}</span>
                  <span
                    className={clsx(
                      "flex size-5 shrink-0 items-center justify-center rounded-full border",
                      isSelected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-transparent",
                    )}
                  >
                    <Check className="size-3" />
                  </span>
                </div>
                <p className="mt-0.5 text-micro text-muted-foreground">{option.approvalSpeed} · {option.riskProfile}</p>
                <p className="mt-2 text-xs leading-snug text-muted-foreground">{option.summary}</p>
              </button>

              <div className="mt-3 space-y-1 border-t border-border/70 pt-2 text-micro">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    Entrada:
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label={`Detalhes da estimativa de ${option.shortLabel}`}
                          className="inline-flex cursor-help border-0 bg-transparent p-0 text-muted-foreground/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 rounded-sm"
                        >
                          <Info className="size-3" aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-xs leading-relaxed">
                        {sim.estimateExplanation}
                      </TooltipContent>
                    </Tooltip>
                  </span>
                  <span className={clsx("text-right font-bold", sim.moveInReimbursable ? "text-status-ok" : "text-status-warning")}>
                    {formatMoveInDisplay(sim)}
                    {sim.moveInCents > 0
                      ? sim.moveInReimbursable
                        ? " (reemb.)"
                        : " (custo)"
                      : ""}
                    {isQuoted ? (
                      <span className="ml-1 rounded bg-primary/15 px-1 py-0.5 text-micro uppercase text-primary">
                        form.
                      </span>
                    ) : sim.estimateSource === "REFERENCE_ESTIMATE" ? (
                      <span className="ml-1 font-normal text-muted-foreground">est.</span>
                    ) : null}
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="text-muted-foreground">Total/mês:</span>
                  <span className="font-bold text-foreground">
                    {sim.estimateSource === "REFERENCE_ESTIMATE" && sim.boletoGuaranteeMonthlyCents > 0 ? "~" : ""}
                    {formatCurrencyBRL(sim.tenantTotalMonthlyCents / 100)}
                    {sim.externalGuaranteeMonthlyCents > 0 ? "*" : ""}
                  </span>
                </div>
                {sim.externalGuaranteeMonthlyCents > 0 && (
                  <p className="text-micro text-muted-foreground">
                    * + {sim.estimateSource === "REFERENCE_ESTIMATE" ? "~" : ""}
                    {formatCurrencyBRL(sim.externalGuaranteeMonthlyCents / 100)}/mês pago à parte
                    {sim.estimateSource === "REFERENCE_ESTIMATE" ? " (est.)" : ""}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
