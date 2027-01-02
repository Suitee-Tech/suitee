import { useCallback, useMemo, useState } from "react";

import type { Transaction } from "../types/transaction";
import type { Charge } from "../services/charge.service";
import type { OwnerTransfer } from "../services/transfer.service";
import type { ExportConfig } from "../components/ExportReportModal";

/**
 * Estado dos modais compartilhados do Financeiro, centralizado num único
 * hook tipado. Cada área (Recebimentos, Repasses, Geração) que for extraída
 * do mega-componente `Finance` passa a usar este hook em vez de manter os
 * seus próprios `useState` de modal — é a estrutura preparada para o passo
 * seguinte (sem mover os componentes de modal ainda).
 */

export type EditTxMode = "cobranca" | "repasse";

export type FinancialModalState =
  | { modal: "idle" }
  | { modal: "transaction"; transaction: Transaction }
  | { modal: "receipt"; chargeId: string }
  | { modal: "chargeDetail"; chargeId: string }
  | { modal: "editCharge"; chargeId: string }
  | { modal: "cancelCharge"; chargeId: string }
  | { modal: "markPaid"; chargeId: string; defaultAmount: number; charge?: Charge }
  | { modal: "novaCobranca" }
  | { modal: "processRepasse"; transferId: string; transfer: OwnerTransfer }
  | { modal: "editTransaction"; tx: Transaction; mode: EditTxMode }
  | { modal: "export"; config: ExportConfig }
  | { modal: "audit"; entityId: string; label: string };

export const FINANCIAL_MODAL_IDLE: FinancialModalState = { modal: "idle" };

export interface FinancialConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: "danger" | "warning" | "default";
  doubleConfirm?: boolean;
  doubleConfirmLabel?: string;
  onConfirm: (value?: string) => void | Promise<void>;
  input?: { label: string; placeholder?: string; required?: boolean; minLength?: number };
}

export interface UseFinancialModals {
  state: FinancialModalState;
  /** Drawer que permanece montado por trás de um modal/diálogo sobreposto. */
  backgroundDrawer: FinancialModalState | null;
  /** Abre um estado de modal arbitrário (avançado). */
  open: (state: FinancialModalState) => void;
  /** Fecha o modal/overlay atual, restaurando o drawer de fundo se houver. */
  close: () => void;
  /** Fecha tudo (overlay e drawer de fundo). */
  closeAll: () => void;

  openTransaction: (transaction: Transaction) => void;
  openReceipt: (chargeId: string) => void;
  openChargeDetail: (chargeId: string) => void;
  openEditCharge: (chargeId: string) => void;
  openCancelCharge: (chargeId: string) => void;
  openMarkPaid: (chargeId: string, defaultAmount: number, charge?: Charge) => void;
  openNovaCobranca: () => void;
  openProcessRepasse: (transferId: string, transfer: OwnerTransfer) => void;
  openEditTransaction: (tx: Transaction, mode: EditTxMode) => void;
  openExport: (config: ExportConfig) => void;
  openAudit: (entityId: string, label: string) => void;

  /** Confirm dialog (ações destrutivas que pedem confirmação). */
  confirm: FinancialConfirmOptions | null;
  openConfirm: (options: FinancialConfirmOptions) => void;
  closeConfirm: () => void;
}

function isDrawerState(s: FinancialModalState): boolean {
  return s.modal === "chargeDetail" || s.modal === "transaction";
}

export function useFinancialModals(): UseFinancialModals {
  const [modalSlice, setModalSlice] = useState<{
    state: FinancialModalState;
    backgroundDrawer: FinancialModalState | null;
  }>({ state: FINANCIAL_MODAL_IDLE, backgroundDrawer: null });
  const [confirm, setConfirm] = useState<FinancialConfirmOptions | null>(null);

  const openOverlay = useCallback((next: FinancialModalState) => {
    setModalSlice((curr) => ({
      state: next,
      backgroundDrawer: isDrawerState(curr.state) ? curr.state : curr.backgroundDrawer,
    }));
  }, []);

  const open = useCallback((next: FinancialModalState) => {
    if (isDrawerState(next)) {
      setModalSlice({ state: next, backgroundDrawer: null });
      return;
    }
    openOverlay(next);
  }, [openOverlay]);

  const close = useCallback(() => {
    setModalSlice((curr) => ({
      state: curr.backgroundDrawer ?? FINANCIAL_MODAL_IDLE,
      backgroundDrawer: null,
    }));
  }, []);

  const closeAll = useCallback(() => {
    setModalSlice({ state: FINANCIAL_MODAL_IDLE, backgroundDrawer: null });
  }, []);

  const openTransaction = useCallback((transaction: Transaction) => {
    setModalSlice({ state: { modal: "transaction", transaction }, backgroundDrawer: null });
  }, []);
  const openReceipt = useCallback((chargeId: string) => openOverlay({ modal: "receipt", chargeId }), [openOverlay]);
  const openChargeDetail = useCallback((chargeId: string) => {
    setModalSlice({ state: { modal: "chargeDetail", chargeId }, backgroundDrawer: null });
  }, []);
  const openEditCharge = useCallback((chargeId: string) => openOverlay({ modal: "editCharge", chargeId }), [openOverlay]);
  const openCancelCharge = useCallback((chargeId: string) => openOverlay({ modal: "cancelCharge", chargeId }), [openOverlay]);
  const openMarkPaid = useCallback(
    (chargeId: string, defaultAmount: number, charge?: Charge) => openOverlay({ modal: "markPaid", chargeId, defaultAmount, charge }),
    [openOverlay],
  );
  const openNovaCobranca = useCallback(() => openOverlay({ modal: "novaCobranca" }), [openOverlay]);
  const openProcessRepasse = useCallback(
    (transferId: string, transfer: OwnerTransfer) => openOverlay({ modal: "processRepasse", transferId, transfer }),
    [openOverlay],
  );
  const openEditTransaction = useCallback(
    (tx: Transaction, mode: EditTxMode) => openOverlay({ modal: "editTransaction", tx, mode }),
    [openOverlay],
  );
  const openExport = useCallback((config: ExportConfig) => openOverlay({ modal: "export", config }), [openOverlay]);
  const openAudit = useCallback((entityId: string, label: string) => openOverlay({ modal: "audit", entityId, label }), [openOverlay]);

  const openConfirm = useCallback((options: FinancialConfirmOptions) => setConfirm(options), []);
  const closeConfirm = useCallback(() => setConfirm(null), []);

  const { state, backgroundDrawer } = modalSlice;
  return useMemo(() => ({
    state, backgroundDrawer, open, close, closeAll,
    openTransaction, openReceipt, openChargeDetail, openEditCharge, openCancelCharge,
    openMarkPaid, openNovaCobranca, openProcessRepasse, openEditTransaction, openExport, openAudit,
    confirm, openConfirm, closeConfirm,
  }), [
    state, backgroundDrawer, open, close, closeAll,
    openTransaction, openReceipt, openChargeDetail, openEditCharge, openCancelCharge,
    openMarkPaid, openNovaCobranca, openProcessRepasse, openEditTransaction, openExport, openAudit,
    confirm, openConfirm, closeConfirm,
  ]);
}
