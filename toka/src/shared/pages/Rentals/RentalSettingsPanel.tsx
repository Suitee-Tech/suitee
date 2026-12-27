import { useConfirmAction } from "../../hooks/useConfirmAction";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import {
 AlertCircle,
 Bell,
 CheckCircle2,
 Clock,
 DollarSign,
 Mail,
 Pencil,
 Percent,
 Plus,
 Receipt,
 RefreshCw,
 Settings,
 Layers3,
 Trash2,
 TrendingUp,
 Zap,
} from "lucide-react";
import { clsx } from "clsx";
import { EmptyState } from "../../ui/EmptyState";
import { Button } from "../../ui/button";
import { DatePicker } from "../../ui/date-picker";
import { Skeleton } from "../../ui/skeleton";
import { ExpandableSidePanel } from "../../components/ExpandableSidePanel";
import type { UtilityAccount, UtilityAccountType } from "../../services/utilityAccount.service";
import type { ReminderRule } from "../../services/reminderRule.service";
import type { ModalState } from "./presentation";
import type { RentalChargeConfig } from "../../rentals/types";
import { parseMoneyBR } from "../../utils/format";
import { billingMonths } from "../../lib/finance/rentalProration";

type SettingsTab = "plano" | "contas" | "regua";

type MutationState = {
 isPending: boolean;
 mutate: (...args: any[]) => void;
};

type ChargeConfigForm = {
 monthlyAmount: string;
 defaultDueDay: string;
 firstChargeDate: string;
 firstChargeType: "same_month_pro_rata" | "next_month_accumulated";
 adminFeePct: string;
 lateFeePct: string;
 monthlyInterestPct: string;
};

type SelectedRentalContract = {
 id: string;
 client?: string;
 property_title?: string;
 display_id?: string;
 value?: number;
 adjust_index?: string;
 index?: string;
};

export interface RentalSettingsPanelProps {
 selectedContract: SelectedRentalContract | null;
 activeModal: ModalState;
 setActiveModal: Dispatch<SetStateAction<ModalState>>;
 settingsTab: SettingsTab;
 setSettingsTab: Dispatch<SetStateAction<SettingsTab>>;
 formatCurrency: (value: number) => string;
 utilityAccounts: UtilityAccount[];
 utilityAccountsLoading: boolean;
 updateUtilityAccountMutation: MutationState;
 reminderRules: ReminderRule[];
 reminderRulesLoading: boolean;
 updateReminderRuleMutation: MutationState;
 deleteReminderRuleMutation: MutationState & { mutateAsync: (id: string) => Promise<unknown> };
 runRemindersNowMutation: MutationState & { mutateAsync: () => Promise<unknown> };
 setEditingRule: Dispatch<SetStateAction<ReminderRule | null>>;
 setReminderRuleModalOpen: Dispatch<SetStateAction<boolean>>;
 editingPaymentForAccount: string | null;
 setEditingPaymentForAccount: Dispatch<SetStateAction<string | null>>;
 paymentMethodDraft: string;
 setPaymentMethodDraft: Dispatch<SetStateAction<string>>;
 utilityTypeLabel: (type: UtilityAccountType) => string;
 utilityTypeIcon: (type: UtilityAccountType) => ReactNode;
 rentalChargeConfig?: RentalChargeConfig | null;
 rentalChargeConfigLoading: boolean;
 chargesCount: number;
 defaultAdminFeePct: number;
 defaultLateFeePct: number;
 defaultMonthlyInterestPct: number;
 onOpenComposition: () => void;
 onLaunchUtilityCharge: (account: UtilityAccount) => void;
 onEditUtilityAccount?: (account: UtilityAccount) => void;
 canSyncBundledBills?: boolean;
 onSyncBundledBills?: () => void;
 syncBundledBillsPending?: boolean;
 createRentalChargeConfigMutation: MutationState;
 updateRentalChargeConfigMutation: MutationState;
 generateRentalChargesMutation: MutationState;
 chargeConfigForm: ChargeConfigForm;
 setChargeConfigForm: Dispatch<SetStateAction<ChargeConfigForm>>;
 updateContractRatesMutation: MutationState;
 handleSaveContractRates: () => void;
 handleSaveChargeConfig: () => void | Promise<void>;
 handleGenerateCharges: () => void;
 chargeConfigLocked: boolean;
}

