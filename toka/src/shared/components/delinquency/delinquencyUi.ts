import { formatCurrencyBRL, formatDateTimeBR, formatISODateBR } from '../../utils/format';
import type {
  CollectionStatus,
  GuaranteeActivationStatus,
  GuaranteeType,
  JudicialStatus,
} from '../../services/collection.service';

/** Abas reais da tela. Cada uma aplica um filtro de status NO SERVIDOR. */
export type DelinquencyTab = 'inadimplentes' | 'cobranca' | 'garantias' | 'judicial';

export const DELINQUENCY_TABS: ReadonlyArray<{ id: DelinquencyTab; label: string; status?: CollectionStatus }> = [
  { id: 'inadimplentes', label: 'Inadimplentes' },
  { id: 'cobranca', label: 'Cobrança', status: 'ACTIVE' },
  { id: 'garantias', label: 'Garantias', status: 'GUARANTEE_ACTIVATED' },
  { id: 'judicial', label: 'Judicial', status: 'JUDICIAL' },
];

export const tabStatus = (tab: DelinquencyTab): CollectionStatus | undefined =>
  DELINQUENCY_TABS.find((item) => item.id === tab)?.status;

export const STATUS_LABEL: Record<CollectionStatus, string> = {
  ACTIVE: 'Em Cobrança',
  NEGOTIATED: 'Negociado',
  GUARANTEE_ACTIVATED: 'Garantia Acionada',
  JUDICIAL: 'Judicial',
  RESOLVED: 'Resolvido',
};

export const statusLabel = (status: string): string => STATUS_LABEL[status as CollectionStatus] ?? status;

export function statusBadgeClass(status: string): string {
  switch (status) {
    case 'ACTIVE':
      return 'bg-primary-100 text-primary-800';
    case 'GUARANTEE_ACTIVATED':
      return 'bg-status-warning-soft text-status-warning border border-status-warning/30';
    case 'JUDICIAL':
      return 'bg-status-critical/90 text-white';
    case 'NEGOTIATED':
      return 'bg-muted text-muted-foreground border border-border';
    case 'RESOLVED':
      return 'bg-status-ok-soft text-status-ok border border-status-ok/30';
    default:
      return 'bg-muted text-muted-foreground';
  }
}

export const GUARANTEE_TYPE_LABEL: Record<GuaranteeType, string> = {
  SEGURO_FIANCA: 'Seguro Fiança',
  FIADOR: 'Fiador',
  CAUCAO: 'Depósito Caução',
};

export const GUARANTEE_STATUS_LABEL: Record<GuaranteeActivationStatus, string> = {
  REQUESTED: 'Acionamento aberto',
  ACCEPTED: 'Aceito pelo garantidor',
  REJECTED: 'Recusado pelo garantidor',
  PAID: 'Valor recuperado',
  CANCELLED: 'Acionamento cancelado',
};

export const JUDICIAL_STATUS_LABEL: Record<JudicialStatus, string> = {
  EM_TRAMITE: 'Em trâmite',
  ACORDO: 'Acordo',
  SENTENCA_PROCEDENTE: 'Sentença procedente',
  SENTENCA_IMPROCEDENTE: 'Sentença improcedente',
  ARQUIVADO: 'Arquivado',
};

/**
 * Número do processo: mesma regra do servidor (`collection.ValidateCNJ`) —
 * máscara `NNNNNNN-DD.AAAA.J.TR.OOOO` ou exatamente 20 dígitos.
 */
export function isValidCNJ(value: string): boolean {
  const trimmed = (value ?? '').trim();
  if (/^\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}$/.test(trimmed)) return true;
  return /^\d{20}$/.test(trimmed);
}

/** Valor monetário/metrica do servidor; ausência vira "—", nunca zero inventado. */
export function formatMetric(value: number | null | undefined, currency = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return currency ? formatCurrencyBRL(value) : String(value);
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(value)}%`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return formatISODateBR(value) || '—';
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return formatDateTimeBR(value) || '—';
}

/**
 * `PUT /collections/:id` grava `notes` por sobrescrita quando o campo vem
 * preenchido. Para não apagar o texto que já estava no caso (e que o usuário
 * não está editando), o texto novo é ANEXADO ao existente.
 */
export function mergeNotes(existing: string | null | undefined, added: string | null | undefined): string | undefined {
  const base = (existing ?? '').trim();
  const extra = (added ?? '').trim();
  if (!extra) return undefined;
  if (!base) return extra;
  if (base.includes(extra)) return undefined;
  return `${base}\n\n${extra}`;
}

/** Data de hoje em ISO (yyyy-mm-dd) para defaults de formulário. */
export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Classes dos campos dos painéis — mesma linguagem visual do restante do app. */
export const LABEL_CLASS = 'block text-sm font-bold text-foreground mb-1.5';
export const FIELD_CLASS =
  'w-full px-4 py-2.5 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none';
export const TEXTAREA_CLASS = `${FIELD_CLASS} resize-none py-3`;
export const FOOTER_CLASS = 'px-6 py-4 border-t border-border flex gap-3 bg-muted';
export const BODY_CLASS = 'flex-1 overflow-y-auto p-6 space-y-6';

/** Converte yyyy-mm-dd (input date) no ISO completo aceito pelo backend. */
export function dateInputToISO(value: string): string | undefined {
  if (!value) return undefined;
  const parsed = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toISOString();
}

/**
 * Transições válidas do caso — espelha `collection.CanTransitionTo` para avisar
 * o usuário ANTES de enviar; a resposta do servidor continua sendo a verdade.
 */
export function canTransitionTo(from: CollectionStatus, to: CollectionStatus): boolean {
  if (from === to) return true;
  switch (from) {
    case 'ACTIVE':
      return to === 'NEGOTIATED' || to === 'GUARANTEE_ACTIVATED' || to === 'JUDICIAL' || to === 'RESOLVED';
    case 'NEGOTIATED':
      return to === 'GUARANTEE_ACTIVATED' || to === 'JUDICIAL' || to === 'RESOLVED';
    case 'GUARANTEE_ACTIVATED':
      return to === 'JUDICIAL' || to === 'RESOLVED';
    case 'JUDICIAL':
      return to === 'RESOLVED';
    default:
      return false;
  }
}

/**
 * `PUT /collections/:id` grava `negotiated_amount`/`negotiated_date` por
 * sobrescrita direta (o handler atribui o ponteiro, não só quando vem
 * preenchido). Um PUT de mudança de status sem esses campos APAGA a negociação
 * registrada; por isso toda mutação que não é de negociação reenvia os valores
 * que o caso já tinha.
 */
export function negotiationFields(collection: {
  negotiated_amount?: number;
  negotiated_date?: string;
} | null): { negotiated_amount?: number; negotiated_date?: string } {
  if (!collection || collection.negotiated_amount === undefined) return {};
  return {
    negotiated_amount: collection.negotiated_amount,
    negotiated_date: collection.negotiated_date,
  };
}
