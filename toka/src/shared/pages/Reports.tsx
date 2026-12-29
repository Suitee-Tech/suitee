import { useState, useMemo, useCallback } from "react";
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
  Home,
  Key,
  Percent,
  ArrowUpRight,
  ArrowDownRight,
  Briefcase,
  Star,
  Award,
  Activity,
  GitCompareArrows,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock,
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { useFocusMode } from "../context/FocusModeContext";
import { buildMonthlySalesData } from "../reports/monthlySales";
import { usePropertiesContext } from "../context/PropertiesContext";
import { useContractsContext } from "../context/ContractsContext";
import { useLeadsContext } from "../context/LeadsContext";
import { useAgentsContext } from "../context/AgentsContext";
import { useFinanceContext } from "../context/FinanceContext";
import { useMaintenanceContext } from "../context/MaintenanceContext";
import { useCalendarContext } from "../context/CalendarContext";
import { useEsteiraDeals } from "../hooks/useEsteiraDeals";
import { PremiumFeatureBadge } from "../components/subscription/PremiumFeatureBadge";
import { ContractStatus } from "../contracts/types";
import { formatPropertyAddress, resolvePropertyDisplay } from "../data";
import { propertyStatusFromBackend } from "../lib/properties/mappers";
import { ReportKPICard } from "../components/reports/ReportKPICard";
import { ChartCard } from "../components/reports/ChartCard";
import { ExportReportModal, type ExportConfig } from "../components/ExportReportModal";
import { ReportFilters, EMPTY_FILTERS, hasActiveFilters, type ReportFilterState } from "../components/reports/ReportFilters";
import { DrillDownPanel, type DrillDownData } from "../components/reports/DrillDownPanel";
import { ComparisonIndicator } from "../components/reports/ComparisonIndicator";
import { MediaImage } from "../components/MediaImage";
import { Button } from "../ui/button";
import { PageHeader } from "../ui/page-header";
import { financialReportService } from "../services/financialReport.service";
import { Can } from "../permissions/Can";
import { useFinancialRead } from "../hooks/useFinancialRead";
import { applyFinanceFilters } from "../lib/reports/financeFilters";
import {
  chargeEconomicDate,
  chargeReceivableStatus,
  commissionEconomicDate,
  commissionPaidValue,
  computeFinanceTotals,
  computeFinanceMonthly,
  monthLabelOf,
  transferEconomicDate,
  type FinancePeriodTotals,
  type FinanceMonthlyBucket,
} from "../lib/reports/financeTotals";
import { listAllCommissions } from "../services/financialLists";
import { formatCount } from "../utils/format";
import {
  COLORS,
  PIE_COLORS,
  PERIODS,
  TABS,
  chargeStatusLabel,
  currency,
  dateOnly,
  hasFinanceDimensionFilters,
  pct,
  propertyTypeLabel,
  resolveReportWindow,
  type ReportTab,
} from "./Reports/helpers";
import { OverviewTab } from "./Reports/components/OverviewTab";
import { SalesTab } from "./Reports/components/SalesTab";
import { LeadsTab } from "./Reports/components/LeadsTab";
import { FinanceTab } from "./Reports/components/FinanceTab";
import { PerformanceTab } from "./Reports/components/PerformanceTab";

/**
 * Percentual formatado. `null` significa "sem base de cálculo" (por exemplo,
 * corretor sem leads): mostrar 0% afirmaria "nenhuma conversão" e 100% afirmaria
 * "converteu tudo", ambas falsas. N/D é a resposta honesta.
 */