function RentalSettingsSkeleton({ label }: { label: string }) {
 return (
 <div className="space-y-4" role="status" aria-label={label}>
 <Skeleton className="h-20 w-full rounded-xl" />
 <div className="grid grid-cols-2 gap-4">
 <Skeleton className="h-16 rounded-xl" />
 <Skeleton className="h-16 rounded-xl" />
 </div>
 <Skeleton className="h-28 w-full rounded-xl" />
 <span className="sr-only">{label}</span>
 </div>
 );
}

export function RentalSettingsPanel({
 selectedContract,
 activeModal,
 setActiveModal,
 settingsTab,
 setSettingsTab,
 formatCurrency,
 utilityAccounts,
 utilityAccountsLoading,
 updateUtilityAccountMutation,
 reminderRules,
 reminderRulesLoading,
 updateReminderRuleMutation,
 deleteReminderRuleMutation,
 runRemindersNowMutation,
 setEditingRule,
 setReminderRuleModalOpen,
 editingPaymentForAccount,
 setEditingPaymentForAccount,
 paymentMethodDraft,
 setPaymentMethodDraft,
 utilityTypeLabel,
 utilityTypeIcon,
 rentalChargeConfig,
 rentalChargeConfigLoading,
 chargesCount,
 defaultAdminFeePct,
 defaultLateFeePct,
 defaultMonthlyInterestPct,
 onOpenComposition,
 onLaunchUtilityCharge,
 onEditUtilityAccount,
 canSyncBundledBills = false,
 onSyncBundledBills,
 syncBundledBillsPending = false,
 createRentalChargeConfigMutation,
 updateRentalChargeConfigMutation,
 generateRentalChargesMutation,
 chargeConfigForm,
 setChargeConfigForm,
 updateContractRatesMutation,
 handleSaveContractRates,
 handleSaveChargeConfig,
 handleGenerateCharges,
 chargeConfigLocked,
}: RentalSettingsPanelProps) {
 const { confirmAction, confirmationDialog } = useConfirmAction();
 if (!selectedContract || activeModal !== 'cobrancas') return null;
 const monthlyBase = rentalChargeConfig
   ? rentalChargeConfig.monthly_amount / 100
   : (parseMoneyBR(chargeConfigForm.monthlyAmount) ?? selectedContract.value ?? 0);
 const configuredAdminFee = parseMoneyBR(chargeConfigForm.adminFeePct);
 const effectiveAdminFeePct =
   configuredAdminFee !== null && Number.isFinite(configuredAdminFee) && configuredAdminFee >= 0 && configuredAdminFee <= 100
     ? configuredAdminFee
     : defaultAdminFeePct;
 const bundledTotal = (rentalChargeConfig?.bundled_items ?? [])
   .filter((item) => item.enabled)
   .reduce((total, item) => total + item.amount_cents / 100, 0);
 const agencyRevenue = monthlyBase * (effectiveAdminFeePct / 100);
 const ownerBaseEstimate = Math.max(monthlyBase - agencyRevenue, 0);
 const expectedChargesCount = (() => {
   if (!rentalChargeConfig) return null;
   const startISO = rentalChargeConfig.start_date?.slice(0, 10) ?? "";
   const endISO = rentalChargeConfig.end_date?.slice(0, 10) ?? "";
   const months = billingMonths(startISO, endISO);
   if (months <= 0) return null;
   return rentalChargeConfig.first_charge_type === "next_month_accumulated"
     ? Math.max(1, months - 1)
     : months;
 })();
 const allScheduledChargesIssued =
   Boolean(rentalChargeConfig) &&
   chargesCount > 0 &&
   expectedChargesCount !== null &&
   chargesCount >= expectedChargesCount;
 const modeLabel = (account: UtilityAccount) => {
   if (account.billing_mode === 'VARIABLE_SEPARATE') return 'Variável por mês';
   if (account.billing_mode === 'BUNDLED') return 'Inclusa no aluguel';
   return 'Somente acompanhamento';
 };
 return (
 <>
 {confirmationDialog}
 <ExpandableSidePanel
 open={true}
 onClose={() => setActiveModal('none')}
 defaultSize="3xl"
 expandedSize="full"
 bgClass="bg-muted"
 renderHeader={({ expandButton, closeButton }) => (
 <div className="bg-card px-4 py-3.5 sm:px-6 sm:py-4 border-b border-border flex items-center justify-between gap-3 z-10 shrink-0">
 <div className="flex items-center gap-3 min-w-0 flex-1">
 <div className="p-2 bg-primary-50 text-primary-700 rounded-lg shrink-0">
 <Settings className="w-5 h-5" />
 </div>
 <div className="min-w-0 flex-1">
 <h2 className="text-base sm:text-lg font-bold text-foreground leading-tight">
 Plano financeiro da locação
 </h2>
 <p className="text-xs sm:text-sm text-muted-foreground break-words">
 {`${selectedContract.client || 'Inquilino não informado'} · ${selectedContract.property_title || 'Imóvel não informado'} · ${selectedContract.display_id ?? selectedContract.id.slice(0, 8)}`}
 </p>
 </div>
 </div>
 <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
 {expandButton}
 {closeButton}
 </div>
 </div>
 )}
 >
 <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden">
 <div className="p-4 sm:p-6 min-w-0">
 <div role="tablist" aria-label="Etapas do plano financeiro" className="flex flex-wrap gap-1 p-1 bg-muted rounded-xl mb-5 sm:mb-6">
 <button type="button" role="tab" aria-selected={settingsTab === 'plano'} onClick={() => setSettingsTab('plano')} className={clsx("flex-auto min-w-[140px] px-3 py-2 text-xs sm:text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-1.5 sm:gap-2", settingsTab === 'plano' ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
 <DollarSign className="w-4 h-4 shrink-0" /> Plano e composição
 </button>
 <button type="button" role="tab" aria-selected={settingsTab === 'contas'} onClick={() => setSettingsTab('contas')} className={clsx("flex-auto min-w-[140px] px-3 py-2 text-xs sm:text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-1.5 sm:gap-2", settingsTab === 'contas' ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
 <Settings className="w-4 h-4 shrink-0" /> Contas e pagamentos
 </button>
 <button type="button" role="tab" aria-selected={settingsTab === 'regua'} onClick={() => setSettingsTab('regua')} className={clsx("flex-auto min-w-[140px] px-3 py-2 text-xs sm:text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-1.5 sm:gap-2", settingsTab === 'regua' ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
 <Bell className="w-4 h-4 shrink-0" /> Régua de Comunicação
 </button>
 </div>
 {settingsTab === 'plano' && (rentalChargeConfigLoading ? (
 <RentalSettingsSkeleton label="Carregando configuração de cobranças" />
 ) : (
 <div className="space-y-8">
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 bg-card p-4 sm:p-5 rounded-xl border border-border">
 <div className="min-w-0"><p className="text-xs text-muted-foreground mb-1">Inquilino:</p><p className="text-sm font-semibold text-foreground break-words">{selectedContract.client}</p></div>
 <div className="min-w-0"><p className="text-xs text-muted-foreground mb-1">Imóvel:</p><p className="text-sm font-semibold text-foreground break-words">{selectedContract.property_title}</p></div>
 </div>
 <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
 <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
 <div className="min-w-0">
 <h3 className="text-sm font-bold text-foreground">Jornada da cobrança mensal</h3>
 <p className="mt-1 text-xs text-muted-foreground">Configure na ordem e emita somente depois de revisar a prévia.</p>
 </div>
 <span className={clsx(
 "self-start sm:self-auto shrink-0 rounded-full border px-2.5 py-1 text-caption font-bold uppercase tracking-wide",
 chargesCount > 0 ? "border-status-ok/20 bg-status-ok-soft text-status-ok" : "border-status-warning/20 bg-status-warning-soft text-status-warning",
 )}>{chargesCount > 0 ? `${chargesCount} emitida${chargesCount === 1 ? '' : 's'}` : 'Ainda não emitido'}</span>
 </div>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:grid-cols-4">
 {[
 { label: '1. Plano-base', done: Boolean(rentalChargeConfig), helper: rentalChargeConfig ? 'Calendário definido' : 'Pendente' },
 { label: '2. Composição', done: Boolean(rentalChargeConfig), helper: bundledTotal > 0 ? formatCurrency(bundledTotal) : 'Sem itens extras' },
 { label: '3. Contas', done: utilityAccounts.length > 0, helper: utilityAccounts.length > 0 ? `${utilityAccounts.length} vinculada${utilityAccounts.length === 1 ? '' : 's'}` : 'Opcional' },
 { label: '4. Emissão', done: chargesCount > 0, helper: chargesCount > 0 ? 'Calendário materializado' : 'Aguardando revisão' },
 ].map((step) => (
 <div key={step.label} className={clsx("rounded-xl border p-3", step.done ? "border-status-ok/20 bg-status-ok-soft/60" : "border-border bg-muted/50")}>
 <div className="flex items-center gap-2">
 {step.done ? <CheckCircle2 className="size-4 shrink-0 text-status-ok" /> : <span className="size-4 shrink-0 rounded-full border-2 border-muted-foreground/40" />}
 <p className="text-xs font-bold text-foreground">{step.label}</p>
 </div>
 <p className="mt-1 pl-6 text-caption text-muted-foreground">{step.helper}</p>
 </div>
 ))}
 </div>
 </div>
 <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
 <div className="rounded-xl border border-border bg-card p-4">
 <p className="text-caption font-bold uppercase tracking-wide text-muted-foreground">Aluguel base</p>
 <p className="mt-1 text-xl font-bold text-foreground">{formatCurrency(monthlyBase)}</p>
 </div>
 <div className="rounded-xl border border-border bg-card p-4">
 <p className="text-caption font-bold uppercase tracking-wide text-muted-foreground">Itens fixos inclusos</p>
 <p className="mt-1 text-xl font-bold text-foreground">{formatCurrency(bundledTotal)}</p>
 </div>
 <div className="rounded-xl border border-primary-100 bg-primary-50 p-4">
 <p className="text-caption font-bold uppercase tracking-wide text-primary-700">Receita da imobiliária · {effectiveAdminFeePct.toLocaleString('pt-BR')}%</p>
 <p className="mt-1 text-xl font-bold text-primary-800">{formatCurrency(agencyRevenue)}</p>
 </div>
 <div className="rounded-xl border border-status-ok/20 bg-status-ok-soft p-4">
 <p className="text-caption font-bold uppercase tracking-wide text-status-ok">Repasse-base ao proprietário</p>
 <p className="mt-1 text-xl font-bold text-status-ok">{formatCurrency(ownerBaseEstimate)}</p>
 <p className="mt-1 text-caption text-muted-foreground">Antes de contas e outras deduções.</p>
 </div>
 </div>
 {chargeConfigLocked && (
 <div className="bg-status-warning-soft border border-status-warning/30 text-status-warning text-xs font-medium px-4 py-3 rounded-lg flex items-start gap-2">
 <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
 <span>A primeira cobrança deste contrato já foi paga. Valores e datas estão travados — apenas operações específicas (gerar próximas, ajustar) seguem disponíveis.</span>
 </div>
 )}
 <section>
 <h3 className="text-sm font-bold text-foreground mb-1">Plano-base e primeiro aluguel</h3>
 <p className="mb-4 text-xs text-muted-foreground">Define o calendário recorrente e como tratar o período entre o início do contrato e a primeira competência.</p>
 <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Valor do Aluguel (R$)</label>
 <input
 type="text"
 value={chargeConfigForm.monthlyAmount}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, monthlyAmount: e.target.value }))}
 disabled={Boolean(rentalChargeConfig) || chargeConfigLocked}
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
 />
 <p className="text-caption text-muted-foreground mt-1">{rentalChargeConfig ? 'Para alterar o valor, aplique um Reajuste.' : 'Definido na criação da configuração.'}</p>
 </div>
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Dia de Vencimento</label>
 <input
 type="number"
 min={1}
 max={31}
 value={chargeConfigForm.defaultDueDay}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, defaultDueDay: e.target.value }))}
 disabled={chargeConfigLocked}
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
 />
 </div>
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Data da primeira cobrança</label>
 <DatePicker
 value={chargeConfigForm.firstChargeDate}
 onChange={(next) => setChargeConfigForm((f) => ({ ...f, firstChargeDate: next }))}
 disabled={chargeConfigLocked}
 aria-label="Data da primeira cobrança"
 />
 </div>
 <div className="sm:col-span-2">
 <label className="block text-xs font-medium text-foreground mb-2">Tratamento do primeiro aluguel</label>
 <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
 <button
 type="button"
 onClick={() => setChargeConfigForm((form) => ({ ...form, firstChargeType: 'same_month_pro_rata' }))}
 disabled={Boolean(rentalChargeConfig) || chargeConfigLocked}
 className={clsx(
 "rounded-xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-60",
 chargeConfigForm.firstChargeType === 'same_month_pro_rata' ? "border-primary-300 bg-primary-50 ring-2 ring-primary-600/20" : "border-border bg-card hover:bg-muted",
 )}
 >
 <span className="block text-sm font-bold text-foreground">Cobrar pro-rata no início</span>
 <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">Emite apenas os dias ocupados na primeira competência. Comissão de intermediação usa o valor efetivamente recebido.</span>
 </button>
 <button
 type="button"
 onClick={() => setChargeConfigForm((form) => ({ ...form, firstChargeType: 'next_month_accumulated' }))}
 disabled={Boolean(rentalChargeConfig) || chargeConfigLocked}
 className={clsx(
 "rounded-xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-60",
 chargeConfigForm.firstChargeType === 'next_month_accumulated' ? "border-primary-300 bg-primary-50 ring-2 ring-primary-600/20" : "border-border bg-card hover:bg-muted",
 )}
 >
 <span className="block text-sm font-bold text-foreground">Acumular no próximo mês</span>
 <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">Soma o pro-rata ao próximo aluguel. Se a corretagem não couber, o saldo continua nas competências seguintes.</span>
 </button>
 </div>
 </div>
 </div>
 </section>
 <section>
 <h3 className="text-sm font-bold text-foreground mb-1">Receita e encargos do contrato</h3>
 <p className="text-xs text-muted-foreground mb-3">Se o campo ficar vazio, a locação herda o padrão da imobiliária: {defaultAdminFeePct.toLocaleString('pt-BR')}% administração, {defaultLateFeePct.toLocaleString('pt-BR')}% multa e {defaultMonthlyInterestPct.toLocaleString('pt-BR')}% juros ao mês.</p>
 <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Taxa de Administração (%)</label>
 <input
 type="text"
 inputMode="decimal"
 value={chargeConfigForm.adminFeePct}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, adminFeePct: e.target.value }))}
 placeholder={String(defaultAdminFeePct)}
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <p className="text-caption text-muted-foreground mt-1">Aplicada na hora de gerar repasses</p>
 </div>
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Multa por Atraso (%)</label>
 <input
 type="text"
 inputMode="decimal"
 value={chargeConfigForm.lateFeePct}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, lateFeePct: e.target.value }))}
 placeholder={String(defaultLateFeePct)}
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <p className="text-caption text-muted-foreground mt-1">Percentual flat aplicado quando a cobrança vence</p>
 </div>
 <div className="sm:col-span-2">
 <label className="block text-xs font-medium text-foreground mb-1">Juros por Atraso (% ao mês)</label>
 <input
 type="text"
 inputMode="decimal"
 value={chargeConfigForm.monthlyInterestPct}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, monthlyInterestPct: e.target.value }))}
 placeholder={String(defaultMonthlyInterestPct)}
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <p className="text-caption text-muted-foreground mt-1">Convertido em juros pro-rata diários sobre o valor em aberto</p>
 </div>
 </div>
 <div className="flex justify-end pt-3">
 <Button
 variant="outline"
 onClick={handleSaveContractRates}
 loading={updateContractRatesMutation.isPending}
 loadingText="Salvando taxas…"
 >
 <Percent className="w-4 h-4" /> Salvar Taxas no Contrato
 </Button>
 </div>
 </section>
 <section className="rounded-xl border border-border bg-card p-5">
 <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
 <div className="flex items-start gap-3">
 <div className="rounded-lg bg-primary-50 p-2 text-primary-700 shrink-0"><Layers3 className="size-4" /></div>
 <div>
 <h3 className="text-sm font-bold text-foreground">Composição mensal</h3>
 <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Condomínio, IPTU, seguro e outros valores fixos cobrados junto do aluguel. Contas variáveis ficam na aba Contas.</p>
 <p className="mt-2 text-xs font-bold text-foreground">Total previsto ao inquilino: {formatCurrency(monthlyBase + bundledTotal)}</p>
 </div>
 </div>
 <Button variant="outline" onClick={onOpenComposition} disabled={!rentalChargeConfig} className="w-full sm:w-auto shrink-0">
 <Layers3 className="size-4" /> {bundledTotal > 0 ? 'Editar composição' : 'Configurar composição'}
 </Button>
 </div>
 {!rentalChargeConfig && <p className="mt-3 text-caption text-status-warning">Salve o plano-base para liberar a composição mensal.</p>}
 </section>
 <div className="flex flex-col-reverse sm:flex-row sm:justify-between sm:items-center pt-4 gap-3">
 <div className="flex flex-col gap-1">
 <Button
 variant="outline"
 onClick={handleGenerateCharges}
 loading={generateRentalChargesMutation.isPending}
 loadingText="Emitindo…"
 disabled={!rentalChargeConfig || allScheduledChargesIssued}
 title={
   allScheduledChargesIssued
     ? `Todas as ${chargesCount} cobranças previstas já foram emitidas.`
     : undefined
 }
 >
 {allScheduledChargesIssued ? (
   <><CheckCircle2 className="w-4 h-4 text-status-ok" /> Cobranças já emitidas</>
 ) : (
   <><Receipt className="w-4 h-4" /> Emitir cobranças previstas</>
 )}
 </Button>
 {allScheduledChargesIssued && (
   <p className="text-caption text-muted-foreground">
     Todas as {chargesCount} cobranças previstas pelo plano já foram emitidas.
   </p>
 )}
 </div>
 <Button
 onClick={handleSaveChargeConfig}
 loading={createRentalChargeConfigMutation.isPending || updateRentalChargeConfigMutation.isPending}
 loadingText="Salvando…"
 disabled={chargeConfigLocked}
 >
 {rentalChargeConfig ? 'Salvar alterações do plano' : 'Criar plano-base'}
 </Button>
 </div>
 </div>
 ))}
 {settingsTab === 'contas' && (utilityAccountsLoading ? (
 <RentalSettingsSkeleton label="Carregando contas vinculadas" />
 ) : (
 <div className="space-y-4">
 <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-3">
 <div className="min-w-0">
 <h3 className="text-base font-bold text-foreground">Contas, responsabilidades e lançamentos</h3>
 <p className="text-sm text-muted-foreground">Veja quem absorve cada valor e se ele acompanha o aluguel, gera lançamento mensal ou é apenas informativo.</p>
 </div>
 <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:shrink-0">
 {rentalChargeConfig && canSyncBundledBills && onSyncBundledBills && (
 <Button
   variant="outline"
   onClick={onSyncBundledBills}
   loading={syncBundledBillsPending}
   loadingText="Sincronizando…"
 >
   <RefreshCw className="w-4 h-4" /> Sincronizar contas inclusas
 </Button>
 )}
 <Button
 variant="outline"
 onClick={() => setActiveModal('vincularConta')}
 className="shrink-0"
 ><Plus className="w-4 h-4" /> Nova Conta</Button>
 </div>
 </div>

 {utilityAccounts.length === 0 ? (
 <EmptyState
 icon={Zap}
 title="Nenhuma conta vinculada ainda"
 message="Vincule condomínio, IPTU, consumo ou outra obrigação e defina seu efeito financeiro."
 />
 ) : (
 <>
 {utilityAccounts.map((account) => {
 const isEditing = editingPaymentForAccount === account.id;
 return (
 <div key={account.id} className="bg-card border border-border p-4 rounded-xl shadow-sm">
 <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
 <div className="flex items-start sm:items-center gap-3 sm:gap-4 min-w-0 flex-1">
 <div className={clsx(
 "w-10 h-10 rounded-full flex items-center justify-center shrink-0",
 account.auto_pay_enabled ? "bg-status-ok-soft text-status-ok" : "bg-muted text-muted-foreground"
 )}>
 {utilityTypeIcon(account.type)}
 </div>
 <div className="min-w-0">
 <div className="flex flex-wrap items-center gap-2">
 <h4 className="text-sm font-bold text-foreground">{utilityTypeLabel(account.type)}</h4>
 <span className={clsx(
 "text-caption font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border",
 account.billing_mode === 'VARIABLE_SEPARATE'
 ? "bg-status-warning-soft text-status-warning border-status-warning/20"
 : account.billing_mode === 'BUNDLED'
 ? "bg-primary-50 text-primary-700 border-primary-100"
 : "bg-muted text-muted-foreground border-border"
 )}>{modeLabel(account)}</span>
 {account.auto_pay_enabled && <span className="text-caption font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-status-ok-soft text-status-ok border-status-ok/20">Forma recorrente conferida</span>}
 </div>
 <p className="text-xs text-muted-foreground mt-0.5 break-words">
 {account.provider} — {formatCurrency((account.estimated_amount_cents || 0) / 100)} · Responsável: {account.responsible_party === 'TENANT' ? 'Inquilino' : account.responsible_party === 'OWNER' ? 'Proprietário' : 'Imobiliária'}
 </p>
 {account.billing_mode === 'BUNDLED' && account.bundled_item_key && (
   <p className="mt-1 text-caption text-muted-foreground">
     Item da composição: <span className="font-medium text-foreground">{account.bundled_item_key}</span>
     {" · "}
     <span className="font-medium text-foreground">
       {account.responsible_party === 'OWNER' ? 'Vai para repasse ao proprietário' : 'Gera Conta Administrada para baixa'}
     </span>
     {account.responsible_party !== 'OWNER' && typeof account.apply_pro_rata === 'boolean' && (
       <>
         {" · "}
         <span className="font-medium text-foreground">
           {account.apply_pro_rata ? 'Pró-rata ativo' : 'Integral (sem pró-rata)'}
         </span>
       </>
     )}
   </p>
 )}
 {account.payment_method && !isEditing && (
 <p className="text-caption text-muted-foreground mt-1">Forma de pagamento: <span className="font-medium text-foreground">{account.payment_method}</span></p>
 )}
 </div>
 </div>

 <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:justify-end pt-3 border-t border-border/60 sm:border-t-0 sm:pt-0 shrink-0">
 {account.billing_mode === 'VARIABLE_SEPARATE' && (
 <Button variant="outline" size="sm" onClick={() => onLaunchUtilityCharge(account)}>
 <Receipt className="size-3.5" /> Lançar mês
 </Button>
 )}
 {onEditUtilityAccount && (
 <Button variant="outline" size="sm" onClick={() => onEditUtilityAccount(account)}>
 <Pencil className="size-3.5" /> Editar
 </Button>
 )}
 <button
 type="button"
 onClick={() => {
 updateUtilityAccountMutation.mutate({
 id: account.id,
 data: { auto_pay_enabled: !account.auto_pay_enabled },
 });
 }}
 disabled={updateUtilityAccountMutation.isPending}
 className={clsx(
 "relative inline-flex h-6 w-11 items-center rounded-full transition-colors shadow-inner shrink-0",
 account.auto_pay_enabled ? "bg-primary-600" : "bg-muted",
 updateUtilityAccountMutation.isPending && "opacity-60 cursor-not-allowed"
 )}
 aria-pressed={account.auto_pay_enabled}
 aria-label="Alternar conferência da forma recorrente"
 >
 <span className={clsx(
 "inline-block h-4 w-4 transform rounded-full bg-card shadow transition-transform",
 account.auto_pay_enabled ? "translate-x-6" : "translate-x-1"
 )} />
 </button>
 <Button
 variant="outline"
 size="sm"
 onClick={() => {
 setEditingPaymentForAccount(account.id);
 setPaymentMethodDraft(account.payment_method ?? "");
 }}
 ><Settings className="w-3.5 h-3.5" /> Forma de pagamento</Button>
 </div>
 </div>

 {isEditing && (
 <div className="mt-4 pt-4 border-t border-border space-y-3">
 <label className="block text-xs font-medium text-foreground">Forma recorrente cadastrada</label>
 <input
 type="text"
 value={paymentMethodDraft}
 onChange={(e) => setPaymentMethodDraft(e.target.value)}
 placeholder="Débito automático, cartão recorrente, boleto..."
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <div className="flex justify-end gap-2">
 <Button
 variant="ghost"
 size="sm"
 onClick={() => {
 setEditingPaymentForAccount(null);
 setPaymentMethodDraft("");
 }}
 >Cancelar</Button>
 <Button
 size="sm"
 loading={updateUtilityAccountMutation.isPending}
 loadingText="Salvando…"
 onClick={() => {
 updateUtilityAccountMutation.mutate(
 {
 id: account.id,
 data: { payment_method: paymentMethodDraft.trim() },
 },
 {
 onSuccess: () => {
 setEditingPaymentForAccount(null);
 setPaymentMethodDraft("");
 },
 }
 );
 }}
 >Salvar</Button>
 </div>
 </div>
 )}
 </div>
 );
 })}
 </>
 )}

 <div className="bg-primary-50 border border-primary-100 p-4 rounded-xl mt-6">
 <h4 className="text-sm font-bold text-primary-600 flex items-center gap-2 mb-1"><Zap className="w-4 h-4" /> O que esta configuração faz?</h4>
 <p className="text-xs text-primary-700 leading-relaxed">
 A forma de pagamento e a conferência são registros operacionais. Elas não debitam uma conta bancária nem confirmam pagamento sem integração. O efeito contábil vem do modo de cobrança e do responsável definidos em cada conta.
 </p>
 </div>
 </div>
 ))}
 {settingsTab === 'regua' && (reminderRulesLoading ? (
 <RentalSettingsSkeleton label="Carregando regras de comunicação" />
 ) : (
 <div className="space-y-4">
 <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-3">
 <div className="min-w-0">
 <h3 className="text-base font-bold text-foreground">Régua de Comunicação</h3>
 <p className="text-sm text-muted-foreground">Regras que disparam lembretes automaticamente todo dia conforme o vencimento das cobranças. Compartilhadas entre todos os contratos da organização.</p>
 </div>
 <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:shrink-0">
 <Button
 variant="outline"
 onClick={() => {
   confirmAction("Executar a régua agora? Vai avaliar todas as regras ativas e disparar lembretes para as cobranças elegíveis hoje.", () => runRemindersNowMutation.mutateAsync(), { title: "Executar régua", confirmLabel: "Executar" });
 }}
 loading={runRemindersNowMutation.isPending}
 loadingText="Executando…"
 ><TrendingUp className="w-4 h-4" /> Rodar Agora</Button>
 <Button
 onClick={() => {
   setEditingRule(null);
   setReminderRuleModalOpen(true);
 }}
 ><Plus className="w-4 h-4" /> Nova Regra</Button>
 </div>
 </div>

 {reminderRules.length === 0 ? (
 <EmptyState
 icon={Bell}
 title="Nenhuma regra configurada"
 message="Crie regras para lembrar inquilinos antes, no dia ou depois do vencimento. As regras rodam diariamente em todos os contratos ativos."
 />
 ) : (
 reminderRules.map((rule) => {
 const triggerLabel =
   rule.trigger_type === 'BEFORE_DUE' ? 'Antes do vencimento'
   : rule.trigger_type === 'ON_DUE' ? 'No dia do vencimento'
   : 'Após o vencimento';
 const offsetLabel =
   rule.trigger_type === 'ON_DUE'
     ? ''
     : `${rule.offset_days} ${rule.offset_days === 1 ? 'dia' : 'dias'}`;
 return (
 <div key={rule.id} className="bg-card border border-border p-4 sm:p-5 rounded-xl shadow-sm flex flex-col gap-3 sm:flex-row sm:gap-4">
 <div className={clsx("sm:mt-1 shrink-0", rule.enabled ? "text-primary-600" : "text-muted-foreground")}>
 <Mail className="w-5 h-5" />
 </div>
 <div className="flex-1 min-w-0">
 <div className="flex items-center gap-3 mb-2 flex-wrap">
 <h4 className="text-sm font-bold text-foreground">{rule.name}</h4>
 <span className="text-caption font-semibold text-muted-foreground bg-muted px-2 py-0.5 rounded-full border border-border">{triggerLabel}</span>
 {offsetLabel && <span className="text-caption font-semibold text-muted-foreground flex items-center gap-1"><Clock className="w-3 h-3" /> {offsetLabel}</span>}
 {rule.channels.map((c) => (
 <span key={c} className="text-caption font-semibold text-primary-700 bg-primary-50 px-2 py-0.5 rounded-full border border-primary-200">{c}</span>
 ))}
 {!rule.enabled && <span className="text-caption font-semibold text-status-critical bg-status-critical-soft px-2 py-0.5 rounded-full border border-status-critical/20">Pausada</span>}
 </div>
 {rule.description && (
 <p className="text-caption text-muted-foreground italic mb-1">{rule.description}</p>
 )}
 <p className="text-xs text-muted-foreground leading-relaxed pr-0 sm:pr-4 break-words whitespace-pre-wrap">{rule.template}</p>
 </div>
 <div className="flex flex-row items-center justify-between border-t border-border pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4 gap-3 shrink-0">
 <button
 type="button"
 onClick={() => updateReminderRuleMutation.mutate({ id: rule.id, data: { enabled: !rule.enabled } })}
 disabled={updateReminderRuleMutation.isPending}
 aria-pressed={rule.enabled}
 aria-label="Alternar regra de lembrete"
 className={clsx(
 "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors shadow-inner",
 rule.enabled ? "bg-primary-600" : "bg-muted",
 updateReminderRuleMutation.isPending && "opacity-60 cursor-not-allowed"
 )}
 >
 <span className={clsx(
 "inline-block h-4 w-4 transform rounded-full bg-card shadow transition-transform",
 rule.enabled ? "translate-x-6" : "translate-x-1"
 )} />
 </button>
 <div className="flex items-center gap-2 mt-0 sm:mt-4">
 <Button
 variant="ghost"
 size="icon"
 onClick={() => {
   setEditingRule(rule);
   setReminderRuleModalOpen(true);
 }}
 aria-label="Editar regra de lembrete"
 className="size-8 text-muted-foreground hover:text-primary-700"
 title="Editar"
 ><Settings className="w-4 h-4" /></Button>
 <Button
 variant="ghost"
 size="icon"
 onClick={() => {
   confirmAction(`Remover a regra "${rule.name}"?`, () => deleteReminderRuleMutation.mutateAsync(rule.id), { title: "Remover regra", confirmLabel: "Remover", variant: "danger" });
 }}
 disabled={deleteReminderRuleMutation.isPending}
 aria-label="Remover regra de lembrete"
 className="size-8 text-status-critical hover:text-status-critical"
 title="Remover"
 ><Trash2 className="w-4 h-4" /></Button>
 </div>
 </div>
 </div>
 );
 })
 )}
 </div>
 ))}
 </div>
 </div>
 </ExpandableSidePanel>
 </>
 );
}
