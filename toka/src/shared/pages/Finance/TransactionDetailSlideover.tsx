import { motion, AnimatePresence } from "motion/react";
import { clsx } from "clsx";
import { AlertTriangle, Calendar, DollarSign, FileText, Maximize2, Minimize2, X } from "lucide-react";

import { Button } from "../../ui/button";
import { formatCurrency, StatusBadge } from "./presentation";
import { normalizeStatus } from "../../lib/lancamentos/status";

/**
 * Slide-over de detalhe de uma transação/cobrança selecionada no Financeiro.
 * Extraído do `Finance` (extração pura) para reuso entre Finance e as áreas
 * extraídas (Repasses/Recebimentos). O dono decide o que fazer em
 * `onRegisterPayment` (ex.: abrir MarkPaid para charge, ou confirmar + baixar).
 */
interface TransactionDetailSlideoverProps {
  transaction: any;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onClose: () => void;
  onRegisterPayment: (transaction: any) => void;
  title?: string;
  actionLabel?: string;
  canRegisterPayment?: boolean;
  operationalNotice?: string;
}

export function TransactionDetailSlideover({
  transaction,
  isExpanded,
  onToggleExpand,
  onClose,
  onRegisterPayment,
  title = "Detalhes da movimentação",
  actionLabel = "Registrar pagamento",
  canRegisterPayment,
  operationalNotice,
}: TransactionDetailSlideoverProps) {
  const canonicalStatus = transaction ? normalizeStatus("transaction", transaction.status) : null;
  const inferredCanRegister = Boolean(
    transaction &&
    transaction._includedInTotals !== false &&
    (canonicalStatus === "pendente" || canonicalStatus === "vencido" || canonicalStatus === "parcial"),
  );
  const showRegisterPayment = canRegisterPayment ?? inferredCanRegister;

  return (
    <AnimatePresence>
      {transaction && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-foreground/50 backdrop-blur-sm z-40"
          />
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 200 }}
            className={clsx(
              "fixed inset-y-0 right-0 bg-card shadow-2xl z-50 flex flex-col border-l border-border transition-[max-width] duration-300 ease-in-out",
              isExpanded ? "w-full max-w-full" : "w-full max-w-lg",
            )}
          >
            <div className="px-6 py-4 border-b border-border flex items-start justify-between">
              <div>
                <h2 className="text-xl font-bold text-foreground flex items-center gap-2">
                  <FileText className="w-5 h-5 text-primary-600" />
                  {title}
                </h2>
                <p className="text-xs text-muted-foreground mt-1">Código: {transaction.id}</p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onToggleExpand}
                  className={clsx(
                    isExpanded && "text-primary-600 bg-primary-50 border-primary-200 hover:bg-primary-100 hover:text-primary-600",
                  )}
                  title={isExpanded ? "Recolher painel" : "Expandir painel"}
                >
                  {isExpanded ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">{isExpanded ? "Recolher" : "Expandir"}</span>
                </Button>
                <Button variant="ghost" size="icon" onClick={onClose} aria-label="Fechar">
                  <X className="w-5 h-5" />
                </Button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-8">
              <div className="flex justify-end">
                <StatusBadge status={transaction.status} />
              </div>

              {operationalNotice && (
                <div role="status" className="flex gap-3 rounded-xl border border-status-warning/30 bg-status-warning-soft p-4 text-sm text-status-warning">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <p className="leading-relaxed">{operationalNotice}</p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-6">
                <div>
                  <p className="text-xs font-bold text-muted-foreground mb-1">Tipo de Cobrança / Transação</p>
                  <div className="flex items-center gap-2 font-bold text-foreground text-sm">
                    <FileText className="w-4 h-4 text-primary-600" /> {transaction.categoria || (transaction.type === "despesa" ? "Despesa" : transaction.type === "repasse" ? "Repasse" : transaction.type === "comissao" ? "Comissão" : "Receita")}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-bold text-muted-foreground mb-1">Contrato</p>
                  <div className="flex items-center gap-2 font-bold text-foreground text-sm">
                    <FileText className="w-4 h-4 text-primary-600" /> {transaction.contractId || transaction.imovel || "Avulso"}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-bold text-muted-foreground mb-1">Data</p>
                  <div className="flex items-center gap-2 font-bold text-foreground text-sm">
                    <Calendar className="w-4 h-4" /> {transaction.data || transaction.date || transaction.periodo}
                  </div>
                </div>
              </div>

              <div className="bg-muted rounded-xl p-5 border border-border space-y-4">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Valor Original</span>
                  <span className="font-bold text-foreground">{formatCurrency(transaction.valor ?? transaction.value ?? transaction.aluguel)}</span>
                </div>
                <div className="h-px bg-muted w-full" />
                <div className="flex justify-between items-center">
                  <span className="font-bold text-foreground text-base">Valor Total</span>
                  <span className="font-bold text-primary-600 text-xl">{formatCurrency(transaction.liquido ?? transaction.valor ?? transaction.value ?? transaction.aluguel)}</span>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-bold text-foreground mb-2">Descrição</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {transaction.desc || transaction.description || (transaction.prop ? `Repasse para ${transaction.prop}` : "")}
                </p>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-border bg-muted flex justify-end gap-3">
              <Button variant="outline" onClick={onClose}>
                Fechar
              </Button>
              {showRegisterPayment && (
                <Button onClick={() => onRegisterPayment(transaction)}>
                  <DollarSign className="w-4 h-4" /> {actionLabel}
                </Button>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
