import { useEffect, useRef, useState, type ReactElement } from "react";
import { motion } from "motion/react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CreditCard,
  Crown,
  FileText,
  TrendingUp,
  Zap,
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { useAgentsContext } from "../context/AgentsContext";
import { useLeadsContext } from "../context/LeadsContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import { Button } from "../ui/button";

function RC({ height, children }: { height: number; children: ReactElement<Record<string, unknown>> }) {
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
            : { w: Math.round(w), h: Math.round(h) },
        );
      }
    };

    const raf = requestAnimationFrame(measure);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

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

const PLANS = [
  {
    id: "starter",
    name: "Starter",
    subtitle: "Até 5 corretores",
    description: "CRM Imobiliário completo para equipes pequenas.",
    price: 497,
    priceLabel: null,
    period: "/mês",
    recommended: false,
    current: false,
    features: ["CRM Imobiliário completo", "TRM+ Transações", "Financeiro automático", "Suporte por WhatsApp"],
    limitsText: ["50 transações de locação/mês", "10 transações de compra e venda/mês"],
    commission: { locacao: 40, compraVenda: 120 },
    cta: "Começar teste grátis",
    trial: "14 dias grátis, sem cartão",
    limits: { leads: 200, properties: 500, users: 5 },
  },
  {
    id: "pro",
    name: "Pro",
    subtitle: "Até 20 corretores",
    description: "Para imobiliárias em crescimento que precisam de mais.",
    price: 2297,
    priceLabel: null,
    period: "/mês",
    recommended: true,
    current: true,
    features: [
      "Tudo do Starter",
      "Portal do Cliente",
      "Inteligência de Mercado",
      "Integrações avançadas",
      "Migração gratuita",
    ],
    limitsText: ["150 transações de locação/mês", "30 transações de compra e venda/mês"],
    commission: { locacao: 40, compraVenda: 120 },
    cta: "Começar teste grátis",
    trial: "14 dias grátis, sem cartão",
    limits: { leads: 1000, properties: 3000, users: 20 },
  },
  {
    id: "enterprise",
    name: "Enterprise",
    subtitle: "Imobiliárias de grande porte",
    description: "Para grandes operações e redes.",
    price: null,
    priceLabel: "Sob consulta",
    period: "",
    recommended: false,
    current: false,
    features: [
      "Tudo do Pro",
      "Cartório integrado",
      "API completa",
      "Suporte dedicado + SLA",
      "Onboarding presencial",
      "IA ilimitada — atende, responde e acompanha seus clientes 24h",
    ],
    limitsText: ["Transações ilimitadas"],
    commission: { locacao: 40, compraVenda: 120 },
    cta: "Falar com especialista",
    trial: "14 dias grátis, sem cartão",
    limits: { leads: Infinity, properties: Infinity, users: Infinity },
  },
];

const USAGE_HISTORY = [
  { month: "Jan", leads: 120, properties: 350 },
  { month: "Fev", leads: 180, properties: 420 },
  { month: "Mar", leads: 250, properties: 500 },
  { month: "Abr", leads: 320, properties: 610 },
  { month: "Mai", leads: 400, properties: 750 },
  { month: "Jun", leads: 450, properties: 890 },
];

const INVOICES = [
  { id: "INV-2023-06", date: "01/06/2023", amount: "R$ 499,00", status: "Pago", pdf: "#" },
  { id: "INV-2023-05", date: "01/05/2023", amount: "R$ 499,00", status: "Pago", pdf: "#" },
  { id: "INV-2023-04", date: "01/04/2023", amount: "R$ 499,00", status: "Pago", pdf: "#" },
];

