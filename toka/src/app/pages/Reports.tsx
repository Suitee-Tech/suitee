import { useState, useMemo, useCallback, useRef, useEffect } from "react";
import {
  BarChart3,
  Users,
  Building2,
  Wallet,
  FileText,
  Calendar,
  Download,
  ChevronDown,
  DollarSign,
  Target,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Home,
  Key,
  Percent,
  ArrowUpRight,
  ArrowDownRight,
  Receipt,
  FileCode,
  History,
  ArrowRight,
  Briefcase,
  Star,
  Award,
  Activity,
  GitCompareArrows,
} from "lucide-react";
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
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { useCRM } from "../context/CRMContext";
import { ContractStatus } from "../types";
import { formatPropertyAddress } from "../data";
import { ReportKPICard } from "../components/reports/ReportKPICard";
import { ChartCard } from "../components/reports/ChartCard";
import { ExportReportModal, type ExportConfig } from "../components/ExportReportModal";
import { ReportFilters, EMPTY_FILTERS, hasActiveFilters, type ReportFilterState } from "../components/reports/ReportFilters";
import { DrillDownPanel, type DrillDownData } from "../components/reports/DrillDownPanel";
import { ComparisonIndicator } from "../components/reports/ComparisonIndicator";

// ============================================================
// TYPES & CONSTANTS
// ============================================================

type ReportTab = "overview" | "sales" | "leads" | "finance" | "performance" | "fiscal";

const TABS: { id: ReportTab; label: string; icon: typeof BarChart3 }[] = [
  { id: "overview", label: "Visao Geral", icon: BarChart3 },
  { id: "sales", label: "Vendas & Locacoes", icon: Home },
  { id: "leads", label: "Leads & Funil", icon: Users },
  { id: "finance", label: "Financeiro", icon: Wallet },
  { id: "performance", label: "Desempenho", icon: Award },
  { id: "fiscal", label: "Fiscal", icon: FileText },
];

const PERIODS = [
  { value: "7d", label: "7 dias" },
  { value: "30d", label: "30 dias" },
  { value: "90d", label: "90 dias" },
  { value: "12m", label: "12 meses" },
  { value: "ytd", label: "Ano atual" },
];

const COLORS = {
  indigo: "#6366f1",
  emerald: "#10b981",
  amber: "#f59e0b",
  rose: "#f43f5e",
  sky: "#0ea5e9",
  violet: "#8b5cf6",
  slate: "#64748b",
  teal: "#14b8a6",
  orange: "#f97316",
  pink: "#ec4899",
};

const PIE_COLORS = [COLORS.indigo, COLORS.emerald, COLORS.amber, COLORS.rose, COLORS.sky, COLORS.violet, COLORS.teal, COLORS.orange];

function currency(v: number): string {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0 });
}

/**
 * Wrapper that replaces ResponsiveContainer with a ResizeObserver-based
 * approach so charts never receive negative or zero dimensions during
 * AnimatePresence transitions.
 */
function RC({ height, children }: { height: number; children: React.ReactElement }) {
  const ref = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const measure = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      if (w > 0 && h > 0) {
        setDims((prev) =>
          prev && prev.w === Math.round(w) && prev.h === Math.round(h)
            ? prev
            : { w: Math.round(w), h: Math.round(h) }
        );
      }
    };

    // Initial measure on next frame so layout has settled
    const raf = requestAnimationFrame(measure);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  // Clone the chart element injecting explicit pixel width & height,
  // completely bypassing ResponsiveContainer.
  const chart =
    dims && dims.w > 0 && dims.h > 0
      ? (() => {
          const { type: Chart, props } = children;
          return <Chart {...props} width={dims.w} height={dims.h} />;
        })()
      : null;

  return (
    <div
      ref={ref}
      style={{ width: "100%", height, minHeight: 1, minWidth: 1, position: "relative" }}
    >
      {chart}
    </div>
  );
}

function pct(v: number): string {
  return `${v.toFixed(1)}%`;
}

// ============================================================
// MAIN COMPONENT
// ============================================================

