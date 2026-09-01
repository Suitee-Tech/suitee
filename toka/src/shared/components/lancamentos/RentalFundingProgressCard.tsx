import { CalendarDays, CheckCircle2, Clock3, WalletCards } from "lucide-react";

import { Progress } from "../../ui/progress";
import { formatMoneyBR } from "../../utils/format";

export interface RentalFundingEntryView {
  payment_id: string;
  charge_id: string;
  reference_month: string;
  amount_cents: number;
  funded_at: string;
}

interface RentalFundingProgressCardProps {
  requiredCents?: number;
  fundedCents?: number;
  entries?: RentalFundingEntryView[];
  compact?: boolean;
}

const competenceLabel = (referenceMonth: string) => {
  const match = /^(\d{4})-(\d{2})$/.exec(referenceMonth || "");
  if (!match) return referenceMonth || "Competência não informada";
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${match[1]}-${match[2]}-01T00:00:00Z`),
  );
};

export function RentalFundingProgressCard({
  requiredCents = 0,
  fundedCents = 0,
  entries = [],
  compact = false,
}: RentalFundingProgressCardProps) {
  if (requiredCents <= 0) return null;

  const normalizedFunded = Math.min(requiredCents, Math.max(0, fundedCents));
  const outstandingCents = Math.max(0, requiredCents - normalizedFunded);
  const completed = outstandingCents === 0;
  const percentage = Math.min(100, Math.round((normalizedFunded / requiredCents) * 100));

  return (
    <section
      className={
        completed
          ? "rounded-xl border border-status-ok/30 bg-status-ok-soft p-4"
          : "rounded-xl border border-status-warning/30 bg-status-warning-soft p-4"
      }
      aria-label="Cobertura da comissão pelos aluguéis"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 rounded-lg bg-background/80 p-2">
            {completed ? (
              <CheckCircle2 className="size-4 text-status-ok" />
            ) : (
              <WalletCards className="size-4 text-status-warning" />
            )}
          </span>
          <div>
            <h3 className="text-sm font-bold text-foreground">Cobertura pelos aluguéis recebidos</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {completed
                ? "Cobertura concluída. A obrigação pode seguir para revisão e pagamento."
                : "A taxa de administração é apropriada primeiro. O saldo da comissão será coberto automaticamente pelos próximos aluguéis recebidos."}
            </p>
          </div>
        </div>
        <span className="shrink-0 text-xs font-bold text-foreground">{percentage}%</span>
      </div>

      <Progress value={percentage} className="mt-4 h-2 bg-background/70" />

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <FundingMetric label="Comissão contratual" cents={requiredCents} />
        <FundingMetric label="Coberta por recebimentos" cents={normalizedFunded} tone="ok" />
        <FundingMetric label={completed ? "Saldo" : "Saldo para próximos meses"} cents={outstandingCents} tone={completed ? "ok" : "warning"} />
      </div>

      {!compact && entries.length > 0 && (
        <div className="mt-4 border-t border-border/60 pt-3">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Recebimentos que deram cobertura</p>
          <ul className="space-y-2">
            {entries.slice().reverse().map((entry) => (
              <li key={`${entry.payment_id}:${entry.amount_cents}`} className="flex items-center justify-between gap-3 rounded-lg bg-background/70 px-3 py-2 text-xs">
                <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                  <CalendarDays className="size-3.5 shrink-0" />
                  <span className="truncate capitalize">{competenceLabel(entry.reference_month)}</span>
                </span>
                <span className="shrink-0 font-mono font-bold text-foreground">{formatMoneyBR(entry.amount_cents / 100)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function FundingMetric({ label, cents, tone }: { label: string; cents: number; tone?: "ok" | "warning" }) {
  const Icon = tone === "warning" ? Clock3 : tone === "ok" ? CheckCircle2 : WalletCards;
  return (
    <div className="rounded-lg border border-border/60 bg-background/75 p-3">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
        <Icon className="size-3.5" /> {label}
      </p>
      <p className="mt-1 font-mono text-sm font-bold text-foreground">{formatMoneyBR(cents / 100)}</p>
    </div>
  );
}
