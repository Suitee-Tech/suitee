/** Formata um número decimal no padrão pt-BR (vírgula como separador). */
export const formatDecimalBR = (
  value: number | null | undefined,
  maximumFractionDigits = 1,
): string => {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits }).format(value);
};

/** Formata contagem com singular/plural natural em pt-BR (ex.: "1 cobrança", "3 cobranças"). */
export const formatCount = (
  count: number | null | undefined,
  singular: string,
  plural: string,
): string => {
  if (count === null || count === undefined || !Number.isFinite(count)) return `— ${plural}`;
  return `${formatDecimalBR(count, 0)} ${count === 1 ? singular : plural}`;
};

const BRL_FORMATTER = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const formatCurrencyBRL = (value: number | null | undefined): string => {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return BRL_FORMATTER.format(n);
};

export const formatCurrencyAutoBR = (value: number | null | undefined): string => {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const roundedCents = Math.round(n * 100);
  if (roundedCents % 100 === 0) {
    return formatCurrencyBRL0(roundedCents / 100);
  }
  return formatCurrencyBRL(roundedCents / 100);
};

// Meses abreviados em pt-BR para formatar competência ("2026-09" -> "set/2026").
const COMPETENCIA_MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

/** Converte uma competência ISO "YYYY-MM" para o padrão brasileiro "mmm/aaaa". */
export const formatCompetencia = (referenceMonth: string | null | undefined): string => {
  if (!referenceMonth) return '—';
  const match = /^(\d{4})-(\d{1,2})$/.exec(referenceMonth.trim());
  if (!match) return referenceMonth;
  const [, year, m] = match;
  const label = COMPETENCIA_MONTHS[Number(m) - 1] ?? m;
  return `${label}/${year}`;
};

