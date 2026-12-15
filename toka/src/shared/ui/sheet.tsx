"use client";

import * as React from "react";
import * as SheetPrimitive from "@radix-ui/react-dialog";
import { Maximize2Icon, Minimize2Icon, XIcon } from "lucide-react";

import { cn } from "./utils";

/**
 * Camada de Sheet contextual aberto por cima de painéis elevados (`panelTop`,
 * camada 200 — ver `layers.ts`), mantendo confirmações/diálogos (`dialog`, 300)
 * e menus flutuantes (`floating`, 400) acima dele.
 */
export const SHEET_OVER_PANEL_LAYER_CLASS = "z-[250]";

function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetTrigger({ ...props }: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose({ ...props }: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetPortal({ ...props }: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Overlay
    ref={ref}
    data-slot="sheet-overlay"
    className={cn(
      "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50",
      className,
    )}
    {...props}
  />
));

SheetOverlay.displayName = "SheetOverlay";

const SheetContent = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content> & {
    side?: "top" | "right" | "bottom" | "left";
    expandable?: boolean;
    expandedWidth?: string;
    layerClassName?: string;
  }
>(({ className, children, side = "right", expandable = false, expandedWidth = "sm:max-w-4xl lg:max-w-5xl", layerClassName = "z-50", ...props }, ref) => {
  const [isExpanded, setIsExpanded] = React.useState(false);

  return (
    <SheetPortal>
      <SheetOverlay className={layerClassName} />
      <SheetPrimitive.Content
        ref={ref}
        data-slot="sheet-content"
        data-expanded={isExpanded || undefined}
        className={cn(
          "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out fixed flex min-w-0 flex-col gap-4 overflow-x-hidden shadow-lg transition-[width,max-width] ease-out data-[state=closed]:duration-150 data-[state=open]:duration-200",
          layerClassName,
          side === "right" &&
            "data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right inset-y-0 right-0 h-[100dvh] w-full max-w-[100vw] border-l sm:w-3/4 sm:max-w-sm",
          side === "left" &&
            "data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left inset-y-0 left-0 h-[100dvh] w-full max-w-[100vw] border-r sm:w-3/4 sm:max-w-sm",
          side === "top" &&
            "data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top inset-x-0 top-0 h-auto border-b",
          side === "bottom" &&
            "data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom inset-x-0 bottom-0 h-auto border-t",
          className,
          expandable && isExpanded && expandedWidth,
        )}
        {...props}
      >
        {children}
        {expandable && (
          <button
            type="button"
            aria-label={isExpanded ? "Restaurar largura do painel" : "Expandir painel"}
            aria-expanded={isExpanded}
            title={isExpanded ? "Restaurar largura" : "Expandir painel"}
            onClick={() => setIsExpanded((expanded) => !expanded)}
            className="ring-offset-background focus:ring-ring absolute top-3 right-12 z-10 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-offset-2"
          >
            {isExpanded ? <Minimize2Icon className="size-4" /> : <Maximize2Icon className="size-4" />}
            <span className="sr-only">{isExpanded ? "Restaurar largura" : "Expandir painel"}</span>
          </button>
        )}
        <SheetPrimitive.Close className="ring-offset-background focus:ring-ring data-[state=open]:bg-secondary absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none">
          <XIcon className="size-4" />
          <span className="sr-only">Fechar</span>
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPortal>
  );
});

SheetContent.displayName = "SheetContent";

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="sheet-header" className={cn("flex flex-col gap-1.5 p-4", className)} {...props} />;
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="sheet-footer" className={cn("mt-auto flex flex-col gap-2 p-4", className)} {...props} />;
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return <SheetPrimitive.Title data-slot="sheet-title" className={cn("text-foreground font-semibold", className)} {...props} />;
}

function SheetDescription({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description data-slot="sheet-description" className={cn("text-muted-foreground text-sm", className)} {...props} />
  );
}

export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetHeader, SheetFooter, SheetTitle, SheetDescription };
