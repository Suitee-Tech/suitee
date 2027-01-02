import { formatISODateBR } from "../../utils/format";
import type { Dispatch, SetStateAction } from "react";
import {
 AlertCircle,
 CheckCircle2,
 ChevronDown,
 Clock,
 Download,
 Filter,
 MinusCircle,
 Search,
 Wallet,
} from "lucide-react";
import { clsx } from "clsx";

import type { Contract } from "../../contracts/types";
import type { Transaction } from "../../types/transaction";
import type { Charge } from "../../services/charge.service";
import type { OwnerTransfer } from "../../services/transfer.service";
import type { ExportConfig } from "../../components/ExportReportModal";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../../ui/dropdown-menu";
import { EmptyState } from "../../ui/EmptyState";
import { Button } from "../../ui/button";
import type { FilterAction } from "./state";
import { formatCurrency } from "./presentation";
import { normalizeStatus } from "../../lib/lancamentos/status";
import { hasNoPayableBalance } from "../../lib/finance/ownerTransferFlow";
import { ResponsiveTable } from "../../ui/responsive-table";
import { MetricValue } from "../../ui/metric-value";
import { FinanceKpiCard, type FinanceKpiTone } from "../../components/finance/FinanceKpiCard";

/**
 * Estados de baixa desta conferência. "Sem saldo" é uma categoria própria: o
 * repasse não tem valor a transferir, então não há baixa a aguardar nem
 * movimentação de caixa a conciliar — ele sai da contagem de pendentes e fica
 * visível até o operador concluí-lo em Repasses.
 */
type ConciliacaoStatus = 'Baixado' | 'Aguardando baixa' | 'Vencido' | 'Encerrado' | 'Sem saldo';

type ConciliacaoSectionProps = {
 contracts: Contract[];
 transactions: Transaction[];
 /** Cobranças (recebimentos de aluguel/venda) — fonte de crédito do caixa. */
 charges: Charge[];
 /** Repasses ao proprietário — fonte de débito do caixa. */
 transfers: OwnerTransfer[];
 focusMode: boolean;
 conciliacaoSearch: string;
 conciliacaoStatusFilter: string;
 conciliacaoStatusOpen: boolean;
 filtersDispatch: Dispatch<FilterAction>;
 setExportConfig: Dispatch<SetStateAction<ExportConfig | null>>;
};

const formatContractLabel = (contract: Contract | undefined, fallbackId?: string): string => {
 if (contract) {
   return contract.display_id || contract.property_title || contract.client || `#${contract.id.slice(0, 8)}`;
 }
 return fallbackId ? `#${fallbackId.slice(0, 8)}` : "";
};

const buildConciliacaoDesc = (base: string, contract: Contract | undefined, fallbackId?: string): string => {
 const context = contract?.property_title || contract?.client || (fallbackId && !contract ? `#${fallbackId.slice(0, 8)}` : "");
 const party = contract?.property_title && contract?.client ? contract.client : "";
 return [base, context, party].filter(Boolean).join(" · ");
};