export function Reports() {
  const [activeTab, setActiveTab] = useState<ReportTab>("overview");
  const [period, setPeriod] = useState("12m");
  const [showPeriod, setShowPeriod] = useState(false);
  const [exportConfig, setExportConfig] = useState<ExportConfig | null>(null);
  const [filters, setFilters] = useState<ReportFilterState>(EMPTY_FILTERS);
  const [drillDown, setDrillDown] = useState<DrillDownData | null>(null);
  const [showComparison, setShowComparison] = useState(false);

  const { properties, contracts, leads, agents, transactions, deals, tickets, appointments } = useCRM();

  // ---- Filtered data based on interactive filters ----
  const filteredData = useMemo(() => {
    const active = hasActiveFilters(filters);
    let fp = properties;
    let fc = contracts;
    let fl = leads;
    let ft = transactions;
    let fd = deals;

    if (active) {
      // Filter by property type
      if (filters.propertyTypes.length > 0) {
        fp = fp.filter((p) => filters.propertyTypes.includes(p.type));
        const filteredPropIds = new Set(fp.map((p) => p.id));
        fc = fc.filter((c) => filteredPropIds.has(c.property_id || ''));
      }

      // Filter by agent
      if (filters.agentIds.length > 0) {
        const agentSet = new Set(filters.agentIds);
        fl = fl.filter((l) => l.agentId && agentSet.has(l.agentId));
        // Distribute deals/transactions proportionally to selected agents
        const agentIndices = agents.map((a, i) => agentSet.has(a.id) ? i : -1).filter((i) => i >= 0);
        fd = fd.filter((_, i) => agentIndices.includes(i % agents.length));
      }

      // Filter by date range
      if (filters.dateFrom) {
        const from = new Date(filters.dateFrom);
        fl = fl.filter((l) => new Date(l.date) >= from);
        ft = ft.filter((t) => new Date(t.date) >= from);
        fc = fc.filter((c) => new Date(c.start_date) >= from);
      }
      if (filters.dateTo) {
        const to = new Date(filters.dateTo);
        to.setHours(23, 59, 59, 999);
        fl = fl.filter((l) => new Date(l.date) <= to);
        ft = ft.filter((t) => new Date(t.date) <= to);
        fc = fc.filter((c) => new Date(c.start_date) <= to);
      }
    }

    return { properties: fp, contracts: fc, leads: fl, transactions: ft, deals: fd };
  }, [properties, contracts, leads, transactions, deals, agents, filters]);

  // Available property types for filter dropdown
  const availablePropertyTypes = useMemo(
    () => [...new Set(properties.map((p) => p.type))].sort(),
    [properties]
  );

  // ---- Helper to compute analytics from given data slices ----
  const computeAnalytics = useCallback(
    (
      props: typeof properties,
      contr: typeof contracts,
      lds: typeof leads,
      txns: typeof transactions,
      dls: typeof deals
    ) => {
      const totalProperties = props.length;
      const propertiesByStatus = props.reduce<Record<string, number>>((acc, p) => {
        acc[p.status] = (acc[p.status] || 0) + 1;
        return acc;
      }, {});
      const propertiesByType = props.reduce<Record<string, number>>((acc, p) => {
        acc[p.type] = (acc[p.type] || 0) + 1;
        return acc;
      }, {});
      const portfolioValue = props.reduce((s, p) => s + p.price, 0);
      const avgPropertyPrice = totalProperties > 0 ? portfolioValue / totalProperties : 0;

      const activeContracts = contr.filter((c) => c.status === ContractStatus.ACTIVE);
      const salesContracts = contr.filter((c) => c.type === "venda");
      const rentalContracts = contr.filter((c) => c.type === "locacao");
      const totalSalesValue = salesContracts.reduce((s, c) => s + (c.value || 0), 0);
      const totalRentalValue = rentalContracts.reduce((s, c) => s + (c.value || 0), 0);
      const totalCommissions = contr.reduce((s, c) => s + ((c.value || 0) * (c.commission_pct || 0)) / 100, 0);

      const totalLeads = lds.length;
      const leadsByStatus = lds.reduce<Record<string, number>>((acc, l) => {
        acc[l.status] = (acc[l.status] || 0) + 1;
        return acc;
      }, {});
      const convertedLeads = leadsByStatus["Convertido"] || 0;
      const lostLeads = leadsByStatus["Perdido"] || 0;
      const conversionRate = totalLeads > 0 ? (convertedLeads / totalLeads) * 100 : 0;

      const revenue = txns.filter((t) => t.type === "receita");
      const expenses = txns.filter((t) => t.type === "despesa");
      const repasses = txns.filter((t) => t.type === "repasse");
      const totalRevenue = revenue.reduce((s, t) => s + t.value, 0);
      const totalExpenses = expenses.reduce((s, t) => s + t.value, 0);
      const totalRepasses = repasses.reduce((s, t) => s + t.value, 0);
      const paidRevenue = revenue.filter((t) => t.status === "Pago").reduce((s, t) => s + t.value, 0);
      const pendingRevenue = revenue.filter((t) => t.status === "Pendente").reduce((s, t) => s + t.value, 0);
      const overdueRevenue = revenue.filter((t) => t.status === "Em Atraso").reduce((s, t) => s + t.value, 0);

      const totalDeals = dls.length;
      const pipelineValue = dls.reduce((s, d) => s + d.value, 0);
      const dealsByStage = dls.reduce<Record<string, { count: number; value: number }>>((acc, d) => {
        if (!acc[d.stage]) acc[d.stage] = { count: 0, value: 0 };
        acc[d.stage].count++;
        acc[d.stage].value += d.value;
        return acc;
      }, {});

      const openTickets = tickets.filter((t) => t.status !== "Concluído").length;
      const highPriorityTickets = tickets.filter((t) => t.priority === "Alta").length;

      const totalAppointments = appointments.length;
      const completedAppointments = appointments.filter((a) => a.status === "Concluido").length;
      const cancelledAppointments = appointments.filter((a) => a.status === "Cancelado").length;

      const agentPerformance = agents.map((agent) => {
        const agentDeals = dls.filter((_, i) => i % agents.length === agents.indexOf(agent));
        const agentLeads = lds.filter((_, i) => i % agents.length === agents.indexOf(agent));
        const agentAppointments = appointments.filter((a) => a.agentId === agent.id);
        return {
          id: agent.id,
          name: agent.name,
          role: agent.role,
          deals: agentDeals.length,
          dealsValue: agentDeals.reduce((s, d) => s + d.value, 0),
          leads: agentLeads.length,
          convertedLeads: agentLeads.filter((l) => l.status === "Convertido").length,
          appointments: agentAppointments.length,
          completedAppointments: agentAppointments.filter((a) => a.status === "Concluido").length,
          conversionRate:
            agentLeads.length > 0
              ? (agentLeads.filter((l) => l.status === "Convertido").length / agentLeads.length) * 100
              : 0,
          avgResponseTime: null as number | null,
          satisfaction: null as string | null,
        };
      });

      return {
        totalProperties,
        propertiesByStatus,
        propertiesByType,
        portfolioValue,
        avgPropertyPrice,
        activeContracts: activeContracts.length,
        salesContracts: salesContracts.length,
        rentalContracts: rentalContracts.length,
        totalSalesValue,
        totalRentalValue,
        totalCommissions,
        totalLeads,
        leadsByStatus,
        convertedLeads,
        lostLeads,
        conversionRate,
        totalRevenue,
        totalExpenses,
        totalRepasses,
        paidRevenue,
        pendingRevenue,
        overdueRevenue,
        totalDeals,
        pipelineValue,
        dealsByStage,
        openTickets,
        highPriorityTickets,
        totalAppointments,
        completedAppointments,
        cancelledAppointments,
        agentPerformance,
      };
    },
    [agents, tickets, appointments]
  );

  // ---- Derived analytics data (filtered) ----
  const analytics = useMemo(
    () =>
      computeAnalytics(
        filteredData.properties,
        filteredData.contracts,
        filteredData.leads,
        filteredData.transactions,
        filteredData.deals
      ),
    [filteredData, computeAnalytics]
  );

  // ---- Previous period comparison data (offset date range backward by same duration) ----
  const prevAnalytics = useMemo(() => {
    // Determine the current filter date boundaries
    const now = new Date();
    let fromDate: Date;
    let toDate: Date = filters.dateTo ? new Date(filters.dateTo) : now;

    if (filters.dateFrom) {
      fromDate = new Date(filters.dateFrom);
    } else {
      // Fallback: use the selected period to infer a range
      const periodDays: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90, "12m": 365, "ytd": Math.floor((now.getTime() - new Date(now.getFullYear(), 0, 1).getTime()) / 86400000) };
      fromDate = new Date(toDate.getTime() - (periodDays[period] || 365) * 86400000);
    }

    const durationMs = toDate.getTime() - fromDate.getTime();
    const prevTo = new Date(fromDate.getTime() - 1); // day before current range starts
    const prevFrom = new Date(prevTo.getTime() - durationMs);

    // Filter data for previous period
    const prevProps = properties.filter((p) => {
      // Properties don't have a date, keep all (portfolio doesn't change by period)
      return true;
    });
    const prevContracts = contracts.filter((c) => {
      const d = new Date(c.start_date);
      return d >= prevFrom && d <= prevTo;
    });
    const prevLeads = leads.filter((l) => {
      const d = new Date(l.date);
      return d >= prevFrom && d <= prevTo;
    });
    const prevTxns = transactions.filter((t) => {
      const d = new Date(t.date);
      return d >= prevFrom && d <= prevTo;
    });
    const prevDeals = deals.filter((d) => {
      const dt = new Date(d.date);
      return dt >= prevFrom && dt <= prevTo;
    });

    const prev = computeAnalytics(prevProps, prevContracts, prevLeads, prevTxns, prevDeals);
    return {
      portfolioValue: prev.portfolioValue,
      totalRevenue: prev.totalRevenue,
      totalExpenses: prev.totalExpenses,
      totalLeads: prev.totalLeads,
      conversionRate: prev.conversionRate,
      pipelineValue: prev.pipelineValue,
      totalSalesValue: prev.totalSalesValue,
      totalRentalValue: prev.totalRentalValue,
      totalCommissions: prev.totalCommissions,
      paidRevenue: prev.paidRevenue,
      pendingRevenue: prev.pendingRevenue,
      overdueRevenue: prev.overdueRevenue,
      totalRepasses: prev.totalRepasses,
      convertedLeads: prev.convertedLeads,
      lostLeads: prev.lostLeads,
      totalDeals: prev.totalDeals,
    };
  }, [properties, contracts, leads, transactions, deals, filters, period, computeAnalytics]);

  // ---- Chart data generators ----
  const monthlyRevenueData = useMemo(() => {
    const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
    const grouped: Record<string, { receita: number; despesa: number }> = {};

    for (const t of filteredData.transactions) {
      const d = new Date(t.date);
      const key = months[d.getMonth()];
      if (!grouped[key]) grouped[key] = { receita: 0, despesa: 0 };
      if (t.type === "receita") grouped[key].receita += t.value;
      if (t.type === "despesa") grouped[key].despesa += t.value;
    }

    return months.map((m) => ({
      month: m,
      receita: grouped[m]?.receita || 0,
      despesa: grouped[m]?.despesa || 0,
      lucro: (grouped[m]?.receita || 0) - (grouped[m]?.despesa || 0),
    }));
  }, [filteredData.transactions]);

  const leadFunnelData = useMemo(() => {
    const stages = [
      { name: "Novo", value: analytics.leadsByStatus["Novo"] || 0, fill: COLORS.indigo },
      { name: "Em Atendimento", value: analytics.leadsByStatus["Em Atendimento"] || 0, fill: COLORS.sky },
      { name: "Qualificado", value: analytics.leadsByStatus["Qualificado"] || 0, fill: COLORS.teal },
      { name: "Visita Agendada", value: analytics.leadsByStatus["Visita Agendada"] || 0, fill: COLORS.emerald },
      { name: "Em Negociacao", value: analytics.leadsByStatus["Em Negociação"] || 0, fill: COLORS.amber },
      { name: "Proposta Enviada", value: analytics.leadsByStatus["Proposta Enviada"] || 0, fill: COLORS.orange },
      { name: "Convertido", value: analytics.leadsByStatus["Convertido"] || 0, fill: COLORS.violet },
    ];
    return stages.filter((s) => s.value > 0);
  }, [analytics.leadsByStatus]);

  const dealsPipelineData = useMemo(() => {
    const stages: Array<{ stage: string; qtd: number; valor: number }> = [];
    const order = ["Em Negociação", "Proposta", "Análise", "Contrato", "Concluído"];
    order.forEach((stage) => {
      const d = analytics.dealsByStage[stage];
      stages.push({ stage, qtd: d?.count || 0, valor: d?.value || 0 });
    });
    return stages;
  }, [analytics.dealsByStage]);

  const propertyTypeData = useMemo(() => {
    return Object.entries(analytics.propertiesByType).map(([name, value]) => ({ name, value }));
  }, [analytics.propertiesByType]);

  const propertyStatusData = useMemo(() => {
    return Object.entries(analytics.propertiesByStatus).map(([name, value]) => ({ name, value }));
  }, [analytics.propertiesByStatus]);

  const revenueByStatusData = useMemo(() => [
    { name: "Pago", value: analytics.paidRevenue, fill: COLORS.emerald },
    { name: "Pendente", value: analytics.pendingRevenue, fill: COLORS.amber },
    { name: "Em Atraso", value: analytics.overdueRevenue, fill: COLORS.rose },
  ], [analytics]);

  const agentRadarData = useMemo(() => {
    return analytics.agentPerformance.map((a) => ({
      name: a.name.split(" ")[0],
      negocios: a.deals * 20,
      leads: a.leads * 15,
      conversao: a.conversionRate,
      agendamentos: a.appointments * 10,
      satisfacao: 0,
    }));
  }, [analytics.agentPerformance]);

  // Monthly sales from deals data
  const monthlySalesData = useMemo(() => {
    const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
    const grouped: Record<string, { vendas: number; locacoes: number; valorVendas: number; valorLocacoes: number }> = {};

    for (const deal of filteredData.deals) {
      const d = new Date(deal.date);
      const key = months[d.getMonth()];
      if (!grouped[key]) grouped[key] = { vendas: 0, locacoes: 0, valorVendas: 0, valorLocacoes: 0 };
      if (deal.type === "Venda") {
        grouped[key].vendas++;
        grouped[key].valorVendas += deal.value;
      } else {
        grouped[key].locacoes++;
        grouped[key].valorLocacoes += deal.value;
      }
    }

    return months.map((m) => ({
      month: m,
      vendas: grouped[m]?.vendas || 0,
      locacoes: grouped[m]?.locacoes || 0,
      valorVendas: grouped[m]?.valorVendas || 0,
      valorLocacoes: grouped[m]?.valorLocacoes || 0,
    }));
  }, [filteredData.deals]);

  // Lead source from leads data
  const leadSourceData = useMemo(() => {
    const grouped: Record<string, number> = {};
    for (const lead of filteredData.leads) {
      const source = lead.source || "Outros";
      grouped[source] = (grouped[source] || 0) + 1;
    }
    return Object.entries(grouped)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [filteredData.leads]);

  // Cash flow from transactions data
  const cashFlowData = useMemo(() => {
    const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
    const grouped: Record<string, { entradas: number; saidas: number }> = {};

    for (const t of filteredData.transactions) {
      const d = new Date(t.date);
      const key = months[d.getMonth()];
      if (!grouped[key]) grouped[key] = { entradas: 0, saidas: 0 };
      if (t.type === "receita") grouped[key].entradas += t.value;
      if (t.type === "despesa") grouped[key].saidas += t.value;
    }

    return months.map((m) => ({
      month: m,
      entradas: grouped[m]?.entradas || 0,
      saidas: grouped[m]?.saidas || 0,
      saldo: (grouped[m]?.entradas || 0) - (grouped[m]?.saidas || 0),
    }));
  }, [filteredData.transactions]);

  // ---- Drill-down handlers ----
  const handleDrillDownLeadStatus = useCallback(
    (status: string) => {
      const matched = filteredData.leads.filter((l) => l.status === status);
      setDrillDown({
        title: `Leads: ${status}`,
        subtitle: `${matched.length} lead${matched.length !== 1 ? "s" : ""} neste status`,
        summary: [
          { label: "Quantidade", value: String(matched.length) },
          {
            label: "Orcamento medio",
            value: currency(matched.length > 0 ? matched.reduce((s, l) => s + l.budget, 0) / matched.length : 0),
          },
        ],
        records: matched.map((l) => ({
          id: l.id,
          label: l.name,
          sublabel: l.property,
          value: currency(l.budget),
          status: l.status,
          statusColor: "bg-indigo-50 text-indigo-700 border-indigo-200",
        })),
      });
    },
    [filteredData.leads]
  );

  const handleDrillDownDealStage = useCallback(
    (stage: string) => {
      const matched = filteredData.deals.filter((d) => d.stage === stage);
      setDrillDown({
        title: `Negocios: ${stage}`,
        subtitle: `${matched.length} negocio${matched.length !== 1 ? "s" : ""} nesta etapa`,
        summary: [
          { label: "Quantidade", value: String(matched.length) },
          { label: "Valor Total", value: currency(matched.reduce((s, d) => s + d.value, 0)) },
        ],
        records: matched.map((d) => ({
          id: d.id,
          label: d.client,
          sublabel: `${d.property} - ${d.type}`,
          value: currency(d.value),
          status: d.stage,
          statusColor: "bg-violet-50 text-violet-700 border-violet-200",
        })),
      });
    },
    [filteredData.deals]
  );

  const handleDrillDownPropertyType = useCallback(
    (type: string) => {
      const matched = filteredData.properties.filter((p) => p.type === type);
      setDrillDown({
        title: `Imoveis: ${type}`,
        subtitle: `${matched.length} imovel(is)`,
        summary: [
          { label: "Quantidade", value: String(matched.length) },
          { label: "Valor Total", value: currency(matched.reduce((s, p) => s + p.price, 0)) },
        ],
        records: matched.map((p) => ({
          id: p.id,
          label: p.title,
          sublabel: formatPropertyAddress(p.address),
          value: currency(p.price),
          status: p.status,
          statusColor: "bg-emerald-50 text-emerald-700 border-emerald-200",
        })),
      });
    },
    [filteredData.properties]
  );

  const handleDrillDownRevenueStatus = useCallback(
    (status: string) => {
      const matched = filteredData.transactions.filter(
        (t) => t.type === "receita" && t.status === status
      );
      setDrillDown({
        title: `Receitas: ${status}`,
        subtitle: `${matched.length} transacao(oes)`,
        summary: [
          { label: "Quantidade", value: String(matched.length) },
          { label: "Valor Total", value: currency(matched.reduce((s, t) => s + t.value, 0)) },
        ],
        records: matched.map((t) => ({
          id: t.id,
          label: t.description,
          sublabel: `${t.date} - Contrato ${t.contractId}`,
          value: currency(t.value),
          status: t.status,
          statusColor:
            t.status === "Pago"
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : t.status === "Em Atraso"
              ? "bg-rose-50 text-rose-700 border-rose-200"
              : "bg-amber-50 text-amber-700 border-amber-200",
        })),
      });
    },
    [filteredData.transactions]
  );

  const handleExportOverview = useCallback(() => {
    setExportConfig({
      title: "Relatorio Geral - CRM Imobiliario",
      subtitle: `Periodo: ${PERIODS.find((p) => p.value === period)?.label}`,
      columns: [
        { key: "metrica", label: "Metrica" },
        { key: "valor", label: "Valor" },
      ],
      data: [
        { metrica: "Total de Imoveis", valor: analytics.totalProperties },
        { metrica: "Valor do Portfolio", valor: currency(analytics.portfolioValue) },
        { metrica: "Contratos Ativos", valor: analytics.activeContracts },
        { metrica: "Total de Leads", valor: analytics.totalLeads },
        { metrica: "Taxa de Conversao", valor: pct(analytics.conversionRate) },
        { metrica: "Receita Total", valor: currency(analytics.totalRevenue) },
        { metrica: "Despesas Totais", valor: currency(analytics.totalExpenses) },
        { metrica: "Negocios no Pipeline", valor: analytics.totalDeals },
        { metrica: "Valor do Pipeline", valor: currency(analytics.pipelineValue) },
        { metrica: "Comissoes Geradas", valor: currency(analytics.totalCommissions) },
      ],
    });
  }, [analytics, period]);

  const handleExportLeads = useCallback(() => {
    setExportConfig({
      title: "Relatorio de Leads",
      subtitle: "Distribuicao por status e fonte",
      columns: [
        { key: "id", label: "ID" },
        { key: "name", label: "Nome" },
        { key: "property", label: "Interesse" },
        { key: "budget", label: "Orcamento", format: (v: number) => currency(v) },
        { key: "status", label: "Status" },
      ],
      data: leads.map((l) => ({
        id: l.id,
        name: l.name,
        property: l.property,
        budget: l.budget,
        status: l.status,
      })),
    });
  }, [leads]);

  const handleExportFinance = useCallback(() => {
    setExportConfig({
      title: "Relatorio Financeiro",
      subtitle: "Transacoes consolidadas",
      columns: [
        { key: "id", label: "ID" },
        { key: "description", label: "Descricao" },
        { key: "type", label: "Tipo" },
        { key: "value", label: "Valor", format: (v: number) => currency(v) },
        { key: "status", label: "Status" },
        { key: "date", label: "Data" },
      ],
      data: transactions.map((t) => ({
        id: t.id,
        description: t.description,
        type: t.type === "receita" ? "Receita" : t.type === "despesa" ? "Despesa" : t.type === "repasse" ? "Repasse" : "Comissao",
        value: t.value,
        status: t.status,
        date: t.date,
      })),
      dateKey: "date",
    });
  }, [transactions]);

  const handleExportAgents = useCallback(() => {
    setExportConfig({
      title: "Relatorio de Desempenho de Agentes",
      columns: [
        { key: "name", label: "Agente" },
        { key: "role", label: "Funcao" },
        { key: "deals", label: "Negocios" },
        { key: "dealsValue", label: "Valor Negocios", format: (v: number) => currency(v) },
        { key: "leads", label: "Leads" },
        { key: "conversionRate", label: "Conversao", format: (v: number) => pct(v) },
        { key: "appointments", label: "Agendamentos" },
      ],
      data: analytics.agentPerformance,
    });
  }, [analytics.agentPerformance]);

  return (
    <div className="flex flex-col h-full bg-slate-50/50 dark:bg-slate-900 font-sans overflow-hidden">
      {/* Header */}
      <div className="flex-none px-6 lg:px-8 py-5 border-b border-slate-200 bg-white sticky top-0 z-20">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Relatorios</h1>
              <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-full border border-indigo-100">
                2026
              </span>
            </div>
            <p className="text-sm text-slate-500">
              Analises, metricas e relatorios consolidados do CRM imobiliario
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Comparison toggle */}
            <button
              onClick={() => setShowComparison((c) => !c)}
              className={clsx(
                "flex items-center gap-2 px-3 py-2.5 border rounded-xl text-sm font-bold transition-colors",
                showComparison
                  ? "bg-violet-50 border-violet-200 text-violet-700"
                  : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              )}
              title="Comparativo entre periodos"
            >
              <GitCompareArrows className="w-4 h-4" />
              <span className="hidden sm:inline">Comparar</span>
            </button>

            {/* Period selector */}
            <div className="relative">
              <button
                onClick={() => setShowPeriod((p) => !p)}
                className="flex items-center gap-2 px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Calendar className="w-4 h-4 text-slate-400" />
                {PERIODS.find((p) => p.value === period)?.label}
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>
              <AnimatePresence>
                {showPeriod && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className="absolute right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg py-1 min-w-[140px] z-50"
                  >
                    {PERIODS.map((p) => (
                      <button
                        key={p.value}
                        onClick={() => { setPeriod(p.value); setShowPeriod(false); }}
                        className={clsx(
                          "w-full px-4 py-2 text-left text-sm hover:bg-slate-50 transition-colors",
                          period === p.value ? "text-indigo-600 font-bold bg-indigo-50/50" : "text-slate-700"
                        )}
                      >
                        {p.label}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              onClick={() => {
                if (activeTab === "overview") handleExportOverview();
                else if (activeTab === "leads") handleExportLeads();
                else if (activeTab === "finance") handleExportFinance();
                else if (activeTab === "performance") handleExportAgents();
                else toast.info("Exportacao disponivel nas demais abas");
              }}
              className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 text-white text-sm font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Exportar</span>
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="mt-4 -mb-[1px] flex gap-1 overflow-x-auto scrollbar-hide">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={clsx(
                  "flex items-center gap-2 px-4 py-2.5 text-sm font-bold rounded-t-xl border border-b-0 whitespace-nowrap transition-colors",
                  active
                    ? "bg-white text-indigo-600 border-slate-200"
                    : "bg-transparent text-slate-500 border-transparent hover:text-slate-700 hover:bg-slate-50"
                )}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto">
        <div className="px-6 lg:px-8 pt-5">
          <ReportFilters
            agents={agents}
            propertyTypes={availablePropertyTypes}
            filters={filters}
            onChange={setFilters}
            onReset={() => setFilters(EMPTY_FILTERS)}
          />
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeTab}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="p-6 lg:p-8"
            style={{ minWidth: 0 }}
          >
            {activeTab === "overview" && (
              <OverviewTab
                analytics={analytics}
                prevAnalytics={prevAnalytics}
                showComparison={showComparison}
                monthlyRevenueData={monthlyRevenueData}
                dealsPipelineData={dealsPipelineData}
                propertyTypeData={propertyTypeData}
                leadFunnelData={leadFunnelData}
                onDrillDownLeadStatus={handleDrillDownLeadStatus}
                onDrillDownDealStage={handleDrillDownDealStage}
                onDrillDownPropertyType={handleDrillDownPropertyType}
              />
            )}
            {activeTab === "sales" && (
              <SalesTab
                analytics={analytics}
                prevAnalytics={prevAnalytics}
                showComparison={showComparison}
                monthlySalesData={monthlySalesData}
                propertyStatusData={propertyStatusData}
                propertyTypeData={propertyTypeData}
              />
            )}
            {activeTab === "leads" && (
              <LeadsTab
                analytics={analytics}
                prevAnalytics={prevAnalytics}
                showComparison={showComparison}
                leadFunnelData={leadFunnelData}
                leadSourceData={leadSourceData}
                dealsPipelineData={dealsPipelineData}
                onDrillDownLeadStatus={handleDrillDownLeadStatus}
                onDrillDownDealStage={handleDrillDownDealStage}
              />
            )}
            {activeTab === "finance" && (
              <FinanceTab
                analytics={analytics}
                prevAnalytics={prevAnalytics}
                showComparison={showComparison}
                monthlyRevenueData={monthlyRevenueData}
                revenueByStatusData={revenueByStatusData}
                cashFlowData={cashFlowData}
                onDrillDownRevenueStatus={handleDrillDownRevenueStatus}
              />
            )}
            {activeTab === "performance" && <PerformanceTab analytics={analytics} agentRadarData={agentRadarData} />}
            {activeTab === "fiscal" && <FiscalTab />}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Drill-Down Panel */}
      <DrillDownPanel data={drillDown} onClose={() => setDrillDown(null)} />

      {/* Export Modal */}
      {exportConfig && (
        <ExportReportModal config={exportConfig} onClose={() => setExportConfig(null)} />
      )}
    </div>
  );
}

// ============================================================
// OVERVIEW TAB
// ============================================================
function OverviewTab({ analytics, prevAnalytics, showComparison, monthlyRevenueData, dealsPipelineData, propertyTypeData, leadFunnelData, onDrillDownLeadStatus, onDrillDownDealStage, onDrillDownPropertyType }: any) {
  const compChange = (cur: number, prev: number) => (prev !== 0 ? ((cur - prev) / prev) * 100 : 0);

  return (
    <div className="space-y-6">
      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <ReportKPICard
          label="Valor do Portfolio"
          value={currency(analytics.portfolioValue)}
          change={compChange(analytics.portfolioValue, prevAnalytics.portfolioValue)}
          changeLabel="vs. periodo anterior"
          icon={Building2}
          iconBg="bg-indigo-50"
          iconColor="text-indigo-600"
          delay={0}
          sparkData={[45, 52, 48, 61, 55, 70, 68, 82]}
        />
        <ReportKPICard
          label="Receita Total"
          value={currency(analytics.totalRevenue)}
          change={compChange(analytics.totalRevenue, prevAnalytics.totalRevenue)}
          changeLabel="vs. periodo anterior"
          icon={DollarSign}
          iconBg="bg-emerald-50"
          iconColor="text-emerald-600"
          delay={0.05}
          sparkData={[30, 42, 35, 55, 48, 62, 58, 72]}
        />
        <ReportKPICard
          label="Taxa de Conversao"
          value={pct(analytics.conversionRate)}
          change={compChange(analytics.conversionRate, prevAnalytics.conversionRate)}
          changeLabel="vs. periodo anterior"
          icon={Target}
          iconBg="bg-amber-50"
          iconColor="text-amber-600"
          delay={0.1}
          sparkData={[18, 22, 20, 15, 14, 16, 12, 14]}
        />
        <ReportKPICard
          label="Pipeline Ativo"
          value={currency(analytics.pipelineValue)}
          change={compChange(analytics.pipelineValue, prevAnalytics.pipelineValue)}
          changeLabel={`${analytics.totalDeals} negocios ativos`}
          icon={Activity}
          iconBg="bg-violet-50"
          iconColor="text-violet-600"
          delay={0.15}
          sparkData={[25, 32, 28, 40, 38, 52, 48, 60]}
        />
      </div>

      {/* Period Comparison Row */}
      {showComparison && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <ComparisonIndicator currentValue={analytics.portfolioValue} previousValue={prevAnalytics.portfolioValue} format={currency} label="Atual" previousLabel="Anterior" />
          <ComparisonIndicator currentValue={analytics.totalRevenue} previousValue={prevAnalytics.totalRevenue} format={currency} label="Receita Atual" previousLabel="Receita Ant." />
          <ComparisonIndicator currentValue={analytics.totalLeads} previousValue={prevAnalytics.totalLeads} format={(v) => String(v)} label="Leads Atual" previousLabel="Leads Ant." />
          <ComparisonIndicator currentValue={analytics.pipelineValue} previousValue={prevAnalytics.pipelineValue} format={currency} label="Pipeline Atual" previousLabel="Pipeline Ant." />
        </motion.div>
      )}

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ChartCard title="Receita Mensal" subtitle="Receitas vs despesas -- clique para detalhes" className="lg:col-span-2" delay={0.1}>
          <RC height={280}>
            <BarChart data={monthlyRevenueData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
              <Tooltip
                contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }}
                formatter={(value: number) => currency(value)}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="receita" name="Receita" fill={COLORS.indigo} radius={[4, 4, 0, 0]} className="cursor-pointer" />
              <Bar dataKey="despesa" name="Despesa" fill={COLORS.rose} radius={[4, 4, 0, 0]} className="cursor-pointer" />
            </BarChart>
          </RC>
        </ChartCard>

        <ChartCard title="Portfolio por Tipo" subtitle="Clique para detalhes" delay={0.15}>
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
              >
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

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Pipeline de Negocios" subtitle="Clique na barra para detalhes" delay={0.2}>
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
                formatter={(value: number, name: string) => [name === "valor" ? currency(value) : value, name === "valor" ? "Valor" : "Quantidade"]}
              />
              <Bar dataKey="qtd" name="Quantidade" fill={COLORS.indigo} radius={[0, 4, 4, 0]} />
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

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: "Imoveis", value: analytics.totalProperties, icon: Building2, color: "text-indigo-600", bg: "bg-indigo-50" },
          { label: "Contratos Ativos", value: analytics.activeContracts, icon: FileText, color: "text-emerald-600", bg: "bg-emerald-50" },
          { label: "Leads Ativos", value: analytics.totalLeads - analytics.convertedLeads - analytics.lostLeads, icon: Users, color: "text-sky-600", bg: "bg-sky-50" },
          { label: "OS Abertas", value: analytics.openTickets, icon: AlertCircle, color: "text-amber-600", bg: "bg-amber-50" },
          { label: "Compromissos", value: analytics.totalAppointments, icon: Clock, color: "text-violet-600", bg: "bg-violet-50" },
        ].map((item, i) => (
          <motion.div
            key={item.label}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 + i * 0.04 }}
            className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-3"
          >
            <div className={clsx("w-9 h-9 rounded-lg flex items-center justify-center", item.bg)}>
              <item.icon className={clsx("w-4.5 h-4.5", item.color)} />
            </div>
            <div>
              <p className="text-lg font-bold text-slate-900">{item.value}</p>
              <p className="text-[11px] text-slate-500">{item.label}</p>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

