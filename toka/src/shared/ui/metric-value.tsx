import { isValidElement, type CSSProperties, type ReactNode } from "react";
import { cn } from "./utils";

export type MetricValueSize = "xs" | "sm" | "md" | "lg" | "xl" | "hero";

export interface MetricValueProps {
  /** Valor numérico ou monetário formatado. */
  value?: string | number | null;
  /** Conteúdo composto opcional (ex.: número + sufixo). */
  children?: ReactNode;
  /** Escala máxima desejada quando houver espaço no card. */
  size?: MetricValueSize;
  /** Tag semântica renderizada para o valor. */
  as?: "p" | "h2" | "h3" | "div" | "span" | "dd";
  /** Contagem de caracteres explícita quando o conteúdo for composto/dinâmico. */
  charCount?: number;
  /** Classes aplicadas ao elemento textual do valor. */
  className?: string;
  /** Classes aplicadas ao container `@container` envoltório. */
  wrapperClassName?: string;
  title?: string;
}

const SIZE_CLASS: Record<MetricValueSize, string> = {
  xs: "metric-value--xs",
  sm: "metric-value--sm",
  md: "metric-value--md",
  lg: "metric-value--lg",
  xl: "metric-value--xl",
  hero: "metric-value--hero",
};

const MIN_METRIC_CHARS = 6;
const MAX_METRIC_CHARS = 26;

function extractNodeText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return "";
}

/** Calcula o divisor de caracteres usado na fórmula fluida `@container` (`--mv-chars`). */
export function resolveMetricCharCount(
  value?: string | number | null,
  children?: ReactNode,
  explicitCharCount?: number,
): number {
  if (typeof explicitCharCount === "number" && Number.isFinite(explicitCharCount) && explicitCharCount > 0) {
    return Math.min(Math.max(Math.round(explicitCharCount), MIN_METRIC_CHARS), MAX_METRIC_CHARS);
  }
  const text = (value !== undefined && value !== null ? String(value) : extractNodeText(children)).trim();
  const len = text.length;
  return Math.min(Math.max(len, MIN_METRIC_CHARS), MAX_METRIC_CHARS);
}

/**
 * Exibição fluida para KPIs e big numbers sem cortes horizontais.
 * Usa container query (`@container`) combinado ao comprimento do valor para reduzir
 * a escala apenas o necessário em cards estreitos, mantendo `tabular-nums`.
 */
export function MetricValue({
  value,
  children,
  size = "lg",
  as = "p",
  charCount,
  className,
  wrapperClassName,
  title,
}: MetricValueProps) {
  const chars = resolveMetricCharCount(value, children, charCount);
  const content = children ?? value ?? "";
  const style = { "--mv-chars": String(chars) } as CSSProperties;
  const valueClass = cn("metric-value font-bold tracking-tight text-foreground", SIZE_CLASS[size], className);

  if (as === "dd") {
    return (
      <dd className={cn("metric-container", wrapperClassName)} title={title}>
        <span className={valueClass} style={style}>
          {content}
        </span>
      </dd>
    );
  }

  const Tag = as;

  return (
    <div className={cn("metric-container", wrapperClassName)}>
      <Tag className={valueClass} style={style} title={title}>
        {content}
      </Tag>
    </div>
  );
}