export function ConciliacaoSection({
 contracts,
 transactions,
 charges,
 transfers,
 focusMode,
 conciliacaoSearch,
 conciliacaoStatusFilter,
 conciliacaoStatusOpen,
 filtersDispatch,
 setExportConfig,
}: ConciliacaoSectionProps) {
 // Esta visão confere o estado das movimentações econômicas internas. Sem uma
 // linha de extrato persistida, "Pago" prova baixa operacional, não conciliação
 // bancária. Reúne as TRÊS fontes do caixa: lançamentos manuais (/transactions),
 // recebimentos de cobranças (charges pagas) e repasses ao proprietário
 // (transfers) — sem elas o total de créditos/débitos não fecha para a venda/locação.
 const transactionRows = transactions.map(tx => {
  const contract = contracts.find(c => c.id === tx.contractId);
  const isCredit = tx.type === 'receita';
  const isDebit = tx.type === 'despesa' || tx.type === 'repasse' || tx.type === 'comissao';
  const valor = isDebit ? -Math.abs(tx.value) : Math.abs(tx.value);
  const contratoLabel = formatContractLabel(contract, tx.contractId);

  const canonicalStatus = normalizeStatus('transaction', tx.status);
  let concStatus: ConciliacaoStatus = 'Aguardando baixa';
  let subdesc: string | undefined;
  let isAlert = false;

  if (canonicalStatus === 'pago' || canonicalStatus === 'processado') {
    concStatus = 'Baixado';
    const settledDate = formatISODateBR(tx.paymentDate || tx.date);
    subdesc = settledDate ? `Baixa registrada em: ${settledDate}` : undefined;
  } else if (canonicalStatus === 'vencido') {
    concStatus = 'Vencido';
    const origDue = formatISODateBR(tx.dueDate || tx.date);
    subdesc = origDue ? `Vencimento original: ${origDue}` : undefined;
    isAlert = true;
  } else if (canonicalStatus === 'cancelado' || canonicalStatus === 'revertido') {
    concStatus = 'Encerrado';
    subdesc = canonicalStatus === 'revertido' ? 'Lançamento revertido; histórico preservado' : 'Lançamento cancelado';
  }

  return {
    id: tx.id,
    data: tx.date,
    tipo: isCredit ? 'Crédito' as const : 'Débito' as const,
    desc: buildConciliacaoDesc(tx.description || 'Movimentação', contract, tx.contractId),
    subdesc,
    isAlert,
    contrato: contratoLabel,
    contratoRawId: tx.contractId || '',
    valor,
    status: concStatus,
  };
 });

 // Recebimentos de cobranças: entrada de caixa originada pelo charge pago.
 const chargeRows = charges.map(c => {
  const contract = contracts.find(item => item.id === c.contract_id);
  const contratoLabel = formatContractLabel(contract, c.contract_id);
  const canonicalStatus = normalizeStatus('charge', c.status);
  let concStatus: ConciliacaoStatus = 'Aguardando baixa';
  let subdesc: string | undefined;
  let isAlert = false;
  if (canonicalStatus === 'pago') {
    concStatus = 'Baixado';
    const paidDate = formatISODateBR(c.paid_at);
    subdesc = paidDate ? `Baixa registrada em: ${paidDate}` : undefined;
  } else if (canonicalStatus === 'vencido') {
    concStatus = 'Vencido';
    const dueDate = formatISODateBR(c.due_date);
    subdesc = dueDate ? `Vencimento original: ${dueDate}` : undefined;
    isAlert = true;
  } else if (canonicalStatus === 'cancelado' || canonicalStatus === 'revertido') {
    concStatus = 'Encerrado';
    subdesc = 'Cobrança encerrada; histórico preservado';
  }
  return {
    id: c.id,
    data: c.paid_at ?? c.due_date,
    tipo: 'Crédito' as const,
    desc: buildConciliacaoDesc(c.description || 'Cobrança', contract, c.contract_id),
    subdesc,
    isAlert,
    contrato: contratoLabel,
    contratoRawId: c.contract_id || '',
    valor:
      canonicalStatus === 'pago' && (c.paid_amount ?? 0) > 0
        ? (c.paid_amount as number)
        : (c.total_amount ?? c.amount),
    status: concStatus,
  };
 });

 // Repasses ao proprietário: saída de caixa quando processados.
 const transferRows = transfers.map(t => {
  const contract = contracts.find(c => c.id === t.contract_id);
  const contratoLabel = formatContractLabel(contract, t.contract_id);
  const canonicalStatus = normalizeStatus('transfer', t.status);
  let concStatus: ConciliacaoStatus = 'Aguardando baixa';
  let subdesc: string | undefined;
  if (canonicalStatus === 'processado') {
    concStatus = 'Baixado';
    const processedDate = formatISODateBR(t.processed_at);
    subdesc = processedDate ? `Baixa registrada em: ${processedDate}` : undefined;
  } else if (canonicalStatus === 'cancelado' || canonicalStatus === 'revertido') {
    concStatus = 'Encerrado';
    subdesc = 'Repasse encerrado; histórico preservado';
  } else if (hasNoPayableBalance(t)) {
    // Repasse sem valor a transferir: não há baixa a aguardar, então ele sai da
    // contagem de pendentes e fica visível na própria categoria até a conclusão
    // em Repasses (nenhuma movimentação de caixa será registrada).
    concStatus = 'Sem saldo';
    subdesc = 'Nada a repassar nesta competência';
  } else if (canonicalStatus === 'aprovado') {
    concStatus = 'Aguardando baixa';
    const approvedDate = formatISODateBR(t.approved_at);
    subdesc = approvedDate ? `Aprovado em: ${approvedDate}` : 'Aprovado aguardando processamento';
  }
  return {
    id: t.id,
    data: t.processed_at ?? t.approved_at ?? t.created_at,
    tipo: 'Débito' as const,
    desc: buildConciliacaoDesc('Repasse ao proprietário', contract, t.contract_id),
    subdesc,
    isAlert: false,
    contrato: contratoLabel,
    contratoRawId: t.contract_id || '',
    valor: -Math.abs(t.net_amount),
    status: concStatus,
  };
 });

 const conciliacaoItems = [...chargeRows, ...transferRows, ...transactionRows]
  .filter(item => {
    const q = conciliacaoSearch.trim().toLocaleLowerCase('pt-BR');
    return (!q || `${item.desc} ${item.contrato} ${item.contratoRawId}`.toLocaleLowerCase('pt-BR').includes(q)) &&
      (conciliacaoStatusFilter === 'Todos' || item.status === conciliacaoStatusFilter);
  })
  .sort((a, b) => (b.data ?? '').localeCompare(a.data ?? ''));

 const totalItems = conciliacaoItems.length;
 const baixados = conciliacaoItems.filter(i => i.status === 'Baixado');
 const pendentes = conciliacaoItems.filter(i => i.status === 'Aguardando baixa');
 const vencidos = conciliacaoItems.filter(i => i.status === 'Vencido');
 const encerrados = conciliacaoItems.filter(i => i.status === 'Encerrado');
 // Repasses sem valor a transferir ficam fora de `pendentes`: não há baixa a
 // esperar, só a conclusão do repasse em Repasses.
 const semSaldo = conciliacaoItems.filter(i => i.status === 'Sem saldo');
 const pctBaixado = totalItems > 0 ? Math.round((baixados.length / totalItems) * 100) : 0;

 const totalCreditos = conciliacaoItems.filter(i => i.status !== 'Encerrado' && i.valor >= 0).reduce((acc, i) => acc + i.valor, 0);
 const totalDebitos = conciliacaoItems.filter(i => i.status !== 'Encerrado' && i.valor < 0).reduce((acc, i) => acc + Math.abs(i.valor), 0);

 const dynamicStatsConciliacao: Array<{
  label: string;
  value: string;
  subtitle?: string;
  icon: typeof CheckCircle2;
  tone: FinanceKpiTone;
 }> = [
 { label: "Total de Movimentações", value: totalItems.toString(), icon: Wallet, tone: "default" },
 { label: "Baixadas", value: baixados.length.toString(), subtitle: `${pctBaixado}% do recorte`, icon: CheckCircle2, tone: "ok" },
 { label: "Aguardando baixa", value: pendentes.length.toString(), icon: Clock, tone: "warning" },
 { label: "Vencidas", value: vencidos.length.toString(), icon: AlertCircle, tone: "critical" },
 { label: "Sem saldo", value: semSaldo.length.toString(), icon: MinusCircle, tone: "info" },
 { label: "Encerradas", value: encerrados.length.toString(), icon: MinusCircle, tone: "default" },
 ];

 return (
 <div className="space-y-6 animate-in fade-in duration-300">
 <div className="flex flex-wrap items-center justify-between gap-3">
 <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
 <CheckCircle2 className="w-4 h-4 shrink-0 text-status-ok" aria-hidden="true" />
 <span>
 <strong className="font-semibold text-foreground">Conferência e conciliação de baixas</strong> — use Importar Extrato (OFX/CSV) para cruzar os lançamentos internos com o banco.
 </span>
 </div>
 <Button
 variant="outline"
 size="sm"
 onClick={() => {
 const filteredConciliacao = conciliacaoItems.filter(item => {
 const matchesSearch = !conciliacaoSearch ||
 item.desc.toLowerCase().includes(conciliacaoSearch.toLowerCase()) ||
 item.contrato.toLowerCase().includes(conciliacaoSearch.toLowerCase());
 const matchesStatus = conciliacaoStatusFilter === 'Todos' || item.status === conciliacaoStatusFilter;
 return matchesSearch && matchesStatus;
 });
 setExportConfig({
 title: "Relatório de Conferência Financeira",
 subtitle: "Movimentações por estado de baixa — Suíte",
 filterDescription: [conciliacaoSearch && `Busca: "${conciliacaoSearch}"`, conciliacaoStatusFilter !== 'Todos' && `Status: ${conciliacaoStatusFilter}`].filter(Boolean).join(' | ') || undefined,
 columns: [
 { key: 'data', label: 'Data' },
 { key: 'tipo', label: 'Tipo' },
 { key: 'desc', label: 'Descrição' },
 { key: 'contrato', label: 'Contrato' },
 { key: 'valor', label: 'Valor (R$)', align: 'right', format: (v: number) => v >= 0 ? formatCurrency(v) : `-${formatCurrency(v)}` },
 { key: 'status', label: 'Status' },
 ],
 data: filteredConciliacao,
 dateKey: 'data',
 summaryRows: [
 { label: 'Movimentações', value: String(filteredConciliacao.length) },
 { label: 'Baixadas', value: String(filteredConciliacao.filter(i => i.status === 'Baixado').length), color: '#059669' },
 { label: 'Aguardando baixa', value: String(filteredConciliacao.filter(i => i.status === 'Aguardando baixa').length), color: '#d97706' },
 { label: 'Vencidas', value: String(filteredConciliacao.filter(i => i.status === 'Vencido').length), color: '#e11d48' },
 { label: 'Sem saldo', value: String(filteredConciliacao.filter(i => i.status === 'Sem saldo').length) },
 { label: 'Encerradas', value: String(filteredConciliacao.filter(i => i.status === 'Encerrado').length) },
 ],
 recalcSummary: (d) => [
 { label: 'Movimentações', value: String(d.length) },
 { label: 'Baixadas', value: String(d.filter((i: any) => i.status === 'Baixado').length), color: '#059669' },
 { label: 'Aguardando baixa', value: String(d.filter((i: any) => i.status === 'Aguardando baixa').length), color: '#d97706' },
 { label: 'Vencidas', value: String(d.filter((i: any) => i.status === 'Vencido').length), color: '#e11d48' },
 { label: 'Sem saldo', value: String(d.filter((i: any) => i.status === 'Sem saldo').length) },
 { label: 'Encerradas', value: String(d.filter((i: any) => i.status === 'Encerrado').length) },
 ],
 });
 }}
 >
 <Download className="w-4 h-4" /> Exportar
 </Button>
 </div>

 {!focusMode && (
  <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 gap-3">
   {dynamicStatsConciliacao.map((stat) => (
    <FinanceKpiCard
     key={stat.label}
     icon={stat.icon}
     label={stat.label}
     value={stat.value}
     subtitle={stat.subtitle}
     tone={stat.tone}
     emphasizeValue={stat.tone !== "default"}
     valueAs="h3"
    />
   ))}
  </div>
 )}

 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="p-5 border-b border-border space-y-4">
 <h3 className="text-lg font-bold text-foreground">Movimentações</h3>

 <div className="flex flex-wrap gap-4">
 <div className="relative flex-1 min-w-[200px]">
 <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
 <input
 type="text"
 value={conciliacaoSearch}
 onChange={e => filtersDispatch({ type: 'SET_TAB_SEARCH', tab: 'conciliacao', search: e.target.value })}
 placeholder="Buscar descrição, contrato..."
 className="w-full pl-9 pr-4 py-2 border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 bg-muted/50"
 />
 </div>
 <div className="flex items-center gap-3">
 <DropdownMenu
   open={conciliacaoStatusOpen}
   onOpenChange={(open) => {
     if (open !== conciliacaoStatusOpen) filtersDispatch({ type: 'TOGGLE_TAB_STATUS_OPEN', tab: 'conciliacao' });
   }}
 >
 <DropdownMenuTrigger asChild>
 <Button variant="outline" size="sm" className="font-medium">
 <Filter className="w-4 h-4 text-muted-foreground" /> {conciliacaoStatusFilter} <ChevronDown className="w-4 h-4" />
 </Button>
 </DropdownMenuTrigger>
 <DropdownMenuContent align="end" className="min-w-44">
 {['Todos', 'Baixado', 'Aguardando baixa', 'Vencido', 'Sem saldo', 'Encerrado'].map(s => (
 <DropdownMenuItem
   key={s}
   onSelect={() => filtersDispatch({ type: 'SET_TAB_STATUS', tab: 'conciliacao', status: s })}
   className={clsx(conciliacaoStatusFilter === s && "font-bold text-primary-600 bg-primary-50")}
 >
 {s}
 </DropdownMenuItem>
 ))}
 </DropdownMenuContent>
 </DropdownMenu>
 </div>
 </div>
 </div>

 <div className="overflow-x-auto">
 <ResponsiveTable<typeof conciliacaoItems[number]>
  data={conciliacaoItems.filter(item => {
  const matchesSearch = !conciliacaoSearch ||
  item.desc.toLowerCase().includes(conciliacaoSearch.toLowerCase()) ||
  item.contrato.toLowerCase().includes(conciliacaoSearch.toLowerCase()) ||
  item.contratoRawId.toLowerCase().includes(conciliacaoSearch.toLowerCase());
  const matchesStatus = conciliacaoStatusFilter === 'Todos' || item.status === conciliacaoStatusFilter;
  return matchesSearch && matchesStatus;
  })}
  caption="Movimentações por estado de baixa"
  getRowKey={(item) => item.id}
  empty={
   <EmptyState
   icon={Search}
   message="Nenhuma movimentação para conferir."
   className="border-none bg-transparent my-6"
   />
  }
  mobileCard={(item) => (
   <article className="rounded-xl border border-border bg-card p-3.5 shadow-sm space-y-2.5">
    <div className="flex items-start justify-between gap-3">
     <div className="min-w-0 flex-1 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
       <span className={clsx(
        "px-2 py-0.5 text-micro font-bold uppercase tracking-wider rounded-md border",
        item.tipo === 'Crédito' ? "bg-status-ok-soft text-status-ok border-status-ok/20" : "bg-status-critical-soft text-status-critical border-status-critical/20"
       )}>
        {item.tipo}
       </span>
       <span className="text-xs text-muted-foreground">{formatISODateBR(item.data)}</span>
       {item.contrato && (
        <span className="px-2 py-0.5 bg-muted border border-border text-muted-foreground text-micro font-bold rounded-md">
         {item.contrato}
        </span>
       )}
      </div>
      <p className="text-sm font-medium text-foreground break-words">{item.desc}</p>
      {item.subdesc && (
       <p className={clsx("text-xs", item.isAlert ? "text-status-critical font-medium" : "text-muted-foreground")}>
        {item.subdesc}
       </p>
      )}
     </div>
     <div className="flex flex-col items-end gap-1 shrink-0">
      <span className={clsx("text-sm font-bold tabular-nums whitespace-nowrap", item.valor >= 0 ? "text-status-ok" : "text-status-critical")}>
       {item.valor >= 0 ? formatCurrency(item.valor) : `-${formatCurrency(item.valor)}`}
      </span>
      <span className="text-caption font-medium text-muted-foreground">{item.status}</span>
     </div>
    </div>
   </article>
  )}
  columns={[
   {
    key: "data",
    header: "Data",
    cell: (item) => <span className="text-sm font-medium text-foreground whitespace-nowrap">{formatISODateBR(item.data)}</span>,
   },
   {
    key: "tipo",
    header: "Tipo",
    cell: (item) => (
     <span className={clsx(
      "px-2.5 py-1 text-micro font-bold uppercase tracking-wider rounded-md border",
      item.tipo === 'Crédito' ? "bg-status-ok-soft text-status-ok border-status-ok/20" : "bg-status-critical-soft text-status-critical border-status-critical/20"
     )}>
      {item.tipo}
     </span>
    ),
   },
   {
    key: "descricao",
    header: "Descrição",
    cell: (item) => (
     <>
      <p className="text-sm font-medium text-foreground">{item.desc}</p>
      {item.subdesc && (
       <p className={clsx("text-xs mt-0.5", item.isAlert ? "text-status-critical font-medium" : "text-muted-foreground")}>
        {item.subdesc}
       </p>
      )}
     </>
    ),
   },
   {
    key: "contrato",
    header: "Contrato / Imóvel",
    cell: (item) => item.contrato ? (
     <span className="inline-flex px-2.5 py-1 bg-muted border border-border text-muted-foreground text-micro font-bold rounded-md whitespace-nowrap">
      {item.contrato}
     </span>
    ) : (
     <span className="text-xs text-muted-foreground">—</span>
    ),
   },
   {
    key: "valor",
    header: "Valor",
    cell: (item) => (
     <span className={clsx("text-sm font-bold whitespace-nowrap tabular-nums", item.valor >= 0 ? "text-status-ok" : "text-status-critical")}>
      {item.valor >= 0 ? formatCurrency(item.valor) : `-${formatCurrency(item.valor)}`}
     </span>
    ),
   },
   {
    key: "status",
    header: "Status",
    cell: (item) => (
     <>
      {item.status === 'Baixado' && (
       <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-status-ok bg-status-ok-soft border border-status-ok/30 rounded-full whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Baixado
       </span>
      )}
      {item.status === 'Aguardando baixa' && (
       <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-status-warning bg-status-warning-soft border border-status-warning/30 rounded-full whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" /> Aguardando baixa
       </span>
      )}
      {item.status === 'Vencido' && (
       <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-status-critical bg-status-critical-soft border border-status-critical/30 rounded-full whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" /> Vencido
       </span>
      )}
      {item.status === 'Sem saldo' && (
       <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-status-info bg-status-info-soft border border-status-info/30 rounded-full whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" /> Sem saldo
       </span>
      )}
      {item.status === 'Encerrado' && (
       <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-muted-foreground bg-muted border border-border rounded-full whitespace-nowrap">
        Encerrado
       </span>
      )}
     </>
    ),
   },
  ]}
 />
 </div>

 <div className="p-6 border-t border-border bg-muted/80 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
 <p className="text-xs text-muted-foreground sm:max-w-xs">Valores exibidos são lançamentos internos e não constituem saldo bancário conciliado.</p>
 <div className="min-w-0">
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">Total de Créditos</p>
 <MetricValue value={formatCurrency(totalCreditos)} size="md" className="text-status-ok" />
 </div>
 <div className="min-w-0 sm:text-right">
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">Total de Débitos</p>
 <MetricValue value={formatCurrency(totalDebitos)} size="md" className="text-status-critical" />
 </div>
 </div>
 </div>
 </div>
 );
}
