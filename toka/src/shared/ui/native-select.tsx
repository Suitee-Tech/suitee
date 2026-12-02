import * as React from "react";
import { ChevronDownIcon } from "lucide-react";

import { cn } from "./utils";

// Classes base alinhadas com inputClassNames de input.tsx.
// Usamos appearance-none para remover o widget nativo do SO e
// adicionamos um chevron SVG via pseudo-elemento / wrapper.
export const nativeSelectClassNames = cn(
  "border-input bg-input-background text-foreground",
  "flex h-9 w-full min-w-0 rounded-md border px-3 py-1",
  "text-base md:text-sm whitespace-nowrap",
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
const NativeSelect = React.forwardRef<HTMLSelectElement, NativeSelectProps>(
  ({ className, compact = false, style, wrapperClassName, ...props }, ref) => {
    const tokens = (className ?? "").split(/\s+/);
    const hasSmAuto = tokens.includes("sm:w-auto");
    const hasAuto = tokens.includes("w-auto");
    const hasShrink0 = tokens.includes("sm:shrink-0") || tokens.includes("shrink-0");
    return (
      <div
        className={cn(
          "relative w-full",
          hasAuto && "w-auto",
          hasSmAuto && "sm:w-auto",
          hasShrink0 && (tokens.includes("shrink-0") ? "shrink-0" : "sm:shrink-0"),
          wrapperClassName,
        )}
      >
        <select
          ref={ref}
          data-slot="native-select"
          className={cn(
            nativeSelectClassNames,
            compact && "h-8 px-2 py-0 text-xs",
            className,
            compact ? "pr-7" : "pr-9",
          )}
          style={style}
          {...props}
        />
        <ChevronDownIcon
          className={cn(
            "pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground",
            compact ? "h-3 w-3" : "h-4 w-4",
          )}
          aria-hidden="true"
        />
      </div>
    );
  },
);

NativeSelect.displayName = "NativeSelect";

export { NativeSelect };
