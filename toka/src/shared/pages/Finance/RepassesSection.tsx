import type { Dispatch, SetStateAction } from "react";
import { Fragment } from "react";
import {
 ChevronDown,
 Copy,
 Download,
 Filter,
 History,
 Info,
 Search,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";

import type { Contract } from "../../contracts/types";
import type { Lead } from "../../data";
import type { Transaction } from "../../types/transaction";
import type { OwnerTransfer } from "../../services/transfer.service";
import type { ExportConfig } from "../../components/ExportReportModal";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../../ui/dropdown-menu";
import { EmptyState } from "../../ui/EmptyState";
import { ResponsiveTable } from "../../ui/responsive-table";
import { PageState, PageStateSkeleton } from "../../ui/page-state";
import { Button } from "../../ui/button";
import type { FilterAction } from "./state";
import { formatCurrency } from "./presentation";
import { formatCompetencia, formatCount, formatISODateBR } from "../../utils/format";
import { groupFinanceList, groupHeaderCell } from "./listGroups";
import { reconcileTransferTransactions } from "../../lib/finance/economicRecords";
import { normalizeStatus } from "../../lib/lancamentos/status";
import { getOwnerTransferOrigin, getOwnerTransferPresentation } from "../../lib/finance/ownerTransferFlow";
import { shortIdentifier } from "../../documents/references";
import { Can } from "../../permissions/Can";
import type { FinanceAuditSelection, FinanceConfirmOptions } from "./sectionTypes";

type RepassesSectionProps = {
 transfers: OwnerTransfer[];
 contracts: Contract[];
 leads?: Lead[];
 transactions: Transaction[];
 focusMode: boolean;
 loadingInvoices: boolean;
 repasseSearch: string;
 repasseStatusFilter: string;
 repasseStatusOpen: boolean;
 filtersDispatch: Dispatch<FilterAction>;
 approveTransfer: (id: string) => Promise<void>;
 processTransfer: (id: string, evidence?: { proof_url?: string; note?: string }) => Promise<void>;
 openProcessRepasse: (transferId: string, transfer: OwnerTransfer) => void;
 setSelectedTransaction: Dispatch<SetStateAction<any>>;
 setExportConfig: Dispatch<SetStateAction<ExportConfig | null>>;
 setAudit: Dispatch<SetStateAction<FinanceAuditSelection | null>>;
 openConfirm: (options: FinanceConfirmOptions) => void;
 closeConfirm: () => void;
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

const OWNER_SIGNATORY_ROLES = new Set([
 "locador",
 "proprietario",
 "vendedor",
 "owner",
 "landlord",
 "seller",
]);

function normalizePartyRole(role?: string): string {
 return String(role ?? "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .trim()
  .toLowerCase();
}

function resolveTransferBeneficiary(
 contract: Contract | undefined,
 flow: "sale" | "rent" | null,
 ownerId?: string,
 leads?: Lead[],
): { label: string; fallback: string } {
 const normalizedOwnerId = ownerId?.trim();
 if (normalizedOwnerId && leads?.length) {
  const ownerLead = leads.find((lead) => lead.id === normalizedOwnerId);
  const leadName = ownerLead?.name?.trim();
  if (leadName) return { label: leadName, fallback: leadName };
 }

 const ownerSignatory = contract?.signatories?.find(
  (sig) => OWNER_SIGNATORY_ROLES.has(normalizePartyRole(sig.role)) && sig.name?.trim(),
 );
 if (ownerSignatory?.name?.trim()) {
  const name = ownerSignatory.name.trim();
  return { label: name, fallback: name };
 }

 const isRent = flow === "rent" || ["locacao", "rent"].includes(normalizePartyRole(contract?.type));
 if (!isRent && contract?.client?.trim()) {
  const clientName = contract.client.trim();
  return { label: clientName, fallback: clientName };
 }

 if (normalizedOwnerId) {
  return { label: `Proprietário (${normalizedOwnerId.slice(0, 8)})`, fallback: `Proprietário (${normalizedOwnerId.slice(0, 8)})` };
 }

 return { label: "Proprietário não identificado", fallback: "Proprietário não identificado" };
}

export function RepassesSection({
 transfers,
 contracts,
 leads,
 transactions,
 focusMode,
 loadingInvoices,
 repasseSearch,
 repasseStatusFilter,
 repasseStatusOpen,
 filtersDispatch,
 approveTransfer,
 processTransfer,
 openProcessRepasse,
 setSelectedTransaction,
 setExportConfig,
 setAudit,
 openConfirm,
 closeConfirm,
}: RepassesSectionProps) {
 const reconciliation = reconcileTransferTransactions(transfers, transactions);

 // Map real transfers from backend
 const transfersList = transfers.map((tr: OwnerTransfer) => {
 const contract = contracts.find(c => c.id === tr.contract_id);
 const presentation = getOwnerTransferPresentation(tr);
 const origin = getOwnerTransferOrigin(tr, contract?.type);
 const beneficiary = resolveTransferBeneficiary(contract, origin.flow, tr.owner_id, leads);
 const mappedStatus = presentation.status === 'Processado'
  ? 'Concluído'
  : presentation.status === 'Cancelado'
   ? 'Encerrado'
   : presentation.status;
 return {
 id: tr.id,
 type: 'repasse',
 categoria: 'Repasse',
 prop: beneficiary.label,
 imovel: contract?.property_title || tr.property_id || 'Imóvel',
 modalidade: origin.label,
 origem: origin.source,
 _sourceId: origin.sourceId,
 geracao: origin.automatic ? 'Gerado pelo recebimento' : 'Origem a apurar',
 _flow: origin.flow,
 _automatic: origin.automatic,
 periodo: formatCompetencia(tr.reference_month),
 aluguel: tr.gross_rent,
 taxa: tr.economic_breakdown
   ? Math.min(
       tr.economic_breakdown.deductions_cents,
       Math.max(0, Math.round((tr.gross_rent - tr.net_amount) * 100)),
     ) / 100
   : tr.admin_fee_amount + tr.maintenance_deductions + tr.other_deductions,
 liquido: tr.net_amount,
 data: tr.processed_at ? formatISODateBR(tr.processed_at) : (mappedStatus === 'Concluído' ? formatISODateBR(tr.updated_at) : '-'),
 _beneficiaryLabel: beneficiary.fallback,
 _beneficiaryKind: 'Proprietário',
 _expectedDueAt: undefined,
 _settledAt: tr.processed_at,
 sortDate: tr.created_at.split('T')[0],
 status: mappedStatus,
 _transferId: tr.id,
 _rawStatus: tr.status,
 _sortMonth: tr.reference_month,
 _priority: repasseStatusPriority(tr.status),
 _includedInTotals: tr.net_amount <= 0 || presentation.settlementReady,
 _settlementAction: presentation.action,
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
 const legacyStatus = 'A apurar';
 const legacyOrigin = getOwnerTransferOrigin({}, contract?.type);
 const legacyBeneficiary = resolveTransferBeneficiary(contract, legacyOrigin.flow, (tx as any).ownerId || (tx as any).owner_id, leads);

 return {
 id: tx.id,
 type: 'repasse',
 categoria: 'Repasse legado',
 prop: legacyBeneficiary.label,
 imovel: contract?.property_title || 'Imóvel avulso',
 modalidade: legacyOrigin.label,
 origem: 'Origem a apurar',
 _sourceId: undefined as string | undefined,
 geracao: 'Legado',
 _flow: legacyOrigin.flow,
 _automatic: false,
 periodo: formatCompetencia((tx as any).month || tx.date.substring(0, 7)),
 aluguel: valorBruto,
 taxa: taxa,
 liquido: valorLiquido,
 data: canonicalStatus === 'pago' ? formatISODateBR(((tx as any).paymentDate || tx.date)) : '-',
 _beneficiaryLabel: legacyBeneficiary.fallback,
 _beneficiaryKind: 'Proprietário',
 _expectedDueAt: (tx as any).dueDate || (tx as any).due_date,
 _settledAt: canonicalStatus === 'pago' ? ((tx as any).paymentDate || tx.date) : undefined,
 sortDate: tx.date,
 status: legacyStatus,
 _transferId: null as string | null,
 _ownerBalance: undefined,
 _economicBreakdown: undefined,
 _rawStatus: tx.status,

  _sortMonth: (tx as any).month || tx.date.substring(0, 7),
  _priority: legacyRepassePriority(tx.status),
 _includedInTotals: false,
  _settlementAction: null,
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
 r.modalidade.toLowerCase().includes(repasseSearch.toLowerCase()) ||
 r.origem.toLowerCase().includes(repasseSearch.toLowerCase()) ||
 r.id.toLowerCase().includes(repasseSearch.toLowerCase());
 const matchesStatus = repasseStatusFilter === 'Todos' || r.status === repasseStatusFilter;
 return matchesSearch && matchesStatus;
 });
 const canonicalFilteredRepasses = filteredRepasses.filter(r => r._includedInTotals);
 const legacyFilteredRepasses = filteredRepasses.filter(r => r._legacy);
 const unreconciledTransfers = transfersList.filter(r => !r._includedInTotals && r.status !== 'Sem saldo');

 // Dados agrupados por urgência (Em atraso / A vencer / Concluídas)
 const grouped = groupFinanceList(filteredRepasses, (r) => r.status);

 return (
 <div className="space-y-4 animate-in fade-in duration-300">
 {!focusMode && (
 <div className="flex flex-wrap items-center justify-between gap-3">
 <div className="flex flex-wrap items-center gap-2 text-xs">
 <span className="px-2.5 py-1 bg-muted text-muted-foreground font-semibold rounded-full border border-border">
  {transfersList.filter(item => item._includedInTotals).length} conciliado(s)
  {unreconciledTransfers.length + legacyRepasses.length > 0 ? ` · ${unreconciledTransfers.length + legacyRepasses.length} a apurar` : ''}
 </span>
 <span className="text-muted-foreground hidden sm:inline">
  Aprovação e confirmação exigem transferência bancária apurada para cada proprietário.
 </span>
 </div>
 <div className="flex flex-wrap items-center gap-2">
 <Can permission="finance:write">
 <Button
 variant="outline"
 onClick={() => setExportConfig({
 title: "Relatório de Repasses",
 subtitle: "Repasses aos proprietários — Suitee",
 filterDescription: [repasseSearch && `Busca: "${repasseSearch}"`, repasseStatusFilter !== 'Todos' && `Status: ${repasseStatusFilter}`].filter(Boolean).join(' | ') || undefined,
 columns: [
 { key: 'id', label: 'Código' },
 { key: 'prop', label: 'Beneficiário' },
 { key: 'imovel', label: 'Origem' },
 { key: 'modalidade', label: 'Modalidade' },
 { key: 'origem', label: 'Recebimento de origem' },
 { key: 'geracao', label: 'Geração' },
 { key: 'periodo', label: 'Referência' },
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
 </Can>
 <Can permission="finance:approve_transfer">
 <Button
 variant="outline"
 onClick={() => {
 const pendingTransfers = transfers.filter((t: OwnerTransfer) => getOwnerTransferPresentation(t).action === 'approve');
 if (pendingTransfers.length === 0) {
 toast.info('Nenhum repasse pendente para aprovar.');
 return;
 }
 openConfirm({
 title: 'Aprovar Repasses Pendentes',
 description: `Deseja aprovar ${formatCount(pendingTransfers.length, 'repasse pendente', 'repasses pendentes')}? O pagamento continuará exigindo processamento e comprovante individual.`,
 confirmLabel: 'Aprovar Todos',
 variant: 'default',
 doubleConfirm: true,
 doubleConfirmLabel: 'Os repasses serão apenas aprovados; nenhum pagamento será marcado como realizado.',
 onConfirm: async () => {
 let ok = 0;
 let failed = 0;
 for (const tr of pendingTransfers) {
  try {
   await approveTransfer(tr.id);
   ok++;
  } catch {
   failed++;
  }
 }
 closeConfirm();
 if (ok === 0) {
  toast.error(`Nenhum repasse foi aprovado${failed ? ` (${failed} falha(s))` : ""}. Tente novamente.`);
 } else if (failed > 0) {
  toast.warning(`${ok} repasse(s) aprovado(s), ${failed} com falha. Revise os pendentes antes de repetir.`);
 } else {
  toast.success(`${ok} repasse(s) aprovado(s) com sucesso.`);
 }
 },
 });
 }}
 >
 Aprovar pendentes
 </Button>
 </Can>
 </div>
 </div>
 )}

 {(reconciliation.consolidatedTransactionIDs.length > 0 || reconciliation.legacyTransactionIDs.length > 0 || unreconciledTransfers.length > 0) && (
  <div className="flex items-start gap-2 rounded-xl border border-status-info/30 bg-status-info-soft/50 px-4 py-3 text-sm text-muted-foreground" role="status">
   <Info className="mt-0.5 h-4 w-4 shrink-0 text-status-info" />
   <p>
    {reconciliation.consolidatedTransactionIDs.length > 0 && <><strong className="text-foreground">{reconciliation.consolidatedTransactionIDs.length}</strong> {reconciliation.consolidatedTransactionIDs.length === 1 ? "lançamento com vínculo exato foi consolidado." : "lançamentos com vínculo exato foram consolidados."} </>}
    {reconciliation.legacyTransactionIDs.length > 0 && <><strong className="text-foreground">{reconciliation.legacyTransactionIDs.length}</strong> {reconciliation.legacyTransactionIDs.length === 1 ? "registro legado aparece" : "registros legados aparecem"} como <strong className="text-foreground">A apurar</strong> e não {reconciliation.legacyTransactionIDs.length === 1 ? "compõe" : "compõem"} os totais canônicos.</>}
    {unreconciledTransfers.length > 0 && <> <strong className="text-foreground">{unreconciledTransfers.length}</strong> {unreconciledTransfers.length === 1 ? "repasse sem origem econômica ou cobertura exata aparece" : "repasses sem origem econômica ou cobertura exata aparecem"} como <strong className="text-foreground">A apurar</strong> e {unreconciledTransfers.length === 1 ? "permanece" : "permanecem"} somente leitura.</>}
   </p>
  </div>
 )}

 <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
 <div className="p-4 border-b border-border bg-muted/50 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
 <div className="relative flex-1 max-w-md">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={repasseSearch}
 onChange={e => filtersDispatch({ type: 'SET_TAB_SEARCH', tab: 'repasse', search: e.target.value })}
 placeholder="Buscar por proprietário, imóvel, cobrança ou modalidade..."
 className="w-full pl-9 pr-4 py-2 bg-card border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
 />
 </div>
 <DropdownMenu
   open={repasseStatusOpen}
   onOpenChange={(open) => {
     if (open !== repasseStatusOpen) filtersDispatch({ type: 'TOGGLE_TAB_STATUS_OPEN', tab: 'repasse' });
   }}
 >
 <DropdownMenuTrigger asChild>
 <Button variant="outline" size="sm" className="font-medium">
 <Filter className="w-3.5 h-3.5 text-muted-foreground" /> {repasseStatusFilter} <ChevronDown className="w-4 h-4 text-muted-foreground" />
 </Button>
 </DropdownMenuTrigger>
 <DropdownMenuContent align="end" className="min-w-44">
 {['Todos', 'Pendente', 'Aprovado', 'Concluído', 'Liquidado sem saldo', 'A apurar', 'Sem saldo', 'Encerrado'].map(s => (
 <DropdownMenuItem
   key={s}
   onSelect={() => filtersDispatch({ type: 'SET_TAB_STATUS', tab: 'repasse', status: s })}
   className={clsx(repasseStatusFilter === s && "font-bold text-primary-600 bg-primary-50")}
 >
 {s}
 </DropdownMenuItem>
 ))}
 </DropdownMenuContent>
 </DropdownMenu>
 <span className="text-xs text-muted-foreground">{filteredRepasses.length} de {repassesList.length}</span>
 </div>
 <div className="overflow-x-auto">
 {loadingInvoices && filteredRepasses.length === 0 ? (
 <PageState loading skeleton={<PageStateSkeleton rows={5} />}>{null}</PageState>
 ) : (
 <ResponsiveTable
 data={[]}
 groups={grouped.map((group) => ({
 key: group.key,
 label: <span className="flex items-center gap-2">{group.label}<span className="font-medium normal-case tracking-normal text-muted-foreground">({group.items.length})</span></span>,
 data: group.items,
 }))}
 caption="Repasses a proprietários"
 getRowKey={(item) => item.id}
 empty={(
 <EmptyState
 icon={Search}
 message={repasseSearch || repasseStatusFilter !== "Todos" ? "Nenhum repasse encontrado para os filtros selecionados." : "Nenhum repasse encontrado. Eles serão gerados ao liquidar cobranças ou recebimentos vinculados."}
 className="border-none bg-transparent my-6"
 />
 )}
 columns={[
 {
 key: "id",
 header: "Código",
 primary: true,
 cell: (item) => (
 <div className="text-xs font-bold">
 <button
  type="button"
  title={item.id}
  aria-label={`Copiar ID do repasse ${item.id}`}
  onClick={(e) => {
   e.stopPropagation();
   navigator.clipboard
    ?.writeText(item.id)
    .then(() => toast.success("ID do repasse copiado."))
    .catch(() => toast.error("Não foi possível copiar o ID."));
  }}
  className="inline-flex items-center gap-1 font-mono text-foreground hover:text-primary transition-colors group"
 >
  <span>#{shortIdentifier(item.id)}</span>
  <Copy className="w-3 h-3 shrink-0 opacity-50 group-hover:opacity-100" aria-hidden="true" />
 </button>
 {!item._includedInTotals && <span className="mt-1 block w-fit rounded-full border border-status-warning/30 bg-status-warning-soft px-2 py-0.5 text-caption text-status-warning">{item._legacy ? 'Legado' : 'Sem conciliação'} · A apurar</span>}
 </div>
 ),
 },
 { key: "prop", header: "Beneficiário", cell: (item) => <span className="font-medium">{item.prop}</span> },
 {
 key: "origem",
 header: "Origem",
 cell: (item) => (
 <div className="text-muted-foreground">
 <span className="block">{item.imovel}</span>
 <span className="mt-1 block text-caption font-semibold text-foreground">{item.modalidade}</span>
 {item._automatic && <span className="mt-1 block text-caption">Gerado pelo recebimento</span>}
 <span className="mt-1 block max-w-56 truncate text-caption" title={item._sourceId || item.origem}>{item.origem}</span>
 </div>
 ),
 },
 { key: "periodo", header: "Comp. / Repasse", cell: (item) => (
 <div className="text-muted-foreground whitespace-nowrap">
 <span>{item.periodo}</span>
 {item.data && item.data !== '-' && <span className="mt-0.5 block text-caption">Pago: {item.data}</span>}
 </div>
 ) },
 {
 key: "aluguel",
 header: "Base / Retenções",
 cell: (item) => (
 <div className="tabular-nums whitespace-nowrap">
 <span>{formatCurrency(item.aluguel)}</span>
 <span className="mt-0.5 block text-status-critical">-{formatCurrency(item.taxa)}</span>
 {item._economicBreakdown && (
 <span className="mt-1 block text-caption font-normal leading-relaxed text-muted-foreground whitespace-normal">
 {item._flow === 'rent' && <>Adm. {formatCurrency((item._economicBreakdown.admin_fee_cents ?? 0) / 100)}</>}
 {(item._economicBreakdown.intermediation_revenue_cents ?? 0) > 0 && `${item._flow === 'rent' ? ' • ' : ''}Intermediação ${formatCurrency((item._economicBreakdown.intermediation_revenue_cents ?? 0) / 100)}`}
 {item._economicBreakdown.commission_payable_cents > 0 && <span className="block">Corretores a pagar {formatCurrency(item._economicBreakdown.commission_payable_cents / 100)}</span>}
 </span>
 )}
 </div>
 ),
 },
 {
 key: "liquido",
 header: "Líquido",
 cell: (item) => (
 <div className="font-bold tabular-nums whitespace-nowrap">
 {formatCurrency(item.liquido)}
 {item._ownerBalance && (
 <span className="mt-0.5 block text-caption font-normal text-muted-foreground whitespace-normal">
 {formatCurrency(item._ownerBalance.reserved_cents / 100)} res. · {formatCurrency(item._ownerBalance.available_cents / 100)} disp.
 </span>
 )}
 {(item.status === 'Sem saldo' || item.status === 'Liquidado sem saldo') && <span className="mt-1 block text-caption font-normal text-muted-foreground whitespace-normal">Nada a transferir nesta competência</span>}
 </div>
 ),
 },
 {
 key: "status",
 header: "Status",
 cell: (item) => (
 <span className={clsx("px-2.5 py-1 text-caption font-bold rounded-full", item.status === 'Concluído' ? "bg-primary text-primary-foreground" : item.status === 'Aprovado' ? "bg-status-ok-soft text-status-ok" : item.status === 'Liquidado sem saldo' ? "bg-status-ok-soft text-status-ok" : item.status === 'Sem saldo' || item.status === 'Encerrado' ? "bg-muted text-muted-foreground" : "bg-status-warning-soft text-status-warning")}>
 {item.status}
 </span>
 ),
 },
 {
 key: "actions",
 header: "Ações",
 className: "text-right",
 fullWidthOnMobile: true,
 cell: (item) => (
  <div className="flex flex-wrap items-center justify-end gap-2">
  {item._settlementAction === 'approve' && item._transferId && (
  <Can permission="finance:approve_transfer">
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
  </Can>
  )}
  {item._settlementAction === 'process' && item._transferId && (
  <Can permission="finance:approve_transfer">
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
  </Can>
  )}
  {item._settlementAction === 'settle' && item._transferId && (
  <Can permission="finance:approve_transfer">
  <Button
  variant="ghost"
  size="sm"
  className="text-status-ok hover:text-status-ok hover:bg-status-ok-soft"
  onClick={() => {
   const transferId = item._transferId!;
   openConfirm({
   title: 'Concluir repasse sem saldo',
   description: `Não há valor a transferir para "${item.prop}" nesta competência (líquido ${formatCurrency(item.liquido)}). O repasse será encerrado sem comprovante e nenhuma movimentação de caixa será registrada. Não há botão manual para desfazer, mas ele será reaberto automaticamente se voltar a haver saldo a repassar (ex.: estorno de conta administrada ou atualização da cobrança de origem).`,
   confirmLabel: 'Concluir sem saldo',
   variant: 'default',
   onConfirm: async () => {
   try {
   await processTransfer(transferId, {});
   closeConfirm();
   toast.success('Repasse concluído sem saldo', { description: `${item.prop} - ${item.periodo}` });
   } catch (error) {
   toast.error('Não foi possível concluir o repasse sem saldo. O repasse mudou ou não está mais disponível; atualize a página e tente novamente.');
   throw error;
   }
   },
   });
  }}
  >
  Concluir sem saldo
  </Button>
  </Can>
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
  className="size-8 text-muted-foreground"
  title="Histórico de alterações"
  aria-label={`Histórico de alterações de ${item.prop}`}
  >
  <History className="w-3.5 h-3.5" />
  </Button>
  </div>

 ),
 },
 ]}
 />
 )}
 </div>
 </div>
 </div>
 );
}
