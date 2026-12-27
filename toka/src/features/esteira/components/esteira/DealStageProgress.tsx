import { clsx } from "clsx";
import { ArrowRight, Check, CheckCircle2, XCircle } from "lucide-react";
import {
  PROGRESS_STAGES,
  getDealNextStep,
  getDealProgressStepCount,
} from "../../../../shared/deals/dealStages";
import type { BrokerParticipation } from "../../../../shared/services/deal.service";

export interface DealCommissionBreakdown {
  commissionPct: number;
  totalAmount: number;
  agencyAmount: number | null;
  brokersAmount: number | null;
  hasSplit: boolean;
}

/**
 * Calcula o resumo transparente da comissão apenas com dados reais persistidos
 * no negócio (nunca inventa percentuais de fallback).
 */
export function computeDealCommissionBreakdown(params: {
  dealValue?: number | null;
  commissionPct?: number | null;
  participations?: BrokerParticipation[] | null;
}): DealCommissionBreakdown | null {
  const dealValue = Number(params.dealValue ?? 0);
  const commissionPct = Number(params.commissionPct ?? 0);
  if (!Number.isFinite(dealValue) || dealValue <= 0) return null;
  if (!Number.isFinite(commissionPct) || commissionPct <= 0) return null;

  const totalAmount = dealValue * (commissionPct / 100);
  const list = params.participations ?? [];
  if (list.length === 0) {
    return {
      commissionPct,
      totalAmount,
      agencyAmount: null,
      brokersAmount: null,
      hasSplit: false,
    };
  }

  let agencyAmount = 0;
  let brokersAmount = 0;
  let computedAny = false;

  for (const part of list) {
    const sharePct = Number(part.percentage ?? 0);
    const fixedAmt = Number(part.commission ?? 0);
    const amount =
      Number.isFinite(sharePct) && sharePct > 0
        ? totalAmount * (sharePct / 100)
        : Number.isFinite(fixedAmt) && fixedAmt > 0
          ? fixedAmt
          : 0;
    if (amount <= 0) continue;
    computedAny = true;
    if (part.role === "imobiliaria") agencyAmount += amount;
    else brokersAmount += amount;
  }

  return {
    commissionPct,
    totalAmount,
    agencyAmount: computedAny ? agencyAmount : null,
    brokersAmount: computedAny ? brokersAmount : null,
    hasSplit: computedAny,
  };
}

export type DealStepTab = "proposta" | "analise" | "contrato";

const STAGE_TO_TAB: Partial<Record<(typeof PROGRESS_STAGES)[number], DealStepTab>> = {
  Proposta: "proposta",
  Análise: "analise",
  Contrato: "contrato",
};

