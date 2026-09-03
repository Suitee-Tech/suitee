import { useCallback, useEffect, useMemo, useState, type Dispatch } from "react";
import { ArrowLeftRight } from "lucide-react";
import { toast } from "sonner";

import { RepassesSection } from "./Finance/RepassesSection";
import type { FilterAction } from "./Finance/state";
import { mapInvoiceToTransaction, formatCurrency } from "./Finance/presentation";
import { useFinanceContext } from "../context/FinanceContext";
import { useContractsContext } from "../context/ContractsContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import { useFocusMode } from "../context/FocusModeContext";
import { useAuditLogContext } from "../context/AuditLogContext";
import { invoiceService } from "../services/invoice.service";
import { useFinancialModals } from "../hooks/useFinancialModals";
import { TransactionDetailSlideover } from "./Finance/TransactionDetailSlideover";
import { TransactionEditModal } from "../components/TransactionEditModal";
import { NovoRepasseModal } from "../components/NovoRepasseModal";
import { ProcessRepasseModal } from "../components/ProcessRepasseModal";
import { ExportReportModal } from "../components/ExportReportModal";
import { AuditTrailPanel } from "../components/AuditTrailPanel";
import { ConfirmDialog } from "../components/ConfirmDialog";
import type { Transaction } from "../types/transaction";

/**
 * Página "Repasses" — autossuficiente (transfers + transações merge, approve/
 * process e modais via useFinancialModals), extraída do mega-componente Finance.
 */