export function Reports() {
  const [activeTab, setActiveTab] = useState<ReportTab>("overview");
  const [period, setPeriod] = useState("12m");
  const [filters, setFilters] = useState<ReportFilterState>(EMPTY_FILTERS);
  const reportWindow = useMemo(() => resolveReportWindow(filters, period), [filters, period]);
  const prevWindow = useMemo(() => {
    const duration = reportWindow.to.getTime() - reportWindow.from.getTime();
    const prevTo = new Date(reportWindow.from.getTime() - 1);
    return { from: new Date(prevTo.getTime() - duration), to: prevTo };
  }, [reportWindow]);

  // Totais autoritativos vêm do servidor (DRE usa a fronteira econômica);
  // a granularidade local usa as mesmas listas que a Conferência.
  const rangeKey = `${dateOnly(reportWindow.from)}/${dateOnly(reportWindow.to)}`;
  // Só busca o agregado do servidor quando o filtro ativo é o que ele entende
  // (período). Com imóvel ou corretor selecionado, o agregado do servidor
  // ignoraria o filtro e o cartão divergiria dos gráficos.
  const serverAggregateApplies = !hasFinanceDimensionFilters(filters);
  const periodRead = useFinancialRead(
    `reports.finance.${rangeKey}`,
    useCallback(
      () =>
        Promise.all([
          financialReportService.dre({ from: dateOnly(reportWindow.from), to: dateOnly(reportWindow.to) }),
          financialReportService.cashflow({ from: dateOnly(reportWindow.from), to: dateOnly(reportWindow.to) }, "month"),
        ]).then(([dre, cashflow]) => ({ dre, cashflow })),
      [rangeKey],
    ),
    serverAggregateApplies,
  );
  const dre = serverAggregateApplies ? periodRead.data?.dre : undefined;
  const cashflow = periodRead.data?.cashflow;

  // Janela anterior, para a comparação "vs. período anterior" usar a MESMA
  // fronteira econômica do servidor, não uma aproximação local.
  const prevRangeKey = `${dateOnly(prevWindow.from)}/${dateOnly(prevWindow.to)}`;
  const prevPeriodRead = useFinancialRead(
    `reports.finance.prev.${prevRangeKey}`,
    useCallback(
      () => financialReportService.dre({ from: dateOnly(prevWindow.from), to: dateOnly(prevWindow.to) }),
      [prevRangeKey],
    ),
    serverAggregateApplies,
  );
  const prevDre = serverAggregateApplies ? prevPeriodRead.data : undefined;
  const [showPeriod, setShowPeriod] = useState(false);
  const [exportConfig, setExportConfig] = useState<ExportConfig | null>(null);
  const [drillDown, setDrillDown] = useState<DrillDownData | null>(null);
  const [showComparison, setShowComparison] = useState(false);

  const { properties } = usePropertiesContext();
  const { contracts } = useContractsContext();
  const { leads } = useLeadsContext();
  const { agents } = useAgentsContext();
  const { transactions, charges, transfers } = useFinanceContext();
  const { deals } = useEsteiraDeals();
  const loadCommissions = useCallback(() => listAllCommissions(), []);
  const commissionsRead = useFinancialRead(
    "reports.commissions",
    loadCommissions,
    activeTab === "finance" || activeTab === "sales" || activeTab === "performance",
  );
  const commissions = commissionsRead.data ?? [];
  const { tickets } = useMaintenanceContext();
  const { appointments } = useCalendarContext();

  const filteredData = useMemo(() => {
    const active = hasActiveFilters(filters);
    let fp = properties;
    let fc = contracts;
    let fl = leads;
    let ft = transactions;
    let fd = deals;

    if (active) {
      if (filters.propertyTypes.length > 0) {
        fp = fp.filter((p) => filters.propertyTypes.includes(p.type));
        const filteredPropIds = new Set(fp.map((p) => p.id));
        fc = fc.filter((c) => filteredPropIds.has(c.property_id || ""));
      }

      if (filters.agentIds.length > 0) {
        const agentSet = new Set(filters.agentIds);
        fl = fl.filter((l) => l.agentId && agentSet.has(l.agentId));
        const agentIndices = agents.map((a, i) => (agentSet.has(a.id) ? i : -1)).filter((i) => i >= 0);
        fd = fd.filter((_, i) => agentIndices.includes(i % agents.length));
      }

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

  const availablePropertyTypes = useMemo(() => [...new Set(properties.map((p) => propertyTypeLabel(p.type)))].sort(), [properties]);

  // ── Finanças: fonte econômica correta ─────────────────────────────────────
  // Receita é a PARCELA PRÓPRIA da imobiliária (taxa/intermediação), não o valor
  // arrecadado de terceiros. Os endpoints do servidor aceitam só período, então
  // imóvel e corretor são aplicados aqui — sem isso o cartão exibiria o total da
  // carteira como se fosse do filtro selecionado.
  const financeLists = useMemo(
    () => applyFinanceFilters(charges, transfers, commissions, properties, contracts, filters),
    [charges, transfers, commissions, properties, contracts, filters],
  );

  const financeCurrent = useMemo<FinancePeriodTotals>(
    () => computeFinanceTotals(financeLists.charges, financeLists.transfers, financeLists.commissions, reportWindow),
    [financeLists, reportWindow],
  );
  const financePrevious = useMemo<FinancePeriodTotals>(
    () => computeFinanceTotals(financeLists.charges, financeLists.transfers, financeLists.commissions, prevWindow),
    [financeLists, prevWindow],
  );
  const financeMonthly = useMemo<FinanceMonthlyBucket[]>(
    () => computeFinanceMonthly(financeLists.charges, financeLists.commissions, reportWindow),
    [financeLists, reportWindow],
  );

  const computeAnalytics = useCallback(
    (
      props: typeof properties,
      contr: typeof contracts,
      lds: typeof leads,
      txns: typeof transactions,
      dls: typeof deals,
      kms: typeof commissions,
      finance: FinancePeriodTotals,
    ) => {
      const totalProperties = props.length;
      const propertiesByStatus = props.reduce<Record<string, number>>((acc, p) => {
        const raw = String(p.status ?? "").trim();
        const label = propertyStatusFromBackend[raw] ?? raw ?? "";
        const key = label || "Sem status";
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});
      const propertiesByType = props.reduce<Record<string, number>>((acc, p) => {
        const key = propertyTypeLabel(p.type) || "Não informado";
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});
      const saleProps = props.filter((p) => p.listingType !== "rent");
      const rentProps = props.filter((p) => p.listingType === "rent");
      const salePortfolioValue = saleProps.reduce((s, p) => s + (p.salePrice ?? p.price), 0);
      const rentalPortfolioMonthly = rentProps.reduce((s, p) => s + (p.rentPrice ?? p.price), 0);
      const portfolioValue = salePortfolioValue > 0 ? salePortfolioValue : rentalPortfolioMonthly;
      const avgCount = salePortfolioValue > 0 ? saleProps.length : rentProps.length;
      const avgPropertyPrice = avgCount > 0 ? portfolioValue / avgCount : 0;

      const activeContracts = contr.filter(
        (c) => c.status === ContractStatus.ACTIVE || c.status === ContractStatus.SIGNED,
      );
      const salesContracts = contr.filter((c) => c.type === "venda");
      const rentalContracts = contr.filter((c) => c.type === "locacao");
      const totalSalesValue = salesContracts.reduce((s, c) => s + (c.value || 0), 0);
      const totalRentalValue = rentalContracts.reduce((s, c) => s + (c.value || 0), 0);
      const totalCommissions = kms.reduce((sum, c) => sum + commissionPaidValue(c), 0);
      const commissionCount = kms.length;

      const totalLeads = lds.length;
      const leadsByStatus = lds.reduce<Record<string, number>>((acc, l) => {
        acc[l.status] = (acc[l.status] || 0) + 1;
        return acc;
      }, {});
      const convertedLeads = leadsByStatus["Convertido"] || 0;
      const lostLeads = leadsByStatus["Perdido"] || 0;
      const conversionRate = totalLeads > 0 ? (convertedLeads / totalLeads) * 100 : 0;

      const totalRevenue = finance.revenue;
      const totalExpenses = finance.commissionExpense;
      const totalRepasses = finance.transfers;
      const paidRevenue = finance.received;
      const pendingRevenue = finance.pending;
      const overdueRevenue = finance.overdue;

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
        const agentDeals = dls.filter((d) => d.brokerId === agent.id);
        const agentLeads = lds.filter((l) => l.agentId === agent.id);
        const convertedLeads = agentLeads.filter((l) => l.status === "Convertido").length;
        const agentAppointments = appointments.filter((a) => a.agentId === agent.id);
        return {
          id: agent.id,
          name: agent.name,
          role: agent.role,
          avatar: agent.avatar,
          deals: agentDeals.length,
          dealsValue: agentDeals.reduce((s, d) => s + d.value, 0),
          dealsCommission: agentDeals.reduce((s, d) => s + (d.commission || 0), 0),
          leads: agentLeads.length,
          convertedLeads,
          appointments: agentAppointments.length,
          completedAppointments: agentAppointments.filter((a) => a.status === "Concluido").length,
          conversionRate: agentLeads.length > 0 ? (convertedLeads / agentLeads.length) * 100 : null,
          avgResponseTime: null as number | null,
          satisfaction: null as string | null,
        };
      });

      return {
        totalProperties,
        propertiesByStatus,
        propertiesByType,
        portfolioValue,
        salePortfolioValue,
        rentalPortfolioMonthly,
        avgPropertyPrice,
        activeContracts: activeContracts.length,
        salesContracts: salesContracts.length,
        rentalContracts: rentalContracts.length,
        totalSalesValue,
        totalRentalValue,
        totalCommissions,
        commissionCount,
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
    [agents, tickets, appointments],
  );

  const analytics = useMemo(
    () => computeAnalytics(filteredData.properties, filteredData.contracts, filteredData.leads, filteredData.transactions, filteredData.deals, commissions, financeCurrent),
    [filteredData, computeAnalytics, commissions, financeCurrent],
  );

  const prevAnalytics = useMemo(() => {
    const now = new Date();
    const toDate: Date = filters.dateTo ? new Date(filters.dateTo) : now;
    let fromDate: Date;

    if (filters.dateFrom) {
      fromDate = new Date(filters.dateFrom);
    } else {
      const periodDays: Record<string, number> = {
        "7d": 7,
        "30d": 30,
        "90d": 90,
        "12m": 365,
        ytd: Math.floor((now.getTime() - new Date(now.getFullYear(), 0, 1).getTime()) / 86400000),
      };
      const daysToSubtract = periodDays[period] || 365;
      fromDate = new Date(toDate.getTime() - daysToSubtract * 86400000);
    }

    const durationMs = toDate.getTime() - fromDate.getTime();
    const prevTo = new Date(fromDate.getTime() - 1);
    const prevFrom = new Date(prevTo.getTime() - durationMs);

    const prevProps = properties.filter(() => true);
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

    const prev = computeAnalytics(prevProps, prevContracts, prevLeads, prevTxns, prevDeals, commissions, financePrevious);
    return {
      activeContracts: prev.activeContracts,
      salesContracts: prev.salesContracts,
      rentalContracts: prev.rentalContracts,
      portfolioValue: prev.portfolioValue,
      salePortfolioValue: prev.salePortfolioValue,
      rentalPortfolioMonthly: prev.rentalPortfolioMonthly,
      totalRevenue: prev.totalRevenue,
      totalExpenses: prev.totalExpenses,
      totalLeads: prev.totalLeads,
      conversionRate: prev.conversionRate,
      pipelineValue: prev.pipelineValue,
      totalSalesValue: prev.totalSalesValue,
      totalRentalValue: prev.totalRentalValue,
      totalCommissions: prev.totalCommissions,
      commissionCount: prev.commissionCount,
      paidRevenue: prev.paidRevenue,
      pendingRevenue: prev.pendingRevenue,
      overdueRevenue: prev.overdueRevenue,
      totalRepasses: prev.totalRepasses,
      convertedLeads: prev.convertedLeads,
      lostLeads: prev.lostLeads,
      totalDeals: prev.totalDeals,
    };
  }, [properties, contracts, leads, transactions, deals, filters, period, computeAnalytics, financePrevious]);

  const monthlyRevenueData = useMemo(
    () =>
      financeMonthly.map((bucket) => ({
        month: monthLabelOf(bucket.month),
        receita: bucket.revenue,
        despesa: bucket.expense,
        lucro: bucket.revenue - bucket.expense,
      })),
    [financeMonthly],
  );

  const leadFunnelData = useMemo(() => {
    const stages = [
      { name: "Novo", value: analytics.leadsByStatus["Novo"] || 0, fill: COLORS.primary },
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

  const toPieData = (buckets: Record<string, number>) =>
    Object.entries(buckets)
      .map(([name, value]) => ({ name: name || "Não informado", value: Number(value) || 0 }))
      .filter((item) => item.value > 0);

  const propertyTypeData = useMemo(() => toPieData(analytics.propertiesByType), [analytics.propertiesByType]);
  const propertyStatusData = useMemo(() => toPieData(analytics.propertiesByStatus), [analytics.propertiesByStatus]);

  const revenueByStatusData = useMemo(
    () => [
      { name: "Pago", value: financeCurrent.grossReceived, fill: COLORS.emerald },
      { name: "Pendente", value: financeCurrent.pending, fill: COLORS.amber },
      { name: "Em Atraso", value: financeCurrent.overdue, fill: COLORS.rose },
    ],
    [financeCurrent],
  );

  const agentRadarData = useMemo(
    () =>
      analytics.agentPerformance.map((a) => ({
        name: a.name.split(" ")[0],
        negocios: a.deals * 20,
        leads: a.leads * 15,
        conversao: a.conversionRate != null ? Math.round(a.conversionRate * 10) / 10 : 0,
        agendamentos: a.appointments * 10,
        satisfacao: 0,
      })),
    [analytics.agentPerformance],
  );

  const monthlySalesData = useMemo(() => buildMonthlySalesData(filteredData.deals), [filteredData.deals]);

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

  const cashFlowData = useMemo(
    () =>
      (cashflow?.entries ?? []).map((entry) => ({
        month: monthLabelOf(entry.period),
        entradas: entry.inflow_cents / 100,
        saidas: entry.outflow_cents / 100,
        saldo: entry.net_cents / 100,
      })),
    [cashflow],
  );

  const handleDrillDownLeadStatus = useCallback(
    (status: string) => {
      const matched = filteredData.leads.filter((l) => l.status === status);
      setDrillDown({
        title: `Leads: ${status}`,
        subtitle: `${matched.length} lead${matched.length !== 1 ? "s" : ""} neste status`,
        summary: [
          { label: "Quantidade", value: String(matched.length) },
          { label: "Orçamento medio", value: currency(matched.length > 0 ? matched.reduce((s, l) => s + l.budget, 0) / matched.length : 0) },
        ],
        records: matched.map((l) => ({
          id: l.id,
          label: l.name,
          sublabel: resolvePropertyDisplay(l.property, properties),
          value: currency(l.budget),
          status: l.status,
          statusColor: "bg-primary-50 text-primary-700 border-primary-200",
        })),
      });
    },
    [filteredData.leads, properties],
  );

  const handleDrillDownDealStage = useCallback(
    (stage: string) => {
      const matched = filteredData.deals.filter((d) => d.stage === stage);
      setDrillDown({
        title: `Negócios: ${stage}`,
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
    [filteredData.deals],
  );

  const handleDrillDownPropertyType = useCallback(
    (type: string) => {
      const matched = filteredData.properties.filter((p) => p.type === type);
      setDrillDown({
        title: `Imóveis: ${type}`,
        subtitle: `${matched.length} imóvel(is)`,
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
          statusColor: "bg-status-ok-soft text-status-ok border-status-ok/30",
        })),
      });
    },
    [filteredData.properties],
  );

  const handleDrillDownRevenueStatus = useCallback(
    (status: string) => {
      const matched = financeLists.charges.filter((c) => chargeStatusLabel(c) === status);
      setDrillDown({
        title: `Cobranças: ${status}`,
        subtitle: formatCount(matched.length, "cobrança", "cobranças"),
        summary: [
          { label: "Quantidade", value: String(matched.length) },
          { label: "Valor Total", value: currency(matched.reduce((sum, c) => sum + (c.total_amount || c.amount || 0), 0)) },
        ],
        records: matched.map((c) => ({
          id: c.id,
          label: c.description || "Cobrança",
          sublabel: `${chargeEconomicDate(c)} - Contrato ${c.contract_id}`,
          value: currency(c.total_amount || c.amount || 0),
          status: chargeStatusLabel(c),
          statusColor:
            chargeStatusLabel(c) === "Pago"
              ? "bg-status-ok-soft text-status-ok border-status-ok/30"
              : chargeStatusLabel(c) === "Em Atraso"
                ? "bg-status-critical-soft text-status-critical border-status-critical/30"
                : "bg-status-warning-soft text-status-warning border-status-warning/30",
        })),
      });
    },
    [financeLists],
  );

  const handleExportOverview = useCallback(() => {
    setExportConfig({
      title: "Relatório Geral - CRM Imobiliário",
      subtitle: `Período: ${PERIODS.find((p) => p.value === period)?.label}`,
      columns: [
        { key: "metrica", label: "Métrica" },
        { key: "valor", label: "Valor" },
      ],
      data: [
        { metrica: "Total de Imóveis", valor: analytics.totalProperties },
        { metrica: "Valor do Portfólio", valor: currency(analytics.portfolioValue) },
        { metrica: "Contratos Ativos", valor: analytics.activeContracts },
        { metrica: "Total de Leads", valor: analytics.totalLeads },
        { metrica: "Taxa de Conversão", valor: pct(analytics.conversionRate) },
        { metrica: "Receita Total", valor: currency(analytics.totalRevenue) },
        { metrica: "Despesas Totais", valor: currency(analytics.totalExpenses) },
        { metrica: "Negócios no Pipeline", valor: analytics.totalDeals },
        { metrica: "Valor do Pipeline", valor: currency(analytics.pipelineValue) },
        { metrica: "Comissões Geradas", valor: currency(analytics.totalCommissions) },
      ],
    });
  }, [analytics, period]);

  const handleExportLeads = useCallback(() => {
    setExportConfig({
      title: "Relatório de Leads",
      subtitle: "Distribuição por status e fonte",
      columns: [
        { key: "id", label: "ID" },
        { key: "name", label: "Nome" },
        { key: "property", label: "Interesse" },
        { key: "budget", label: "Orçamento", format: (v: number) => currency(v) },
        { key: "status", label: "Status" },
      ],
      data: leads.map((l) => ({ id: l.id, name: l.name, property: l.property, budget: l.budget, status: l.status })),
    });
  }, [leads]);

  const handleExportFinance = useCallback(() => {
    setExportConfig({
      title: "Relatório Financeiro",
      subtitle: "Transações consolidadas",
      columns: [
        { key: "id", label: "ID" },
        { key: "description", label: "Descrição" },
        { key: "type", label: "Tipo" },
        { key: "value", label: "Valor", format: (v: number) => currency(v) },
        { key: "status", label: "Status" },
        { key: "date", label: "Data" },
      ],
      data: [
        ...charges.map((c) => ({
          id: c.id,
          description: c.description || "Cobrança",
          type: c.type === "RENT" ? "Locação" : c.type === "SALE" ? "Venda" : "Cobrança",
          value: c.total_amount || c.amount || 0,
          status: chargeStatusLabel(c),
          date: chargeEconomicDate(c),
        })),
        ...transfers
          .filter((t) => String(t.status).toUpperCase() === "PROCESSED")
          .map((t) => ({
            id: t.id,
            description: `Repasse ao proprietário`,
            type: "Repasse",
            value: t.net_amount || 0,
            status: "Processado",
            date: transferEconomicDate(t),
          })),
        ...commissions
          .filter((c) => String(c.status).toUpperCase() === "PAID")
          .map((c) => ({
            id: c.id,
            description: `Comissão ${c.role ? `- ${c.role}` : ""}`,
            type: "Comissão",
            value: commissionPaidValue(c),
            status: "Paga",
            date: commissionEconomicDate(c),
          })),
      ],
      dateKey: "date",
    });
  }, [charges, transfers, commissions]);

  const handleExportAgents = useCallback(() => {
    setExportConfig({
      title: "Relatório de Desempenho de Agentes",
      columns: [
        { key: "name", label: "Agente" },
        { key: "role", label: "Função" },
        { key: "deals", label: "Negócios" },
        { key: "dealsValue", label: "Valor Negócios", format: (v: number) => currency(v) },
        { key: "leads", label: "Leads" },
        { key: "conversionRate", label: "Conversão", format: (v: number) => pct(v) },
        { key: "appointments", label: "Agendamentos" },
      ],
      data: analytics.agentPerformance,
    });
  }, [analytics.agentPerformance]);

  return (
    <div className="flex flex-col h-full bg-muted/50 font-sans overflow-hidden">
      <div className="flex-none px-6 lg:px-8 py-5 border-b border-border bg-card sticky top-0 z-20">
        <PageHeader
          title={<span className="flex flex-wrap items-center gap-3">Relatórios <span className="px-2.5 py-1 bg-primary-50 text-primary-700 text-xs font-bold rounded-full border border-primary-100">2026</span><PremiumFeatureBadge feature="reports" /></span>}
          description="Análises, métricas e relatórios consolidados do CRM imobiliário"
        >
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={() => setShowComparison((c) => !c)}
              className={clsx(
                showComparison && "bg-violet-50 border-violet-200 text-violet-700 hover:bg-violet-50 hover:text-violet-700",
              )}
              title="Comparativo entre períodos"
            >
              <GitCompareArrows className="w-4 h-4" />
              <span className="hidden sm:inline">Comparar</span>
            </Button>

            <div className="relative">
              <Button variant="outline" onClick={() => setShowPeriod((p) => !p)}>
                <Calendar className="w-4 h-4 text-muted-foreground" />
                {PERIODS.find((p) => p.value === period)?.label}
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
              </Button>
              <AnimatePresence>
                {showPeriod && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className="absolute right-0 top-full mt-1 bg-card border border-border rounded-xl shadow-lg py-1 min-w-35 z-50"
                  >
                    {PERIODS.map((p) => (
                      <Button
                        key={p.value}
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setPeriod(p.value);
                          setShowPeriod(false);
                        }}
                        className={clsx(
                          "w-full justify-start font-normal",
                          period === p.value ? "text-primary-600 font-bold bg-primary-50/50" : "text-foreground",
                        )}
                      >
                        {p.label}
                      </Button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* `reports:export` era catálogo sem NENHUM consumidor: a
                documentação (docs/features/ROLES-MATRIX.md) afirmava que a
                permissão "esconde o botão", mas nenhuma tela a usava — o toggle
                salvava e nada mudava. Aqui ela passa a valer o que a doc diz:
                capacidade de UI, não controle de confidencialidade (a exportação
                roda no navegador, sobre dados já carregados). */}
            <Can permission="reports:export">
              <Button
                onClick={() => {
                  if (activeTab === "overview") handleExportOverview();
                  else if (activeTab === "leads") handleExportLeads();
                  else if (activeTab === "finance") handleExportFinance();
                  else if (activeTab === "performance") handleExportAgents();
                  else toast.info("Exportação disponível nas demais abas");
                }}
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">Exportar</span>
              </Button>
            </Can>
          </div>
        </PageHeader>

        <div className="mt-4 -mb-px flex gap-1 overflow-x-auto scrollbar-hide">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={clsx(
                  "flex items-center gap-2 px-4 py-2.5 text-sm font-bold rounded-t-xl border border-b-0 whitespace-nowrap transition-colors",
                  active ? "bg-card text-primary-600 border-border" : "bg-transparent text-muted-foreground border-transparent hover:text-foreground hover:bg-muted",
                )}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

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
                dre={dre}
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
                dre={dre}
                prevDre={prevDre}
                financeCurrent={financeCurrent}
                dimensionFilterActive={!serverAggregateApplies}
              />
            )}
            {activeTab === "performance" && <PerformanceTab analytics={analytics} agentRadarData={agentRadarData} />}
          </motion.div>
        </AnimatePresence>
      </div>

      <DrillDownPanel data={drillDown} onClose={() => setDrillDown(null)} />

      {exportConfig && <ExportReportModal config={exportConfig} onClose={() => setExportConfig(null)} />}
    </div>
  );
}
