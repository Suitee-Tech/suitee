import { useMemo } from "react";
import { AlertOctagon, ArrowDownCircle, ArrowUpCircle, Clock } from "lucide-react";
import { clsx } from "clsx";

import { formatCurrencyBRL0 } from "../../utils/format";
import type { Lancamento } from "../../lib/lancamentos/types";

interface LancamentosKpisProps {
  lancamentos: Lancamento[];
}

interface KpiBucket {
  count: number;
  amount: number;
}

function emptyBucket(): KpiBucket {
  return { count: 0, amount: 0 };
}

export function classifyLancamentos(lancamentos: Lancamento[]) {
  const aReceber = emptyBucket();
  const aPagar = emptyBucket();
  const vencidos = emptyBucket();
  const divergencias = emptyBucket();

  for (const l of lancamentos) {
    const openish = l.status === "pendente" || l.status === "aprovado" || l.status === "parcial" || l.status === "vencido";

    if (openish) {
      if (l.kind === "charge") {
        aReceber.count += 1;
        aReceber.amount += l.amount || 0;
      } else if (l.kind === "commission" || l.kind === "transfer" || l.kind === "royalty") {
        aPagar.count += 1;
        aPagar.amount += l.amount || 0;
      }
    }

    if (l.status === "vencido") {
      vencidos.count += 1;
      vencidos.amount += l.amount || 0;
    }

    if (l.timeline_summary.divergence_flag) {
      divergencias.count += 1;
      divergencias.amount += l.amount || 0;
    }
  }

  return { aReceber, aPagar, vencidos, divergencias };
}

export function LancamentosKpis({ lancamentos }: LancamentosKpisProps) {
  const { aReceber, aPagar, vencidos, divergencias } = useMemo(() => classifyLancamentos(lancamentos), [lancamentos]);

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <KpiCard icon={ArrowDownCircle} label="A receber" bucket={aReceber} tone="ok" />
      <KpiCard icon={ArrowUpCircle} label="A pagar" bucket={aPagar} tone="info" />
      <KpiCard icon={Clock} label="Vencidos" bucket={vencidos} tone="critical" />
      <KpiCard
        icon={AlertOctagon}
        label="Em divergência"
        bucket={divergencias}
        tone="warning"
        hint="Pago sem comprovante, valor divergente ou status terminal sem timestamp."
      />
    </div>
  );
}

interface KpiCardProps {
  icon: typeof ArrowDownCircle;
  label: string;
  bucket: KpiBucket;
  tone: "ok" | "info" | "warning" | "critical";
  hint?: string;
}

function KpiCard({ icon: Icon, label, bucket, tone, hint }: KpiCardProps) {
  const toneClasses = {
    ok: "text-status-ok bg-status-ok-soft border-status-ok/20",
    info: "text-status-info bg-status-info-soft border-status-info/20",
    warning: "text-status-warning bg-status-warning-soft border-status-warning/20",
    critical: "text-status-critical bg-status-critical-soft border-status-critical/20",
  } as const;

  const iconColor = {
    ok: "text-status-ok",
    info: "text-status-info",
    warning: "text-status-warning",
    critical: "text-status-critical",
  } as const;

  return (
    <div className={clsx("rounded-xl border p-4 flex items-start gap-3", toneClasses[tone])} title={hint}>
      <div className={clsx("shrink-0 mt-0.5", iconColor[tone])}>
        <Icon className="w-5 h-5" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <div className="text-xs font-bold uppercase tracking-wide opacity-80">{label}</div>
        <div className="text-2xl font-bold tabular-nums mt-0.5 text-foreground">{formatCurrencyBRL0(bucket.amount)}</div>
        <div className="text-xs text-muted-foreground mt-0.5">
          {bucket.count} {bucket.count === 1 ? "lançamento" : "lançamentos"}
        </div>
      </div>
    </div>
  );
}
