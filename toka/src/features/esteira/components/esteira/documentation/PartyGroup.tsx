import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { clsx } from "clsx";
import { Badge } from "../../../../../shared/ui/badge";
import { Button } from "../../../../../shared/ui/button";
import { CHECKLIST_STATUS_META } from "./documentationUtils";

interface PartyGroupProps {
  avatar: string;
  title: string;
  subtitle: string;
  total: number;
  approved: number;
  uploaded: number;
  solicited: number;
  rejected: number;
  required: number;
  requiredApproved: number;
  actions: ReactNode;
  defaultOpen: boolean;
  forceOpen: boolean;
  onAddEmpty?: () => void;
  children: ReactNode;
}

export function PartyGroup({
  avatar,
  title,
  subtitle,
  total,
  approved,
  uploaded,
  solicited,
  rejected,
  required,
  requiredApproved,
  actions,
  defaultOpen,
  forceOpen,
  onAddEmpty,
  children,
}: PartyGroupProps) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);

  const complete = required > 0 && requiredApproved === required;
  const pct = (value: number) => (total > 0 ? `${(value / total) * 100}%` : "0%");

  return (
    <section
      className={clsx(
        "flex flex-col overflow-hidden rounded-2xl border bg-card",
        total === 0 ? "border-border/80 bg-card/70" : "border-border shadow-sm",
      )}
    >
      <div className={clsx("flex flex-wrap items-center justify-between gap-2 px-4", total === 0 ? "py-2.5" : "py-3.5")}>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <span
            className={clsx(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold",
              total === 0
                ? "border-border bg-muted text-muted-foreground"
                : "border-primary/20 bg-primary/10 text-primary",
            )}
          >
            {avatar}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className={clsx("text-sm font-bold", total === 0 ? "text-foreground/80" : "text-foreground")}>
                {title}
              </span>
              {total > 0 ? (
                <Badge variant={rejected > 0 ? "critical" : complete ? "success" : "warning"}>
                  {rejected > 0 ? `${rejected} rejeitado${rejected > 1 ? "s" : ""}` : complete ? "Completo" : "Em andamento"}
                </Badge>
              ) : (
                <span className="text-caption text-muted-foreground">0 itens</span>
              )}
            </span>
            {subtitle && total > 0 && (
              <span className="mt-0.5 block truncate text-caption text-muted-foreground">{subtitle}</span>
            )}
            {total > 0 && (
              <span className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className="flex h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                  <span className={clsx("block", CHECKLIST_STATUS_META.approved.bar)} style={{ width: pct(approved) }} />
                  <span className={clsx("block", CHECKLIST_STATUS_META.analysis.bar)} style={{ width: pct(uploaded) }} />
                  <span className={clsx("block", CHECKLIST_STATUS_META.solicited.bar)} style={{ width: pct(solicited) }} />
                  <span className={clsx("block", CHECKLIST_STATUS_META.rejected.bar)} style={{ width: pct(rejected) }} />
                </span>
                <span className="text-caption font-medium text-muted-foreground">
                  {approved}/{total} aprovados
                  {uploaded > 0 ? ` · ${uploaded} em análise` : ""}
                  {solicited > 0 ? ` · ${solicited} aguardando` : ""}
                </span>
              </span>
            )}
          </span>
          <ChevronDown
            className={clsx("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
          />
        </button>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
          {total === 0 && onAddEmpty && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1 text-xs font-semibold text-primary hover:text-primary"
              onClick={onAddEmpty}
            >
              <Plus className="h-3.5 w-3.5" /> Adicionar
            </Button>
          )}
          {actions}
        </div>
      </div>
      {open && <div className="flex-1 border-t border-border px-4 pb-2">{children}</div>}
    </section>
  );
}
