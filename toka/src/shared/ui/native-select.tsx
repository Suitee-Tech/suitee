import * as React from "react";
import { ChevronDownIcon } from "lucide-react";

import { cn } from "./utils";

// Classes base alinhadas com inputClassNames de input.tsx.
// Usamos appearance-none para remover o widget nativo do SO e
// adicionamos um chevron SVG via pseudo-elemento / wrapper.
// Controles <select> nativos não centralizam via `flex` de forma uniforme:
// usar `block` com `py-0` e `leading` igual à altura interna (altura - 2px de borda)
// centraliza o texto simetricamente junto ao chevron em Chrome, Safari e Firefox.
export const nativeSelectClassNames = cn(
  "border-input bg-input-background text-foreground",
  "text-base md:text-sm whitespace-nowrap",
  "block h-9 w-full min-w-0 rounded-md border px-3 py-0 leading-[calc(var(--spacing)*9-2px)]",
  "appearance-none cursor-pointer",
  "pr-9", // espaço para o ícone chevron à direita
  "transition-[color,box-shadow] outline-none",
  "focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]",
  "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
  "aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
);

export type NativeSelectProps = React.ComponentProps<"select"> & {
  /** Tamanho compacto (h-8, text-xs) para uso inline em tabelas/cards pequenos */
  compact?: boolean;
  /** Classe opcional para o wrapper externo (quando não informado, acompanha `w-auto`/`sm:w-auto`). */
  wrapperClassName?: string;
};

/**
 * NativeSelect — `<select>` nativo estilizado com as mesmas classes visuais
 * do Input da aplicação. Use em vez de `<select className="...">` bare para
 * garantir consistência visual em toda a app (borda, foco, chevron, dark mode).
 *
 * Para seletores com busca ou muitas opções, prefira o componente Radix
 * `<Select>` ou `<SearchableSelect>`.
 */
const EXPLICIT_HEIGHT_TOKEN_RE = /^(?:[a-z0-9-]+:)*!?h-(?!auto\b|full\b|screen\b|fit\b|min\b|max\b)/;
const CUSTOM_BLOCK_SPACING_RE = /^(?:[a-z0-9-]+:)*(?:p|py|pt|pb|min-h)-/;
const ZERO_BLOCK_PADDING_RE = /^(?:[a-z0-9-]+:)*(?:p|py)-0$/;
const EXPLICIT_LEADING_TOKEN_RE = /^(?:[a-z0-9-]+:)*leading-/;
const VERTICAL_MARGIN_TOKEN_RE = /^(?:[a-z0-9-]+:)*-?m(?:t|b|y)?-(?:\d+(?:\.\d+)?|px|auto|\[[^\]]+\])$/;

const EXPLICIT_HEIGHT_LEADING: Record<string, string> = {
  "h-8": "leading-[calc(var(--spacing)*8-2px)]",
  "h-9": "leading-[calc(var(--spacing)*9-2px)]",
  "h-10": "leading-[calc(var(--spacing)*10-2px)]",
  "h-11": "leading-[calc(var(--spacing)*11-2px)]",
  "h-12": "leading-[calc(var(--spacing)*12-2px)]",
};

const NativeSelect = React.forwardRef<HTMLSelectElement, NativeSelectProps>(
  ({ className, compact = false, style, wrapperClassName, ...props }, ref) => {
    const tokens = (className ?? "").trim().split(/\s+/).filter(Boolean);
    const hasSmAuto = tokens.includes("sm:w-auto");
    const hasAuto = tokens.includes("w-auto");
    const hasShrink0 = tokens.includes("sm:shrink-0") || tokens.includes("shrink-0");
    const hasExplicitHeight = tokens.some((token) => EXPLICIT_HEIGHT_TOKEN_RE.test(token));
    const hasCustomBlockSpacing = tokens.some((token) => CUSTOM_BLOCK_SPACING_RE.test(token));
    const hasZeroBlockPadding = tokens.some((token) => ZERO_BLOCK_PADDING_RE.test(token));
    const hasExplicitLeading = Boolean(style?.lineHeight) || tokens.some((token) => EXPLICIT_LEADING_TOKEN_RE.test(token));
    const wrapperMarginClasses = tokens.filter((token) => VERTICAL_MARGIN_TOKEN_RE.test(token));
    const selectInputClassName = wrapperMarginClasses.length > 0
      ? tokens.filter((token) => !VERTICAL_MARGIN_TOKEN_RE.test(token)).join(" ")
      : className;

    let resolvedLeadingClass: string | undefined;
    if (!hasExplicitLeading) {
      if (compact) {
        resolvedLeadingClass = EXPLICIT_HEIGHT_LEADING["h-8"];
      } else if (!hasExplicitHeight && hasCustomBlockSpacing) {
        resolvedLeadingClass = "leading-5";
      } else if (hasExplicitHeight && (!hasCustomBlockSpacing || hasZeroBlockPadding)) {
        resolvedLeadingClass = tokens.map((token) => EXPLICIT_HEIGHT_LEADING[token]).find(Boolean);
      } else if (!hasExplicitHeight && !hasCustomBlockSpacing) {
        resolvedLeadingClass = EXPLICIT_HEIGHT_LEADING["h-9"];
      } else if (hasExplicitHeight && hasCustomBlockSpacing && !hasZeroBlockPadding) {
        resolvedLeadingClass = "leading-5";
      }
    }

    return (
      <div
        data-slot="native-select-wrapper"
        className={cn(
          "relative w-full",
          hasAuto && "w-auto",
          hasSmAuto && "sm:w-auto",
          hasShrink0 && (tokens.includes("shrink-0") ? "shrink-0" : "sm:shrink-0"),
          wrapperMarginClasses,
          wrapperClassName,
        )}
      >
        <select
          ref={ref}
          data-slot="native-select"
          className={cn(
            nativeSelectClassNames,
            compact && "h-8 px-2 py-0 text-xs",
            // When a caller overrides vertical padding (e.g. py-2 / py-2.5) without an
            // explicit h-*, release h-9 so the select keeps the exact height of sibling inputs.
            !compact && !hasExplicitHeight && hasCustomBlockSpacing && "h-auto",
            selectInputClassName,
            resolvedLeadingClass,
            compact ? "pr-7" : "pr-9",
          )}
          style={style}
          {...props}
        />
        <ChevronDownIcon
          className={cn(
            "pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground opacity-60",
            compact ? "right-2 h-3 w-3" : "right-3 h-4 w-4",
          )}
          aria-hidden="true"
        />
      </div>
    );
  },
);

NativeSelect.displayName = "NativeSelect";

export { NativeSelect };
