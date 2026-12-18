import { AlertCircle, ArrowLeftRight, BadgeDollarSign, Banknote, BookOpenText, ChevronRight, FileBarChart, HandCoins, Landmark, Receipt, Repeat, Stamp, Wallet } from "lucide-react";
import { useNavigate } from "react-router";

import FinanceDashboard from "./FinanceDashboard";
import { FinanceAreaNav } from "../components/finance/FinanceAreaNav";
import { CrossSellBanner } from "../components/subscription/CrossSellBanner";
import { PageHeader } from "../ui/page-header";

const SHORTCUTS = [
  {
    to: "/financeiro/lancamentos",
    label: "Lançamentos",
    desc: "Uma visão por fato econômico, obrigações e caixa.",
    icon: BookOpenText,
    accent: "bg-muted text-foreground",
  },
  {
    to: "/financeiro/cobrancas",
    label: "Recebimentos",
    desc: "Cobranças a receber e pagamentos recebidos.",
    icon: Receipt,
    accent: "bg-status-ok-soft text-status-ok",
  },
  {
    to: "/financeiro/comissoes",
    label: "Comissões",
    desc: "Aprovação, pagamento e deduções dos corretores.",
    icon: HandCoins,
    accent: "bg-primary-50 text-primary-600",
  },
  {
    to: "/financeiro/adiantamentos",
    label: "Adiantamentos",
    desc: "Valores adiantados a corretores e saldo a recuperar.",
    icon: Banknote,
    accent: "bg-status-warning-soft text-status-warning",
  },
  {
    to: "/financeiro/impostos",
    label: "Impostos retidos",
    desc: "IRRF, INSS e ISS retidos e baixa de guias.",
    icon: Stamp,
    accent: "bg-muted text-foreground",
  },
  {
    to: "/financeiro/repasses",
    label: "Repasses",
    desc: "Repasse ao proprietário (locação e venda).",
    icon: ArrowLeftRight,
    accent: "bg-status-info-soft text-status-info",
  },
  {
    to: "/financeiro/contas",
    label: "Contas & encargos",
    desc: "Obrigações administradas, pagamentos e referências.",
    icon: Landmark,
    accent: "bg-status-warning-soft text-status-warning",
  },
  {
    to: "/financeiro/conciliacao",
    label: "Conferência",
    desc: "Baixas e vencimentos dos lançamentos internos.",
    icon: Repeat,
    accent: "bg-muted text-muted-foreground",
  },
  {
    to: "/financeiro/payouts",
    label: "Ordens de pagamento",
    desc: "Aprovação e liquidação de pagamentos fora da plataforma.",
    icon: BadgeDollarSign,
    accent: "bg-status-info-soft text-status-info",
  },
  {
    to: "/inadimplencia",
    label: "Inadimplência",
    desc: "Cobranças vencidas, garantias e processos.",
    icon: AlertCircle,
    accent: "bg-status-critical-soft text-status-critical",
  },
  {
    to: "/fiscal",
    label: "Fiscal",
    desc: "DIMOB, informes de rendimentos e calendário fiscal.",
    icon: FileBarChart,
    accent: "bg-primary-50 text-primary-600",
  },
];

/**
 * Página "Painel financeiro" — visão executiva. O FinanceDashboard já é
 * autônomo (busca via financialReportService). Os cards-atalho guiam do
 * analisar (Painel) para as áreas operacionais.
 */
export default function PainelFinanceiroPage() {
  const navigate = useNavigate();

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      <FinanceAreaNav />
      <PageHeader
        icon={<Wallet className="w-6 h-6" />}
        title="Painel financeiro"
        description="Visão executiva: posição atual, DRE, fluxo de caixa e extrato do proprietário."
      />

      <CrossSellBanner
        feature="reports"
        title="Relatórios Gerenciais, DRE e Indicadores de Carteira"
        description="Seu financeiro, repasses e DIMOB/Informes funcionam normalmente no Starter. Evolua para o Pro para liberar relatórios gerenciais completos e DRE."
        trialDescription="Você está testando a visão executiva financeira e os relatórios gerenciais do plano Pro gratuitamente durante o seu período de teste."
        storageKey="suitee:cross-sell:finance-reports"
      />

      <FinanceDashboard embedded />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {SHORTCUTS.map((s) => (
          <button
            key={s.to}
            type="button"
            onClick={() => navigate(s.to)}
            className="group rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition-all hover:border-primary-200 hover:shadow-md hover:-translate-y-0.5"
          >
            <div className={`mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border ${s.accent}`}>
              <s.icon className="h-5 w-5" />
            </div>
            <p className="flex items-center gap-1 text-sm font-bold text-foreground">
              {s.label}
              <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{s.desc}</p>
          </button>
        ))}
      </div>
    </div>
  );
}
