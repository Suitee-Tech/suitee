/**
 * LeadJourneyProgress — Stepper visual de etapas da jornada do lead.
 */
import { clsx } from "clsx";
import { type PortalOverviewLead } from "../../services/portal.service";
import { effectiveLeadStatus, leadJourney } from "../../lib/portalRelationship";

export function LeadJourneyProgress({ lead }: { lead: PortalOverviewLead }) {
  const steps = leadJourney(effectiveLeadStatus(lead));
  const currentIdx = steps.findIndex((s) => s.state === "current");
  const doneCount = steps.filter((s) => s.state === "done").length;

  return (
    <div className="relative">
      {/* Linha de conexão atrás das bolinhas */}
      <div className="absolute top-[14px] left-0 right-0 h-px bg-border" aria-hidden="true" />
      {/* Preenchimento proporcional */}
      <div
        className="absolute top-[14px] left-0 h-px bg-primary transition-all duration-500"
        style={{
          width: currentIdx >= 0
            ? `${((doneCount + 0.5) / steps.length) * 100}%`
            : `${(doneCount / steps.length) * 100}%`,
        }}
        aria-hidden="true"
      />

      {/* Bolinhas + labels */}
      <div className="relative flex justify-between gap-0">
        {steps.map((step, i) => {
          const isDone = step.state === "done";
          const isCurrent = step.state === "current";
          return (
            <div key={step.key} className="flex flex-col items-center gap-1.5" style={{ flex: "1 1 0", minWidth: 0 }}>
              {/* Bolinha */}
              <div
                className={clsx(
                  "relative z-10 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all shrink-0",
                  isDone
                    ? "bg-primary border-primary text-primary-foreground"
                    : isCurrent
                    ? "bg-background border-primary shadow-[0_0_0_3px] shadow-primary/20"
                    : "bg-background border-border",
                )}
              >
                {isDone ? (
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  <span className={clsx("text-caption font-bold", isCurrent ? "text-primary" : "text-muted-foreground/50")}>
                    {i + 1}
                  </span>
                )}
              </div>
              {/* Label */}
              <span
                className={clsx(
                  "text-caption font-semibold leading-tight text-center w-full px-0.5",
                  isDone || isCurrent ? "text-primary" : "text-muted-foreground/50",
                )}
              >
                {step.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
