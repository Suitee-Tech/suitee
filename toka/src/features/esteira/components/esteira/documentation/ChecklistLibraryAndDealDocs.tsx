import { useEffect, useState } from "react";
import { ChevronDown, Clock, FileText, XCircle } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { ExpandableSidePanel } from "../../../../../shared/components/ExpandableSidePanel";
import { DocumentViewerDialog } from "../../../../../shared/components/DocumentViewerDialog";
import { Button } from "../../../../../shared/ui/button";
import { CHECKLIST_CATEGORY_LABELS } from "../../../../../shared/data";
import { getCategoryMeta, getStatusMeta, normalizeBackendStatus } from "../../../../../shared/lib/documents";
import type { ChecklistTemplateDTO } from "../../../../../shared/services/deal.service";
import { documentService, type DocumentDTO } from "../../../../../shared/services/document.service";

interface ChecklistLibraryPickerPanelProps {
  open: boolean;
  onClose: () => void;
  selectedPartyId: string;
  targetLabel?: string;
  templates: ChecklistTemplateDTO[];
  pickerQuery: string;
  onPickerQueryChange: (query: string) => void;
  pickerSelected: Record<string, boolean>;
  onPickerSelectedChange: (updater: (prev: Record<string, boolean>) => Record<string, boolean>) => void;
  onCancel: () => void;
  onApply: () => void;
}

