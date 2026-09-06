import type { Dispatch, SetStateAction } from "react";
import { Fragment } from "react";
import {
 ChevronDown,
 Download,
 Filter,
 Hand,
 History,
 Info,
 Pencil,
 Plus,
 Search,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { clsx } from "clsx";
import { toast } from "sonner";

import type { Contract } from "../../contracts/types";
import type { Transaction } from "../../types/transaction";
import type { OwnerTransfer } from "../../services/transfer.service";
import type { ExportConfig } from "../../components/ExportReportModal";
import { EmptyState } from "../../ui/EmptyState";
import { SkeletonRow } from "../../components/finance/SkeletonRow";
import { Button } from "../../ui/button";
import type { FilterAction } from "./state";
import { formatCurrency } from "./presentation";
import { formatCompetencia, formatISODateBR } from "../../utils/format";
import { groupFinanceList, groupHeaderCell } from "./listGroups";
import { reconcileTransferTransactions } from "../../lib/finance/economicRecords";
import { normalizeStatus } from "../../lib/lancamentos/status";
import type { FinanceAuditSelection, FinanceConfirmOptions, FinanceEditSelection } from "./sectionTypes";

type RepassesSectionProps = {
 transfers: OwnerTransfer[];
 contracts: Contract[];
 transactions: Transaction[];
 focusMode: boolean;
 loadingInvoices: boolean;
 repasseSearch: string;
 repasseStatusFilter: string;
 repasseStatusOpen: boolean;
 filtersDispatch: Dispatch<FilterAction>;
 approveTransfer: (id: string) => Promise<void>;
 openProcessRepasse: (transferId: string, transfer: OwnerTransfer) => void;
 updateTransaction: (id: string, updates: Partial<Transaction>) => Promise<boolean>;
 setSelectedTransaction: Dispatch<SetStateAction<any>>;
 setEditing: Dispatch<SetStateAction<FinanceEditSelection | null>>;
 setShowNovoRepasse: Dispatch<SetStateAction<boolean>>;
 setExportConfig: Dispatch<SetStateAction<ExportConfig | null>>;
 setAudit: Dispatch<SetStateAction<FinanceAuditSelection | null>>;
 openConfirm: (options: FinanceConfirmOptions) => void;
 closeConfirm: () => void;
};

 const mapTransferStatus = (status: string, netAmount = 0): 'Pendente' | 'Concluído' | 'Aprovado' | 'Sem saldo' | 'Encerrado' => {
 const s = String(status).toUpperCase();
 if (s === 'PROCESSED' || s === 'COMPLETED') return 'Concluído';
 if (s === 'APPROVED') return 'Aprovado';
 if (s === 'CANCELLED' || s === 'REVERSED') return 'Encerrado';
 if (netAmount <= 0) return 'Sem saldo';
 return 'Pendente';
 };


const repasseStatusPriority = (rawStatus: string): number => {
 const s = String(rawStatus).toUpperCase();
 if (s === 'PENDING') return 0;      // precisa aprovação — mais atual
 if (s === 'APPROVED') return 1;     // aprovada — aguarda processamento
 if (s === 'PROCESSED' || s === 'COMPLETED') return 2; // concluída
 return 3;
};
const legacyRepassePriority = (status: string): number => {
 const canonical = normalizeStatus('transaction', status);
 if (canonical === 'pago') return 2;
 if (canonical === 'cancelado' || canonical === 'revertido') return 3;
 return 0;
};

export function RepassesSection({
 transfers,
 contracts,
 transactions,
 focusMode,
 loadingInvoices,
 repasseSearch,
 repasseStatusFilter,
 repasseStatusOpen,
 filtersDispatch,
 approveTransfer,
 openProcessRepasse,
 updateTransaction,
 setSelectedTransaction,
 setEditing,
 setShowNovoRepasse,
 setExportConfig,
 setAudit,
 openConfirm,
 closeConfirm,
}: RepassesSectionProps) {
 const reconciliation = reconcileTransferTransactions(transfers, transactions);

 // Map real transfers from backend
 const transfersList = transfers.map((tr: OwnerTransfer) => {
 const contract = contracts.find(c => c.id === tr.contract_id);
 const mappedStatus = mapTransferStatus(tr.status, tr.net_amount);
 return {
 id: tr.id,
 prop: contract?.client || tr.owner_id || 'Proprietário',
 imovel: contract?.property_title || tr.property_id || 'Imóvel',
 periodo: formatCompetencia(tr.reference_month),
 aluguel: tr.gross_rent,
 taxa: tr.economic_breakdown
   ? tr.economic_breakdown.deductions_cents / 100
   : tr.admin_fee_amount + tr.maintenance_deductions + tr.other_deductions,
 liquido: tr.net_amount,
 data: tr.processed_at ? formatISODateBR(tr.processed_at) : (mappedStatus === 'Concluído' ? formatISODateBR(tr.updated_at) : '-'),
 sortDate: tr.created_at.split('T')[0],
 status: mappedStatus,
 _transferId: tr.id,
 _rawStatus: tr.status,
 _sortMonth: tr.reference_month,
 _priority: repasseStatusPriority(tr.status),
 _includedInTotals: true,
 _legacy: false,
 // Allocation-aware (doc §8/§11): reservado vs disponível no momento do repasse.
 _ownerBalance: tr.owner_balance,
 _economicBreakdown: tr.economic_breakdown,
 };
 });

 // Also include legacy transaction-based repasses not in transfers
 const legacyRepasses = reconciliation.transactions
 .map(tx => {
 const contract = contracts.find(c => c.id === tx.contractId);
 const valorLiquido = Math.abs(tx.value);
 const valorBruto = (tx as any).grossValue || (valorLiquido / 0.9);
 const taxa = (tx as any).adminFee || (valorBruto - valorLiquido);
 const canonicalStatus = normalizeStatus('transaction', tx.status);
 const legacyStatus = canonicalStatus === 'pago'
  ? 'Concluído'
  : canonicalStatus === 'cancelado' || canonicalStatus === 'revertido'
   ? 'Encerrado'
   : 'Pendente';

 return {
 id: tx.id,
 prop: contract?.client || 'Proprietário não identificado',
 imovel: contract?.property_title || 'Imóvel avulso',
 periodo: formatCompetencia((tx as any).month || tx.date.substring(0, 7)),
 aluguel: valorBruto,
 taxa: taxa,
 liquido: valorLiquido,
 data: canonicalStatus === 'pago' ? formatISODateBR(((tx as any).paymentDate || tx.date)) : '-',
 sortDate: tx.date,
 status: legacyStatus,
 _transferId: null as string | null,
 _ownerBalance: undefined,
 _economicBreakdown: undefined,
 _rawStatus: tx.status,
 
  _sortMonth: (tx as any).month || tx.date.substring(0, 7),
  _priority: legacyRepassePriority(tx.status),
  _includedInTotals: false,
  _legacy: true,
  };
 });

 // Ordena: abertas primeiro (pendentes/aprovadas) e, dentro da mesma
 // faixa, pela competência mais recente. Concluídas e competências
 // antigas descem (separadas do atual).
 const repassesList = [...transfersList, ...legacyRepasses].sort((a, b) => {
  if (a._priority !== b._priority) return a._priority - b._priority;
  return (b._sortMonth || '').localeCompare(a._sortMonth || '');
 });

 // Apply filters
 const filteredRepasses = repassesList.filter(r => {
 const matchesSearch = !repasseSearch ||
 r.prop.toLowerCase().includes(repasseSearch.toLowerCase()) ||
 r.imovel.toLowerCase().includes(repasseSearch.toLowerCase()) ||
 r.id.toLowerCase().includes(repasseSearch.toLowerCase());
 const matchesStatus = repasseStatusFilter === 'Todos' || r.status === repasseStatusFilter;
 return matchesSearch && matchesStatus;
 });
 const canonicalFilteredRepasses = filteredRepasses.filter(r => r._includedInTotals);
 const legacyFilteredRepasses = filteredRepasses.filter(r => r._legacy);

 // Dados agrupados por urgência (Em atraso / A vencer / Concluídas)
 const grouped = groupFinanceList(filteredRepasses, (r) => r.status);

 return (
 <div className="space-y-6 animate-in fade-in duration-300">
 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0, marginBottom: 0 }}
 animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
 exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 {/* Tab Flow Description */}
 <div className="bg-status-critical-soft/50 border border-status-critical/30 rounded-2xl p-5">
 <div className="flex items-start gap-4">
 <div className="p-2.5 bg-status-critical-soft rounded-xl shrink-0">
 <Hand className="w-5 h-5 text-status-critical" />
 </div>
 <div>
 <h3 className="text-base font-bold text-foreground mb-1">Controle de Repasses</h3>
 <p className="text-sm text-muted-foreground">
 Acompanhe obrigações de repasse, valores reservados e o saldo disponível do proprietário.<br/>
 Repasses canônicos seguem aprovação e processamento; registros legados permanecem identificados para conferência.
 </p>
 </div>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 {(reconciliation.consolidatedTransactionIDs.length > 0 || reconciliation.legacyTransactionIDs.length > 0) && (
  <div className="flex items-start gap-2 rounded-xl border border-status-info/30 bg-status-info-soft/50 px-4 py-3 text-sm text-muted-foreground" role="status">
   <Info className="mt-0.5 h-4 w-4 shrink-0 text-status-info" />
   <p>
    {reconciliation.consolidatedTransactionIDs.length > 0 && <><strong className="text-foreground">{reconciliation.consolidatedTransactionIDs.length}</strong> lançamento(s) com vínculo exato foram consolidados. </>}
    {reconciliation.legacyTransactionIDs.length > 0 && <><strong className="text-foreground">{reconciliation.legacyTransactionIDs.length}</strong> registro(s) legado(s) aparecem como <strong className="text-foreground">A apurar</strong> e não compõem os totais canônicos.</>}
   </p>
  </div>
 )}

 <AnimatePresence>
 {!focusMode && (
 <motion.div
 initial={{ opacity: 0, height: 0 }}
 animate={{ opacity: 1, height: "auto" }}
 exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
 transition={{ duration: 0.3, ease: "easeInOut" }}
 >
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
 <div>
 <div className="flex items-center gap-3">
 <h2 className="text-2xl font-bold text-foreground">Repasses</h2>
 <span className="px-2.5 py-0.5 bg-muted text-muted-foreground text-xs font-bold rounded-full border border-border">{transfersList.length} canônico(s){legacyRepasses.length > 0 ? ` · ${legacyRepasses.length} a apurar` : ''}</span>
 </div>
 <p className="text-sm text-muted-foreground mt-1">Gerencie os repasses aos proprietários de imóveis e parceiros</p>
 </div>
 <div className="flex items-center gap-3">
 <Button
 variant="outline"
 onClick={() => setExportConfig({
 title: "Relatório de Repasses",
 subtitle: "Repasses aos proprietários — Suíte",
 filterDescription: [repasseSearch && `Busca: "${repasseSearch}"`, repasseStatusFilter !== 'Todos' && `Status: ${repasseStatusFilter}`].filter(Boolean).join(' | ') || undefined,
 columns: [
 { key: 'id', label: 'Código' },
 { key: 'prop', label: 'Beneficiário' },
 { key: 'imovel', label: 'Origem' },
 { key: 'periodo', label: 'Referencia' },
 { key: 'aluguel', label: 'Valor Base', align: 'right', format: (v: number) => formatCurrency(v) },
 { key: 'taxa', label: 'Retenções e deduções', align: 'right', format: (v: number) => `-${formatCurrency(v)}` },
 { key: 'liquido', label: 'Valor Líquido', align: 'right', format: (v: number) => formatCurrency(v) },
 { key: 'data', label: 'Data Repasse' },
 { key: 'status', label: 'Status' },
 ],
 data: filteredRepasses,
 dateKey: 'sortDate',
 summaryRows: [
 { label: 'Repasses canônicos', value: String(canonicalFilteredRepasses.length) },
 { label: 'Valor Bruto Canônico', value: formatCurrency(canonicalFilteredRepasses.reduce((a, r) => a + r.aluguel, 0)) },
 { label: 'Deduções Canônicas', value: `-${formatCurrency(canonicalFilteredRepasses.reduce((a, r) => a + r.taxa, 0))}`, color: '#e11d48' },
 { label: 'Líquido Canônico', value: formatCurrency(canonicalFilteredRepasses.reduce((a, r) => a + r.liquido, 0)), color: '#059669' },
 { label: 'Legados a apurar', value: String(legacyFilteredRepasses.length), color: '#d97706' },
 ],
 recalcSummary: (d) => {
  const canonical = d.filter((r: any) => r._includedInTotals);
  const legacy = d.filter((r: any) => r._legacy);
  return [
   { label: 'Repasses canônicos', value: String(canonical.length) },
   { label: 'Valor Bruto Canônico', value: formatCurrency(canonical.reduce((a: number, r: any) => a + r.aluguel, 0)) },
   { label: 'Deduções Canônicas', value: `-${formatCurrency(canonical.reduce((a: number, r: any) => a + r.taxa, 0))}`, color: '#e11d48' },
   { label: 'Líquido Canônico', value: formatCurrency(canonical.reduce((a: number, r: any) => a + r.liquido, 0)), color: '#059669' },
   { label: 'Legados a apurar', value: String(legacy.length), color: '#d97706' },
  ];
 },
 })}
 >
 <Download className="w-4 h-4" /> Exportar
 </Button>
 <Button
 variant="outline"
 onClick={() => {
 const pendingTransfers = transfers.filter((t: OwnerTransfer) => String(t.status).toUpperCase() === 'PENDING' && t.net_amount > 0);
 if (pendingTransfers.length === 0) {
 toast.info('Nenhum repasse pendente para aprovar.');
 return;
 }
 openConfirm({
 title: 'Aprovar Repasses Pendentes',
 description: `Deseja aprovar ${pendingTransfers.length} repasse(s) pendente(s)? O pagamento continuará exigindo processamento e comprovante individual.`,
 confirmLabel: 'Aprovar Todos',
 variant: 'default',
 doubleConfirm: true,
 doubleConfirmLabel: 'Os repasses serão apenas aprovados; nenhum pagamento será marcado como realizado.',
 onConfirm: async () => {
 let ok = 0;
 for (const tr of pendingTransfers) {
  try {
   await approveTransfer(tr.id);
   ok++;
  } catch { }
 }
 closeConfirm();
 toast.success(`${ok} repasse(s) aprovado(s) com sucesso.`);
 },
 });
 }}
 >
 Aprovar pendentes
 </Button>
 <Button
 onClick={() => setShowNovoRepasse(true)}
 >
 <Plus className="w-4 h-4" /> Novo Repasse
 </Button>
 </div>
 </div>
 </motion.div>
 )}
 </AnimatePresence>

 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="p-4 border-b border-border bg-muted/50 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
 <div className="relative flex-1 max-w-md">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={repasseSearch}
 onChange={e => filtersDispatch({ type: 'SET_TAB_SEARCH', tab: 'repasse', search: e.target.value })}
 placeholder="Buscar por código, proprietário ou imóvel..."
 className="w-full pl-9 pr-4 py-2 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 />
 </div>
 <div className="relative">
 <Button
 variant="outline"
 size="sm"
 onClick={() => filtersDispatch({ type: 'TOGGLE_TAB_STATUS_OPEN', tab: 'repasse' })}
 className="font-medium"
 >
 <Filter className="w-3.5 h-3.5 text-muted-foreground" /> {repasseStatusFilter} <ChevronDown className="w-4 h-4 text-muted-foreground" />
 </Button>
 {repasseStatusOpen && (
 <div className="absolute top-full right-0 mt-1 bg-card border border-border rounded-xl shadow-lg z-20 min-w-[140px] py-1">
 {['Todos', 'Pendente', 'Aprovado', 'Concluído', 'Sem saldo', 'Encerrado'].map(s => (
 <Button
 key={s}
 variant="ghost"
 size="sm"
 onClick={() => filtersDispatch({ type: 'SET_TAB_STATUS', tab: 'repasse', status: s })}
 className={clsx("w-full justify-start font-normal", repasseStatusFilter === s ? "font-bold text-primary-600 bg-primary-50" : "text-foreground")}
 >
 {s}
 </Button>
 ))}
 </div>
 )}
 </div>
 <span className="text-xs text-muted-foreground">{filteredRepasses.length} de {repassesList.length}</span>
 </div>
 <div className="overflow-x-auto">
 <table className="w-full text-left border-collapse">
 <thead>
 <tr className="border-b border-border text-muted-foreground text-xs font-medium tracking-wide bg-card">
 <th className="px-6 py-4">Código</th>
 <th className="px-6 py-4">Beneficiário</th>
 <th className="px-6 py-4">Origem</th>
 <th className="px-6 py-4">Referência</th>
 <th className="px-6 py-4">Valor Base</th>
 <th className="px-6 py-4">Retenções e deduções</th>
 <th className="px-6 py-4">Valor Líquido</th>
 <th className="px-6 py-4">Reservado / Disponível</th>
 <th className="px-6 py-4">Data Repasse</th>
 <th className="px-6 py-4">Status</th>
 <th className="px-6 py-4 text-right">Ações</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-border">
 {loadingInvoices && filteredRepasses.length === 0 ? (
 Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={`sk-rep-${i}`} cols={11} />)
 ) : grouped.map((group) => (
 <Fragment key={group.key}>
 <tr className="bg-muted/40">{groupHeaderCell(group.label, group.items.length, 11)}</tr>
 {group.items.map((item) => (
 <tr key={item.id} className="hover:bg-muted/50 transition-colors">
 <td className="px-6 py-4 text-xs font-bold text-foreground">
  {item.id}
  {item._legacy && <span className="mt-1 block w-fit rounded-full border border-status-warning/30 bg-status-warning-soft px-2 py-0.5 text-[10px] text-status-warning">Legado · A apurar</span>}
 </td>
 <td className="px-6 py-4 text-sm font-medium text-foreground">{item.prop}</td>
 <td className="px-6 py-4 text-sm text-muted-foreground">{item.imovel}</td>
 <td className="px-6 py-4 text-sm text-muted-foreground">{item.periodo}</td>
 <td className="px-6 py-4 text-sm font-medium text-foreground">{formatCurrency(item.aluguel)}</td>
 <td className="px-6 py-4 text-sm font-medium text-status-critical">
  -{formatCurrency(item.taxa)}
  {item._economicBreakdown && (
   <span className="mt-1 block text-[11px] font-normal leading-relaxed text-muted-foreground">
    Adm. {formatCurrency((item._economicBreakdown.admin_fee_cents ?? 0) / 100)}
    {(item._economicBreakdown.intermediation_revenue_cents ?? 0) > 0 && ` • Intermediação ${formatCurrency((item._economicBreakdown.intermediation_revenue_cents ?? 0) / 100)}`}
   </span>
  )}
 </td>
 <td className="px-6 py-4 text-sm font-bold text-foreground">
  {formatCurrency(item.liquido)}
  {item.status === 'Sem saldo' && <span className="mt-1 block text-[11px] font-normal text-muted-foreground">Nada a transferir nesta competência</span>}
 </td>
 <td className="px-6 py-4 text-sm text-muted-foreground">
 {item._ownerBalance ? (
  <span className="tabular-nums">
   {formatCurrency(item._ownerBalance.reserved_cents / 100)} reservado
   {' • '}
   {formatCurrency(item._ownerBalance.available_cents / 100)} disponível
  </span>
 ) : (
  '—'
 )}
 </td>
 <td className="px-6 py-4 text-sm text-muted-foreground">{item.data}</td>
 <td className="px-6 py-4">
 <span className={clsx(
 "px-2.5 py-1 text-caption font-bold rounded-full",
 item.status === 'Concluído' ? "bg-primary-900 text-white" :
 item.status === 'Aprovado' ? "bg-status-ok-soft text-status-ok" :
 item.status === 'Sem saldo' || item.status === 'Encerrado' ? "bg-muted text-muted-foreground" :
 "bg-status-warning-soft text-status-warning"
 )}>
 {item.status}
 </span>
 </td>
 <td className="px-6 py-4 text-right">
 <div className="flex items-center justify-end gap-2">
 {item.status === 'Pendente' && item._transferId && (
 <Button
 variant="ghost"
 size="sm"
 className="text-primary-600 hover:text-primary-700 hover:bg-primary-50"
 onClick={() => {
 openConfirm({
 title: 'Aprovar Repasse',
 description: `Deseja aprovar o repasse de ${formatCurrency(item.liquido)} para "${item.prop}"?`,
 confirmLabel: 'Aprovar',
 variant: 'default',
 onConfirm: async () => {
 try {
 await approveTransfer(item._transferId!);
 closeConfirm();
 toast.success('Repasse aprovado', { description: `${item.prop} - ${formatCurrency(item.liquido)}` });
 } catch (error) {
 toast.error('Erro ao aprovar repasse');
 throw error;
 }
 },
 });
 }}
 >
 Aprovar
 </Button>
 )}
 {item.status === 'Aprovado' && item._transferId && (
 <Button
 variant="ghost"
 size="sm"
 className="text-status-ok hover:text-status-ok hover:bg-status-ok-soft"
 onClick={() => {
  const transfer = transfers.find((t: OwnerTransfer) => t.id === item._transferId);
  if (transfer) {
    openProcessRepasse(item._transferId!, transfer);
  } else {
    toast.error('O repasse mudou ou não está mais disponível. Atualize a página antes de processar.');
  }
}}
 >
 Processar
 </Button>
 )}
 {item.status === 'Pendente' && !item._transferId && (
 <Button
 variant="ghost"
 size="sm"
 className="text-status-ok hover:text-status-ok hover:bg-status-ok-soft"
 onClick={() => {
 openConfirm({
 title: 'Confirmar Baixa do Repasse',
 description: `Deseja dar baixa no repasse de ${formatCurrency(item.liquido)} para "${item.prop}"?`,
 confirmLabel: 'Dar Baixa',
 variant: 'warning',
 doubleConfirm: true,
 doubleConfirmLabel: 'O repasse será marcado como pago. Verifique se o depósito foi realizado.',
 onConfirm: async () => {
 const updated = await updateTransaction(item.id, { status: 'Pago' });
 if (!updated) return;
 closeConfirm();
 toast.success('Repasse baixado', {
 description: `Repasse ${item.id} para ${item.prop} - ${formatCurrency(item.liquido)} marcado como pago.`,
 });
 },
 });
 }}
 >
 Dar Baixa
 </Button>
 )}
 {!item._transferId && (
 <Button
 variant="ghost"
 size="sm"
 onClick={() => {
 const originalTx = transactions.find(t => t.id === item.id);
 if (originalTx) setEditing({ tx: originalTx, mode: 'repasse' });
 }}
 className="text-muted-foreground hover:text-primary-600 hover:bg-primary-50"
 >
 <Pencil className="w-3 h-3" /> Editar
 </Button>
 )}
 <Button
 variant="ghost"
 size="sm"
 onClick={() => setSelectedTransaction(item)}
 className="text-muted-foreground hover:text-primary-600 hover:bg-primary-50"
 >
 Detalhes
 </Button>
 <Button
 variant="ghost"
 size="icon"
 onClick={() => setAudit({ entityId: item.id, label: item.prop + ' - ' + item.periodo })}
 className="size-7 text-muted-foreground"
 title="Histórico de alterações"
 >
 <History className="w-3.5 h-3.5" />
 </Button>
 </div>
 </td>
 </tr>
 ))}
 </Fragment>
 ))}
 </tbody>
 </table>
 {!loadingInvoices && filteredRepasses.length === 0 && (
 <EmptyState
 icon={Search}
 message={repasseSearch || repasseStatusFilter !== 'Todos' ? 'Nenhum repasse encontrado para os filtros selecionados.' : 'Nenhum repasse encontrado no sistema. Gere repasses via Lançamentos.'}
 className="border-none bg-transparent my-6"
 />
 )}
 </div>
 </div>
 </div>
 );
}
