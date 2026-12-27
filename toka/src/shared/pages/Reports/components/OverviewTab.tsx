import { AnimatePresence, motion } from "motion/react";
import { Building2, DollarSign, Target, Activity, Users, FileText, AlertCircle, Clock } from "lucide-react";
import {
  BarChart,
  Bar,
  PieChart as RechartsPie,
  Pie,
  Cell,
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
import { formatCompactAxisTick } from "../../../utils/format";
import { RC } from "./RC";

export function OverviewTab({
  analytics,
  prevAnalytics,
  showComparison,
  monthlyRevenueData,
  dealsPipelineData,
  propertyTypeData,
  leadFunnelData,
  onDrillDownLeadStatus,
  onDrillDownDealStage,
  onDrillDownPropertyType,
  dre,
}: any) {
  // Receita = soma dos buckets de receita da DRE. net_cents é receita −
  // despesa e não cabe no cartão de receita (a despesa tem cartão próprio).
  const revenueTotal = dre
    ? dre.revenue.reduce((sum: number, bucket: { total_cents: number }) => sum + bucket.total_cents, 0) / 100
    : analytics.totalRevenue;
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
                label="Valor do Portfólio"
                value={currency(analytics.portfolioValue)}
                change={compChange(analytics.portfolioValue, prevAnalytics.portfolioValue)}
                changeLabel={
                  analytics.rentalPortfolioMonthly > 0
                    ? analytics.salePortfolioValue > 0
                      ? `+ ${currency(analytics.rentalPortfolioMonthly)}/mês em locação`
                      : "carteira mensal de locação"
                    : "vs. período anterior"
                }
                icon={Building2}
                iconBg="bg-primary-50"
                iconColor="text-primary-600"
                delay={0}
                sparkData={[45, 52, 48, 61, 55, 70, 68, 82]}
              />
              <ReportKPICard
                label="Receita Total"
                value={currency(revenueTotal)}
                change={compChange(revenueTotal, prevAnalytics.totalRevenue)}
                changeLabel="vs. período anterior"
                icon={DollarSign}
                iconBg="bg-status-ok-soft"
                iconColor="text-status-ok"
                delay={0.05}
                sparkData={[30, 42, 35, 55, 48, 62, 58, 72]}
              />
              <ReportKPICard
                label="Taxa de Conversão"
                value={`${analytics.conversionRate != null ? analytics.conversionRate.toFixed(1) : "N/D"}%`}
                change={compChange(analytics.conversionRate, prevAnalytics.conversionRate)}
                changeLabel="vs. período anterior"
                icon={Target}
                iconBg="bg-status-warning-soft"
                iconColor="text-status-warning"
                delay={0.1}
                sparkData={[18, 22, 20, 15, 14, 16, 12, 14]}
              />
              <ReportKPICard
                label="Pipeline Ativo"
                value={currency(analytics.pipelineValue)}
                change={compChange(analytics.pipelineValue, prevAnalytics.pipelineValue)}
                changeLabel={`${analytics.totalDeals} negócios ativos`}
                icon={Activity}
                iconBg="bg-primary-50"
                iconColor="text-primary-600"
                delay={0.15}
                sparkData={[25, 32, 28, 40, 38, 52, 48, 60]}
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
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <ComparisonIndicator currentValue={analytics.portfolioValue} previousValue={prevAnalytics.portfolioValue} format={currency} label="Atual" previousLabel="Anterior" />
          <ComparisonIndicator currentValue={revenueTotal} previousValue={prevAnalytics.totalRevenue} format={currency} label="Receita Atual" previousLabel="Receita Ant." />
          <ComparisonIndicator currentValue={analytics.totalLeads} previousValue={prevAnalytics.totalLeads} format={(v) => String(v)} label="Leads Atual" previousLabel="Leads Ant." />
          <ComparisonIndicator currentValue={analytics.pipelineValue} previousValue={prevAnalytics.pipelineValue} format={currency} label="Pipeline Atual" previousLabel="Pipeline Ant." />
        </motion.div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ChartCard title="Receita Mensal" subtitle="Receitas vs despesas — clique para detalhes" className="lg:col-span-2" delay={0.1}>
          <RC height={280}>
            <BarChart data={monthlyRevenueData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} tickFormatter={formatCompactAxisTick} />
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} formatter={(value) => currency(Number(value))} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="receita" name="Receita" fill={COLORS.primary} radius={[4, 4, 0, 0]} className="cursor-pointer" isAnimationActive={false} />
              <Bar dataKey="despesa" name="Despesa" fill={COLORS.rose} radius={[4, 4, 0, 0]} className="cursor-pointer" isAnimationActive={false} />
            </BarChart>
          </RC>
        </ChartCard>

        <ChartCard title="Portfólio por tipo" subtitle="Clique para detalhes" delay={0.15}>
          <RC height={280}>
            <RechartsPie>
              <Pie
                data={propertyTypeData}
                cx="50%"
                cy="50%"
                innerRadius={55}
                outerRadius={90}
                paddingAngle={3}
                dataKey="value"
                onClick={(entry: any) => onDrillDownPropertyType(entry.name)}
                className="cursor-pointer"
                isAnimationActive={false}>
                {propertyTypeData.map((_: any, i: number) => (
                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </RechartsPie>
          </RC>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Pipeline de Negócios" subtitle="Clique na barra para detalhes" delay={0.2}>
          <RC height={260}>
            <BarChart
              data={dealsPipelineData}
              layout="vertical"
              onClick={(state: any) => {
                if (state?.activePayload?.[0]?.payload?.stage) {
                  onDrillDownDealStage(state.activePayload[0].payload.stage);
                }
              }}
              className="cursor-pointer"
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <YAxis dataKey="stage" type="category" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} width={100} />
              <Tooltip
                contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }}
                formatter={(value, name) => [name === "valor" ? currency(Number(value)) : value, name === "valor" ? "Valor" : "Quantidade"]}
              />
              <Bar dataKey="qtd" name="Quantidade" fill={COLORS.primary} radius={[0, 4, 4, 0]} isAnimationActive={false} />
            </BarChart>
          </RC>
        </ChartCard>

        <ChartCard title="Funil de Leads" subtitle="Clique na barra para detalhes" delay={0.25}>
          <RC height={260}>
            <BarChart
              data={leadFunnelData}
              onClick={(state: any) => {
                if (state?.activePayload?.[0]?.payload?.name) {
                  onDrillDownLeadStatus(state.activePayload[0].payload.name);
                }
              }}
              className="cursor-pointer"
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} />
              <Bar dataKey="value" name="Leads" radius={[4, 4, 0, 0]}>
                {leadFunnelData.map((entry: any, i: number) => (
                  <Cell key={i} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </RC>
        </ChartCard>
      </div>

      <AnimatePresence>
        {!focusMode && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3, ease: "easeInOut" }}
          >
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              {[
                { label: "Imóveis", value: analytics.totalProperties, icon: Building2, color: "text-primary-600", bg: "bg-primary-50" },
                { label: "Contratos Ativos", value: analytics.activeContracts, icon: FileText, color: "text-status-ok", bg: "bg-status-ok-soft" },
                { label: "Leads Ativos", value: analytics.totalLeads - analytics.convertedLeads - analytics.lostLeads, icon: Users, color: "text-status-info", bg: "bg-status-info-soft" },
                { label: "OS Abertas", value: analytics.openTickets, icon: AlertCircle, color: "text-status-warning", bg: "bg-status-warning-soft" },
                { label: "Compromissos", value: analytics.totalAppointments, icon: Clock, color: "text-primary-600", bg: "bg-primary-50" },
              ].map((item, i) => (
                <motion.div
                  key={item.label}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.3 + i * 0.04 }}
                  className="min-w-0 bg-card rounded-xl border border-border p-4 flex items-center gap-3"
                >
                  <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${item.bg}`}>
                    <item.icon className={`w-4.5 h-4.5 ${item.color}`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <MetricValue value={item.value} size="sm" className="text-foreground" />
                    <p className="text-caption text-muted-foreground truncate">{item.label}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
