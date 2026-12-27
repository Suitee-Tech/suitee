import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight, ArrowDownRight, Wallet, AlertCircle, CheckCircle2, Clock } from "lucide-react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart as RechartsPie,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { clsx } from "clsx";
import { useFocusMode } from "../../../context/FocusModeContext";
import { ReportKPICard } from "../../../components/reports/ReportKPICard";
import { ChartCard } from "../../../components/reports/ChartCard";
import { ComparisonIndicator } from "../../../components/reports/ComparisonIndicator";
import { COLORS, currency } from "../helpers";
import { formatCompactAxisTick } from "../../../utils/format";
import { MetricValue } from "../../../ui/metric-value";
import { RC } from "./RC";

export function FinanceTab({ analytics, prevAnalytics, showComparison, monthlyRevenueData, revenueByStatusData, cashFlowData, onDrillDownRevenueStatus, dre, prevDre, financeCurrent, dimensionFilterActive }: any) {
  // Procedência dos números. O agregado do servidor (DRE) é autoritativo, mas
  // não sabe filtrar por imóvel nem corretor; com esses filtros ativos o total
  // passa a ser calculado localmente sobre as listas já filtradas.
  const origem = dimensionFilterActive ? "filtro de imóvel/corretor aplicado" : "consolidado do período";
  // Totais autoritativos do servidor quando presentes; a fronteira local é o
  // fallback para antes da resposta chegar.
  // Receita = soma dos buckets de receita da DRE. net_cents é receita −
  // despesa e não cabe no cartão de receita (a despesa tem cartão próprio).
  const revenueTotal = dre
    ? dre.revenue.reduce((sum: number, bucket: { total_cents: number }) => sum + bucket.total_cents, 0) / 100
    : analytics.totalRevenue;
  const expensesTotal = dre ? dre.expense.reduce((sum: number, b: { total_cents: number }) => sum + b.total_cents, 0) / 100 : analytics.totalExpenses;
  const prevRevenueTotal = prevDre
    ? prevDre.revenue.reduce((sum: number, b: { total_cents: number }) => sum + b.total_cents, 0) / 100
    : prevAnalytics.totalRevenue;
  const prevExpensesTotal = prevDre
    ? prevDre.expense.reduce((sum: number, b: { total_cents: number }) => sum + b.total_cents, 0) / 100
    : prevAnalytics.totalExpenses;
  const compChange = (cur: number, prev: number) => (prev !== 0 ? ((cur - prev) / prev) * 100 : 0);
  const { focusMode } = useFocusMode();

  return (
    <div className="space-y-6">
      <AnimatePresence>
        {!focusMode && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3, ease: "easeInOut" }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <ReportKPICard
                label="Receita Total"
                value={currency(revenueTotal)}
                change={compChange(revenueTotal, prevRevenueTotal)}
                icon={ArrowUpRight}
                iconBg="bg-status-ok-soft"
                iconColor="text-status-ok"
                delay={0}
                sparkData={[30, 42, 35, 55, 48, 62, 58, 72]}
              />
              <ReportKPICard
                label="Despesas Totais"
                value={currency(expensesTotal)}
                change={compChange(expensesTotal, prevExpensesTotal)}
                icon={ArrowDownRight}
                iconBg="bg-status-critical-soft"
                iconColor="text-status-critical"
                delay={0.05}
                sparkData={[10, 12, 15, 11, 18, 14, 16, 15]}
              />
              <ReportKPICard
                label="Repasses"
                value={currency(analytics.totalRepasses)}
                change={compChange(analytics.totalRepasses, prevAnalytics.totalRepasses)}
                icon={Wallet}
                iconBg="bg-status-warning-soft"
                iconColor="text-status-warning"
                delay={0.1}
              />
              <ReportKPICard
                label="Inadimplência"
                value={currency(analytics.overdueRevenue)}
                change={compChange(analytics.overdueRevenue, prevAnalytics.overdueRevenue)}
                icon={AlertCircle}
                iconBg="bg-status-critical-soft"
                iconColor="text-status-critical"
                delay={0.15}
              />
            </div>
            {/* Sem isto, o operador não saberia se o número é o consolidado
                do período ou o recorte por imóvel/corretor. */}
            <p className="mt-3 text-xs text-muted-foreground">
              Origem dos totais: {origem}.
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {!focusMode && showComparison && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <ComparisonIndicator currentValue={revenueTotal} previousValue={prevRevenueTotal} format={currency} label="Receita Atual" previousLabel="Receita Ant." />
          <ComparisonIndicator currentValue={expensesTotal} previousValue={prevExpensesTotal} format={currency} label="Despesas Atual" previousLabel="Despesas Ant." />
          <ComparisonIndicator currentValue={analytics.paidRevenue} previousValue={prevAnalytics.paidRevenue} format={currency} label="Recebido" previousLabel="Receb. Ant." />
          <ComparisonIndicator currentValue={analytics.overdueRevenue} previousValue={prevAnalytics.overdueRevenue} format={currency} label="Inadimplência" previousLabel="Inadimp. Ant." />
        </motion.div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ChartCard title="Fluxo de Caixa" subtitle="Entradas, saídas e saldo" className="lg:col-span-2" delay={0.1}>
          <RC height={300}>
            <AreaChart data={cashFlowData}>
              <defs>
                <linearGradient id="gradEntrada" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={COLORS.emerald} stopOpacity={0.25} />
                  <stop offset="100%" stopColor={COLORS.emerald} stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gradSaida" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={COLORS.rose} stopOpacity={0.15} />
                  <stop offset="100%" stopColor={COLORS.rose} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} tickFormatter={formatCompactAxisTick} />
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} formatter={(v) => currency(Number(v))} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Area type="monotone" dataKey="entradas" name="Entradas" stroke={COLORS.emerald} fill="url(#gradEntrada)" strokeWidth={2} isAnimationActive={false} />
              <Area type="monotone" dataKey="saidas" name="Saídas" stroke={COLORS.rose} fill="url(#gradSaida)" strokeWidth={2} isAnimationActive={false} />
              <Line type="monotone" dataKey="saldo" name="Saldo" stroke={COLORS.primary} strokeWidth={2.5} strokeDasharray="6 3" dot={{ r: 3, fill: COLORS.primary }} isAnimationActive={false} />
            </AreaChart>
          </RC>
        </ChartCard>

        <ChartCard title="Cobranças por Status" subtitle="Carteira arrecadada, pendente e vencida — clique para detalhes" delay={0.15}>
          <RC height={300}>
            <RechartsPie>
              <Pie
                data={revenueByStatusData}
                cx="50%"
                cy="48%"
                innerRadius={44}
                outerRadius={68}
                paddingAngle={4}
                dataKey="value"
                labelLine={false}
                label={({ percent }) => {
                  const p = Math.round((percent ?? 0) * 100);
                  return p >= 5 ? `${p}%` : "";
                }}
                onClick={(entry: any) => onDrillDownRevenueStatus(entry.name)}
                className="cursor-pointer"
                isAnimationActive={false}>
                {revenueByStatusData.map((entry: any, i: number) => (
                  <Cell key={i} fill={entry.fill} />
                ))}
              </Pie>
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} formatter={(v) => currency(Number(v))} />
            </RechartsPie>
          </RC>
        </ChartCard>
      </div>

      <ChartCard title="Receita vs Despesa Mensal" subtitle="Evolução ao longo do ano" delay={0.2}>
        <RC height={280}>
          <LineChart data={monthlyRevenueData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} tickFormatter={formatCompactAxisTick} />
            <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} formatter={(v) => currency(Number(v))} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Line type="monotone" dataKey="receita" name="Receita" stroke={COLORS.emerald} strokeWidth={2.5} dot={{ r: 3 }} isAnimationActive={false} />
            <Line type="monotone" dataKey="despesa" name="Despesa" stroke={COLORS.rose} strokeWidth={2.5} dot={{ r: 3 }} isAnimationActive={false} />
            <Line type="monotone" dataKey="lucro" name="Lucro" stroke={COLORS.primary} strokeWidth={2.5} dot={{ r: 3 }} isAnimationActive={false} />
          </LineChart>
        </RC>
      </ChartCard>

      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <h3 className="text-sm font-bold text-foreground">Resumo Financeiro</h3>
        </div>
        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
          {[
            { label: "Receita Própria (DRE)", value: revenueTotal, color: "text-status-ok", bg: "bg-status-ok-soft", icon: CheckCircle2 },
            { label: "Total Arrecadado (Bruto)", value: financeCurrent.grossReceived, color: "text-status-info", bg: "bg-status-info-soft", icon: Wallet },
            { label: "A Receber (Pendente)", value: financeCurrent.pending, color: "text-status-warning", bg: "bg-status-warning-soft", icon: Clock },
            { label: "Em Atraso", value: financeCurrent.overdue, color: "text-status-critical", bg: "bg-status-critical-soft", icon: AlertCircle },
          ].map((item) => (
            <div key={item.label} className="min-w-0 flex items-center gap-4">
              <div className={clsx("w-12 h-12 shrink-0 rounded-xl flex items-center justify-center", item.bg)}>
                <item.icon className={clsx("w-6 h-6", item.color)} />
              </div>
              <div className="min-w-0 flex-1">
                <MetricValue value={currency(item.value)} size="md" className={item.color} />
                <p className="text-xs text-muted-foreground">{item.label}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
