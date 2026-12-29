import { ChevronDown, ChevronUp, Info } from "lucide-react";
import { clsx } from "clsx";
import type { PackagePriceSimulation } from "../../../../../shared/lib/guaranteePricing";
import { MoneyInput } from "../../../../../shared/ui/money-input";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../../../shared/ui/tooltip";
import { formatCurrencyBRL } from "../../../../../shared/utils/format";
import { formatMoveInDisplay } from "./guaranteeFormState";

interface GuaranteePriceLayersProps {
  simulation: PackagePriceSimulation;
  policyMultiple: number;
  showPackageInputs: boolean;
  onTogglePackageInputs: () => void;
  condominium: number | undefined;
  onChangeCondominium: (value: number | undefined) => void;
  iptuMonthly: number | undefined;
  onChangeIptuMonthly: (value: number | undefined) => void;
  fireInsurance: number | undefined;
  onChangeFireInsurance: (value: number | undefined) => void;
}

export function GuaranteePriceLayers({
  simulation,
  policyMultiple,
  showPackageInputs,
  onTogglePackageInputs,
  condominium,
  onChangeCondominium,
  iptuMonthly,
  onChangeIptuMonthly,
  fireInsurance,
  onChangeFireInsurance,
}: GuaranteePriceLayersProps) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2 @5xl:grid-cols-4">
        <PriceLayerCard
          label="Aluguel puro"
          value={formatCurrencyBRL(simulation.baseRentCents / 100)}
          hint="Base caução 3×, reajuste, multa e DIMOB/NFS-e"
        />
        <PriceLayerCard
          label="Pacote mensal base"
          value={formatCurrencyBRL(simulation.packageCents / 100)}
          hint={`Aluguel + condomínio + IPTU · renda mín. ${formatCurrencyBRL(simulation.minIncomeCents / 100)} (${policyMultiple}×)`}
        />
        <PriceLayerCard
          label={simulation.estimateSource === "QUOTED" ? "Desembolso mensal (boleto)" : "Desembolso (simulação)"}
          value={formatCurrencyBRL(simulation.tenantTotalMonthlyCents / 100)}
          highlight
          tooltip={simulation.estimateExplanation}
          badge={simulation.estimateSource === "QUOTED" ? "Do form." : "Simulado"}
          badgeTone={simulation.estimateSource === "QUOTED" ? "ok" : "warning"}
          hint={
            simulation.externalGuaranteeMonthlyCents > 0
              ? `+ ${formatCurrencyBRL(simulation.externalGuaranteeMonthlyCents / 100)}/mês pago à parte`
              : simulation.boletoGuaranteeMonthlyCents > 0
                ? `Inclui ${formatCurrencyBRL(simulation.boletoGuaranteeMonthlyCents / 100)} da garantia no boleto`
                : "Pacote + seguro-incêndio"
          }
        />
        <PriceLayerCard
          label={
            simulation.estimateSource === "QUOTED"
              ? "Entrada definida"
              : simulation.estimateSource === "LEGAL_CAP"
                ? "Entrada (faixa legal)"
                : "Entrada (faixa estimada)"
          }
          value={formatMoveInDisplay(simulation)}
          tooltip={simulation.estimateExplanation}
          badge={simulation.moveInReimbursable ? "Reembolsável" : "Não reembolsável"}
          badgeTone={simulation.moveInReimbursable ? "ok" : "warning"}
          hint={
            simulation.estimateSource === "REFERENCE_ESTIMATE" && simulation.monthlyGuaranteeMaxCents > simulation.monthlyGuaranteeMinCents
              ? `Faixa est.: ${formatCurrencyBRL(simulation.monthlyGuaranteeMinCents / 100)} – ${formatCurrencyBRL(simulation.monthlyGuaranteeMaxCents / 100)}/mês`
              : simulation.estimated12mCostCents > 0
                ? `Custo estimado em 12 meses: ${formatCurrencyBRL(simulation.estimated12mCostCents / 100)}`
                : simulation.estimateLabel
          }
        />
      </div>

      <div>
        <button
          type="button"
          onClick={onTogglePackageInputs}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
        >
          {showPackageInputs ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          Ajustar condomínio, IPTU mensal e seguro-incêndio para simulação
        </button>
        {showPackageInputs && (
          <div className="mt-3 grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/30 p-3 sm:grid-cols-3">
            <div>
              <label htmlFor="guarantee-condo" className="mb-1 block text-xs font-medium text-muted-foreground">
                Condomínio mensal
              </label>
              <MoneyInput
                id="guarantee-condo"
                withSymbol
                placeholder="R$ 0,00"
                value={condominium}
                onChange={onChangeCondominium}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="guarantee-iptu" className="mb-1 block text-xs font-medium text-muted-foreground">
                IPTU mensal
              </label>
              <MoneyInput
                id="guarantee-iptu"
                withSymbol
                placeholder="R$ 0,00"
                value={iptuMonthly}
                onChange={onChangeIptuMonthly}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="guarantee-fire" className="mb-1 block text-xs font-medium text-muted-foreground">
                Seguro-incêndio mensal (separado)
              </label>
              <MoneyInput
                id="guarantee-fire"
                withSymbol
                placeholder="R$ 0,00"
                value={fireInsurance}
                onChange={onChangeFireInsurance}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
              />
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function PriceLayerCard({
  label,
  value,
  hint,
  highlight,
  badge,
  badgeTone,
  tooltip,
}: {
  label: string;
  value: string;
  hint: string;
  highlight?: boolean;
  badge?: string;
  badgeTone?: "ok" | "warning";
  tooltip?: string;
}) {
  return (
    <div
      className={clsx(
        "rounded-xl border p-3.5",
        highlight ? "border-primary/30 bg-primary/5" : "border-border bg-muted/25",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <p className="inline-flex items-center gap-1 text-micro font-bold uppercase tracking-wider text-muted-foreground">
          {label}
          {tooltip && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={`Explicação sobre ${label}`}
                  className="inline-flex cursor-help rounded-sm border-0 bg-transparent p-0 text-muted-foreground/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                >
                  <Info className="size-3.5" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-xs leading-relaxed">
                {tooltip}
              </TooltipContent>
            </Tooltip>
          )}
        </p>
        {badge && (
          <span
            className={clsx(
              "rounded-full px-2 py-0.5 text-micro font-bold uppercase",
              badgeTone === "ok"
                ? "bg-status-ok-soft text-status-ok"
                : "bg-status-warning-soft text-status-warning",
            )}
          >
            {badge}
          </span>
        )}
      </div>
      <p className="mt-1 text-lg font-bold tracking-tight text-foreground">{value}</p>
      <p className="mt-0.5 text-micro text-muted-foreground leading-snug">{hint}</p>
    </div>
  );
}
