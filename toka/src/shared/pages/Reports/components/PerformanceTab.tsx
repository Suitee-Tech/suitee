import { motion } from "motion/react";
import { Star, Briefcase, Users, Target, Calendar } from "lucide-react";
import {
  BarChart,
  Bar,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { ChartCard } from "../../../components/reports/ChartCard";
import { MediaImage } from "../../../components/MediaImage";
import { COLORS, PIE_COLORS, currency, pct } from "../helpers";
import { RC } from "./RC";
import { ResponsiveTable } from "../../../ui/responsive-table";

export function PerformanceTab({ analytics, agentRadarData }: any) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {analytics.agentPerformance.map((agent: any, i: number) => (
          <motion.div
            key={agent.id}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.08 }}
            className="bg-card rounded-2xl border border-border shadow-sm p-5"
          >
            <div className="flex items-center gap-3 mb-4">
              {agent.avatar ? (
                <MediaImage src={agent.avatar} alt={agent.name} className="w-11 h-11 rounded-full object-cover border border-border shrink-0" />
              ) : (
                <div className="w-11 h-11 rounded-full bg-linear-to-br from-primary-500 to-primary-700 flex items-center justify-center text-white font-bold text-sm shrink-0">
                  {agent.name
                    .split(" ")
                    .map((n: string) => n[0])
                    .join("")
                    .slice(0, 2)}
                </div>
              )}
              <div>
                <h3 className="text-sm font-bold text-foreground">{agent.name}</h3>
                <p className="text-caption text-muted-foreground">{agent.role}</p>
              </div>
              {i === 0 && (
                <span className="ml-auto px-2 py-1 bg-status-warning-soft text-status-warning text-micro font-bold rounded-full border border-status-warning/30 flex items-center gap-1">
                  <Star className="w-3 h-3" /> Top
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[
                { label: "Negócios", value: agent.deals, icon: Briefcase },
                { label: "Leads", value: agent.leads, icon: Users },
                { label: "Conversão", value: pct(agent.conversionRate), icon: Target },
                { label: "Agendamentos", value: agent.appointments, icon: Calendar },
              ].map((metric) => (
                <div key={metric.label} className="bg-muted rounded-lg p-2.5 flex items-center gap-2">
                  <metric.icon className="w-3.5 h-3.5 text-muted-foreground" />
                  <div>
                    <p className="text-xs font-bold text-foreground">{metric.value}</p>
                    <p className="text-micro text-muted-foreground">{metric.label}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Tempo médio de resposta</span>
              <span className="font-bold text-muted-foreground">{agent.avgResponseTime != null ? `${agent.avgResponseTime}min` : "N/D"}</span>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Satisfação</span>
              <span className="font-bold text-muted-foreground flex items-center gap-1">
                {agent.satisfaction != null ? (
                  <>
                    <Star className="w-3 h-3 fill-status-warning text-status-warning" />{" "}
                    <span className="text-status-warning">{agent.satisfaction}/5.0</span>
                  </>
                ) : (
                  "N/D"
                )}
              </span>
            </div>

            <div className="mt-3 h-1.5 bg-muted rounded-full overflow-hidden">
              <div className="h-full rounded-full bg-linear-to-r from-primary-500 to-status-ok" style={{ width: `${Math.min(agent.conversionRate * 4, 100)}%` }} />
            </div>
          </motion.div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Comparativo de Desempenho" subtitle="Radar multi-dimensional" delay={0.15}>
          <RC height={320}>
            <RadarChart data={agentRadarData}>
              <PolarGrid stroke="#e2e8f0" />
              <PolarAngleAxis dataKey="name" tick={{ fontSize: 11, fill: "#64748b" }} />
              <PolarRadiusAxis tick={{ fontSize: 9, fill: "#94a3b8" }} />
              <Tooltip
                contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }}
                formatter={(value, name, item) => {
                  const key = item?.dataKey ?? name;
                  if (key === "conversao" || name === "Conversão") {
                    return [`${Number(value).toFixed(1)}%`, "Conversão"];
                  }
                  return [Number(value).toFixed(0), String(name ?? "")];
                }}
              />
              <Radar name="Negócios" dataKey="negocios" stroke={COLORS.primary} fill={COLORS.primary} fillOpacity={0.15} strokeWidth={2} />
              <Radar name="Leads" dataKey="leads" stroke={COLORS.emerald} fill={COLORS.emerald} fillOpacity={0.1} strokeWidth={2} />
              <Radar name="Conversão" dataKey="conversao" stroke={COLORS.amber} fill={COLORS.amber} fillOpacity={0.1} strokeWidth={2} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </RadarChart>
          </RC>
        </ChartCard>

        <ChartCard title="Volume de Negócios por Agente" subtitle="Valor total em negócios" delay={0.2}>
          <RC height={320}>
            <BarChart data={analytics.agentPerformance.map((a: any) => ({ name: a.name.split(" ")[0], valor: a.dealsValue, qtd: a.deals }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} tickFormatter={(v) => `${(v / 1000000).toFixed(1)}M`} />
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} formatter={(v) => currency(Number(v))} />
              <Bar dataKey="valor" name="Valor" fill={COLORS.primary} radius={[6, 6, 0, 0]}>
                {analytics.agentPerformance.map((_: any, i: number) => (
                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          </RC>
        </ChartCard>
      </div>

      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-border">
          <h3 className="text-sm font-bold text-foreground">Ranking de Agentes</h3>
        </div>
        <ResponsiveTable<any>
          caption="Ranking de performance de agentes"
          data={[...analytics.agentPerformance].sort((a: any, b: any) => b.dealsValue - a.dealsValue)}
          getRowKey={(agent) => agent.id}
          columns={[
            {
              key: "rank",
              header: "#",
              // ResponsiveTable não passa índice no cell — calculamos a partir dos dados ordenados
              cell: (agent) => {
                const sorted = [...analytics.agentPerformance].sort((a: any, b: any) => b.dealsValue - a.dealsValue);
                const i = sorted.findIndex((a: any) => a.id === agent.id);
                return (
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-micro font-bold ${
                      i === 0 ? "bg-status-warning-soft text-status-warning" : i === 1 ? "bg-muted text-muted-foreground" : "bg-status-pending-soft text-status-pending"
                    }`}
                  >
                    {i + 1}
                  </span>
                );
              },
            },
            {
              key: "agent",
              header: "Agente",
              cell: (agent) => (
                <div className="flex items-center gap-3">
                  {agent.avatar ? (
                    <MediaImage src={agent.avatar} alt={agent.name} className="w-8 h-8 rounded-full object-cover border border-border shrink-0" />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-linear-to-br from-primary-500 to-primary-700 flex items-center justify-center text-white font-bold text-xs shrink-0">
                      {agent.name.split(" ").map((n: string) => n[0]).join("").slice(0, 2)}
                    </div>
                  )}
                  <div>
                    <p className="font-bold text-foreground">{agent.name}</p>
                    <p className="text-caption text-muted-foreground">{agent.role}</p>
                  </div>
                </div>
              ),
            },
            { key: "deals", header: "Negócios", cell: (agent) => <span className="font-bold text-foreground">{agent.deals}</span> },
            { key: "dealsValue", header: "Valor", cell: (agent) => <span className="font-bold text-foreground">{currency(agent.dealsValue)}</span> },
            { key: "leads", header: "Leads", cell: (agent) => <span className="text-foreground">{agent.leads}</span> },
            {
              key: "conversion",
              header: "Conversão",
              cell: (agent) => (
                <span className={`font-bold ${agent.conversionRate > 15 ? "text-status-ok" : agent.conversionRate > 10 ? "text-status-warning" : "text-status-critical"}`}>
                  {pct(agent.conversionRate)}
                </span>
              ),
            },
            {
              key: "satisfaction",
              header: "Satisfação",
              cell: (agent) =>
                agent.satisfaction != null ? (
                  <span className="flex items-center justify-end gap-1 font-bold text-status-warning">
                    <Star className="w-3 h-3 fill-status-warning text-status-warning" />
                    {agent.satisfaction}
                  </span>
                ) : (
                  <span className="font-bold text-muted-foreground">N/D</span>
                ),
            },
          ]}
        />
      </div>
    </div>
  );
}
