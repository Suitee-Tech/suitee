import { AnimatePresence, motion } from "motion/react";
import { Home, Key, FileText, Percent } from "lucide-react";
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { useFocusMode } from "../../../context/FocusModeContext";
import { ReportKPICard } from "../../../components/reports/ReportKPICard";
import { ChartCard } from "../../../components/reports/ChartCard";
import { ComparisonIndicator } from "../../../components/reports/ComparisonIndicator";
import { COLORS, PIE_COLORS, currency } from "../helpers";
import { MetricValue } from "../../../ui/metric-value";
import { RC } from "./RC";
import { Donut } from "./Donut";

export function SalesTab({ analytics, prevAnalytics, showComparison, monthlySalesData, propertyStatusData, propertyTypeData }: any) {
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
                label="Total Vendas"
                value={currency(analytics.totalSalesValue)}
                change={compChange(analytics.totalSalesValue, prevAnalytics.totalSalesValue)}
                icon={Home}
                iconBg="bg-primary-50"
                iconColor="text-primary-600"
                delay={0}
                sparkData={[20, 35, 28, 42, 55, 60, 72, 80]}
              />
              <ReportKPICard
                label="Total Locações (mensal)"
                value={currency(analytics.totalRentalValue)}
                change={compChange(analytics.totalRentalValue, prevAnalytics.totalRentalValue)}
                icon={Key}
                iconBg="bg-status-ok-soft"
                iconColor="text-status-ok"
                delay={0.05}
                sparkData={[30, 32, 35, 33, 38, 40, 42, 45]}
              />
              <ReportKPICard
                label="Contratos de Venda"
                value={String(analytics.salesContracts)}
                change={compChange(analytics.salesContracts, prevAnalytics.salesContracts)}
                icon={FileText}
                iconBg="bg-status-warning-soft"
                iconColor="text-status-warning"
                delay={0.1}
              />
              <ReportKPICard
                label="Contratos de Locação"
                value={String(analytics.rentalContracts)}
                change={compChange(analytics.rentalContracts, prevAnalytics.rentalContracts)}
                icon={FileText}
                iconBg="bg-status-info-soft"
                iconColor="text-status-info"
                delay={0.15}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {!focusMode && showComparison && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <ComparisonIndicator currentValue={analytics.totalSalesValue} previousValue={prevAnalytics.totalSalesValue} format={currency} label="Vendas Atual" previousLabel="Vendas Ant." />
          <ComparisonIndicator currentValue={analytics.totalRentalValue} previousValue={prevAnalytics.totalRentalValue} format={currency} label="Locações Atual" previousLabel="Locações Ant." />
          <ComparisonIndicator currentValue={analytics.totalCommissions} previousValue={prevAnalytics.totalCommissions} format={currency} label="Comissões Atual" previousLabel="Comissões Ant." />
        </motion.div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ChartCard title="Vendas & Locações Mensais" subtitle="Quantidade de contratos por mês" className="lg:col-span-2" delay={0.1}>
          <RC height={300}>
            <AreaChart data={monthlySalesData}>
              <defs>
                <linearGradient id="gradVendas" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={COLORS.primary} stopOpacity={0.3} />
                  <stop offset="100%" stopColor={COLORS.primary} stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gradLocacoes" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={COLORS.emerald} stopOpacity={0.3} />
                  <stop offset="100%" stopColor={COLORS.emerald} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Area type="monotone" dataKey="vendas" name="Vendas" stroke={COLORS.primary} fill="url(#gradVendas)" strokeWidth={2} isAnimationActive={false} />
              <Area type="monotone" dataKey="locacoes" name="Locações" stroke={COLORS.emerald} fill="url(#gradLocacoes)" strokeWidth={2} isAnimationActive={false} />
            </AreaChart>
          </RC>
        </ChartCard>

        <ChartCard title="Imóveis por Status" subtitle="Distribuição do portfólio" delay={0.15}>
          <div className="flex h-75 items-center justify-center">
            <Donut data={propertyStatusData} colors={PIE_COLORS} />
          </div>
        </ChartCard>
      </div>

      <ChartCard title="Valor por Tipo de Transação" subtitle="Vendas vs locações - volume financeiro" delay={0.2}>
        <RC height={280}>
          <BarChart data={monthlySalesData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} tickFormatter={(v) => `${(v / 1000000).toFixed(1)}M`} />
            <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} formatter={(v) => currency(Number(v))} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="valorVendas" name="Volume Vendas" fill={COLORS.primary} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            <Bar dataKey="valorLocacoes" name="Volume Locações" fill={COLORS.teal} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </RC>
      </ChartCard>

      <div className="min-w-0 bg-card rounded-2xl border border-border shadow-sm p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 shrink-0 rounded-xl bg-primary-50 flex items-center justify-center">
            <Percent className="w-5 h-5 text-primary-600" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-foreground">Comissões Geradas</h3>
            <p className="text-caption text-muted-foreground">
              {"Soma das comissões registradas"}{analytics.commissionCount > 0 ? ` (${analytics.commissionCount})` : ""}
            </p>
          </div>
        </div>
        <MetricValue value={currency(analytics.totalCommissions)} size="xl" className="text-foreground" />
      </div>

      <ChartCard title="Distribuição por Tipo de Imóvel" subtitle="Segmentação do portfólio" delay={0.25}>
        <div className="flex h-70 items-center justify-center">
          <Donut data={propertyTypeData} colors={PIE_COLORS} />
        </div>
      </ChartCard>
    </div>
  );
}
