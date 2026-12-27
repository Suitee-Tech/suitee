import { AnimatePresence, motion } from "motion/react";
import { Users, Target, CheckCircle2, XCircle } from "lucide-react";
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
import { COLORS, PIE_COLORS, currency, pct } from "../helpers";
import { formatCompactAxisTick } from "../../../utils/format";
import { RC } from "./RC";
import { ResponsiveTable } from "../../../ui/responsive-table";

export function LeadsTab({ analytics, prevAnalytics, showComparison, leadFunnelData, leadSourceData, dealsPipelineData, onDrillDownLeadStatus, onDrillDownDealStage }: any) {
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
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              <ReportKPICard
                label="Total de Leads"
                value={String(analytics.totalLeads)}
                change={compChange(analytics.totalLeads, prevAnalytics.totalLeads)}
                icon={Users}
                iconBg="bg-primary-50"
                iconColor="text-primary-600"
                delay={0}
                sparkData={[5, 8, 6, 10, 9, 12, 11, 14]}
              />
              <ReportKPICard
                label="Taxa de Conversão"
                value={pct(analytics.conversionRate)}
                change={compChange(analytics.conversionRate, prevAnalytics.conversionRate)}
                icon={Target}
                iconBg="bg-status-ok-soft"
                iconColor="text-status-ok"
                delay={0.05}
                sparkData={[18, 22, 20, 15, 14, 16, 12, 14]}
              />
              <ReportKPICard
                label="Leads Convertidos"
                value={String(analytics.convertedLeads)}
                change={compChange(analytics.convertedLeads, prevAnalytics.convertedLeads)}
                icon={CheckCircle2}
                iconBg="bg-status-info-soft"
                iconColor="text-status-info"
                delay={0.1}
              />
              <ReportKPICard
                label="Leads Perdidos"
                value={String(analytics.lostLeads)}
                change={compChange(analytics.lostLeads, prevAnalytics.lostLeads)}
                icon={XCircle}
                iconBg="bg-status-critical-soft"
                iconColor="text-status-critical"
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
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <ComparisonIndicator currentValue={analytics.totalLeads} previousValue={prevAnalytics.totalLeads} format={(v) => String(v)} label="Leads Atual" previousLabel="Leads Ant." />
          <ComparisonIndicator currentValue={analytics.convertedLeads} previousValue={prevAnalytics.convertedLeads} format={(v) => String(v)} label="Convertidos" previousLabel="Conv. Ant." />
          <ComparisonIndicator currentValue={analytics.lostLeads} previousValue={prevAnalytics.lostLeads} format={(v) => String(v)} label="Perdidos" previousLabel="Perd. Ant." />
          <ComparisonIndicator currentValue={analytics.totalDeals} previousValue={prevAnalytics.totalDeals} format={(v) => String(v)} label="Negócios" previousLabel="Neg. Ant." />
        </motion.div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Funil de Conversão" subtitle="Clique na barra para detalhes" delay={0.1}>
          <RC height={300}>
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
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} angle={-20} textAnchor="end" height={50} />
              <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} />
              <Bar dataKey="value" name="Leads" radius={[6, 6, 0, 0]}>
                {leadFunnelData.map((entry: any, i: number) => (
                  <Cell key={i} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </RC>
        </ChartCard>

        <ChartCard title="Origem dos Leads" subtitle="Distribuição por canal de captação" delay={0.15}>
          <RC height={300}>
            <RechartsPie>
              <Pie
                data={leadSourceData}
                cx="50%"
                cy="48%"
                innerRadius={44}
                outerRadius={70}
                paddingAngle={3}
                dataKey="value"
                labelLine={false}
                label={({ percent }) => {
                  const p = Math.round((percent ?? 0) * 100);
                  return p >= 5 ? `${p}%` : "";
                }}
                isAnimationActive={false}>
                {leadSourceData.map((_: any, i: number) => (
                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} />
            </RechartsPie>
          </RC>
        </ChartCard>
      </div>

      <ChartCard title="Pipeline por Etapa da Esteira" subtitle="Clique para detalhes" delay={0.2}>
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
            <XAxis type="number" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} tickFormatter={formatCompactAxisTick} />
            <YAxis dataKey="stage" type="category" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} width={110} />
            <Tooltip
              contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }}
              formatter={(v, name) => [name === "valor" ? currency(Number(v)) : v, name === "valor" ? "Valor" : "Quantidade"]}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="qtd" name="Quantidade" fill={COLORS.primary} radius={[0, 4, 4, 0]} isAnimationActive={false} />
            <Bar dataKey="valor" name="Valor" fill={COLORS.emerald} radius={[0, 4, 4, 0]} isAnimationActive={false} />
          </BarChart>
        </RC>
      </ChartCard>

      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-border">
          <h3 className="text-sm font-bold text-foreground">Detalhamento por Status</h3>
        </div>
        <ResponsiveTable<{ status: string; count: number }>
          caption="Detalhamento de leads por status"
          data={Object.entries(analytics.leadsByStatus).map(([status, count]: [string, any]) => ({ status, count }))}
          getRowKey={(row) => row.status}
          columns={[
            { key: "status", header: "Status", cell: (row) => <span className="font-bold text-foreground">{row.status}</span> },
            { key: "count", header: "Quantidade", cell: (row) => <span className="text-foreground">{row.count}</span> },
            {
              key: "pct",
              header: "% do Total",
              cell: (row) => {
                const pctVal = analytics.totalLeads > 0 ? (row.count / analytics.totalLeads) * 100 : 0;
                return <span className="text-foreground">{pctVal.toFixed(1)}%</span>;
              },
            },
            {
              key: "distribution",
              header: "Distribuição",
              cell: (row) => {
                const pctVal = analytics.totalLeads > 0 ? (row.count / analytics.totalLeads) * 100 : 0;
                return (
                  <div className="h-2 bg-muted rounded-full overflow-hidden max-w-50">
                    <div className="h-full bg-primary-500 rounded-full" style={{ width: `${pctVal}%` }} />
                  </div>
                );
              },
            },
          ]}
        />
      </div>
    </div>
  );
}