// ============================================================
// SALES TAB
// ============================================================
function SalesTab({ analytics, prevAnalytics, showComparison, monthlySalesData, propertyStatusData, propertyTypeData }: any) {
  const compChange = (cur: number, prev: number) => (prev !== 0 ? ((cur - prev) / prev) * 100 : 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <ReportKPICard label="Total Vendas" value={currency(analytics.totalSalesValue)} change={compChange(analytics.totalSalesValue, prevAnalytics.totalSalesValue)} icon={Home} iconBg="bg-indigo-50" iconColor="text-indigo-600" delay={0} sparkData={[20, 35, 28, 42, 55, 60, 72, 80]} />
        <ReportKPICard label="Total Locacoes (mensal)" value={currency(analytics.totalRentalValue)} change={compChange(analytics.totalRentalValue, prevAnalytics.totalRentalValue)} icon={Key} iconBg="bg-emerald-50" iconColor="text-emerald-600" delay={0.05} sparkData={[30, 32, 35, 33, 38, 40, 42, 45]} />
        <ReportKPICard label="Contratos de Venda" value={String(analytics.salesContracts)} change={10} icon={FileText} iconBg="bg-amber-50" iconColor="text-amber-600" delay={0.1} />
        <ReportKPICard label="Contratos de Locacao" value={String(analytics.rentalContracts)} change={20} icon={FileText} iconBg="bg-sky-50" iconColor="text-sky-600" delay={0.15} />
      </div>

      {showComparison && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <ComparisonIndicator currentValue={analytics.totalSalesValue} previousValue={prevAnalytics.totalSalesValue} format={currency} label="Vendas Atual" previousLabel="Vendas Ant." />
          <ComparisonIndicator currentValue={analytics.totalRentalValue} previousValue={prevAnalytics.totalRentalValue} format={currency} label="Locacoes Atual" previousLabel="Locacoes Ant." />
          <ComparisonIndicator currentValue={analytics.totalCommissions} previousValue={prevAnalytics.totalCommissions} format={currency} label="Comissoes Atual" previousLabel="Comissoes Ant." />
        </motion.div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ChartCard title="Vendas & Locacoes Mensais" subtitle="Quantidade de contratos por mes" className="lg:col-span-2" delay={0.1}>
          <RC height={300}>
            <AreaChart data={monthlySalesData}>
              <defs>
                <linearGradient id="gradVendas" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={COLORS.indigo} stopOpacity={0.3} />
                  <stop offset="100%" stopColor={COLORS.indigo} stopOpacity={0} />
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
              <Area type="monotone" dataKey="vendas" name="Vendas" stroke={COLORS.indigo} fill="url(#gradVendas)" strokeWidth={2} />
              <Area type="monotone" dataKey="locacoes" name="Locacoes" stroke={COLORS.emerald} fill="url(#gradLocacoes)" strokeWidth={2} />
            </AreaChart>
          </RC>
        </ChartCard>

        <ChartCard title="Imoveis por Status" subtitle="Distribuicao do portfolio" delay={0.15}>
          <RC height={300}>
            <RechartsPie>
              <Pie data={propertyStatusData} cx="50%" cy="50%" innerRadius={50} outerRadius={85} paddingAngle={2} dataKey="value">
                {propertyStatusData.map((_: any, i: number) => (
                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 10 }} />
            </RechartsPie>
          </RC>
        </ChartCard>
      </div>

      <ChartCard title="Valor por Tipo de Transacao" subtitle="Vendas vs locacoes - volume financeiro" delay={0.2}>
        <RC height={280}>
          <BarChart data={monthlySalesData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} tickFormatter={(v) => `${(v / 1000000).toFixed(1)}M`} />
            <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} formatter={(v: number) => currency(v)} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="valorVendas" name="Volume Vendas" fill={COLORS.indigo} radius={[4, 4, 0, 0]} />
            <Bar dataKey="valorLocacoes" name="Volume Locacoes" fill={COLORS.teal} radius={[4, 4, 0, 0]} />
          </BarChart>
        </RC>
      </ChartCard>

      {/* Comission KPI */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-violet-50 flex items-center justify-center">
            <Percent className="w-5 h-5 text-violet-600" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Comissoes Geradas</h3>
            <p className="text-[11px] text-slate-500">Total de comissoes sobre contratos ativos</p>
          </div>
        </div>
        <p className="text-3xl font-bold text-slate-900">{currency(analytics.totalCommissions)}</p>
        <div className="mt-3 h-2 bg-slate-100 rounded-full overflow-hidden">
          <div className="h-full bg-gradient-to-r from-violet-500 to-indigo-500 rounded-full" style={{ width: "72%" }} />
        </div>
        <p className="text-xs text-slate-500 mt-2">72% da meta trimestral atingida</p>
      </div>
    </div>
  );
}

// ============================================================
// LEADS TAB
// ============================================================
function LeadsTab({ analytics, prevAnalytics, showComparison, leadFunnelData, leadSourceData, dealsPipelineData, onDrillDownLeadStatus, onDrillDownDealStage }: any) {
  const compChange = (cur: number, prev: number) => (prev !== 0 ? ((cur - prev) / prev) * 100 : 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <ReportKPICard label="Total de Leads" value={String(analytics.totalLeads)} change={compChange(analytics.totalLeads, prevAnalytics.totalLeads)} icon={Users} iconBg="bg-indigo-50" iconColor="text-indigo-600" delay={0} sparkData={[5, 8, 6, 10, 9, 12, 11, 14]} />
        <ReportKPICard label="Taxa de Conversao" value={pct(analytics.conversionRate)} change={compChange(analytics.conversionRate, prevAnalytics.conversionRate)} icon={Target} iconBg="bg-emerald-50" iconColor="text-emerald-600" delay={0.05} sparkData={[18, 22, 20, 15, 14, 16, 12, 14]} />
        <ReportKPICard label="Leads Convertidos" value={String(analytics.convertedLeads)} change={compChange(analytics.convertedLeads, prevAnalytics.convertedLeads)} icon={CheckCircle2} iconBg="bg-teal-50" iconColor="text-teal-600" delay={0.1} />
        <ReportKPICard label="Leads Perdidos" value={String(analytics.lostLeads)} change={compChange(analytics.lostLeads, prevAnalytics.lostLeads)} icon={XCircle} iconBg="bg-rose-50" iconColor="text-rose-600" delay={0.15} />
      </div>

      {showComparison && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <ComparisonIndicator currentValue={analytics.totalLeads} previousValue={prevAnalytics.totalLeads} format={(v) => String(v)} label="Leads Atual" previousLabel="Leads Ant." />
          <ComparisonIndicator currentValue={analytics.convertedLeads} previousValue={prevAnalytics.convertedLeads} format={(v) => String(v)} label="Convertidos" previousLabel="Conv. Ant." />
          <ComparisonIndicator currentValue={analytics.lostLeads} previousValue={prevAnalytics.lostLeads} format={(v) => String(v)} label="Perdidos" previousLabel="Perd. Ant." />
          <ComparisonIndicator currentValue={analytics.totalDeals} previousValue={prevAnalytics.totalDeals} format={(v) => String(v)} label="Negocios" previousLabel="Neg. Ant." />
        </motion.div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Funil de Conversao" subtitle="Clique na barra para detalhes" delay={0.1}>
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

        <ChartCard title="Origem dos Leads" subtitle="Distribuicao por canal de captacao" delay={0.15}>
          <RC height={300}>
            <RechartsPie>
              <Pie data={leadSourceData} cx="50%" cy="50%" innerRadius={60} outerRadius={95} paddingAngle={3} dataKey="value" label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}>
                {leadSourceData.map((_: any, i: number) => (
                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
              </Pie>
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
            <XAxis type="number" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
            <YAxis dataKey="stage" type="category" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} width={110} />
            <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} formatter={(v: number, name: string) => [name === "valor" ? currency(v) : v, name === "valor" ? "Valor" : "Quantidade"]} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="qtd" name="Quantidade" fill={COLORS.indigo} radius={[0, 4, 4, 0]} />
            <Bar dataKey="valor" name="Valor" fill={COLORS.emerald} radius={[0, 4, 4, 0]} />
          </BarChart>
        </RC>
      </ChartCard>

      {/* Lead Status Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-900">Detalhamento por Status</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100">
                <th className="text-left px-5 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Status</th>
                <th className="text-right px-5 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Quantidade</th>
                <th className="text-right px-5 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">% do Total</th>
                <th className="px-5 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Distribuicao</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(analytics.leadsByStatus).map(([status, count]: [string, any]) => {
                const pctVal = analytics.totalLeads > 0 ? (count / analytics.totalLeads) * 100 : 0;
                return (
                  <tr key={status} className="border-b border-slate-50 hover:bg-slate-50/50 transition-colors">
                    <td className="px-5 py-3 font-bold text-slate-900">{status}</td>
                    <td className="px-5 py-3 text-right text-slate-700">{count}</td>
                    <td className="px-5 py-3 text-right text-slate-700">{pctVal.toFixed(1)}%</td>
                    <td className="px-5 py-3">
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden max-w-[200px]">
                        <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${pctVal}%` }} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// FINANCE TAB
// ============================================================
function FinanceTab({ analytics, prevAnalytics, showComparison, monthlyRevenueData, revenueByStatusData, cashFlowData, onDrillDownRevenueStatus }: any) {
  const compChange = (cur: number, prev: number) => (prev !== 0 ? ((cur - prev) / prev) * 100 : 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <ReportKPICard label="Receita Total" value={currency(analytics.totalRevenue)} change={compChange(analytics.totalRevenue, prevAnalytics.totalRevenue)} icon={ArrowUpRight} iconBg="bg-emerald-50" iconColor="text-emerald-600" delay={0} sparkData={[30, 42, 35, 55, 48, 62, 58, 72]} />
        <ReportKPICard label="Despesas Totais" value={currency(analytics.totalExpenses)} change={compChange(analytics.totalExpenses, prevAnalytics.totalExpenses)} icon={ArrowDownRight} iconBg="bg-rose-50" iconColor="text-rose-600" delay={0.05} sparkData={[10, 12, 15, 11, 18, 14, 16, 15]} />
        <ReportKPICard label="Repasses" value={currency(analytics.totalRepasses)} change={compChange(analytics.totalRepasses, prevAnalytics.totalRepasses)} icon={Wallet} iconBg="bg-amber-50" iconColor="text-amber-600" delay={0.1} />
        <ReportKPICard label="Inadimplencia" value={currency(analytics.overdueRevenue)} change={compChange(analytics.overdueRevenue, prevAnalytics.overdueRevenue)} icon={AlertCircle} iconBg="bg-rose-50" iconColor="text-rose-600" delay={0.15} />
      </div>

      {showComparison && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <ComparisonIndicator currentValue={analytics.totalRevenue} previousValue={prevAnalytics.totalRevenue} format={currency} label="Receita Atual" previousLabel="Receita Ant." />
          <ComparisonIndicator currentValue={analytics.totalExpenses} previousValue={prevAnalytics.totalExpenses} format={currency} label="Despesas Atual" previousLabel="Despesas Ant." />
          <ComparisonIndicator currentValue={analytics.paidRevenue} previousValue={prevAnalytics.paidRevenue} format={currency} label="Recebido" previousLabel="Receb. Ant." />
          <ComparisonIndicator currentValue={analytics.overdueRevenue} previousValue={prevAnalytics.overdueRevenue} format={currency} label="Inadimplencia" previousLabel="Inadimp. Ant." />
        </motion.div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ChartCard title="Fluxo de Caixa" subtitle="Entradas, saidas e saldo" className="lg:col-span-2" delay={0.1}>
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
              <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} formatter={(v: number) => currency(v)} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Area type="monotone" dataKey="entradas" name="Entradas" stroke={COLORS.emerald} fill="url(#gradEntrada)" strokeWidth={2} />
              <Area type="monotone" dataKey="saidas" name="Saidas" stroke={COLORS.rose} fill="url(#gradSaida)" strokeWidth={2} />
              <Line type="monotone" dataKey="saldo" name="Saldo" stroke={COLORS.indigo} strokeWidth={2.5} strokeDasharray="6 3" dot={{ r: 3, fill: COLORS.indigo }} />
            </AreaChart>
          </RC>
        </ChartCard>

        <ChartCard title="Receitas por Status" subtitle="Clique para detalhes" delay={0.15}>
          <RC height={300}>
            <RechartsPie>
              <Pie
                data={revenueByStatusData}
                cx="50%"
                cy="50%"
                innerRadius={55}
                outerRadius={90}
                paddingAngle={4}
                dataKey="value"
                label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                onClick={(entry: any) => onDrillDownRevenueStatus(entry.name)}
                className="cursor-pointer"
              >
                {revenueByStatusData.map((entry: any, i: number) => (
                  <Cell key={i} fill={entry.fill} />
                ))}
              </Pie>
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} formatter={(v: number) => currency(v)} />
            </RechartsPie>
          </RC>
        </ChartCard>
      </div>

      <ChartCard title="Receita vs Despesa Mensal" subtitle="Evolucao ao longo do ano" delay={0.2}>
        <RC height={280}>
          <LineChart data={monthlyRevenueData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
            <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} formatter={(v: number) => currency(v)} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Line type="monotone" dataKey="receita" name="Receita" stroke={COLORS.emerald} strokeWidth={2.5} dot={{ r: 3 }} />
            <Line type="monotone" dataKey="despesa" name="Despesa" stroke={COLORS.rose} strokeWidth={2.5} dot={{ r: 3 }} />
            <Line type="monotone" dataKey="lucro" name="Lucro" stroke={COLORS.indigo} strokeWidth={2.5} dot={{ r: 3 }} />
          </LineChart>
        </RC>
      </ChartCard>

      {/* Financial Summary Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">Resumo Financeiro</h3>
        </div>
        <div className="p-5 grid grid-cols-1 sm:grid-cols-3 gap-6">
          {[
            { label: "Receita Recebida", value: analytics.paidRevenue, color: "text-emerald-600", bg: "bg-emerald-50", icon: CheckCircle2 },
            { label: "A Receber (Pendente)", value: analytics.pendingRevenue, color: "text-amber-600", bg: "bg-amber-50", icon: Clock },
            { label: "Em Atraso", value: analytics.overdueRevenue, color: "text-rose-600", bg: "bg-rose-50", icon: AlertCircle },
          ].map((item) => (
            <div key={item.label} className="flex items-center gap-4">
              <div className={clsx("w-12 h-12 rounded-xl flex items-center justify-center", item.bg)}>
                <item.icon className={clsx("w-6 h-6", item.color)} />
              </div>
              <div>
                <p className={clsx("text-xl font-bold", item.color)}>{currency(item.value)}</p>
                <p className="text-xs text-slate-500">{item.label}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================
// PERFORMANCE TAB
// ============================================================
function PerformanceTab({ analytics, agentRadarData }: any) {
  return (
    <div className="space-y-6">
      {/* Agent Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {analytics.agentPerformance.map((agent: any, i: number) => (
          <motion.div
            key={agent.id}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.08 }}
            className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-11 h-11 rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center text-white font-bold text-sm">
                {agent.name.split(" ").map((n: string) => n[0]).join("").slice(0, 2)}
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">{agent.name}</h3>
                <p className="text-[11px] text-slate-500">{agent.role}</p>
              </div>
              {i === 0 && (
                <span className="ml-auto px-2 py-1 bg-amber-50 text-amber-700 text-[10px] font-bold rounded-full border border-amber-200 flex items-center gap-1">
                  <Star className="w-3 h-3" /> Top
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[
                { label: "Negocios", value: agent.deals, icon: Briefcase },
                { label: "Leads", value: agent.leads, icon: Users },
                { label: "Conversao", value: pct(agent.conversionRate), icon: Target },
                { label: "Agendamentos", value: agent.appointments, icon: Calendar },
              ].map((metric) => (
                <div key={metric.label} className="bg-slate-50 rounded-lg p-2.5 flex items-center gap-2">
                  <metric.icon className="w-3.5 h-3.5 text-slate-400" />
                  <div>
                    <p className="text-xs font-bold text-slate-900">{metric.value}</p>
                    <p className="text-[10px] text-slate-500">{metric.label}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-between text-xs">
              <span className="text-slate-500">Tempo medio de resposta</span>
              <span className="font-bold text-slate-400">{agent.avgResponseTime != null ? `${agent.avgResponseTime}min` : "N/D"}</span>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs">
              <span className="text-slate-500">Satisfacao</span>
              <span className="font-bold text-slate-400 flex items-center gap-1">
                {agent.satisfaction != null ? (<><Star className="w-3 h-3 fill-amber-400 text-amber-400" /> <span className="text-amber-600">{agent.satisfaction}/5.0</span></>) : "N/D"}
              </span>
            </div>

            <div className="mt-3 h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500"
                style={{ width: `${Math.min(agent.conversionRate * 4, 100)}%` }}
              />
            </div>
          </motion.div>
        ))}
      </div>

      {/* Radar Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Comparativo de Desempenho" subtitle="Radar multi-dimensional" delay={0.15}>
          <RC height={320}>
            <RadarChart data={agentRadarData}>
              <PolarGrid stroke="#e2e8f0" />
              <PolarAngleAxis dataKey="name" tick={{ fontSize: 11, fill: "#64748b" }} />
              <PolarRadiusAxis tick={{ fontSize: 9, fill: "#94a3b8" }} />
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} />
              <Radar name="Negocios" dataKey="negocios" stroke={COLORS.indigo} fill={COLORS.indigo} fillOpacity={0.15} strokeWidth={2} />
              <Radar name="Leads" dataKey="leads" stroke={COLORS.emerald} fill={COLORS.emerald} fillOpacity={0.1} strokeWidth={2} />
              <Radar name="Conversao" dataKey="conversao" stroke={COLORS.amber} fill={COLORS.amber} fillOpacity={0.1} strokeWidth={2} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </RadarChart>
          </RC>
        </ChartCard>

        <ChartCard title="Volume de Negocios por Agente" subtitle="Valor total em negocios" delay={0.2}>
          <RC height={320}>
            <BarChart data={analytics.agentPerformance.map((a: any) => ({ name: a.name.split(" ")[0], valor: a.dealsValue, qtd: a.deals }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} tickFormatter={(v) => `${(v / 1000000).toFixed(1)}M`} />
              <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }} formatter={(v: number) => currency(v)} />
              <Bar dataKey="valor" name="Valor" fill={COLORS.indigo} radius={[6, 6, 0, 0]}>
                {analytics.agentPerformance.map((_: any, i: number) => (
                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          </RC>
        </ChartCard>
      </div>

      {/* Ranking Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-900">Ranking de Agentes</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100">
                <th className="text-left px-5 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">#</th>
                <th className="text-left px-5 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Agente</th>
                <th className="text-right px-5 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Negocios</th>
                <th className="text-right px-5 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Valor</th>
                <th className="text-right px-5 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Leads</th>
                <th className="text-right px-5 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Conversao</th>
                <th className="text-right px-5 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">Satisfacao</th>
              </tr>
            </thead>
            <tbody>
              {analytics.agentPerformance
                .sort((a: any, b: any) => b.dealsValue - a.dealsValue)
                .map((agent: any, i: number) => (
                  <tr key={agent.id} className="border-b border-slate-50 hover:bg-slate-50/50 transition-colors">
                    <td className="px-5 py-3">
                      <span className={clsx(
                        "w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold",
                        i === 0 ? "bg-amber-100 text-amber-700" : i === 1 ? "bg-slate-200 text-slate-600" : "bg-orange-100 text-orange-700"
                      )}>
                        {i + 1}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <div>
                        <p className="font-bold text-slate-900">{agent.name}</p>
                        <p className="text-[11px] text-slate-500">{agent.role}</p>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-right font-bold text-slate-700">{agent.deals}</td>
                    <td className="px-5 py-3 text-right font-bold text-slate-700">{currency(agent.dealsValue)}</td>
                    <td className="px-5 py-3 text-right text-slate-700">{agent.leads}</td>
                    <td className="px-5 py-3 text-right">
                      <span className={clsx("font-bold", agent.conversionRate > 15 ? "text-emerald-600" : agent.conversionRate > 10 ? "text-amber-600" : "text-rose-600")}>
                        {pct(agent.conversionRate)}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right">
                      {agent.satisfaction != null ? (
                        <span className="flex items-center justify-end gap-1 font-bold text-amber-600">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                          {agent.satisfaction}
                        </span>
                      ) : (
                        <span className="font-bold text-slate-400">N/D</span>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// FISCAL TAB (preserved from original FiscalReports)
// ============================================================
function FiscalTab() {
  return (
    <div className="space-y-8">
      {/* Alert Banner */}
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
        <p className="text-sm text-amber-800 font-medium">
          <span className="font-bold">Atencao:</span> A DIMOB deve ser entregue ate o ultimo dia util de fevereiro. Nao deixe para a ultima hora!
        </p>
      </div>

      {/* Action Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* DIMOB */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden hover:border-indigo-300 transition-colors">
          <div className="p-6 flex-1 flex flex-col">
            <div className="flex justify-between items-start mb-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-indigo-50 flex items-center justify-center text-indigo-600">
                  <FileText className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">DIMOB</h2>
                  <p className="text-xs text-slate-500 font-medium">Declaracao de Atividades Imobiliarias</p>
                </div>
              </div>
              <span className="px-2 py-1 bg-slate-100 text-slate-600 text-[10px] font-bold rounded uppercase tracking-wider">Disponivel</span>
            </div>
            <p className="text-sm text-slate-600 flex-1">
              Gerar arquivo para envio a Receita Federal com informacoes sobre alugueis recebidos e pagos durante o ano-calendario.
            </p>
            <div className="mt-6 flex items-center gap-4 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> Frequencia: Anual</span>
            </div>
          </div>
          <div className="p-4 bg-slate-50 border-t border-slate-100">
            <button
              onClick={() => toast.success("DIMOB gerada com sucesso!")}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 text-white text-sm font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-sm"
            >
              <Download className="w-4 h-4" /> Gerar DIMOB
            </button>
          </div>
        </div>

        {/* NFS-e */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden hover:border-emerald-300 transition-colors">
          <div className="p-6 flex-1 flex flex-col">
            <div className="flex justify-between items-start mb-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600">
                  <Receipt className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Nota Fiscal de Servico</h2>
                  <p className="text-xs text-slate-500 font-medium">NFS-e de administracao</p>
                </div>
              </div>
              <span className="px-2 py-1 bg-slate-100 text-slate-600 text-[10px] font-bold rounded uppercase tracking-wider">Disponivel</span>
            </div>
            <p className="text-sm text-slate-600 flex-1">
              Emitir nota fiscal dos servicos de administracao de imoveis prestados aos proprietarios conforme legislacao municipal.
            </p>
            <div className="mt-6 flex items-center gap-4 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> Frequencia: Mensal</span>
            </div>
          </div>
          <div className="p-4 bg-slate-50 border-t border-slate-100">
            <button
              onClick={() => toast.info("Redirecionando para emissao de NFS-e...")}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-emerald-200 text-emerald-700 text-sm font-bold rounded-xl hover:bg-emerald-50 transition-colors shadow-sm"
            >
              <ArrowRight className="w-4 h-4" /> Ir para Emissao
            </button>
          </div>
        </div>

        {/* Informe de Rendimentos */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden hover:border-amber-300 transition-colors">
          <div className="p-6 flex-1 flex flex-col">
            <div className="flex justify-between items-start mb-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-amber-50 flex items-center justify-center text-amber-600">
                  <DollarSign className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Informe de Rendimentos</h2>
                  <p className="text-xs text-slate-500 font-medium">Para proprietarios</p>
                </div>
              </div>
              <span className="px-2 py-1 bg-slate-100 text-slate-600 text-[10px] font-bold rounded uppercase tracking-wider">Disponivel</span>
            </div>
            <p className="text-sm text-slate-600 flex-1">
              Comprovante anual de rendimentos recebidos para Declaracao de Imposto de Renda dos proprietarios locadores.
            </p>
            <div className="mt-6 flex items-center gap-4 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> Frequencia: Anual</span>
            </div>
          </div>
          <div className="p-4 bg-slate-50 border-t border-slate-100">
            <button
              onClick={() => toast.success("Informes de rendimentos gerados!")}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-amber-200 text-amber-700 text-sm font-bold rounded-xl hover:bg-amber-50 transition-colors shadow-sm"
            >
              <Download className="w-4 h-4" /> Gerar Informes
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Calendario Fiscal */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <div className="flex items-center gap-3 mb-6">
            <Calendar className="w-5 h-5 text-indigo-600" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">Calendario Fiscal</h2>
              <p className="text-xs text-slate-500 mt-0.5">Proximos prazos e vencimentos importantes</p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="bg-indigo-50/50 border border-indigo-100 rounded-xl p-4 flex items-center justify-between">
              <div className="flex items-start gap-3">
                <FileCode className="w-5 h-5 text-indigo-500 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">DIMOB 2026</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Entrega da declaracao anual</p>
                  <p className="text-xs font-medium text-indigo-700 mt-1">Prazo: 28/02/2027</p>
                </div>
              </div>
              <span className="px-2.5 py-1 bg-indigo-100 text-indigo-700 text-[10px] font-bold rounded uppercase tracking-wider">Futuro</span>
            </div>

            <div className="bg-rose-50 border border-rose-100 rounded-xl p-4 flex items-center justify-between">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-rose-500 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">NFS-e Marco</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Emissao mensal de notas fiscais</p>
                  <p className="text-xs font-medium text-rose-700 mt-1">Prazo: 05/04/2026</p>
                </div>
              </div>
              <span className="px-2.5 py-1 bg-rose-600 text-white text-[10px] font-bold rounded uppercase tracking-wider">Proximo</span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-center justify-between">
              <div className="flex items-start gap-3">
                <DollarSign className="w-5 h-5 text-slate-500 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Informe de Rendimentos</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Disponivel apos fechamento anual</p>
                  <p className="text-xs font-medium text-slate-700 mt-1">Prazo: 28/02/2027</p>
                </div>
              </div>
              <span className="px-2.5 py-1 bg-slate-200 text-slate-600 text-[10px] font-bold rounded uppercase tracking-wider">Futuro</span>
            </div>
          </div>
        </div>

        {/* Historico de Relatorios */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <History className="w-5 h-5 text-indigo-600" />
              <div>
                <h2 className="text-lg font-bold text-slate-900">Historico de Relatorios</h2>
                <p className="text-xs text-slate-500 mt-0.5">Ultimos relatorios gerados</p>
              </div>
            </div>
            <button className="text-sm font-bold text-indigo-600 hover:text-indigo-700 transition-colors">
              Ver todos
            </button>
          </div>

          <div className="space-y-3">
            {[
              { tag: "NFS-e", name: "nfse-2026-03-001.pdf", date: "01 de marco de 2026", tagColor: "bg-emerald-50 text-emerald-700 border-emerald-200" },
              { tag: "Informe", name: "informe-rendimentos-2025.pdf", date: "10 de dezembro de 2025", tagColor: "bg-amber-50 text-amber-700 border-amber-200" },
              { tag: "DIMOB", name: "dimob-2025.txt", date: "20 de fevereiro de 2026", tagColor: "bg-indigo-50 text-indigo-700 border-indigo-200" },
              { tag: "NFS-e", name: "nfse-2026-02-001.pdf", date: "01 de fevereiro de 2026", tagColor: "bg-emerald-50 text-emerald-700 border-emerald-200" },
            ].map((item, index) => (
              <div key={index} className="flex items-center justify-between p-3 border border-slate-100 rounded-xl hover:bg-slate-50 transition-colors group">
                <div className="flex items-center gap-4">
                  <span className={clsx("px-2 py-1 text-[10px] font-bold rounded-md border min-w-[56px] text-center", item.tagColor)}>
                    {item.tag}
                  </span>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 group-hover:text-indigo-600 transition-colors cursor-pointer">{item.name}</h4>
                    <p className="text-xs text-slate-500">{item.date}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-slate-400">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  <button
                    onClick={() => toast.success(`Download: ${item.name}`)}
                    className="p-2 hover:bg-indigo-50 hover:text-indigo-600 rounded-lg transition-colors"
                    title="Baixar arquivo"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