export function DealStageProgress({
  stage,
  allSignersSigned,
  proposalAccepted,
  showNextStep = true,
  compact = false,
  variant = "bar",
  onSelectTab,
  onSelectCommission,
  commissionSummary,
  formatCurrency,
  className,
}: {
  stage: string;
  allSignersSigned?: boolean;
  proposalAccepted?: boolean;
  showNextStep?: boolean;
  compact?: boolean;
  /** `bar`: barra compacta (Kanban/Dashboard/lista). `stepper`: stepper horizontal completo (drawer de detalhes). */
  variant?: "bar" | "stepper";
  onSelectTab?: (tab: DealStepTab) => void;
  onSelectCommission?: () => void;
  commissionSummary?: DealCommissionBreakdown | null;
  formatCurrency?: (val: number) => string;
  className?: string;
}) {
  const isLost = stage === "Perdido";
  const isDone = stage === "Concluído";
  const completedCount = getDealProgressStepCount(stage);
  const nextStep = getDealNextStep(stage, allSignersSigned, proposalAccepted);
  const currentIdx = isLost || isDone ? -1 : completedCount - 1;

  if (variant === "stepper") {
    return (
      <div
        className={clsx(
          "rounded-xl border border-border/80 bg-muted/35 px-3 py-2 sm:px-4 sm:py-2.5",
          className,
        )}
      >
        {/* Mobile (< sm): barra larga + contagem explícita sem truncar rótulos */}
        <div className="sm:hidden space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-foreground">
              {isLost ? "Negócio cancelado" : isDone ? "Concluído" : stage}
            </span>
            <span className="font-medium text-muted-foreground tabular-nums">
              {isLost
                ? "Encerrado"
                : `${completedCount}/${PROGRESS_STAGES.length} etapas`}
            </span>
          </div>
          <div
            className="flex items-center gap-1.5"
            aria-hidden="true"
          >
            {PROGRESS_STAGES.map((label, idx) => {
              const filled = !isLost && idx < completedCount;
              return (
                <span
                  key={label}
                  className={clsx(
                    "h-1.5 flex-1 rounded-full transition-colors",
                    isLost
                      ? "bg-status-critical/35"
                      : isDone
                        ? "bg-status-ok"
                        : filled
                          ? "bg-primary"
                          : "bg-muted-foreground/20",
                  )}
                />
              );
            })}
          </div>
        </div>

        {/* Desktop (>= sm): stepper horizontal ocupando toda a largura disponível */}
        <ol
          className="hidden sm:flex items-center w-full"
          aria-label={`Progresso da negociação: ${stage}`}
        >
          {PROGRESS_STAGES.map((label, idx) => {
            const isStepDone = isDone || (!isLost && idx < currentIdx);
            const isStepCurrent = !isLost && !isDone && idx === currentIdx;
            const targetTab = STAGE_TO_TAB[label];
            const interactive = Boolean(onSelectTab && targetTab);
            const isLast = idx === PROGRESS_STAGES.length - 1;
            const connectorDone = isDone || (!isLost && idx < completedCount - 1);

            const circleClass = clsx(
              "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-micro font-bold transition-colors",
              isLost
                ? "border-status-critical/35 bg-card text-status-critical"
                : isDone
                  ? "border-status-ok bg-status-ok text-white"
                  : isStepDone
                    ? "border-primary bg-primary text-primary-foreground"
                    : isStepCurrent
                      ? "border-primary bg-card text-primary ring-4 ring-primary/15"
                      : "border-border bg-card text-muted-foreground",
            );

            const labelClass = clsx(
              "text-xs whitespace-nowrap transition-colors",
              isLost
                ? "text-muted-foreground"
                : isDone
                  ? "font-semibold text-status-ok"
                  : isStepCurrent
                    ? "font-bold text-foreground"
                    : isStepDone
                      ? "font-semibold text-foreground"
                      : "font-medium text-muted-foreground",
            );

            const stepInner = (
              <>
                <span className={circleClass} aria-hidden="true">
                  {isStepDone ? (
                    <Check className="h-3.5 w-3.5" strokeWidth={2.75} />
                  ) : (
                    idx + 1
                  )}
                </span>
                <span className={labelClass}>{label}</span>
              </>
            );

            return (
              <li
                key={label}
                aria-current={isStepCurrent ? "step" : undefined}
                className={clsx("flex items-center", !isLast && "flex-1 min-w-0")}
              >
                {interactive && targetTab ? (
                  <button
                    type="button"
                    onClick={() => onSelectTab?.(targetTab)}
                    title={`Ir para a aba ${label}`}
                    className="flex shrink-0 items-center gap-2 rounded-lg px-1.5 py-1 -mx-1.5 transition-colors hover:bg-card/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                  >
                    {stepInner}
                  </button>
                ) : (
                  <div className="flex shrink-0 items-center gap-2 px-1 py-1 -mx-1">
                    {stepInner}
                  </div>
                )}
                {!isLast && (
                  <div
                    aria-hidden="true"
                    className={clsx(
                      "mx-3 h-0.5 flex-1 rounded-full transition-colors",
                      isLost
                        ? "bg-status-critical/25"
                        : isDone
                          ? "bg-status-ok"
                          : connectorDone
                            ? "bg-primary"
                            : "bg-border",
                    )}
                  />
                )}
              </li>
            );
          })}
        </ol>

        {/* Linha de orientação + comissão alinhada nas extremidades */}
        {(showNextStep || commissionSummary) && (
          <div className="mt-2 flex flex-col gap-1.5 border-t border-border/60 pt-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            {showNextStep && (
              <div
                className={clsx(
                  "flex items-center gap-1.5 text-xs font-medium leading-snug",
                  isLost
                    ? "text-status-critical"
                    : isDone
                      ? "text-status-ok"
                      : "text-muted-foreground",
                )}
              >
                {isDone ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : isLost ? (
                  <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                )}
                <span>{nextStep}</span>
              </div>
            )}
            {commissionSummary && formatCurrency && (
              onSelectCommission ? (
                <button
                  type="button"
                  onClick={onSelectCommission}
                  title="Abrir comissão e rateio na aba Condições"
                  aria-label="Resumo de comissão"
                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-border/80 bg-card px-2.5 py-1 text-micro text-muted-foreground tabular-nums transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:shrink-0"
                >
                  <span className="font-semibold text-foreground">
                    Comissão ({commissionSummary.commissionPct}%): {formatCurrency(commissionSummary.totalAmount)}
                  </span>
                  {commissionSummary.hasSplit &&
                    commissionSummary.agencyAmount !== null &&
                    commissionSummary.brokersAmount !== null && (
                      <>
                        <span aria-hidden="true">→</span>
                        <span>Imob. {formatCurrency(commissionSummary.agencyAmount)}</span>
                        <span aria-hidden="true">·</span>
                        <span>Corretor(es) {formatCurrency(commissionSummary.brokersAmount)}</span>
                      </>
                    )}
                </button>
              ) : (
                <div
                  aria-label="Resumo de comissão"
                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-border/80 bg-card px-2.5 py-1 text-micro text-muted-foreground tabular-nums sm:shrink-0"
                >
                  <span className="font-semibold text-foreground">
                    Comissão ({commissionSummary.commissionPct}%): {formatCurrency(commissionSummary.totalAmount)}
                  </span>
                  {commissionSummary.hasSplit &&
                    commissionSummary.agencyAmount !== null &&
                    commissionSummary.brokersAmount !== null && (
                      <>
                        <span aria-hidden="true">→</span>
                        <span>Imob. {formatCurrency(commissionSummary.agencyAmount)}</span>
                        <span aria-hidden="true">·</span>
                        <span>Corretor(es) {formatCurrency(commissionSummary.brokersAmount)}</span>
                      </>
                    )}
                </div>
              )
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={clsx("space-y-1.5", className)}>
      <div
        className="flex items-center gap-1"
        role="progressbar"
        aria-label={`Etapa da negociação: ${stage}`}
        aria-valuemin={0}
        aria-valuemax={PROGRESS_STAGES.length}
        aria-valuenow={isLost ? 0 : completedCount}
      >
        {PROGRESS_STAGES.map((label, idx) => {
          const filled = !isLost && idx < completedCount;
          return (
            <span
              key={label}
              title={label}
              className={clsx(
                "flex-1 rounded-full transition-colors",
                compact ? "h-1" : "h-1.5",
                isLost
                  ? "bg-status-critical/35"
                  : isDone
                    ? "bg-status-ok"
                    : filled
                      ? "bg-primary"
                      : "bg-muted-foreground/20",
              )}
            />
          );
        })}
      </div>
      {showNextStep && (
        <div
          className={clsx(
            "flex items-center justify-between gap-1.5 text-micro font-medium leading-snug",
            isLost
              ? "text-status-critical"
              : isDone
                ? "text-status-ok"
                : "text-muted-foreground",
          )}
        >
          <span className={compact ? "truncate" : "min-w-0"}>{nextStep}</span>
          {!isLost && !isDone && <ArrowRight className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />}
        </div>
      )}
    </div>
  );
}
