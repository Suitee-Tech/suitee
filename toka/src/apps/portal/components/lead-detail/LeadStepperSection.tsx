interface JourneyStep {
  key: string;
  label: string;
  state: "done" | "current" | "pending";
}

interface Props {
  journey: JourneyStep[];
}

export function LeadStepperSection({ journey }: Props) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <h2 className="text-sm font-bold text-foreground mb-4">Etapas do atendimento</h2>
      <ol className="relative flex items-start gap-0" aria-label="Etapas do atendimento">
        {/* Linha de fundo */}
        <div className="absolute top-[13px] left-0 right-0 h-px bg-border" aria-hidden="true" />
        {journey.map((step, idx) => {
          const isDone = step.state === "done";
          const isCurrent = step.state === "current";
          const circleClass =
            "relative z-10 flex h-7 w-7 items-center justify-center rounded-full border-2 transition-all shrink-0 " +
            (isDone
              ? "border-primary bg-primary text-primary-foreground"
              : isCurrent
                ? "border-primary bg-background shadow-[0_0_0_3px] shadow-primary/20"
                : "border-border bg-background");
          const labelClass =
            "mt-1.5 block text-center text-[10px] font-semibold leading-tight px-0.5 " +
            (isDone || isCurrent ? "text-primary" : "text-muted-foreground/50");

          return (
            <li key={step.key} className="flex flex-1 flex-col items-center">
              <div className={circleClass} aria-current={isCurrent ? "step" : undefined}>
                {isDone ? (
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  <span className={"text-[10px] font-bold " + (isCurrent ? "text-primary" : "text-muted-foreground/50")}>
                    {idx + 1}
                  </span>
                )}
              </div>
              <span className={labelClass}>{step.label}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