export default function RepassesPage() {
  const { contracts } = useContractsContext();
  const { properties } = usePropertiesContext();
  const { focusMode } = useFocusMode();
  const { getAuditLog } = useAuditLogContext();
  const {
    transfers,
    addTransfer,
    approveTransfer,
    processTransfer,
    transactions: contextTransactions,
    updateTransaction: contextUpdateTx,
  } = useFinanceContext();
  const modals = useFinancialModals();

  const [isExpanded, setIsExpanded] = useState(false);

  // Merge de transações (contexto + invoices) — mesmo comportamento do Finance.
  const [apiTransactions, setApiTransactions] = useState<Transaction[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(true);
  const loadApiInvoices = useCallback(async () => {
    try {
      setLoadingInvoices(true);
      const invoices = await invoiceService.list();
      setApiTransactions(invoices.map(mapInvoiceToTransaction));
    } catch {
      // silencioso — contextTransactions seguem disponíveis.
    } finally {
      setLoadingInvoices(false);
    }
  }, []);
  useEffect(() => { loadApiInvoices(); }, [loadApiInvoices]);

  const transactions = useMemo(() => {
    const merged = new Map<string, Transaction>();
    contextTransactions.forEach((t) => merged.set(t.id, t));
    apiTransactions.forEach((t) => { if (!merged.has(t.id)) merged.set(t.id, t); });
    return Array.from(merged.values());
  }, [contextTransactions, apiTransactions]);

  const updateTransaction = useCallback(async (id: string, updates: Partial<Transaction>): Promise<boolean> => {
    const isApi = apiTransactions.find((t) => t.id === id);
    if (isApi) {
      if (updates.status === "Pago") {
        try {
          await invoiceService.pay(id);
          toast.success("Pagamento registrado com sucesso");
          await loadApiInvoices();
          return true;
        } catch (error: any) {
          toast.error(error?.response?.data?.message || "Erro ao registrar pagamento");
          return false;
        }
      }
      toast.info("Apenas o status de pagamento pode ser atualizado via API por enquanto.");
      return false;
    }
    return await contextUpdateTx(id, updates);
  }, [apiTransactions, loadApiInvoices, contextUpdateTx]);

  // Filtros do módulo de repasses.
  const [repasseSearch, setRepasseSearch] = useState("");
  const [repasseStatusFilter, setRepasseStatusFilter] = useState("Todos");
  const [repasseStatusOpen, setRepasseStatusOpen] = useState(false);
  const dispatchRepasse: Dispatch<FilterAction> = useCallback((action) => {
    if (!("type" in action)) return;
    const a = action as { type: string; tab?: string; search?: string; status?: string };
    if (a.type === "SET_TAB_SEARCH" && a.tab === "repasse") setRepasseSearch(a.search ?? "");
    else if (a.type === "TOGGLE_TAB_STATUS_OPEN" && a.tab === "repasse") setRepasseStatusOpen((v) => !v);
    else if (a.type === "SET_TAB_STATUS" && a.tab === "repasse") {
      setRepasseStatusFilter(a.status ?? "Todos");
      setRepasseStatusOpen(false);
    }
  }, []);

  // Slide-over: registrar pagamento (mesma lógica do Finance, sem branch de charge —
  // o updateTransaction já roteia invoices/contexto).
  const handleRegisterPayment = useCallback((tx: any) => {
    const txId = tx.id;
    const txDesc = tx.desc || tx.description || txId;
    const txVal = tx.valor || tx.value;
    modals.openConfirm({
      title: "Registrar Pagamento",
      description: `Deseja registrar o pagamento de ${formatCurrency(txVal)} referente a "${txDesc}"?`,
      confirmLabel: "Registrar Pagamento",
      variant: "warning",
      doubleConfirm: true,
      doubleConfirmLabel: "Confirme que o pagamento foi efetivamente recebido ou realizado.",
      onConfirm: async () => {
        await updateTransaction(txId, { status: "Pago" });
        modals.closeConfirm();
        modals.close();
        toast.success("Pagamento registrado e baixado", {
          description: `${txDesc} - ${formatCurrency(txVal)}`,
          action: {
            label: "Desfazer",
            onClick: () => {
              updateTransaction(txId, { status: "Pendente" });
              toast.info("Pagamento revertido para Pendente");
            },
          },
        });
      },
    });
  }, [modals, updateTransaction]);

  return (
    <div className="space-y-6 p-5 lg:p-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2 text-foreground">
          <ArrowLeftRight className="w-6 h-6 text-primary-600" /> Repasses
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Repasse ao proprietário (locação e venda), com aprovação e processamento.
        </p>
      </div>

      <RepassesSection
        transfers={transfers}
        contracts={contracts}
        transactions={transactions}
        focusMode={focusMode}
        loadingInvoices={loadingInvoices}
        repasseSearch={repasseSearch}
        repasseStatusFilter={repasseStatusFilter}
        repasseStatusOpen={repasseStatusOpen}
        filtersDispatch={dispatchRepasse}
        approveTransfer={approveTransfer}
        processTransfer={processTransfer}
        openProcessRepasse={modals.openProcessRepasse}
        updateTransaction={updateTransaction}
        setSelectedTransaction={(tx) => { if (tx) modals.openTransaction(tx); else modals.close(); }}
        setEditing={(sel: any) => { if (sel) modals.openEditTransaction(sel.tx, sel.mode); else modals.close(); }}
        setShowNovoRepasse={(open) => { if (open) modals.openNovaRepasse(); else modals.close(); }}
        setExportConfig={(cfg: any) => { const c = typeof cfg === "function" ? null : cfg; if (c) modals.openExport(c); else modals.close(); }}
        setAudit={(sel: any) => { if (sel) modals.openAudit(sel.entityId, sel.label); else modals.close(); }}
        openConfirm={modals.openConfirm}
        closeConfirm={modals.closeConfirm}
      />

      {/* Slide-over de transação */}
      <TransactionDetailSlideover
        transaction={modals.state.modal === "transaction" ? modals.state.transaction : null}
        isExpanded={isExpanded}
        onToggleExpand={() => setIsExpanded((v) => !v)}
        onClose={() => modals.close()}
        onRegisterPayment={handleRegisterPayment}
      />

      {/* Editar repasse */}
      {modals.state.modal === "editTransaction" && (
        <TransactionEditModal
          transaction={modals.state.tx}
          mode={modals.state.mode}
          onClose={() => modals.close()}
        />
      )}

      {/* Novo repasse */}
      {modals.state.modal === "novaRepasse" && (
        <NovoRepasseModal
          contracts={contracts}
          properties={properties}
          onClose={() => modals.close()}
          onSave={async (data) => {
            await addTransfer(data as any);
            modals.close();
            toast.success("Repasse agendado com sucesso");
          }}
        />
      )}

      {/* Processar repasse (com upload de comprovante — fluxo externo) */}
      {modals.state.modal === "processRepasse" && (
        <ProcessRepasseModal
          transferId={modals.state.transferId}
          transfer={modals.state.transfer}
          onClose={() => modals.close()}
          onProcess={async (transferId, evidence) => {
            await processTransfer(transferId, evidence);
            modals.close();
            toast.success("Repasse processado", { description: "Comprovante registrado no audit trail." });
          }}
        />
      )}

      {/* Export */}
      {modals.state.modal === "export" && (
        <ExportReportModal config={modals.state.config} onClose={() => modals.close()} />
      )}

      {/* Audit trail */}
      {modals.state.modal === "audit" && (
        <AuditTrailPanel
          entityId={modals.state.entityId === "__all__" ? undefined : modals.state.entityId}
          entityLabel={modals.state.label}
          onClose={() => modals.close()}
          getAuditLog={getAuditLog}
        />
      )}

      {/* Confirm dialog */}
      <ConfirmDialog
        open={!!modals.confirm}
        title={modals.confirm?.title ?? ""}
        description={modals.confirm?.description ?? ""}
        confirmLabel={modals.confirm?.confirmLabel}
        variant={modals.confirm?.variant}
        doubleConfirm={modals.confirm?.doubleConfirm}
        doubleConfirmLabel={modals.confirm?.doubleConfirmLabel}
        onConfirm={modals.confirm?.onConfirm ?? (() => {})}
        onCancel={modals.closeConfirm}
      />
    </div>
  );
}
