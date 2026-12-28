import { Check, X } from "lucide-react";
import { clsx } from "clsx";
import type { DealStatus } from "../../../shared/services/deal.service";
import { MAIN_STAGES, getStageIndex, getStageMeta, isCancelled, type StageMeta } from "../../../shared/deals/dealStages";

/**
 * Labels abreviados para caber em 375px sem truncar.
 * Cálculo: (375 - px-3=24 - w-3×4=48) / 5 ≈ 60.6px por step.
 * Fonte 10px semibold ≈ 6px/char → max ~10 chars seguros.
 */
const SHORT_LABELS: Partial<Record<string, string>> = {
  "Em Negociação": "Negoc.",
  "Proposta": "Proposta",
  "Análise": "Análise",
  "Contrato": "Contrato",
  "Concluído": "Feito",
};

const ACCENT_BG: Record<StageMeta["accent"], string> = {
  slate: "bg-stage-negotiation",
  blue: "bg-stage-proposal",
  amber: "bg-stage-analysis",
  purple: "bg-stage-contract",
  emerald: "bg-stage-converted",
  rose: "bg-stage-cancelled",
};

const ACCENT_RING: Record<StageMeta["accent"], string> = {
  slate: "ring-stage-negotiation/15",
  blue: "ring-stage-proposal/15",
  amber: "ring-stage-analysis/15",
  purple: "ring-stage-contract/15",
  emerald: "ring-stage-converted/15",
  rose: "ring-stage-cancelled/15",
};

interface DealStageStepperProps {
  status: DealStatus;
  className?: string;
  onStageClick?: (status: DealStatus) => void;
}

export function DealStageStepper({ status, className, onStageClick }: DealStageStepperProps) {
  const cancelled = isCancelled(status);
  const currentIdx = cancelled ? -1 : getStageIndex(status);

  return (
    <nav aria-label="Estágios do negócio" className={clsx("bg-card border border-border rounded-2xl shadow-sm px-1.5 py-3", className)}>
      <ol className="flex items-center w-full">
        {MAIN_STAGES.map((stageKey, idx) => {
          const meta = getStageMeta(stageKey);
          const completed = !cancelled && idx < currentIdx;
          const current = !cancelled && idx === currentIdx;
          const isLast = idx === MAIN_STAGES.length - 1;
          const Wrapper = onStageClick ? "button" : "div";
          const accent = current ? ACCENT_BG[meta.accent] : completed ? "bg-foreground/90" : "bg-border";
          const ringClass = current ? ACCENT_RING[meta.accent] : "";

          return (
            <li key={stageKey} className="flex-1 flex items-center min-w-0">
              <Wrapper
                type={onStageClick ? "button" : undefined}
                onClick={onStageClick ? () => onStageClick(stageKey) : undefined}
                aria-current={current ? "step" : undefined}
                className={clsx(
                  "flex flex-col items-center gap-1 w-full overflow-hidden rounded-xl py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  onStageClick && "cursor-pointer",
                )}
              >
                <span
                  className={clsx(
                    "w-7 h-7 rounded-full flex items-center justify-center text-white text-caption font-bold shrink-0",
                    accent,
                    current && "ring-4 ring-offset-0",
                    current && ringClass,
                  )}
                >
                  {completed ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : idx + 1}
                </span>
                <span
                  className={clsx(
                    "block w-full text-caption font-semibold text-center leading-none whitespace-nowrap overflow-hidden text-ellipsis",
                    current ? "text-foreground" : completed ? "text-foreground/80" : "text-muted-foreground/70",
                  )}
                >
                  <span className="sm:hidden">{SHORT_LABELS[meta.label] ?? meta.label}</span>
                  <span className="hidden sm:inline">{meta.label}</span>
                </span>
              </Wrapper>
              {!isLast && (
                <span
                  aria-hidden="true"
                  className={clsx("h-[2px] w-3 shrink-0 self-center -mt-3", completed ? "bg-foreground/90" : "bg-border")}
                />
              )}
            </li>
          );
        })}
      </ol>
      {cancelled && (
        <div className="mt-3 flex items-center gap-2 px-3 py-2 rounded-xl bg-status-critical-soft border border-status-critical/20 text-status-critical">
          <X className="w-4 h-4" aria-hidden="true" />
          <span className="text-xs font-bold">Negócio cancelado</span>
        </div>
      )}
    </nav>
  );
}

