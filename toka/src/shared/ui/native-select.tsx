import * as React from "react";
import { ChevronDownIcon } from "lucide-react";

import { cn } from "./utils";

// Classes base alinhadas com inputClassNames de input.tsx.
// Usamos appearance-none para remover o widget nativo do SO e
// adicionamos um chevron SVG via pseudo-elemento / wrapper.
export const nativeSelectClassNames = cn(
  "border-input bg-input-background text-foreground",
  "flex h-9 w-full min-w-0 rounded-md border px-3 py-1",
  "text-base md:text-sm",
  "appearance-none cursor-pointer",
  "pr-8", // espaço para o ícone chevron à direita
  "transition-[color,box-shadow] outline-none",
  "focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]",
  "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
  "aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
);

export type NativeSelectProps = React.ComponentProps<"select"> & {
  /** Tamanho compacto (h-8, text-xs) para uso inline em tabelas/cards pequenos */
  compact?: boolean;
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
  ({ className, compact = false, style, ...props }, ref) => (
    <div className="relative w-full">
      <select
        ref={ref}
        data-slot="native-select"
        className={cn(
          nativeSelectClassNames,
          compact && "h-8 px-2 py-0 text-xs pr-6",
          className,
        )}
        // Tailwind v4 `appearance-none` não inclui -webkit-appearance.
        // O style inline garante que o triângulo nativo seja ocultado
        // em todos os engines WebKit/Blink.
        style={{ WebkitAppearance: "none", ...style }}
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
  ),
);

NativeSelect.displayName = "NativeSelect";

export { NativeSelect };
