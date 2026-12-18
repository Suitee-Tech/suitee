import type { SetStateAction } from "react";
import {
  TrendingDown,
  Clock,
  AlertCircle,
  Eye,
  FileText,
  Plus,
  Info,
  DollarSign,
  Check,
  Users,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { Button } from "../../../ui/button";
import { MetricValue } from "../../../ui/metric-value";
import { MoneyInput } from "../../../ui/money-input";
import { PercentInput } from "../../../ui/percent-input";
import { formatCurrency } from "../presentation";
import type { Transaction } from "../../../types/transaction";
import type { FinanceDraftDispatch, FinanceFiltersDispatch } from "../state";
import { LancamentoPreviewPanel } from "./LancamentoPreviewPanel";
import { RecentLaunchesTable } from "./RecentLaunchesTable";
import { ParticipantRow } from "./ParticipantRow";
import { NativeSelect } from "../../../ui/native-select";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface LancamentosTabProps {
  // Context / data
  focusMode: boolean;
  contracts: Array<{ id: string; type?: string; client?: string; property_title?: string; value?: number; commission_pct?: number; deal_id?: string; display_id?: string }>;
  deals: Array<{ id: string; stage?: string; type?: string; client?: string; property?: string; value?: number; commission?: number; brokerParticipations?: Array<{ broker_id?: string; role?: string; percentage?: number }> }>;
  transactions: Transaction[];
  brokers: Array<{ id: string; name: string }>;
  tenantDefaults: { rent: number; sale: number; adminFeePct: number };
  navigate: (path: string) => void;

  // Draft state (read)
  lancamentoTipo: "recebimento" | "comissao";
  lancamentoOrigem: "venda" | "locacao";
  selectedContractId: string;
  selectedBeneficiaryId: string;
  selectedBeneficiaryName: string;
  baseValue: number;
  commissionPercent: number;
  distributeCommission: boolean;
  paymentPlanLabel: string;
  firstDueDate: string;
  discountSummary: string;
  loadingCommission: boolean;
  commissionDataLoaded: boolean;
  commissionDataError: string | undefined;

  // Computed
  commissionBrokerParticipants: Array<{ id: number; role: string; name: string; percent: number; brokerId?: string }>;
  commissionDistribution: { totalPercentage: number; brokerPercentage: number; agencyPercentage: number; invalid: boolean; overallocated: boolean };
  payableCommissionParticipants: Array<{ id: number; role: string; name: string; percent: number; brokerId?: string }>;
  totalCommissionValue: number;
  commissionAllocationPreview: { brokerPoolCents: number; brokerCents: number[]; agencyCents: number };
  ownerSalePreviewCents: number;
  isRentReceipt: boolean;
  adminFeePreviewCents: number;
  ownerRentPreviewCents: number;

  // Form state
  formTouched: Record<string, boolean>;
  formErrors: Record<string, string>;
  hasErrors: boolean;
  showPreview: boolean;
  shakeKey: number;
  manualPostingSaving: boolean;

  // Filter state
  lancDateFrom: string;
  lancDateTo: string;

  // Dispatch / setters
  draftDispatch: FinanceDraftDispatch;
  filtersDispatch: FinanceFiltersDispatch;
  setFormTouched: React.Dispatch<SetStateAction<Record<string, boolean>>>;
  setShowPreview: React.Dispatch<SetStateAction<boolean>>;
  setShakeKey: React.Dispatch<SetStateAction<number>>;
  clearDraft: () => void;
  markTouched: (field: string) => void;

  // Handlers
  handleOrigemChange: (origem: "venda" | "locacao") => void;
  handleContractChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  handleBeneficiaryChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  handleParticipantPercentChange: (id: number, newPercent: string) => void;
  handleParticipantBrokerChange: (id: number, brokerId: string) => void;
  handleParticipantRoleChange: (id: number, role: string) => void;
  handleAddParticipant: () => void;
  handleRemoveParticipant: (id: number) => void;
  handleManualPosting: () => Promise<void>;

  // Selected contract details (resolved)
  selectedContract: { id: string; client?: string; property_title?: string } | undefined;
}

// ─── Main component ───────────────────────────────────────────────────────────

export function LancamentosTab({
  focusMode,
  contracts,
  deals,
  transactions,
  brokers,
  tenantDefaults,
  navigate,
  lancamentoTipo,
  lancamentoOrigem,
  selectedContractId,
  selectedBeneficiaryId,
  selectedBeneficiaryName,
  baseValue,
  commissionPercent,
  distributeCommission,
  paymentPlanLabel,
  firstDueDate,
  discountSummary,
  loadingCommission,
  commissionDataLoaded,
  commissionDataError,
  commissionBrokerParticipants,
  commissionDistribution,
  payableCommissionParticipants,
  totalCommissionValue,
  commissionAllocationPreview,
  ownerSalePreviewCents,
  isRentReceipt,
  adminFeePreviewCents,
  ownerRentPreviewCents,
  formTouched,
  formErrors,
  hasErrors,
  showPreview,
  shakeKey,
  manualPostingSaving,
  lancDateFrom,
  lancDateTo,
  draftDispatch,
  filtersDispatch,
  setFormTouched,
  setShowPreview,
  setShakeKey,
  clearDraft,
  markTouched,
  handleOrigemChange,
  handleContractChange,
  handleBeneficiaryChange,
  handleParticipantPercentChange,
  handleParticipantBrokerChange,
  handleParticipantRoleChange,
  handleAddParticipant,
  handleRemoveParticipant,
  handleManualPosting,
  selectedContract,
}: LancamentosTabProps) {
  const filteredContracts = contracts.filter((c) => c.type === lancamentoOrigem);
  const convertedDeals = deals.filter((d) =>
    d.stage === "Concluído" &&
    (d.type?.toLowerCase() === lancamentoOrigem || (d.type === "Locação" && lancamentoOrigem === "locacao")),
  );
  const availableSources = [
    ...filteredContracts.map((c) => ({ id: c.id, title: c.property_title, client: c.client, isDeal: false })),
    ...convertedDeals.map((d) => ({ id: d.id, title: d.property, client: d.client, isDeal: true })),
  ];

  const hasDateFilter = lancDateFrom || lancDateTo;
  const recentLaunches = transactions
    .filter((t) => ["receita", "comissao", "repasse"].includes(t.type))
    .filter((t) => {
      if (!hasDateFilter) return true;
      return (!lancDateFrom || t.date >= lancDateFrom) && (!lancDateTo || t.date <= lancDateTo);
    })
    .slice(0, hasDateFilter ? 50 : 5)
    .map((tx) => {
      const contract = contracts.find((c) => c.id === tx.contractId);
      return { ...tx, contractLabel: contract?.property_title || tx.contractId, client: contract?.client || "N/A" };
    });

  const totalReceitas = transactions.filter((t) => t.type === "receita").reduce((a, t) => a + Math.abs(t.value), 0);
  const totalComissoes = transactions.filter((t) => t.type === "comissao" || t.type === "repasse").reduce((a, t) => a + Math.abs(t.value), 0);
  const totalPendentes = transactions.filter((t) => (t.type === "receita" || t.type === "comissao") && t.status === "Pendente").length;

  const summaryStats = [
    { label: "Receitas Lançadas", value: formatCurrency(totalReceitas), icon: DollarSign, iconBg: "bg-status-ok-soft", iconColor: "text-status-ok" },
    { label: "Comissões geradas", value: formatCurrency(totalComissoes), icon: TrendingDown, iconBg: "bg-primary-100", iconColor: "text-primary-600" },
    { label: "Pendentes", value: String(totalPendentes), icon: Clock, iconBg: "bg-status-warning-soft", iconColor: "text-status-warning" },
    { label: "Contratos Ativos", value: String(contracts.length), icon: FileText, iconBg: "bg-muted", iconColor: "text-muted-foreground" },
  ];

  const totalDistribuido = commissionDistribution.brokerPercentage;
  const saldoRestante = commissionDistribution.agencyPercentage;

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <AnimatePresence>
        {!focusMode && (
          <motion.div
            initial={{ opacity: 0, height: 0, marginBottom: 0 }}
            animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
            exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: "hidden" }}
            transition={{ duration: 0.3, ease: "easeInOut" }}
          >
            <div className="bg-primary-50/50 border border-primary-200 rounded-2xl p-5">
              <div className="flex items-start gap-4">
                <div className="p-2.5 bg-primary-100 rounded-xl shrink-0">
                  <DollarSign className="w-5 h-5 text-primary-600" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground mb-1">Fluxo de geração</h3>
                  <p className="text-sm text-muted-foreground">
                    1. Selecione a origem (Venda ou Locação) e o contrato. <br />
                    2. Gere recebimentos ou configure o comissionamento. <br />
                    3. Adicione corretores e participantes para distribuir a comissão.
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header + Stats Cards */}
      <AnimatePresence>
        {!focusMode && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0, overflow: "hidden" }}
            transition={{ duration: 0.3, ease: "easeInOut" }}
          >
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
              <div>
                <div className="flex items-center gap-3">
                  <h2 className="text-2xl font-bold text-foreground">Geração por contrato</h2>
                  <span className="px-2.5 py-0.5 bg-muted text-muted-foreground text-xs font-bold rounded-full border border-border">
                    {transactions.length} registros
                  </span>
                </div>
                <p className="text-sm text-muted-foreground mt-1">
                  Gere recebimentos de contratos e distribua comissionamentos
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
              {summaryStats.map((stat, i) => (
                <div key={i} className="bg-card rounded-2xl border border-border p-4 shadow-sm min-w-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={clsx("w-10 h-10 shrink-0 rounded-xl flex items-center justify-center", stat.iconBg)}>
                      <stat.icon className={clsx("w-5 h-5", stat.iconColor)} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-micro font-bold text-muted-foreground uppercase tracking-wider truncate">
                        {stat.label}
                      </p>
                      <MetricValue value={stat.value} size="md" wrapperClassName="mt-0.5" className="text-foreground" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Form Card */}
      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary-50 rounded-xl">
              {lancamentoTipo === "recebimento" ? (
                <DollarSign className="w-5 h-5 text-primary-600" />
              ) : (
                <TrendingDown className="w-5 h-5 text-primary-600" />
              )}
            </div>
            <div>
              <h3 className="font-bold text-foreground">
                {lancamentoTipo === "recebimento" ? "Novo Recebimento" : "Novo Comissionamento"}
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {lancamentoTipo === "recebimento"
                  ? "Lance um recebimento vinculado a contrato"
                  : "Registre comissão para corretor ou parceiro"}
              </p>
            </div>
          </div>

          <div className="flex bg-muted p-1 rounded-xl border border-border">
            <button
              onClick={() => {
                draftDispatch({ type: "SET_TIPO", tipo: "recebimento" });
                setShowPreview(false);
              }}
              className={clsx(
                "px-4 py-2 text-xs font-bold rounded-lg transition-all",
                lancamentoTipo === "recebimento"
                  ? "bg-card text-primary-700 shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Recebimento
            </button>
            <button
              onClick={() => {
                draftDispatch({ type: "SET_TIPO", tipo: "comissao" });
                setShowPreview(false);
              }}
              className={clsx(
                "px-4 py-2 text-xs font-bold rounded-lg transition-all",
                lancamentoTipo === "comissao"
                  ? "bg-card text-primary-700 shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Comissão
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6">
          <div>
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">
              Origem do Contrato
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => handleOrigemChange("venda")}
                className={clsx(
                  "flex-1 py-2.5 rounded-xl text-sm font-bold transition-all border",
                  lancamentoOrigem === "venda"
                    ? "bg-primary-50 border-primary-200 text-primary-700"
                    : "bg-card border-border text-muted-foreground hover:bg-muted",
                )}
              >
                Venda de Imóvel
              </button>
              <button
                onClick={() => handleOrigemChange("locacao")}
                className={clsx(
                  "flex-1 py-2.5 rounded-xl text-sm font-bold transition-all border",
                  lancamentoOrigem === "locacao"
                    ? "bg-primary-50 border-primary-200 text-primary-700"
                    : "bg-card border-border text-muted-foreground hover:bg-muted",
                )}
              >
                Locação
              </button>
            </div>
          </div>

          {lancamentoTipo === "recebimento" ? (
            <>
              <div className="bg-muted rounded-xl p-5 border border-border space-y-4">
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                  Dados do Recebimento
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <motion.div
                    key={`contract-shake-${shakeKey}`}
                    animate={
                      formTouched.contractId && formErrors.contractId && shakeKey > 0
                        ? { x: [0, -8, 8, -8, 8, -4, 4, 0] }
                        : {}
                    }
                    transition={{ duration: 0.4 }}
                  >
                    <label htmlFor="lanc-recv-contract" className="block text-sm font-medium text-foreground mb-1.5">
                      Contrato / Imóvel <span className="text-status-critical">*</span>
                    </label>
                    <NativeSelect
                      id="lanc-recv-contract"
                      value={selectedContractId}
                      onChange={handleContractChange}
                      onBlur={() => markTouched("contractId")}
                      className={clsx(
                        "w-full px-3 py-2.5 bg-card border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
                        formTouched.contractId && formErrors.contractId
                          ? "border-status-critical/40 focus:ring-status-critical/20 focus:border-status-critical"
                          : "border-border focus:ring-primary-600/20 focus:border-primary-600",
                      )}
                    >
                      <option value="">Selecione o contrato ou negócio</option>
                      {availableSources.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.isDeal ? "[Negócio] " : ""}
                          {s.id} - {s.title} ({s.client})
                        </option>
                      ))}
                    </NativeSelect>
                    {formTouched.contractId && formErrors.contractId && (
                      <p className="text-caption text-status-critical font-medium mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" /> {formErrors.contractId}
                      </p>
                    )}
                  </motion.div>
                  <div>
                    <label htmlFor="lanc-recv-payer" className="block text-sm font-medium text-foreground mb-1.5">
                      Cliente Pagador
                    </label>
                    <input
                      id="lanc-recv-payer"
                      type="text"
                      className="w-full px-3 py-2.5 bg-muted border border-border rounded-xl text-sm text-muted-foreground"
                      disabled
                      value={selectedContract?.client || ""}
                      placeholder="Automático ao selecionar contrato"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <motion.div
                    key={`value-shake-${shakeKey}`}
                    animate={
                      formTouched.baseValue && formErrors.baseValue && shakeKey > 0
                        ? { x: [0, -8, 8, -8, 8, -4, 4, 0] }
                        : {}
                    }
                    transition={{ duration: 0.4 }}
                  >
                    <label htmlFor="lanc-recv-amount" className="block text-sm font-medium text-foreground mb-1.5">
                      Valor Total (R$) <span className="text-status-critical">*</span>
                    </label>
                    <MoneyInput
                      id="lanc-recv-amount"
                      value={typeof baseValue === "number" ? baseValue : undefined}
                      onChange={(v) => draftDispatch({ type: "SET_BASE_VALUE", value: v ?? 0 })}
                      onBlur={() => markTouched("baseValue")}
                      placeholder="0,00"
                      className={clsx(
                        "w-full px-3 py-2.5 bg-card border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
                        formTouched.baseValue && formErrors.baseValue
                          ? "border-status-critical/40 focus:ring-status-critical/20 focus:border-status-critical"
                          : "border-border focus:ring-primary-600/20 focus:border-primary-600",
                      )}
                    />
                    {formTouched.baseValue && formErrors.baseValue && (
                      <p className="text-caption text-status-critical font-medium mt-1 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" /> {formErrors.baseValue}
                      </p>
                    )}
                  </motion.div>
                  <div>
                    <label htmlFor="lanc-recv-plan" className="block text-sm font-medium text-foreground mb-1.5">
                      {lancamentoOrigem === "venda" ? "Parcelas" : "Recorrencia"}
                    </label>
                    <NativeSelect
                      id="lanc-recv-plan"
                      value={paymentPlanLabel}
                      onChange={(e) => draftDispatch({ type: "SET_PAYMENT_PLAN", label: e.target.value })}
                      className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                    >
                      {paymentPlanLabel && (
                        <option value={paymentPlanLabel}>{paymentPlanLabel} (da esteira)</option>
                      )}
                      {lancamentoOrigem === "venda" ? (
                        <>
                          <option value="A vista (1x)">A vista (1x)</option>
                          <option value="Entrada + 12x">Entrada + 12x</option>
                          <option value="Entrada + 24x">Entrada + 24x</option>
                        </>
                      ) : (
                        <>
                          <option value="Mensal">Mensal</option>
                          <option value="Anual">Anual</option>
                        </>
                      )}
                    </NativeSelect>
                  </div>
                  <div>
                    <label htmlFor="lanc-recv-due-date" className="block text-sm font-medium text-foreground mb-1.5">
                      1o Vencimento
                    </label>
                    <input
                      id="lanc-recv-due-date"
                      type="date"
                      value={firstDueDate}
                      onChange={(e) => draftDispatch({ type: "SET_FIRST_DUE_DATE", value: e.target.value })}
                      className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="lanc-recv-category" className="block text-sm font-medium text-foreground mb-1.5">
                    Categoria / Conta
                  </label>
                  <NativeSelect id="lanc-recv-category">
                    <option>Receitas com Vendas</option>
                    <option>Receitas com Locação</option>
                    <option>Taxas Administrativas</option>
                  </NativeSelect>
                </div>

                {discountSummary && (
                  <div className="flex items-start gap-2 rounded-xl border border-primary-200 bg-primary-50/60 px-3 py-2.5 text-xs">
                    <span className="font-semibold text-primary-700 shrink-0">
                      Descontos aplicáveis (da esteira):
                    </span>
                    <span className="text-muted-foreground">{discountSummary}</span>
                  </div>
                )}
              </div>

              <div className="bg-muted rounded-xl border border-border overflow-hidden">
                <button
                  onClick={() => draftDispatch({ type: "SET_DISTRIBUTE", value: !distributeCommission })}
                  className="w-full flex items-center justify-between px-5 py-4 hover:bg-muted/50 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-primary-100 rounded-lg">
                      <Users className="w-4 h-4 text-primary-600" />
                    </div>
                    <div className="text-left">
                      <p className="text-sm font-bold text-foreground">Distribuir Comissionamentos</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Gerar contas a pagar para corretores e parceiros
                      </p>
                    </div>
                  </div>
                  <div
                    className={clsx(
                      "w-10 h-6 rounded-full transition-colors relative cursor-pointer shrink-0",
                      distributeCommission ? "bg-primary-600" : "bg-muted-foreground/30",
                    )}
                  >
                    <div
                      className={clsx(
                        "absolute top-0.5 w-5 h-5 bg-card rounded-full shadow-sm transition-transform",
                        distributeCommission ? "translate-x-4.5" : "translate-x-0.5",
                      )}
                    />
                  </div>
                </button>

                <AnimatePresence>
                  {distributeCommission && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="px-5 pb-5 space-y-4 border-t border-border pt-4">
                        {loadingCommission && (
                          <div className="flex items-center justify-center gap-3 py-6 bg-card rounded-xl border border-dashed border-border">
                            <div className="w-5 h-5 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
                            <p className="text-sm text-muted-foreground">
                              Carregando dados de comissionamento...
                            </p>
                          </div>
                        )}

                        {/* Error/alert banner */}
                        {commissionDataError && !loadingCommission && (
                          <div className="flex items-start gap-3 p-4 bg-status-warning-soft border border-status-warning/30 rounded-xl">
                            <AlertCircle className="w-5 h-5 text-status-warning shrink-0 mt-0.5" />
                            <div>
                              <p className="text-sm font-bold text-status-warning">Atenção</p>
                              <p className="text-xs text-status-warning/80 mt-0.5">{commissionDataError}</p>
                            </div>
                          </div>
                        )}

                        {/* Success banner */}
                        {commissionDataLoaded &&
                          !loadingCommission &&
                          !commissionDataError &&
                          commissionBrokerParticipants.length > 0 && (
                            <div className="flex items-start gap-3 p-4 bg-status-ok-soft border border-status-ok/30 rounded-xl">
                              <Check className="w-5 h-5 text-status-ok shrink-0 mt-0.5" />
                              <div>
                                <p className="text-sm font-bold text-status-ok">Dados carregados</p>
                                <p className="text-xs text-status-ok/80 mt-0.5">
                                  {commissionBrokerParticipants.length} participante(s) com comissionamento
                                  carregados automaticamente do contrato.
                                </p>
                              </div>
                            </div>
                          )}

                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label htmlFor="lanc-recv-comm-pct" className="block text-xs font-medium text-muted-foreground mb-1.5">
                              Comissão Total (%)
                            </label>
                            <div className="relative">
                              <PercentInput
                                id="lanc-recv-comm-pct"
                                value={commissionPercent}
                                onChange={(v) =>
                                  draftDispatch({ type: "SET_COMMISSION_PERCENT", value: v ?? 0 })
                                }
                                className="w-full pl-3 pr-8 py-2.5 bg-card border border-border rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                              />
                              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-medium">
                                %
                              </span>
                            </div>
                          </div>
                          <div>
                            <p className="block text-xs font-medium text-muted-foreground mb-1.5">
                              Valor a Distribuir
                            </p>
                            <div className="w-full px-3 py-2.5 bg-primary-50 border border-primary-200 rounded-xl text-sm font-bold text-primary-900 text-right">
                              {formatCurrency(totalCommissionValue)}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-2">
                          {commissionBrokerParticipants.map((p) => (
                            <ParticipantRow
                              key={p.id}
                              id={p.id}
                              role={p.role}
                              name={p.name}
                              brokerId={p.brokerId}
                              percent={p.percent}
                              totalVal={totalCommissionValue}
                              brokers={brokers}
                              handleParticipantBrokerChange={handleParticipantBrokerChange}
                              handleParticipantRoleChange={handleParticipantRoleChange}
                              handleParticipantPercentChange={handleParticipantPercentChange}
                              handleRemoveParticipant={handleRemoveParticipant}
                            />
                          ))}
                          {commissionBrokerParticipants.length === 0 && (
                            <div className="flex flex-col items-center justify-center py-6 text-center bg-card rounded-xl border border-dashed border-border">
                              <Users className="w-8 h-8 text-muted-foreground/60 mb-2" />
                              <p className="text-sm text-foreground font-medium">
                                Nenhum corretor pagável informado
                              </p>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                A comissão ficará integralmente com a imobiliária; você ainda pode adicionar
                                participantes.
                              </p>
                            </div>
                          )}
                        </div>

                        {commissionBrokerParticipants.length > 0 && (
                          <div className="bg-card rounded-xl border border-border p-3">
                            <div className="flex items-center justify-between text-xs mb-2">
                              <span className="font-medium text-muted-foreground">Distribuição Total</span>
                              <span
                                className={clsx(
                                  "font-bold",
                                  commissionDistribution.overallocated || commissionDistribution.invalid
                                    ? "text-status-critical"
                                    : "text-status-ok",
                                )}
                              >
                                {commissionDistribution.totalPercentage}% de 100%
                              </span>
                            </div>
                            <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                              <div
                                className={clsx(
                                  "h-full rounded-full transition-all",
                                  commissionDistribution.overallocated || commissionDistribution.invalid
                                    ? "bg-status-critical"
                                    : "bg-status-ok",
                                )}
                                style={{
                                  width: `${Math.min(commissionDistribution.totalPercentage, 100)}%`,
                                }}
                              />
                            </div>
                            {!commissionDistribution.overallocated && !commissionDistribution.invalid && (
                              <p className="text-micro text-muted-foreground font-medium mt-1.5">
                                Corretores: {totalDistribuido}% · Imobiliária: {saldoRestante}%
                                {saldoRestante > 0 ? " (restante automático, sem selecionar participante)" : ""}
                              </p>
                            )}
                            {commissionDistribution.overallocated && (
                              <p className="text-micro text-status-critical font-medium mt-1.5">
                                Excede em {totalDistribuido - 100}% o valor total
                              </p>
                            )}
                          </div>
                        )}

                        <Button variant="outline" onClick={handleAddParticipant} className="w-full">
                          <Plus className="w-4 h-4" /> Adicionar Parte
                        </Button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </>
          ) : (
            <div className="bg-muted rounded-xl p-5 border border-border space-y-4">
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Dados do Comissionamento
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <motion.div
                  key={`comissão-contract-shake-${shakeKey}`}
                  animate={
                    formTouched.contractId && formErrors.contractId && shakeKey > 0
                      ? { x: [0, -8, 8, -8, 8, -4, 4, 0] }
                      : {}
                  }
                  transition={{ duration: 0.4 }}
                >
                  <label htmlFor="lanc-comm-contract" className="block text-sm font-medium text-foreground mb-1.5">
                    Contrato de Origem <span className="text-status-critical">*</span>
                  </label>
                  <NativeSelect
                    id="lanc-comm-contract"
                    value={selectedContractId}
                    onChange={handleContractChange}
                    onBlur={() => markTouched("contractId")}
                    className={clsx(
                      "w-full px-3 py-2.5 bg-card border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
                      formTouched.contractId && formErrors.contractId
                        ? "border-status-critical/40 focus:ring-status-critical/20 focus:border-status-critical"
                        : "border-border focus:ring-primary-600/20 focus:border-primary-600",
                    )}
                  >
                    <option value="">Selecione o contrato ou negócio</option>
                    {availableSources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.isDeal ? "[Negócio] " : ""}
                        {s.id} - {s.title}
                      </option>
                    ))}
                  </NativeSelect>
                  {formTouched.contractId && formErrors.contractId && (
                    <p className="text-caption text-status-critical font-medium mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> {formErrors.contractId}
                    </p>
                  )}
                </motion.div>
                <motion.div
                  key={`beneficiary-shake-${shakeKey}`}
                  animate={
                    formTouched.beneficiary && formErrors.beneficiary && shakeKey > 0
                      ? { x: [0, -8, 8, -8, 8, -4, 4, 0] }
                      : {}
                  }
                  transition={{ duration: 0.4 }}
                >
                  <label htmlFor="lanc-comm-beneficiary" className="block text-sm font-medium text-foreground mb-1.5">
                    Corretor / Parceiro <span className="text-status-critical">*</span>
                  </label>
                  <NativeSelect
                    id="lanc-comm-beneficiary"
                    value={selectedBeneficiaryId}
                    onChange={handleBeneficiaryChange}
                    onBlur={() => markTouched("beneficiary")}
                    className={clsx(
                      "w-full px-3 py-2.5 bg-card border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
                      formTouched.beneficiary && formErrors.beneficiary
                        ? "border-status-critical/40 focus:ring-status-critical/20 focus:border-status-critical"
                        : "border-border focus:ring-primary-600/20 focus:border-primary-600",
                    )}
                  >
                    <option value="">Selecione o beneficiario</option>
                    {!selectedContractId ? (
                      <option disabled>Selecione um contrato primeiro</option>
                    ) : commissionBrokerParticipants.length > 0 ? (
                      commissionBrokerParticipants.map((p) => {
                        const brokerName = p.brokerId
                          ? brokers.find((b) => b.id === p.brokerId)?.name ||
                            p.name ||
                            `(escolher ${p.role})`
                          : p.name || `(escolher ${p.role})`;
                        return (
                          <option key={`${p.id}-${p.brokerId || p.role}`} value={p.brokerId || ""}>
                            {brokerName} ({p.role})
                          </option>
                        );
                      })
                    ) : brokers.length > 0 ? (
                      brokers.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))
                    ) : (
                      <option disabled>Nenhum corretor disponível</option>
                    )}
                  </NativeSelect>
                  {formTouched.beneficiary && formErrors.beneficiary && (
                    <p className="text-caption text-status-critical font-medium mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> {formErrors.beneficiary}
                    </p>
                  )}
                </motion.div>
              </div>

              {/* Error/alert banner para comissão avulsa */}
              {commissionDataError && (
                <div className="flex items-start gap-3 p-4 bg-status-warning-soft border border-status-warning/30 rounded-xl">
                  <AlertCircle className="w-5 h-5 text-status-warning shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-bold text-status-warning">Atenção</p>
                    <p className="text-xs text-status-warning/80 mt-0.5">{commissionDataError}</p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <motion.div
                  key={`comissão-value-shake-${shakeKey}`}
                  animate={
                    formTouched.baseValue && formErrors.baseValue && shakeKey > 0
                      ? { x: [0, -8, 8, -8, 8, -4, 4, 0] }
                      : {}
                  }
                  transition={{ duration: 0.4 }}
                >
                  <label htmlFor="lanc-comm-base" className="block text-sm font-medium text-foreground mb-1.5">
                    Base de Calculo (R$) <span className="text-status-critical">*</span>
                  </label>
                  <MoneyInput
                    id="lanc-comm-base"
                    value={typeof baseValue === "number" ? baseValue : undefined}
                    onChange={(v) => draftDispatch({ type: "SET_BASE_VALUE", value: v ?? 0 })}
                    onBlur={() => markTouched("baseValue")}
                    placeholder="0,00"
                    className={clsx(
                      "w-full px-3 py-2.5 bg-card border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
                      formTouched.baseValue && formErrors.baseValue
                        ? "border-status-critical/40 focus:ring-status-critical/20 focus:border-status-critical"
                        : "border-border focus:ring-primary-600/20 focus:border-primary-600",
                    )}
                  />
                  {formTouched.baseValue && formErrors.baseValue && (
                    <p className="text-caption text-status-critical font-medium mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> {formErrors.baseValue}
                    </p>
                  )}
                </motion.div>
                <div>
                  <label htmlFor="lanc-comm-pct" className="block text-sm font-medium text-foreground mb-1.5">
                    % Comissão {selectedBeneficiaryId ? "" : ""}
                  </label>
                  <div className="relative">
                    <PercentInput
                      id="lanc-comm-pct"
                      value={commissionPercent}
                      onChange={(v) => {
                        draftDispatch({ type: "SET_COMMISSION_PERCENT", value: v ?? 0 });
                        markTouched("commissionPercent");
                      }}
                      className={clsx(
                        "w-full pl-3 pr-8 py-2.5 bg-card border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all",
                        formTouched.commissionPercent && formErrors.commissionPercent
                          ? "border-status-critical/40 focus:ring-status-critical/20 focus:border-status-critical"
                          : "border-border focus:ring-primary-600/20 focus:border-primary-600",
                      )}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-medium">
                      %
                    </span>
                  </div>
                  {formTouched.commissionPercent && formErrors.commissionPercent && (
                    <p className="text-caption text-status-critical font-medium mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> {formErrors.commissionPercent}
                    </p>
                  )}
                </div>
                <div>
                  <p className="block text-sm font-medium text-foreground mb-1.5">
                    Valor a Pagar (R$)
                  </p>
                  <div className="w-full px-3 py-2.5 bg-status-ok-soft border border-status-ok/30 rounded-xl text-sm font-bold text-status-ok text-right">
                    {formatCurrency(totalCommissionValue)}
                  </div>
                </div>
              </div>

              {lancamentoOrigem === "locacao" && (
                <div className="bg-primary-50 p-4 rounded-xl border border-primary-100 flex items-start gap-3">
                  <Info className="w-4 h-4 text-primary-600 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <p className="font-bold text-primary-900">Regra de Locação</p>
                    <p className="text-primary-700 mt-0.5">
                      Normalmente a comissão de locação equivale a 1 ou mais aluguéis, ou porcentagem da taxa
                      de administração mensal.
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="lanc-comm-condition" className="block text-sm font-medium text-foreground mb-1.5">
                    Condicao de Pagamento
                  </label>
                  <NativeSelect id="lanc-comm-condition">
                    <option>A vista (Ato do recebimento)</option>
                    <option>Parcelado (Conforme cliente pagar)</option>
                  </NativeSelect>
                </div>
                <div>
                  <label htmlFor="lanc-comm-due-date" className="block text-sm font-medium text-foreground mb-1.5">
                    Data Prevista de Pgto
                  </label>
                  <input
                    id="lanc-comm-due-date"
                    type="date"
                    className="w-full px-3 py-2.5 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 transition-all"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-between pt-2">
            <Button
              variant="ghost"
              onClick={() => {
                const hadData = selectedContractId || baseValue > 0;
                draftDispatch({ type: "CLEAR", commissionPercent: tenantDefaults.sale });
                draftDispatch({ type: "SET_COMMISSION_ERROR", error: "" });
                setFormTouched({});
                setShowPreview(false);
                clearDraft();
                if (hadData) toast.info("Formulário limpo", { description: "Todos os campos foram resetados." });
              }}
            >
              Limpar
            </Button>
            <Button
              onClick={() => {
                // Mark all as touched to show errors
                setFormTouched({
                  contractId: true,
                  baseValue: true,
                  beneficiary: true,
                  commissionPercent: true,
                });
                if (hasErrors) {
                  setShakeKey((prev) => prev + 1);
                  toast.error("Preencha os campos obrigatorios", {
                    description: Object.values(formErrors).join(". "),
                  });
                  return;
                }
                setShowPreview(true);
              }}
            >
              <Eye className="w-4 h-4" /> Revisar Lançamento
            </Button>
          </div>

          {/* Preview Panel */}
          <AnimatePresence>
            {showPreview && !hasErrors && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="overflow-hidden"
              >
                <LancamentoPreviewPanel
                  lancamentoTipo={lancamentoTipo}
                  lancamentoOrigem={lancamentoOrigem}
                  selectedContract={selectedContract}
                  selectedContractId={selectedContractId}
                  selectedBeneficiaryName={selectedBeneficiaryName}
                  baseValue={baseValue}
                  commissionPercent={commissionPercent}
                  totalCommissionValue={totalCommissionValue}
                  commissionAllocationPreview={commissionAllocationPreview}
                  ownerSalePreviewCents={ownerSalePreviewCents}
                  isRentReceipt={isRentReceipt}
                  adminFeePreviewCents={adminFeePreviewCents}
                  ownerRentPreviewCents={ownerRentPreviewCents}
                  tenantDefaults={tenantDefaults}
                  distributeCommission={distributeCommission}
                  payableCommissionParticipants={payableCommissionParticipants}
                  commissionDistribution={commissionDistribution}
                  saldoRestante={saldoRestante}
                  manualPostingSaving={manualPostingSaving}
                  handleManualPosting={handleManualPosting}
                  setShowPreview={setShowPreview}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Recent Launches Table */}
      <RecentLaunchesTable
        recentLaunches={recentLaunches}
        hasDateFilter={!!hasDateFilter}
        lancDateFrom={lancDateFrom}
        lancDateTo={lancDateTo}
        filtersDispatch={filtersDispatch}
        navigate={navigate}
      />
    </div>
  );
}
