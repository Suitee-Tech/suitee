import type { Dispatch, ReactNode, SetStateAction } from "react";
import {
 AlertCircle,
 Bell,
 Calendar,
 ChevronDown,
 Clock,
 DollarSign,
 Mail,
 Percent,
 Plus,
 Receipt,
 Settings,
 Trash2,
 TrendingUp,
 Zap,
} from "lucide-react";
import { clsx } from "clsx";
import { EmptyState } from "../../ui/EmptyState";
import { Button } from "../../ui/button";
import { Skeleton } from "../../ui/skeleton";
import { ExpandableSidePanel } from "../../components/ExpandableSidePanel";
import type { UtilityAccount, UtilityAccountType } from "../../services/utilityAccount.service";
import type { ReminderRule } from "../../services/reminderRule.service";
import type { ModalState } from "./presentation";

type SettingsTab = "taxas" | "pagamento" | "regua";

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

type ReajusteForm = {
 index: string;
 percent: string;
 baseDate: string;
};

type SelectedRentalContract = {
 id: string;
 client?: string;
 property_title?: string;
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
 adjustContractMutation: MutationState;
 utilityAccounts: UtilityAccount[];
 utilityAccountsLoading: boolean;
 updateUtilityAccountMutation: MutationState;
 reminderRules: ReminderRule[];
 reminderRulesLoading: boolean;
 updateReminderRuleMutation: MutationState;
 deleteReminderRuleMutation: MutationState;
 runRemindersNowMutation: MutationState;
 setEditingRule: Dispatch<SetStateAction<ReminderRule | null>>;
 setReminderRuleModalOpen: Dispatch<SetStateAction<boolean>>;
 editingPaymentForAccount: string | null;
 setEditingPaymentForAccount: Dispatch<SetStateAction<string | null>>;
 paymentMethodDraft: string;
 setPaymentMethodDraft: Dispatch<SetStateAction<string>>;
 utilityTypeLabel: (type: UtilityAccountType) => string;
 utilityTypeIcon: (type: UtilityAccountType) => ReactNode;
 rentalChargeConfig?: { id: string; first_charge_paid?: boolean } | null;
 rentalChargeConfigLoading: boolean;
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
 reajusteForm: ReajusteForm;
 setReajusteForm: Dispatch<SetStateAction<ReajusteForm>>;
 reajustePreviewValue: number;
 handleApplyReajuste: () => void;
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
 adjustContractMutation,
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
 reajusteForm,
 setReajusteForm,
 reajustePreviewValue,
 handleApplyReajuste,
}: RentalSettingsPanelProps) {
 if (!selectedContract || (activeModal !== 'cobrancas' && activeModal !== 'reajuste')) return null;
 return (
 <ExpandableSidePanel
 open={true}
 onClose={() => setActiveModal('none')}
 defaultSize="3xl"
 expandedSize="full"
 bgClass="bg-muted"
 renderHeader={({ expandButton, closeButton }) => (
 <div className="bg-card px-6 py-4 border-b border-border flex items-center justify-between z-10 shrink-0">
 <div className="flex items-center gap-3">
 <div className="p-2 bg-primary-50 text-primary-700 rounded-lg">
 {activeModal === 'cobrancas' ? <Settings className="w-5 h-5" /> : <TrendingUp className="w-5 h-5" />}
 </div>
 <div>
 <h2 className="text-lg font-bold text-foreground">
 {activeModal === 'cobrancas' ? `Configuração de Cobranças - ${selectedContract.id}` : 'Aplicar Reajuste Contratual'}
 </h2>
 <p className="text-sm text-muted-foreground">
 {activeModal === 'cobrancas' ? 'Configure taxas, parâmetros e régua de comunicação' : `${selectedContract.client} - ${selectedContract.property_title}`}
 </p>
 </div>
 </div>
 <div className="flex items-center gap-2">
 {expandButton}
 {closeButton}
 </div>
 </div>
 )}
 >
 <div className="flex-1 overflow-y-auto">
 {activeModal === 'cobrancas' ? (
 <div className="p-6">
 <div className="flex p-1 bg-muted rounded-xl mb-6">
 <button onClick={() => setSettingsTab('taxas')} className={clsx("flex-1 py-2 text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-2", settingsTab === 'taxas' ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
 <DollarSign className="w-4 h-4" /> Taxas e Parâmetros
 </button>
 <button onClick={() => setSettingsTab('pagamento')} className={clsx("flex-1 py-2 text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-2", settingsTab === 'pagamento' ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
 <Settings className="w-4 h-4" /> Pagamento Automático
 </button>
 <button onClick={() => setSettingsTab('regua')} className={clsx("flex-1 py-2 text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-2", settingsTab === 'regua' ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
 <Bell className="w-4 h-4" /> Régua de Comunicação
 </button>
 </div>
 {settingsTab === 'taxas' && (rentalChargeConfigLoading ? (
 <RentalSettingsSkeleton label="Carregando configuração de cobranças" />
 ) : (
 <div className="space-y-8">
 <div className="grid grid-cols-2 gap-6 bg-card p-5 rounded-xl border border-border">
 <div><p className="text-xs text-muted-foreground mb-1">Inquilino:</p><p className="text-sm font-semibold text-foreground">{selectedContract.client}</p></div>
 <div><p className="text-xs text-muted-foreground mb-1">Imóvel:</p><p className="text-sm font-semibold text-foreground">{selectedContract.property_title}</p></div>
 </div>
 {chargeConfigLocked && (
 <div className="bg-status-warning-soft border border-status-warning/30 text-status-warning text-xs font-medium px-4 py-3 rounded-lg flex items-start gap-2">
 <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
 <span>A primeira cobrança deste contrato já foi paga. Valores e datas estão travados — apenas operações específicas (gerar próximas, ajustar) seguem disponíveis.</span>
 </div>
 )}
 <section>
 <h3 className="text-sm font-bold text-foreground mb-4">Valores e Vencimento</h3>
 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Valor do Aluguel (R$)</label>
 <input
 type="text"
 value={chargeConfigForm.monthlyAmount}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, monthlyAmount: e.target.value }))}
 disabled={Boolean(rentalChargeConfig) || chargeConfigLocked}
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
 />
 <p className="text-[10px] text-muted-foreground mt-1">{rentalChargeConfig ? 'Para alterar o valor, aplique um Reajuste.' : 'Definido na criação da configuração.'}</p>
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
 <label className="block text-xs font-medium text-foreground mb-1">Primeira Cobrança - Data</label>
 <input
 type="date"
 value={chargeConfigForm.firstChargeDate}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, firstChargeDate: e.target.value }))}
 disabled={chargeConfigLocked}
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
 />
 </div>
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Primeira Cobrança - Modo</label>
 <select
 value={chargeConfigForm.firstChargeType}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, firstChargeType: e.target.value as any }))}
 disabled={Boolean(rentalChargeConfig) || chargeConfigLocked}
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
 >
 <option value="same_month_pro_rata">Pro-rata no mês de início</option>
 <option value="next_month_accumulated">Acumulada no próximo mês</option>
 </select>
 </div>
 </div>
 </section>
 <section>
 <h3 className="text-sm font-bold text-foreground mb-4">Taxas e Encargos</h3>
 <p className="text-xs text-muted-foreground mb-3">Valores persistidos no contrato. Vazio = usa o padrão global (8% admin / 2% multa / 1% juros).</p>
 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Taxa de Administração (%)</label>
 <input
 type="text"
 inputMode="decimal"
 value={chargeConfigForm.adminFeePct}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, adminFeePct: e.target.value }))}
 placeholder="8"
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <p className="text-[10px] text-muted-foreground mt-1">Aplicada na hora de gerar repasses</p>
 </div>
 <div>
 <label className="block text-xs font-medium text-foreground mb-1">Multa por Atraso (%)</label>
 <input
 type="text"
 inputMode="decimal"
 value={chargeConfigForm.lateFeePct}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, lateFeePct: e.target.value }))}
 placeholder="2"
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <p className="text-[10px] text-muted-foreground mt-1">Percentual flat aplicado quando a cobrança vence</p>
 </div>
 <div className="col-span-2">
 <label className="block text-xs font-medium text-foreground mb-1">Juros por Atraso (% ao mês)</label>
 <input
 type="text"
 inputMode="decimal"
 value={chargeConfigForm.monthlyInterestPct}
 onChange={(e) => setChargeConfigForm((f) => ({ ...f, monthlyInterestPct: e.target.value }))}
 placeholder="1"
 className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <p className="text-[10px] text-muted-foreground mt-1">Convertido em juros pro-rata diários sobre o valor em aberto</p>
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
 <div className="flex justify-between items-center pt-4 gap-3">
 <Button
 variant="outline"
 onClick={handleGenerateCharges}
 loading={generateRentalChargesMutation.isPending}
 loadingText="Gerando…"
 disabled={!rentalChargeConfig}
 >
 <Receipt className="w-4 h-4" /> Gerar Cobranças
 </Button>
 <Button
 onClick={handleSaveChargeConfig}
 loading={createRentalChargeConfigMutation.isPending || updateRentalChargeConfigMutation.isPending}
 loadingText="Salvando…"
 disabled={chargeConfigLocked}
 >
 {rentalChargeConfig ? 'Atualizar Configuração' : 'Criar Configuração'}
 </Button>
 </div>
 </div>
 ))}
 {settingsTab === 'pagamento' && (utilityAccountsLoading ? (
 <RentalSettingsSkeleton label="Carregando contas vinculadas" />
 ) : (
 <div className="space-y-4">
 <div className="flex items-start justify-between mb-2 gap-3">
 <div>
 <h3 className="text-base font-bold text-foreground">Pagamento Automático</h3>
 <p className="text-sm text-muted-foreground">Ative o débito automático para cada conta vinculada e registre a forma de pagamento (débito em conta, cartão recorrente, etc.).</p>
 </div>
 <Button
 variant="outline"
 onClick={() => setActiveModal('vincularConta')}
 className="shrink-0"
 ><Plus className="w-4 h-4" /> Nova Conta</Button>
 </div>

 {utilityAccounts.length === 0 ? (
 <EmptyState
 icon={Zap}
 title="Nenhuma conta vinculada ainda"
 message="Vincule uma conta de consumo (na aba Contas) para então configurar o pagamento automático."
 />
 ) : (
 <>
 {utilityAccounts.map((account) => {
 const isEditing = editingPaymentForAccount === account.id;
 return (
 <div key={account.id} className="bg-card border border-border p-4 rounded-xl shadow-sm">
 <div className="flex items-center justify-between gap-4">
 <div className="flex items-center gap-4 min-w-0">
 <div className={clsx(
 "w-10 h-10 rounded-full flex items-center justify-center shrink-0",
 account.auto_pay_enabled ? "bg-status-ok-soft text-status-ok" : "bg-muted text-muted-foreground"
 )}>
 {utilityTypeIcon(account.type)}
 </div>
 <div className="min-w-0">
 <div className="flex items-center gap-2">
 <h4 className="text-sm font-bold text-foreground">{utilityTypeLabel(account.type)}</h4>
 <span className={clsx(
 "text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border",
 account.auto_pay_enabled
 ? "bg-status-ok-soft text-status-ok border-status-ok/20"
 : "bg-muted text-muted-foreground border-border"
 )}>{account.auto_pay_enabled ? 'Auto ativado' : 'Manual'}</span>
 </div>
 <p className="text-xs text-muted-foreground mt-0.5">
 {account.provider} — {formatCurrency((account.estimated_amount_cents || 0) / 100)} · Pago por: {account.responsible_party === 'TENANT' ? 'Inquilino' : 'Proprietário'}
 </p>
 {account.payment_method && !isEditing && (
 <p className="text-[11px] text-muted-foreground mt-1">Forma de pagamento: <span className="font-medium text-foreground">{account.payment_method}</span></p>
 )}
 </div>
 </div>

 <div className="flex items-center gap-2 shrink-0">
 <button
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
 aria-label="Alternar pagamento automático"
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
 ><Settings className="w-3.5 h-3.5" /> Configurar</Button>
 </div>
 </div>

 {isEditing && (
 <div className="mt-4 pt-4 border-t border-border space-y-3">
 <label className="block text-xs font-medium text-foreground">Forma de Pagamento</label>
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
 <h4 className="text-sm font-bold text-primary-600 flex items-center gap-2 mb-1"><Zap className="w-4 h-4" /> Como funciona o pagamento automático?</h4>
 <p className="text-xs text-primary-700 leading-relaxed">
 Contas com a flag ativada são marcadas como pagas automaticamente quando a respectiva cobrança é processada. A forma de pagamento aqui registrada é informativa: a execução real depende da integração da concessionária ou do meio de pagamento (débito em conta, cartão recorrente).
 </p>
 </div>
 </div>
 ))}
 {settingsTab === 'regua' && (reminderRulesLoading ? (
 <RentalSettingsSkeleton label="Carregando regras de comunicação" />
 ) : (
 <div className="space-y-4">
 <div className="flex items-start justify-between gap-3 mb-2">
 <div>
 <h3 className="text-base font-bold text-foreground">Régua de Comunicação</h3>
 <p className="text-sm text-muted-foreground">Regras que disparam lembretes automaticamente todo dia conforme o vencimento das cobranças. Compartilhadas entre todos os contratos da organização.</p>
 </div>
 <div className="flex items-center gap-2 shrink-0">
 <Button
 variant="outline"
 onClick={() => {
   const ok = typeof window !== 'undefined'
     ? window.confirm("Executar a régua agora? Vai avaliar todas as regras ativas e disparar lembretes para as cobranças que dão match hoje.")
     : true;
   if (ok) runRemindersNowMutation.mutate();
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
 <div key={rule.id} className="bg-card border border-border p-5 rounded-xl shadow-sm flex gap-4">
 <div className={clsx("mt-1", rule.enabled ? "text-primary-600" : "text-muted-foreground")}>
 <Mail className="w-5 h-5" />
 </div>
 <div className="flex-1 min-w-0">
 <div className="flex items-center gap-3 mb-2 flex-wrap">
 <h4 className="text-sm font-bold text-foreground">{rule.name}</h4>
 <span className="text-[10px] font-semibold text-muted-foreground bg-muted px-2 py-0.5 rounded-full border border-border">{triggerLabel}</span>
 {offsetLabel && <span className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1"><Clock className="w-3 h-3" /> {offsetLabel}</span>}
 {rule.channels.map((c) => (
 <span key={c} className="text-[10px] font-semibold text-primary-700 bg-primary-50 px-2 py-0.5 rounded-full border border-primary-200">{c}</span>
 ))}
 {!rule.enabled && <span className="text-[10px] font-semibold text-status-critical bg-status-critical-soft px-2 py-0.5 rounded-full border border-status-critical/20">Pausada</span>}
 </div>
 {rule.description && (
 <p className="text-[11px] text-muted-foreground italic mb-1">{rule.description}</p>
 )}
 <p className="text-xs text-muted-foreground leading-relaxed pr-4 whitespace-pre-wrap">{rule.template}</p>
 </div>
 <div className="flex flex-col items-end justify-between border-l border-border pl-4 shrink-0">
 <button
 onClick={() => updateReminderRuleMutation.mutate({ id: rule.id, data: { enabled: !rule.enabled } })}
 disabled={updateReminderRuleMutation.isPending}
 aria-pressed={rule.enabled}
 className={clsx(
 "relative inline-flex h-6 w-11 items-center rounded-full transition-colors shadow-inner",
 rule.enabled ? "bg-primary-600" : "bg-muted",
 updateReminderRuleMutation.isPending && "opacity-60 cursor-not-allowed"
 )}
 >
 <span className={clsx(
 "inline-block h-4 w-4 transform rounded-full bg-card shadow transition-transform",
 rule.enabled ? "translate-x-6" : "translate-x-1"
 )} />
 </button>
 <div className="flex items-center gap-2 mt-4">
 <Button
 variant="ghost"
 size="icon"
 onClick={() => {
   setEditingRule(rule);
   setReminderRuleModalOpen(true);
 }}
 className="size-8 text-muted-foreground hover:text-primary-700"
 title="Editar"
 ><Settings className="w-4 h-4" /></Button>
 <Button
 variant="ghost"
 size="icon"
 onClick={() => {
   const ok = typeof window !== 'undefined'
     ? window.confirm(`Remover a regra "${rule.name}"?`)
     : true;
   if (ok) deleteReminderRuleMutation.mutate(rule.id);
 }}
 disabled={deleteReminderRuleMutation.isPending}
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
 ) : (
 <div className="p-6 space-y-6">
 <div className="grid grid-cols-2 gap-6 bg-card p-5 rounded-xl border border-border shadow-sm">
 <div><p className="text-xs text-muted-foreground mb-1">Valor Atual:</p><p className="text-lg font-bold text-foreground">{formatCurrency(selectedContract.value || 0)}</p></div>
 <div className="text-right"><p className="text-xs text-muted-foreground mb-1">Índice:</p><p className="text-lg font-bold text-foreground">{selectedContract.adjust_index || selectedContract.index || 'IGPM'}</p></div>
 <div className="col-span-2 pt-4 border-t border-border flex justify-between items-center"><span className="font-bold text-primary-600">Novo Valor:</span><span className="text-2xl font-bold text-primary-600">{formatCurrency(reajustePreviewValue)}</span></div>
 </div>
 <div className="space-y-4">
 <div>
 <label className="block text-sm font-medium text-foreground mb-1">Índice de Reajuste *</label>
 <div className="relative">
 <select
 value={reajusteForm.index}
 onChange={(e) => setReajusteForm((f) => ({ ...f, index: e.target.value }))}
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none appearance-none transition-all"
 >
 <option value="IGPM">IGPM</option>
 <option value="IPCA">IPCA</option>
 <option value="INPC">INPC</option>
 <option value="MANUAL">Manual</option>
 </select>
 <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>
 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-sm font-medium text-foreground mb-1">Percentual do Índice *</label>
 <input
 type="text"
 value={reajusteForm.percent}
 onChange={(e) => setReajusteForm((f) => ({ ...f, percent: e.target.value }))}
 placeholder="0,00"
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 </div>
 <div>
 <label className="block text-sm font-medium text-foreground mb-1">Próximo Reajuste *</label>
 <div className="relative">
 <input
 type="date"
 value={reajusteForm.baseDate}
 onChange={(e) => setReajusteForm((f) => ({ ...f, baseDate: e.target.value }))}
 className="w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
 />
 <Calendar className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
 </div>
 </div>
 </div>
 </div>
 <div className="flex gap-4 pt-4">
 <Button variant="outline" onClick={() => setActiveModal('none')} className="flex-1">Cancelar</Button>
 <Button
 onClick={handleApplyReajuste}
 loading={adjustContractMutation.isPending}
 loadingText="Aplicando…"
 className="flex-1"
 >
 Aplicar Reajuste
 </Button>
 </div>
 </div>
 )}
 </div>
 </ExpandableSidePanel>
 );
}
