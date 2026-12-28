import { FileText, RefreshCw, Sparkles } from "lucide-react";
import { clsx } from "clsx";
import { Badge } from "../../../../../shared/ui/badge";
import { Button } from "../../../../../shared/ui/button";
import { PARTY_ROLE_LABELS } from "../../../../../shared/deals/partyLabels";
import type { PartyDTO } from "../../../../../shared/services/deal.service";
import {
  PENDING_RISK_META,
  type PendingReviewFilter,
  type PendingReviewGroup,
  type PendingReviewItem,
} from "./documentationUtils";

export function PendingReviewsQueue({
  groups,
  counts,
  filter,
  onFilter,
  onReviewOcr,
  onReviewForm,
  onReprocessOcr,
}: {
  groups: PendingReviewGroup[];
  counts: { all: number; divergence: number; low: number; failed: number; form: number };
  filter: PendingReviewFilter;
  onFilter: (filter: PendingReviewFilter) => void;
  onReviewOcr: (item: PendingReviewItem) => void;
  onReviewForm: (item: PendingReviewItem) => void;
  onReprocessOcr?: (item: PendingReviewItem) => void | Promise<void>;
}) {
  if (counts.all === 0) return <></>;

  const filters: Array<{ key: PendingReviewFilter; label: string; count: number }> = [
    { key: "all", label: "Pendentes", count: counts.all },
    { key: "divergence", label: "Divergências", count: counts.divergence },
    { key: "low", label: "Baixa confiança", count: counts.low },
    { key: "failed", label: "Falha / sem dados", count: counts.failed },
    { key: "form", label: "Formulário", count: counts.form },
  ];

  return (
    <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-foreground">Revisões pendentes</h4>
            <p className="text-caption text-muted-foreground">
              Leitura automática (OCR) e formulários aguardando conferência, agrupados por parte.
            </p>
          </div>
        </div>
        <Badge variant="info" className="shrink-0">
          {counts.all}
        </Badge>
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        {filters.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => onFilter(item.key)}
            className={clsx(
              "shrink-0 rounded-md border px-2 py-1 text-micro font-semibold transition-colors",
              filter === item.key
                ? "border-primary/20 bg-primary/10 text-primary"
                : "border-transparent text-muted-foreground hover:bg-muted",
            )}
            aria-pressed={filter === item.key}
          >
            {item.label} <span className="opacity-60">{item.count}</span>
          </button>
        ))}
      </div>

      {groups.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-border bg-card px-3 py-2 text-xs text-muted-foreground">
          Nenhuma revisão com este filtro.
        </p>
      ) : (
        <div className="mt-3 space-y-2.5">
          {groups.map((group) => (
            <section
              key={group.partyId || "unassigned"}
              className="overflow-hidden rounded-xl border border-border bg-card"
            >
              <div className="flex items-center gap-2 border-b border-border bg-muted/20 px-3 py-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/10 text-micro font-bold text-primary">
                  {group.partyName.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-foreground">{group.partyName}</p>
                  <p className="text-micro text-muted-foreground">
                    {group.partyRole
                      ? PARTY_ROLE_LABELS[group.partyRole as PartyDTO["role"]] ?? group.partyRole
                      : "Sem parte"}
                  </p>
                </div>
                <span className="text-micro font-semibold text-muted-foreground">
                  {group.items.length}
                </span>
              </div>
              <div className="divide-y divide-border/60">
                {group.items.map((item) => {
                  const meta = PENDING_RISK_META[item.risk];
                  return (
                    <div
                      key={item.key}
                      className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="break-words text-sm font-semibold text-foreground">{item.title}</p>
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                          {item.age && <span className="text-micro text-muted-foreground">{item.age}</span>}
                        </div>
                        <p className="mt-0.5 break-words text-caption text-muted-foreground">{item.summary}</p>
                        {item.technicalError && (
                          <details className="mt-1">
                            <summary className="cursor-pointer select-none text-micro text-muted-foreground hover:text-foreground">
                              Detalhes técnicos
                            </summary>
                            <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/60 p-2 text-micro text-muted-foreground">
                              {item.technicalError}
                            </pre>
                          </details>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-start justify-end gap-1.5">
                        {item.risk === "failed" && onReprocessOcr && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="gap-1.5"
                            onClick={() => void onReprocessOcr(item)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" /> Reprocessar
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1.5"
                          disabled={!item.party}
                          title={!item.party ? "Vincule o documento a uma parte para revisar" : undefined}
                          onClick={() => (item.kind === "ocr" ? onReviewOcr(item) : onReviewForm(item))}
                        >
                          {item.kind === "ocr" ? <Sparkles className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
                          Revisar
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