export function Subscription() {
  const { leads } = useLeadsContext();
  const { properties } = usePropertiesContext();
  const { agents } = useAgentsContext();
  const [billingCycle, setBillingCycle] = useState<"mensal" | "anual">("mensal");

  const currentPlan = PLANS.find((p) => p.current) || PLANS[0];

  const usageMetrics = [
    {
      label: "Leads Ativos",
      current: leads.length,
      limit: currentPlan.limits.leads,
      percent: Math.min(100, (leads.length / currentPlan.limits.leads) * 100),
      color: "bg-primary-600",
    },
    {
      label: "Imóveis Cadastrados",
      current: properties.length,
      limit: currentPlan.limits.properties,
      percent: Math.min(100, (properties.length / currentPlan.limits.properties) * 100),
      color: "bg-primary-500",
    },
    {
      label: "Usuários Ativos",
      current: agents.length,
      limit: currentPlan.limits.users,
      percent: Math.min(100, (agents.length / currentPlan.limits.users) * 100),
      color: "bg-foreground/85",
    },
  ];

  const formatPrice = (price: number | null, cycle: string) => {
    if (!price) return null;
    const final = cycle === "anual" ? price * 0.8 : price;
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      maximumFractionDigits: 0,
    }).format(final);
  };

  return (
    <div className="flex-1 overflow-auto bg-muted font-sans text-foreground">
      <div className="max-w-7xl mx-auto p-6 lg:p-8 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground">Assinatura e Consumo</h1>
            <p className="text-muted-foreground mt-1">
              Gerencie seu plano atual, acompanhe o uso dos recursos e visualize faturas.
            </p>
          </div>
          <div className="flex items-center gap-2 bg-primary-50 text-primary-700 px-4 py-2 rounded-lg border border-primary-100">
            <Crown className="w-5 h-5" />
            <span className="font-semibold">Plano Atual: {currentPlan.name}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="col-span-1 lg:col-span-2 bg-card rounded-xl border border-border p-6 shadow-sm"
          >
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <Zap className="w-5 h-5 text-primary-600" />
                Consumo do Mês
              </h2>
              <span className="text-sm text-muted-foreground">Renova em 1 de Julho</span>
            </div>

            <div className="space-y-6">
              {usageMetrics.map((metric, idx) => (
                <div key={idx} className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="font-medium text-foreground">{metric.label}</span>
                    <span className="text-muted-foreground">
                      <strong className="text-foreground">{metric.current}</strong> /{" "}
                      {metric.limit === Infinity ? "Ilimitado" : metric.limit}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${metric.percent}%` }}
                      transition={{ duration: 1, delay: idx * 0.2 }}
                      className={`h-full rounded-full ${metric.color} ${metric.percent > 90 ? "bg-status-critical" : ""}`}
                    />
                  </div>
                  {metric.percent > 90 && (
                    <p className="text-xs text-status-critical flex items-center gap-1 mt-1">
                      <AlertCircle className="w-3 h-3" />
                      Você está próximo do limite do seu plano.
                    </p>
                  )}
                </div>
              ))}
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="bg-primary-900 rounded-xl border border-primary-800 p-6 shadow-sm text-white flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center gap-2 text-primary-200 mb-4">
                <CreditCard className="w-5 h-5" />
                <h2 className="text-lg font-medium">Próxima Fatura</h2>
              </div>
              <div className="text-4xl font-bold mb-1">
                {formatPrice(currentPlan.price, billingCycle) || currentPlan.priceLabel || "—"}
              </div>
              <p className="text-primary-200 text-sm">Vencimento: 01/07/2023</p>
            </div>

            <div className="mt-8 space-y-4">
              <div className="bg-primary-800/50 rounded-lg p-3 flex items-start gap-3">
                <div className="mt-0.5">
                  <CheckCircle2 className="w-4 h-4 text-primary-300" />
                </div>
                <div>
                  <p className="text-sm font-medium">Cartão Final 4092</p>
                  <p className="text-xs text-primary-300">Mastercard</p>
                </div>
              </div>
              <Button variant="secondary" className="w-full">
                Alterar Método de Pagamento
              </Button>
            </div>
          </motion.div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="bg-card rounded-xl border border-border p-6 shadow-sm"
        >
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-primary-600" />
              Evolução de Consumo
            </h2>
          </div>
          <RC height={250}>
            <AreaChart data={USAGE_HISTORY} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="colorLeads" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#355872" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#355872" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorProps" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#8bbce0" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#8bbce0" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis
                dataKey="month"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12, fill: "#64748b" }}
                dy={10}
              />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "#64748b" }} />
              <Tooltip
                contentStyle={{
                  borderRadius: "8px",
                  border: "none",
                  boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
                }}
                itemStyle={{ fontSize: "14px", fontWeight: 500 }}
              />
              <Area
                type="monotone"
                dataKey="properties"
                name="Imóveis"
                stroke="#8bbce0"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#colorProps)"
              />
              <Area
                type="monotone"
                dataKey="leads"
                name="Leads"
                stroke="#355872"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#colorLeads)"
              />
            </AreaChart>
          </RC>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="space-y-6"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold">Planos Disponíveis</h2>
              <p className="text-muted-foreground text-sm mt-1">
                Faça o upgrade para expandir os limites da sua operação.
              </p>
            </div>

            <div className="bg-muted p-1 rounded-lg inline-flex self-start">
              <button
                onClick={() => setBillingCycle("mensal")}
                className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${
                  billingCycle === "mensal"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Mensal
              </button>
              <button
                onClick={() => setBillingCycle("anual")}
                className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${
                  billingCycle === "anual"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Anual <span className="text-status-ok text-xs ml-1">-20%</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {PLANS.map((plan) => (
              <div
                key={plan.id}
                className={`relative flex flex-col bg-card rounded-2xl border ${
                  plan.recommended
                    ? "border-primary-600 shadow-md ring-1 ring-primary-600"
                    : "border-border"
                } p-6 transition-transform hover:-translate-y-1 duration-300`}
              >
                {plan.recommended && (
                  <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-primary text-primary-foreground text-xs font-bold px-3 py-1 rounded-full uppercase">
                    Mais Popular
                  </div>
                )}

                <div className="mb-6">
                  <h3 className="text-xl font-bold">{plan.name}</h3>
                  <p className="text-sm text-muted-foreground">{plan.subtitle}</p>
                </div>

                <div className="mb-6 pb-6 border-b">
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-bold">
                      {formatPrice(plan.price, billingCycle) || plan.priceLabel}
                    </span>
                    {formatPrice(plan.price, billingCycle) && (
                      <span className="text-sm text-muted-foreground">/mês</span>
                    )}
                  </div>

                  {billingCycle === "anual" && formatPrice(plan.price, billingCycle) && (
                    <p className="text-status-ok text-xs mt-1">Cobrado anualmente (-20%)</p>
                  )}
                </div>

                <ul className="space-y-2 mb-4">
                  {plan.features.map((f, i) => (
                    <li key={i} className="flex gap-2 text-sm text-foreground">
                      <Check className="w-4 h-4 text-primary-600 mt-0.5" />
                      {f}
                    </li>
                  ))}
                </ul>

                <ul className="space-y-2 mb-4 text-sm text-muted-foreground">
                  {plan.limitsText.map((l, i) => (
                    <li key={i}>• {l}</li>
                  ))}
                </ul>

                <div className="mb-6 text-sm">
                  <p className="font-medium mb-1">Comissão por transação</p>
                  <p>Locação: R$ {plan.commission.locacao}</p>
                  <p>Compra e Venda: R$ {plan.commission.compraVenda}</p>
                </div>

                <Button
                  variant={plan.recommended ? "default" : "outline"}
                  size="lg"
                  disabled={plan.current}
                  className="w-full"
                >
                  {plan.current ? "Seu plano atual" : plan.cta}
                </Button>

                <p className="text-xs text-muted-foreground text-center mt-2">{plan.trial}</p>
              </div>
            ))}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="bg-card rounded-xl border border-border shadow-sm overflow-hidden"
        >
          <div className="p-6 border-b border-border flex items-center justify-between">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary-600" />
              Histórico de Faturas
            </h2>
            <Button variant="link" size="sm">
              Ver todas
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  <th className="px-6 py-4 font-medium">Fatura</th>
                  <th className="px-6 py-4 font-medium">Data</th>
                  <th className="px-6 py-4 font-medium">Valor</th>
                  <th className="px-6 py-4 font-medium">Status</th>
                  <th className="px-6 py-4 font-medium text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {INVOICES.map((inv) => (
                  <tr key={inv.id} className="hover:bg-muted/50 transition-colors">
                    <td className="px-6 py-4 font-medium text-foreground">{inv.id}</td>
                    <td className="px-6 py-4 text-muted-foreground">{inv.date}</td>
                    <td className="px-6 py-4 text-foreground">{inv.amount}</td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center gap-1.5 py-1 px-2.5 rounded-full text-xs font-medium bg-status-ok-soft text-status-ok border border-status-ok/30">
                        <span className="w-1.5 h-1.5 rounded-full bg-status-ok" />
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <a href={inv.pdf} className="text-primary-600 hover:text-primary-800 font-medium">
                        Download PDF
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