/** Painel lateral para escolher itens avulsos da biblioteca de pacotes. */
export function ChecklistLibraryPickerPanel({
  open,
  onClose,
  selectedPartyId,
  targetLabel,
  templates,
  pickerQuery,
  onPickerQueryChange,
  pickerSelected,
  onPickerSelectedChange,
  onCancel,
  onApply,
}: ChecklistLibraryPickerPanelProps) {
  const selectedCount = Object.values(pickerSelected).filter(Boolean).length;

  return (
    <ExpandableSidePanel
      open={open}
      onClose={onClose}
      defaultSize="lg"
      expandedSize="2xl"
      zIndex={70}
      renderHeader={({ expandButton, closeButton }) => (
        <div className="flex-none border-b border-border bg-card px-6 py-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-foreground">Selecionar documentos</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Adicione documentos ao checklist de{" "}
                <b className="text-foreground">{targetLabel || (selectedPartyId ? "uma parte" : "Geral")}</b> sem aplicar um pacote completo.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {expandButton}
              {closeButton}
            </div>
          </div>
        </div>
      )}
    >
      <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
        <div className="space-y-1">
          <label htmlFor="checklist-library-search" className="text-xs font-semibold text-muted-foreground">
            Buscar
          </label>
          <input
            id="checklist-library-search"
            value={pickerQuery}
            onChange={(e) => onPickerQueryChange(e.target.value)}
            placeholder="Ex: CPF, RG, certidão, procuração..."
            className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>

        <div className="space-y-3">
          {templates.map((tpl) => {
            const items = tpl.items.filter((i) => {
              if (!pickerQuery.trim()) return true;
              const q = pickerQuery.trim().toLowerCase();
              return i.name.toLowerCase().includes(q) || (i.description ?? "").toLowerCase().includes(q);
            });
            if (items.length === 0) return null;
            return (
              <div key={tpl.id} className="overflow-hidden rounded-2xl border border-border bg-card">
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <div className="text-sm font-bold text-foreground">{tpl.label}</div>
                  <div className="text-xs text-muted-foreground">{items.length}</div>
                </div>
                <div className="divide-y divide-border">
                  {items.map((it) => {
                    const key = `${tpl.id}::${it.name}`;
                    const checked = !!pickerSelected[key];
                    return (
                      <label key={key} className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-muted">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            onPickerSelectedChange((prev) => ({
                              ...prev,
                              [key]: e.target.checked,
                            }))
                          }
                          className="mt-1 rounded border-border text-primary focus:ring-primary"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-foreground">{it.name}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <span className="rounded bg-muted px-1.5 py-0.5 text-micro font-medium text-muted-foreground">
                              {CHECKLIST_CATEGORY_LABELS[it.category]}
                            </span>
                            {it.request_mode === "form" && (
                              <span className="rounded border border-status-info/20 bg-status-info-soft px-1.5 py-0.5 text-micro font-bold text-status-info">
                                Apenas preenchimento
                              </span>
                            )}
                            {it.required && (
                              <span className="rounded border border-status-warning/20 bg-status-warning-soft px-1.5 py-0.5 text-micro font-bold text-status-warning">
                                Obrigatório
                              </span>
                            )}
                          </div>
                          {it.description && <div className="mt-1 text-xs text-muted-foreground">{it.description}</div>}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex-none border-t border-border bg-card px-6 py-4">
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <Button type="button" disabled={selectedCount === 0} onClick={onApply}>
            Adicionar selecionados {selectedCount > 0 ? `(${selectedCount})` : ""}
          </Button>
        </div>
      </div>
    </ExpandableSidePanel>
  );
}

/** Lista os anexos espelhados e contratos vinculados ao negócio na Central de Documentos. */
export function DealDocumentsSection({ dealId }: { dealId: string }) {
  const [docs, setDocs] = useState<DocumentDTO[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [viewer, setViewer] = useState<{ url: string; title: string; mime?: string } | null>(null);

  useEffect(() => {
    if (!dealId || !open || docs !== null) return;
    let cancelled = false;
    setLoading(true);
    documentService
      .getByEntity(dealId, "deal")
      .then((res) => {
        if (!cancelled) setDocs(res?.data ?? []);
      })
      .catch(() => {
        if (!cancelled) setDocs([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dealId, open, docs]);

  const count = docs?.length ?? 0;

  const openDoc = async (d: DocumentDTO) => {
    try {
      const url = await documentService.getPresignedDownloadUrl(d.id);
      if (!url) {
        toast.error("Arquivo ainda não disponível.");
        return;
      }
      setViewer({ url, title: d.name, mime: d.file_type });
    } catch {
      toast.error("Não foi possível abrir o documento.");
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-left transition-colors hover:bg-muted/50"
      >
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-muted p-2">
            <FileText className="h-4 w-4 text-muted-foreground" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Documentos do negócio</h3>
            <p className="text-xs text-muted-foreground">
              Anexos, aditivos e contratos vinculados a este negócio
              {docs !== null && (
                <>
                  {" · "}
                  <span className="font-semibold">
                    {count} arquivo{count === 1 ? "" : "s"}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>
        <ChevronDown
          className={clsx("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")}
        />
      </button>

      {open && (
        <div className="px-4 pb-4">
          {loading && <p className="text-xs text-muted-foreground">Carregando…</p>}
          {!loading && docs && docs.length === 0 && (
            <p className="text-xs italic text-muted-foreground">
              Nenhum documento na Central de Documentos vinculado a este negócio ainda.
            </p>
          )}
          {!loading && docs && docs.length > 0 && (
            <ul className="space-y-2">
              {docs.map((d) => {
                const cat = getCategoryMeta(d.category);
                const status = getStatusMeta(normalizeBackendStatus(d.status));
                const StatusIcon = status.icon;
                const persistencePending = d.persistence_status === "pending";
                const persistenceFailed = d.persistence_status === "failed";
                const openable = !persistencePending && !persistenceFailed;
                return (
                  <li
                    key={d.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-foreground">{d.name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span
                            className={clsx(
                              "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-micro font-bold",
                              cat.badgeClass,
                            )}
                          >
                            {cat.label}
                          </span>
                          <span
                            className={clsx(
                              "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-micro font-bold",
                              status.badgeClass,
                            )}
                          >
                            <StatusIcon className="h-3 w-3" />
                            {status.label}
                          </span>
                          {persistencePending && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full border border-status-info/30 bg-status-info-soft px-1.5 py-0.5 text-micro font-bold text-status-info"
                              title="O arquivo está sendo gerado — atualize a página em alguns segundos."
                            >
                              <Clock className="h-3 w-3" />
                              Aguardando arquivo
                            </span>
                          )}
                          {persistenceFailed && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full border border-status-critical/30 bg-status-critical-soft px-1.5 py-0.5 text-micro font-bold text-status-critical"
                              title={d.last_persist_error ?? "Falha na persistência — será reprocessado pelo backfill."}
                            >
                              <XCircle className="h-3 w-3" />
                              Falha no download
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={() => openable && void openDoc(d)}
                      disabled={!openable}
                      className="h-auto p-0 text-xs font-bold text-primary-600 hover:text-primary-700"
                      title={
                        openable
                          ? undefined
                          : persistenceFailed
                            ? "Persistência falhou — aguarde o backfill ou contate o suporte"
                            : "Aguardando geração do arquivo"
                      }
                    >
                      Abrir
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {viewer && (
        <DocumentViewerDialog
          open={!!viewer}
          onOpenChange={(o) => !o && setViewer(null)}
          url={viewer.url}
          title={viewer.title}
          contentType={viewer.mime}
        />
      )}
    </div>
  );
}
