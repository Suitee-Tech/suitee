import { useCallback, useEffect, useMemo, useState, type Dispatch } from "react";
import { Repeat } from "lucide-react";
import { toast } from "sonner";

import { ConciliacaoSection } from "./Finance/ConciliacaoSection";
import type { FilterAction } from "./Finance/state";
import { mapInvoiceToTransaction } from "./Finance/presentation";
import { useFinanceContext } from "../context/FinanceContext";
import { useContractsContext } from "../context/ContractsContext";
import { useFocusMode } from "../context/FocusModeContext";
import { invoiceService } from "../services/invoice.service";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ExportReportModal, type ExportConfig } from "../components/ExportReportModal";
import type { Transaction } from "../types/transaction";

interface ConfirmState {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: "danger" | "warning" | "default";
  doubleConfirm?: boolean;
  doubleConfirmLabel?: string;
  onConfirm: () => void | Promise<void>;
}

const CONFIRM_INITIAL: ConfirmState = { open: false, title: "", description: "", onConfirm: () => {} };

/**
 * Página "Conciliação" — autossuficiente (merge de transações context+invoices,
 * updateTransaction, confirm dialog e export próprios), extraída do Finance.
 */
export default function ConciliacaoPage() {
  const { contracts } = useContractsContext();
  const { focusMode } = useFocusMode();
  const { transactions: contextTransactions, updateTransaction: contextUpdateTx } = useFinanceContext();

  const [apiTransactions, setApiTransactions] = useState<Transaction[]>([]);
  const loadApiInvoices = useCallback(async () => {
    try {
      const invoices = await invoiceService.list();
      setApiTransactions(invoices.map(mapInvoiceToTransaction));
    } catch {
      // silencioso — contextTransactions seguem disponíveis.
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
          const msg = error?.response?.data?.message || "Erro ao registrar pagamento";
          toast.error(msg);
          return false;
        }
      }
      toast.info("Apenas o status de pagamento pode ser atualizado via API por enquanto.");
      return false;
    }
    return await contextUpdateTx(id, updates);
  }, [apiTransactions, loadApiInvoices, contextUpdateTx]);

  // Filtros do módulo de conciliação.
  const [conciliacaoSearch, setConciliacaoSearch] = useState("");
  const [conciliacaoStatusFilter, setConciliacaoStatusFilter] = useState("Todos");
  const [conciliacaoStatusOpen, setConciliacaoStatusOpen] = useState(false);
  const dispatchConciliacao: Dispatch<FilterAction> = useCallback((action) => {
    if (!("type" in action)) return;
    const a = action as { type: string; tab?: string; search?: string; status?: string };
    if (a.type === "SET_TAB_SEARCH" && a.tab === "conciliacao") setConciliacaoSearch(a.search ?? "");
    else if (a.type === "TOGGLE_TAB_STATUS_OPEN" && a.tab === "conciliacao") setConciliacaoStatusOpen((v) => !v);
    else if (a.type === "SET_TAB_STATUS" && a.tab === "conciliacao") {
      setConciliacaoStatusFilter(a.status ?? "Todos");
      setConciliacaoStatusOpen(false);
    }
  }, []);

  // Confirm dialog (mesmo comportamento do Finance).
  const [confirmDialog, setConfirmDialog] = useState<ConfirmState>(CONFIRM_INITIAL);
  const openConfirm = useCallback((opts: Omit<ConfirmState, "open">) => setConfirmDialog({ ...opts, open: true }), []);
  const closeConfirm = useCallback(() => setConfirmDialog((p) => ({ ...p, open: false })), []);

  // Export.
  const [exportConfig, setExportConfig] = useState<ExportConfig | null>(null);

  return (
    <div className="space-y-6 p-5 lg:p-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2 text-foreground">
          <Repeat className="w-6 h-6 text-primary-600" /> Conciliação
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Concilie movimentações financeiras (crédito/débito) contra o extrato, registrando a referência da conciliação.
        </p>
      </div>

      <ConciliacaoSection
        contracts={contracts}
        transactions={transactions}
        focusMode={focusMode}
        conciliacaoSearch={conciliacaoSearch}
        conciliacaoStatusFilter={conciliacaoStatusFilter}
        conciliacaoStatusOpen={conciliacaoStatusOpen}
        filtersDispatch={dispatchConciliacao}
        updateTransaction={updateTransaction}
        setExportConfig={setExportConfig}
        openConfirm={openConfirm}
        closeConfirm={closeConfirm}
      />

      {exportConfig && <ExportReportModal config={exportConfig} onClose={() => setExportConfig(null)} />}

      <ConfirmDialog
        open={confirmDialog.open}
        title={confirmDialog.title}
        description={confirmDialog.description}
        confirmLabel={confirmDialog.confirmLabel}
        variant={confirmDialog.variant}
        doubleConfirm={confirmDialog.doubleConfirm}
        doubleConfirmLabel={confirmDialog.doubleConfirmLabel}
        onConfirm={confirmDialog.onConfirm}
        onCancel={closeConfirm}
      />
    </div>
  );
}
