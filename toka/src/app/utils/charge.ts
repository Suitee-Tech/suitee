import type { Charge } from '../services/charge.service';

export type ChargeDisplayStatus = 'Pendente' | 'Pago' | 'Em Atraso' | 'Cancelada';

// Backend devolve status em UPPER ("PENDING", "PAID", "OVERDUE",
// "PARTIALLY_PAID", "CANCELLED"). Normaliza para o rótulo que a UI usa.
export const mapChargeStatus = (status: string): ChargeDisplayStatus => {
  const s = (status || '').toUpperCase();
  if (s === 'PAID' || s === 'PARTIALLY_PAID') return 'Pago';
  if (s === 'OVERDUE') return 'Em Atraso';
  if (s === 'CANCELLED') return 'Cancelada';
  return 'Pendente';
};

export type ChargeRawStatus =
  | 'PENDING'
  | 'PAID'
  | 'PARTIALLY_PAID'
  | 'OVERDUE'
  | 'CANCELLED';

export const normalizeChargeStatus = (status: string): ChargeRawStatus => {
  const s = (status || '').toUpperCase();
  if (s === 'PAID' || s === 'PARTIALLY_PAID') return s as ChargeRawStatus;
  if (s === 'OVERDUE') return 'OVERDUE';
  if (s === 'CANCELLED') return 'CANCELLED';
  return 'PENDING';
};

export type ChargeAction = 'pay' | 'edit' | 'cancel' | 'notify' | 'receipt' | 'qr';

// Regra de transição compartilhada entre row actions, drawer e edit modal.
// Mantém a UX consistente — nenhum lugar pode oferecer uma ação inválida pro
// status atual (e o backend continua validando como porta final).
export const availableChargeActions = (status: string): ChargeAction[] => {
  const s = normalizeChargeStatus(status);
  switch (s) {
    case 'PENDING':
    case 'OVERDUE':
      return ['pay', 'edit', 'cancel', 'notify', 'receipt', 'qr'];
    case 'PAID':
    case 'PARTIALLY_PAID':
      return ['receipt', 'qr'];
    case 'CANCELLED':
      return [];
    default:
      return [];
  }
};

export const canEditCharge = (charge: Pick<Charge, 'status'>): boolean => {
  const s = normalizeChargeStatus(charge.status);
  return s === 'PENDING' || s === 'OVERDUE';
};

export const isChargeTerminal = (charge: Pick<Charge, 'status'>): boolean => {
  const s = normalizeChargeStatus(charge.status);
  return s === 'PAID' || s === 'CANCELLED';
};
