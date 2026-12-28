import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { clsx } from "clsx";
import { Badge } from "../../../../../shared/ui/badge";
import { Button } from "../../../../../shared/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../../../../shared/ui/dialog";
import type { PartyDTO } from "../../../../../shared/services/deal.service";
import { PARTY_ROLE_LABELS } from "../../../../../shared/deals/partyLabels";
import type { BatchRequestState } from "./documentationUtils";

interface BatchRequestDialogProps {
  batchRequest: BatchRequestState | null;
  parties?: PartyDTO[];
  partyNameById: Record<string, string>;
  onClose: () => void;
  onConfirm: (selectedItemIds: string[], distributeGeneralToPartyIds?: string[]) => void | Promise<void>;
}

/** Diálogo de envio em lote com seleção granular dos documentos a solicitar. */
export function BatchRequestDialog({
  batchRequest,
  parties = [],
  partyNameById,
  onClose,
  onConfirm,
}: BatchRequestDialogProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [distributeGeneralToAll, setDistributeGeneralToAll] = useState(false);
  const [selectedGeneralPartyIds, setSelectedGeneralPartyIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!batchRequest) {
      setSelectedIds(new Set());
      setDistributeGeneralToAll(false);
      setSelectedGeneralPartyIds([]);
      setSubmitting(false);
      return;
    }
    setSelectedIds(new Set(batchRequest.items.map((item) => item.id)));
    const hasGeneralItems = batchRequest.items.some((item) => !item.partyId);
    setDistributeGeneralToAll(hasGeneralItems && parties.length > 0);
    setSelectedGeneralPartyIds(parties.map((party) => party.id));
    setSubmitting(false);
  }, [batchRequest, parties]);

  const items = batchRequest?.items ?? [];
  const selectedItems = items.filter((item) => selectedIds.has(item.id));
  const selectedCount = selectedItems.length;
  const generalSelectedCount = selectedItems.filter((item) => !item.partyId).length;
  const requiredIds = items.filter((item) => item.required).map((item) => item.id);
  const canDistributeGeneral = generalSelectedCount > 0 && parties.length > 0;
  const needsGeneralDistribution = canDistributeGeneral && distributeGeneralToAll;

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleGeneralParty = (partyId: string) => {
    setSelectedGeneralPartyIds((prev) =>
      prev.includes(partyId) ? prev.filter((id) => id !== partyId) : [...prev, partyId],
    );
  };

  return (
    <Dialog open={!!batchRequest} onOpenChange={(open) => !open && !submitting && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Solicitar documentos em lote</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            As solicitações vão para <b className="text-foreground">{batchRequest?.label ?? "as partes"}</b>. O cliente
            recebe no Portal do Cliente e por e-mail; itens já solicitados não aparecem aqui.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-muted-foreground">
              {selectedCount} de {items.length} selecionado(s)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds(new Set(items.map((item) => item.id)))}
                className="font-semibold text-primary hover:underline"
              >
                Selecionar todos
              </button>
              {requiredIds.length > 0 && requiredIds.length < items.length && (
                <>
                  <span className="text-muted-foreground">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set(requiredIds))}
                    className="font-semibold text-primary hover:underline"
                  >
                    Somente obrigatórios ({requiredIds.length})
                  </button>
                </>
              )}
            </div>
          </div>

          <ul className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-border bg-muted/30 p-2.5">
            {items.map((item) => {
              const checked = selectedIds.has(item.id);
              return (
                <li key={item.id}>
                  <div
                    className={clsx(
                      "flex items-start justify-between gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors",
                      checked ? "bg-card shadow-xs" : "opacity-65 hover:bg-card/60",
                    )}
                  >
                    <label
                      htmlFor={`solicit-item-${item.id}`}
                      className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5"
                    >
                      <input
                        id={`solicit-item-${item.id}`}
                        type="checkbox"
                        checked={checked}
                        disabled={submitting}
                        onChange={() => toggleItem(item.id)}
                        className="mt-1 rounded border-border text-primary focus:ring-primary"
                      />
                      <span className="min-w-0">
                        {item.name}
                        <span className="flex flex-wrap items-center gap-1.5 text-micro text-muted-foreground">
                          <span>{item.partyId ? partyNameById[item.partyId] ?? "Parte" : "Geral"}</span>
                          {item.required && <Badge variant="warning">Obrigatório</Badge>}
                          {item.requestMode === "form" && <Badge variant="info">Formulário</Badge>}
                        </span>
                      </span>
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>

          {canDistributeGeneral && (
            <div className="space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-3">
              <div className="flex items-start gap-2.5 text-xs">
                <input
                  id="solicit-distribute-general-all"
                  type="checkbox"
                  checked={distributeGeneralToAll}
                  disabled={submitting}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setDistributeGeneralToAll(next);
                    if (next && selectedGeneralPartyIds.length === 0) {
                      setSelectedGeneralPartyIds(parties.map((p) => p.id));
                    }
                  }}
                  className="mt-0.5 rounded border-border text-primary focus:ring-primary"
                />
                <label htmlFor="solicit-distribute-general-all" className="cursor-pointer">
                  <strong className="block font-bold text-foreground">
                    Solicitar itens de Geral para todas as partes simultaneamente ({parties.length})
                  </strong>
                  <span className="mt-0.5 block text-caption text-muted-foreground">
                    Cada parte selecionada recebe e envia sua própria cópia de forma independente.
                  </span>
                </label>
              </div>

              {distributeGeneralToAll && (
                <div className="flex flex-wrap gap-1.5 pl-6">
                  {parties.map((p) => {
                    const checked = selectedGeneralPartyIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={submitting}
                        onClick={() => toggleGeneralParty(p.id)}
                        className={clsx(
                          "rounded-full border px-3 py-1 text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          checked
                            ? "border-primary bg-primary text-primary-foreground shadow-token-xs"
                            : "border-border bg-card text-foreground/85 hover:bg-muted hover:text-foreground",
                        )}
                      >
                        {checked ? "✓ " : ""}
                        {PARTY_ROLE_LABELS[p.role] ?? p.role} — {p.name || p.email || p.id}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <p className="text-caption text-muted-foreground">
            Você pode ajustar campos e tipo de cada solicitação depois, no item individual.
          </p>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            disabled={
              selectedCount === 0 ||
              submitting ||
              (needsGeneralDistribution && selectedGeneralPartyIds.length === 0)
            }
            onClick={async () => {
              setSubmitting(true);
              try {
                await onConfirm(
                  Array.from(selectedIds),
                  needsGeneralDistribution ? selectedGeneralPartyIds : undefined,
                );
              } finally {
                setSubmitting(false);
              }
            }}
            className="gap-1.5"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting
              ? "Enviando…"
              : needsGeneralDistribution
                ? `Solicitar ${selectedCount} (${selectedGeneralPartyIds.length} partes)`
                : `Solicitar ${selectedCount}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