export const formatMoneyBR = (
  value: number | null | undefined,
  options?: { withSymbol?: boolean; fractionDigits?: 0 | 2 },
): string => {
  if (value === null || value === undefined) return "";
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  const withSymbol = options?.withSymbol !== false;
  const fractionDigits = options?.fractionDigits ?? 2;
  const nf = new Intl.NumberFormat("pt-BR", {
    style: withSymbol ? "currency" : "decimal",
    currency: withSymbol ? "BRL" : undefined,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  return nf.format(value);
};

export const formatCurrencyBRL0 = (value: number | null | undefined): string =>
  formatMoneyBR(value, { withSymbol: true, fractionDigits: 0 });

export const formatMoneyBR0 = (value: number | null | undefined): string =>
  formatMoneyBR(value, { withSymbol: false, fractionDigits: 0 });

/** Formata ticks numéricos compactos em gráficos sem colapsar valores baixos em "0k". */
export const formatCompactAxisTick = (value: number): string => {
  if (!Number.isFinite(value) || value === 0) return "0";
  const abs = Math.abs(value);
  if (abs >= 10_000 || (abs >= 1_000 && abs % 1_000 === 0)) {
    return `${(value / 1_000).toFixed(0)}k`;
  }
  if (abs >= 1_000) {
    return `${(value / 1_000).toFixed(1).replace(".", ",")}k`;
  }
  return String(Math.round(value));
};

export const parseMoneyBR = (value: string): number | null => {
  const s = (value || "").trim();
  if (!s) return null;
  const hasComma = s.includes(",");
  const cleaned = s.replace(/[^\d,.-]/g, "");
  const normalized = hasComma
    ? (cleaned.includes(".") && cleaned.lastIndexOf(".") > cleaned.lastIndexOf(",")
        ? cleaned.replace(/,/g, "")
        : cleaned.replace(/\./g, "").replace(",", "."))
    : (/^-?\d+\.\d+$/.test(cleaned) && (cleaned.match(/\./g)?.length ?? 0) === 1
        ? (cleaned.split(".")[1].length === 3 && cleaned.split(".")[0].replace("-", "").length <= 3
            ? cleaned.replace(/\./g, "")
            : cleaned)
        : cleaned.replace(/\./g, ""));
  const n = Number.parseFloat(normalized);
  return Number.isFinite(n) ? n : null;
};

export const parseMoneyBR0 = (value: string): number | null => {
  const n = parseMoneyBR(value);
  if (n === null) return null;
  return Math.trunc(n);
};

export const coerceMoneyBR = (value: unknown): number => {
  if (value === null || value === undefined) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") return parseMoneyBR(value) ?? 0;
  const n = Number(value as any);
  return Number.isFinite(n) ? n : 0;
};

const toUTCDate = (date: string): Date | null => {
  if (!date) return null;
  const hasTime = date.includes('T');
  const d = new Date(hasTime ? date : `${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  return d;
};

export const formatISODateBR = (date: string | null | undefined): string => {
  const d = date ? toUTCDate(date) : null;
  if (!d) return '';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' }).format(d);
};

/** Data + hora em pt-BR com timeZone UTC (evita deslocamento de dia em valores date-only). */
export const formatDateTimeBR = (date: string | null | undefined): string => {
  const d = date ? toUTCDate(date) : null;
  if (!d) return '';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' }).format(d);
};

/** Data + hora em pt-BR no fuso civil de Brasília (America/Sao_Paulo) para instantes RFC3339 reais. */
export const formatTimestampBR = (date: string | null | undefined): string => {
  if (!date) return '';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(d);
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Formata a data de calendário local (YYYY-MM-DD) sem deslocamento UTC de `.toISOString()`. */
export const formatLocalDateISO = (date: Date): string =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

/**
 * Formata uma data no calendário civil de Brasília (`America/Sao_Paulo`, YYYY-MM-DD).
 * Evita que eventos/defaults após 21:00 BRT mudem para o dia seguinte em UTC.
 */
export const formatDateISOBRT = (date: Date = new Date()): string => {
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to browser local calendar date if Intl timeZone is unavailable.
  }
  return formatLocalDateISO(date);
};

/** Mês corrente no calendário civil de Brasília (`YYYY-MM`). */
export const formatMonthISOBRT = (date: Date = new Date()): string =>
  formatDateISOBRT(date).slice(0, 7);

/** Primeiro dia do mês (BRT) deslocado por `monthsBack` meses atrás (`YYYY-MM-DD`). */
export const monthStartISOBRT = (monthsBack = 0, referenceDate: Date = new Date()): string => {
  const [y, m] = formatDateISOBRT(referenceDate).split('-').map(Number);
  if (!y || !m) return '';
  const target = new Date(Date.UTC(y, m - 1 - monthsBack, 1));
  return `${target.getUTCFullYear()}-${pad2(target.getUTCMonth() + 1)}-01`;
};

/** Primeiro dia do ano corrente em Brasília (`YYYY-01-01`). */
export const yearStartISOBRT = (referenceDate: Date = new Date()): string => {
  const y = formatDateISOBRT(referenceDate).slice(0, 4);
  return y ? `${y}-01-01` : '';
};

export const getDayFromISODate = (date: string | null | undefined): string => {
  const d = date ? toUTCDate(date) : null;
  if (!d) return '';
  return String(d.getUTCDate());
};

export const getYearFromISODate = (date: string | null | undefined): string => {
  const d = date ? toUTCDate(date) : null;
  if (!d) return '';
  return String(d.getUTCFullYear());
};

export const getMonthNameFromISODate = (date: string | null | undefined): string => {
  const d = date ? toUTCDate(date) : null;
  if (!d) return '';
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(d);
};

export const capitalizeFirst = (text: string): string => {
  const s = (text || '').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const UNITS = [
  'zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove',
  'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove',
];

const TENS = [
  '', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa',
];

const HUNDREDS = [
  '', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos',
];

const tripletToWords = (n: number): string => {
  const x = Math.trunc(n);
  if (x === 0) return '';
  if (x === 100) return 'cem';
  if (x < 20) return UNITS[x];

  const c = Math.trunc(x / 100);
  const r = x % 100;
  const d = Math.trunc(r / 10);
  const u = r % 10;

  const parts: string[] = [];
  if (c > 0) parts.push(HUNDREDS[c]);
  if (r > 0) {
    if (r < 20) {
      parts.push(UNITS[r]);
    } else {
      if (d > 0) parts.push(TENS[d]);
      if (u > 0) parts.push(UNITS[u]);
    }
  }

  return parts.join(' e ');
};

const joinScaleParts = (parts: string[]): string => {
  const nonEmpty = parts.filter(Boolean);
  if (nonEmpty.length === 0) return '';
  if (nonEmpty.length === 1) return nonEmpty[0];

  const last = nonEmpty[nonEmpty.length - 1];
  const prev = nonEmpty.slice(0, -1).join(', ');
  return `${prev} e ${last}`;
};

export const numberToWordsPTBR = (value: number): string => {
  if (!Number.isFinite(value)) return '';
  const n = Math.trunc(Math.abs(value));
  if (n === 0) return 'zero';

  const billions = Math.trunc(n / 1_000_000_000);
  const millions = Math.trunc((n % 1_000_000_000) / 1_000_000);
  const thousands = Math.trunc((n % 1_000_000) / 1_000);
  const rest = n % 1_000;

  const parts: string[] = [];

  if (billions > 0) {
    const w = tripletToWords(billions);
    parts.push(billions === 1 ? 'um bilhão' : `${w} bilhões`);
  }

  if (millions > 0) {
    const w = tripletToWords(millions);
    parts.push(millions === 1 ? 'um milhão' : `${w} milhões`);
  }

  if (thousands > 0) {
    const w = tripletToWords(thousands);
    parts.push(thousands === 1 ? 'mil' : `${w} mil`);
  }

  if (rest > 0) {
    parts.push(tripletToWords(rest));
  }

  return joinScaleParts(parts);
};

export const currencyToWordsBRL = (value: number): string => {
  if (!Number.isFinite(value)) return '';
  const totalCents = Math.round(Math.abs(value) * 100);
  const reais = Math.floor(totalCents / 100);
  const centavos = totalCents % 100;

  const needsPrepositionDe = reais >= 1_000_000 && reais % 1_000_000 === 0;
  const realWord = reais === 1 ? 'real' : needsPrepositionDe ? 'de reais' : 'reais';
  const centWord = centavos === 1 ? 'centavo' : 'centavos';

  const reaisText = reais > 0 ? `${numberToWordsPTBR(reais)} ${realWord}` : '';
  const centsText = centavos > 0 ? `${numberToWordsPTBR(centavos)} ${centWord}` : '';

  const joined = reaisText && centsText ? `${reaisText} e ${centsText}` : (reaisText || centsText || `zero ${realWord}`);
  const signed = value < 0 ? `menos ${joined}` : joined;
  return capitalizeFirst(signed);
};
