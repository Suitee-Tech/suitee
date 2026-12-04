import { useConfirmAction } from "../../hooks/useConfirmAction";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CloudUpload,
  ImageIcon,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { ExpandableSidePanel } from "../ExpandableSidePanel";
import { DocumentViewerDialog } from "../DocumentViewerDialog";
import { Button } from "../../ui/button";
import { NativeSelect } from "../../ui/native-select";
import { LAYER } from "../../ui/layers";
import { inspectionService, type Finding, type Inspection } from "../../services/inspection.service";
import { compressImageFile } from "../../utils/imageCompression";
import { formatISODateBR } from "../../utils/format";
import { MediaImage } from "../MediaImage";
import {
  CONDITION_VALUES,
  DEFAULT_RESIDENTIAL_TEMPLATE,
  SUGGESTED_INSPECTION_ROOMS,
  buildFindingsFromTemplate,
  inspectionConditionStyle,
  loadInspectionTemplate,
  makeFindingId,
  type ConditionValue,
  type RoomTemplate,
} from "./inspectionTemplates";

type FindingState = Required<Pick<Finding, "id" | "room" | "description" | "condition">> & {
  notes: string;
  photos: string[];
  thumbnails: string[];
};

type ViewerPhoto = {
  url: string;
  title: string;
};

type FilterMode = "all" | "pending";

interface InspectionChecklistDialogProps {
  inspection: Inspection;
  open: boolean;
  onClose: () => void;
  onSaved?: (updated: Inspection) => void;
}

const INSPECTION_TYPE_LABELS: Record<Inspection["type"], string> = {
  ENTRY: "Vistoria de Entrada",
  EXIT: "Vistoria de Saída",
  PERIODIC: "Vistoria Periódica",
};

/**
 * Painel responsivo de preenchimento do checklist de vistoria.
 * Renderiza via ExpandableSidePanel (tela cheia em celular, painel lateral
 * expansível no desktop) e abre fotos no DocumentViewerDialog padrão do projeto.
 */
export function InspectionChecklistDialog({ inspection, open, onClose, onSaved }: InspectionChecklistDialogProps) {
  const { confirmAction, confirmationDialog } = useConfirmAction();
  const notesFieldId = useId();
  const newRoomInputId = useId();

  const [findings, setFindings] = useState<FindingState[]>([]);
  const [notes, setNotes] = useState(inspection.notes || "");
  const [saving, setSaving] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [viewerPhoto, setViewerPhoto] = useState<ViewerPhoto | null>(null);
  const [collapsedRooms, setCollapsedRooms] = useState<Record<string, boolean>>({});
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [addingRoom, setAddingRoom] = useState(false);
  const [newRoomName, setNewRoomName] = useState("");
  const [roomError, setRoomError] = useState<string | null>(null);
  const [, setTemplate] = useState<RoomTemplate[]>(DEFAULT_RESIDENTIAL_TEMPLATE);

  const [dirty, setDirty] = useState(false);
  const [autosaving, setAutosaving] = useState(false);
  const [autoSavedAt, setAutoSavedAt] = useState<Date | null>(null);
  const [autosaveError, setAutosaveError] = useState<string | null>(null);
  const suppressDirtyRef = useRef(true);
  const newRoomInputRef = useRef<HTMLInputElement | null>(null);

  const isReadOnly = inspection.status === "Concluída" || inspection.status === "Cancelada";

  useEffect(() => {
    if (!open) return;
    suppressDirtyRef.current = true;

    let cancelled = false;
    loadInspectionTemplate().then((tpl) => {
      if (cancelled) return;
      setTemplate(tpl);
      if (!isReadOnly && (!inspection.findings || inspection.findings.length === 0)) {
        suppressDirtyRef.current = true;
        setFindings(buildFindingsFromTemplate(tpl));
      }
    });

    if (inspection.findings && inspection.findings.length > 0) {
      const normalized: FindingState[] = inspection.findings.map((f) => {
        const photos = f.photos || [];
        const raw = f.thumbnails || [];
        const thumbnails = photos.map((_, i) => raw[i] || "");
        return {
          id: f.id || makeFindingId(),
          room: f.room || "",
          description: f.description || "",
          condition: f.condition || "",
          notes: f.notes || "",
          photos,
          thumbnails,
        };
      });
      setFindings(normalized);
    } else if (isReadOnly) {
      setFindings([]);
    }
    setNotes(inspection.notes || "");
    setCollapsedRooms({});
    setFilterMode("all");
    setAddingRoom(false);
    setNewRoomName("");
    setRoomError(null);
    setViewerPhoto(null);
    setDirty(false);
    setAutosaveError(null);
    setAutoSavedAt(null);

    const timer = setTimeout(() => {
      suppressDirtyRef.current = false;
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, inspection.id, inspection.findings, inspection.notes, isReadOnly]);

  useEffect(() => {
    if (suppressDirtyRef.current) return;
    setDirty(true);
  }, [findings, notes]);

  useEffect(() => {
    if (addingRoom) {
      const frame = requestAnimationFrame(() => newRoomInputRef.current?.focus());
      return () => cancelAnimationFrame(frame);
    }
  }, [addingRoom]);

  const groupedByRoom = useMemo(() => {
    const groups: Array<{ room: string; items: FindingState[] }> = [];
    const indexMap = new Map<string, number>();
    for (const f of findings) {
      if (!indexMap.has(f.room)) {
        indexMap.set(f.room, groups.length);
        groups.push({ room: f.room, items: [] });
      }
      groups[indexMap.get(f.room)!].items.push(f);
    }
    return groups;
  }, [findings]);

  const visibleGroups = useMemo(() => {
    if (filterMode === "all") return groupedByRoom;
    return groupedByRoom
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => item.condition === ""),
      }))
      .filter((group) => group.items.length > 0);
  }, [groupedByRoom, filterMode]);

  const stats = useMemo(() => {
    const total = findings.length;
    const assessed = findings.filter((f) => f.condition !== "").length;
    const pending = total - assessed;
    const photos = findings.reduce((acc, f) => acc + f.photos.length, 0);
    const pct = total > 0 ? Math.round((assessed / total) * 100) : 0;
    return { total, assessed, pending, photos, pct };
  }, [findings]);

  const availableSuggestions = useMemo(() => {
    const existing = new Set(groupedByRoom.map((g) => g.room.trim().toLowerCase()));
    return SUGGESTED_INSPECTION_ROOMS.filter((room) => !existing.has(room.toLowerCase()));
  }, [groupedByRoom]);

  const allRoomsCollapsed =
    groupedByRoom.length > 0 && groupedByRoom.every((g) => !!collapsedRooms[g.room]);

  const updateFinding = (id: string, patch: Partial<FindingState>) => {
    setFindings((curr) => curr.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeFinding = (id: string) => {
    setFindings((curr) => curr.filter((f) => f.id !== id));
  };

  const addItem = (room: string) => {
    setCollapsedRooms((curr) => ({ ...curr, [room]: false }));
    setFindings((curr) => [
      ...curr,
      { id: makeFindingId(), room, description: "", condition: "", notes: "", photos: [], thumbnails: [] },
    ]);
  };

  const submitNewRoom = (rawName: string) => {
    const name = rawName.trim();
    if (!name) {
      setRoomError("Informe o nome do cômodo.");
      return;
    }
    if (findings.some((f) => f.room.trim().toLowerCase() === name.toLowerCase())) {
      setRoomError("Já existe um cômodo com esse nome.");
      return;
    }
    addItem(name);
    setNewRoomName("");
    setRoomError(null);
    setAddingRoom(false);
    setFilterMode("all");
  };

  const removePhoto = (findingId: string, photoUrl: string) => {
    setFindings((curr) =>
      curr.map((f) => {
        if (f.id !== findingId) return f;
        const idx = f.photos.indexOf(photoUrl);
        if (idx < 0) return f;
        return {
          ...f,
          photos: f.photos.filter((_, i) => i !== idx),
          thumbnails: f.thumbnails.filter((_, i) => i !== idx),
        };
      }),
    );
  };

  const toggleRoom = (room: string) => {
    setCollapsedRooms((curr) => ({ ...curr, [room]: !curr[room] }));
  };

  const toggleAllRooms = () => {
    const nextValue = !allRoomsCollapsed;
    const next: Record<string, boolean> = {};
    for (const g of groupedByRoom) {
      next[g.room] = nextValue;
    }
    setCollapsedRooms(next);
  };

  const persist = async (overrides?: { status?: string; completedDate?: string }): Promise<Inspection | null> => {
    const cleaned: Finding[] = findings
      .filter((f) => f.room.trim() !== "" && f.description.trim() !== "")
      .map((f) => ({
        id: f.id,
        room: f.room.trim(),
        description: f.description.trim(),
        condition: f.condition,
        notes: f.notes,
        photos: f.photos,
      }));

    try {
      const res = await inspectionService.update(inspection.id, {
        findings: cleaned,
        notes,
        ...(overrides?.status ? { status: overrides.status } : {}),
        ...(overrides?.completedDate ? { completed_date: overrides.completedDate } : {}),
      });
      return res?.data || null;
    } catch (err: unknown) {
      const apiErr = err as { response?: { data?: { message?: string } }; message?: string };
      const msg = apiErr?.response?.data?.message || apiErr?.message || "Erro ao salvar.";
      toast.error(msg);
      return null;
    }
  };

  const handleSave = async () => {
    setSaving(true);
    const updated = await persist();
    setSaving(false);
    if (updated) {
      toast.success("Vistoria atualizada.");
      onSaved?.(updated);
      onClose();
    }
  };

  useEffect(() => {
    if (!open || isReadOnly || !dirty || saving || completing || autosaving) return;
    const handle = setTimeout(async () => {
      setAutosaving(true);
      setAutosaveError(null);
      const updated = await persist();
      setAutosaving(false);
      if (updated) {
        setAutoSavedAt(new Date());
        setDirty(false);
      } else {
        setAutosaveError("Falha no autosave. Salve manualmente.");
      }
    }, 3000);
    return () => clearTimeout(handle);
  }, [open, dirty, saving, completing, autosaving, isReadOnly, findings, notes]);

  const handleComplete = async () => {
    const complete = async () => {
      setCompleting(true);
      try {
        const updated = await persist({ status: "Concluída", completedDate: new Date().toISOString() });
        if (!updated) throw new Error("Não foi possível concluir a vistoria.");
        toast.success("Vistoria concluída.");
        onSaved?.(updated);
        onClose();
      } finally {
        setCompleting(false);
      }
    };
    const missing = findings.filter((f) => f.room && f.description && !f.condition).length;
    if (missing > 0) {
      confirmAction(`${missing} item(ns) sem condição preenchida. Concluir mesmo assim?`, complete, {
        title: "Concluir vistoria",
        confirmLabel: "Concluir",
      });
    } else {
      await complete().catch((err) => {
        toast.error(err instanceof Error ? err.message : "Erro ao concluir vistoria.");
      });
    }
  };

  const handleUpload = async (findingId: string, files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (files.length > 5) {
      toast.error("Máximo de 5 fotos por upload.");
      return;
    }

    let compressed: File[];
    try {
      compressed = await Promise.all(
        Array.from(files).map((f) => compressImageFile(f, { maxDimensionPx: 2000, quality: 0.85 })),
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "erro desconhecido";
      toast.error("Falha ao processar imagem: " + msg);
      return;
    }

    const persisted = await persist();
    if (!persisted) return;

    try {
      const { urls } = await inspectionService.uploadFindingPhotos(inspection.id, findingId, compressed);
      if (urls.length === 0) {
        toast.error("Nenhuma foto foi processada com sucesso.");
        return;
      }
      setFindings((curr) =>
        curr.map((f) =>
          f.id === findingId
            ? {
                ...f,
                photos: [...f.photos, ...urls],
                thumbnails: [...f.thumbnails, ...urls],
              }
            : f,
        ),
      );
      toast.success(`${urls.length} foto${urls.length === 1 ? "" : "s"} enviada${urls.length === 1 ? "" : "s"} com sucesso.`);
    } catch (err: unknown) {
      const apiErr = err as { response?: { status?: number; data?: { message?: string } }; message?: string };
      const status = apiErr?.response?.status;
      const msg = apiErr?.response?.data?.message || apiErr?.message || "Erro no upload.";
      if (status === 404) {
        toast.error("Item ou vistoria não encontrada.");
      } else if (status === 422) {
        toast.error("Nenhuma foto foi processada (formato inválido?).");
      } else {
        toast.error(msg);
      }
    }
  };

  const inspectionTypeLabel = INSPECTION_TYPE_LABELS[inspection.type] || inspection.type;

  return (
    <>
      {confirmationDialog}
      <ExpandableSidePanel
        open={open}
        onClose={onClose}
        defaultSize="3xl"
        expandedSize="full"
        zIndex={LAYER.panel}
        bgClass="bg-card"
        ariaLabel="Checklist da Vistoria"
        renderHeader={({ expandButton, closeButton }) => (
          <div className="border-b border-border bg-card px-4 py-3 sm:px-6 sm:py-4 shrink-0 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-foreground truncate">Checklist da Vistoria</h2>
                  <span className="text-caption font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                    {inspection.id.slice(0, 8)}
                  </span>
                  <span
                    className={clsx(
                      "text-caption font-bold uppercase tracking-wide px-2 py-0.5 rounded",
                      inspection.status === "Concluída"
                        ? "bg-status-ok-soft text-status-ok"
                        : inspection.status === "Cancelada"
                          ? "bg-muted text-muted-foreground"
                          : "bg-status-warning-soft text-status-warning",
                    )}
                  >
                    {inspection.status}
                  </span>
                </div>
                <p className="mt-1 text-xs sm:text-caption text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>
                    {inspectionTypeLabel} · {inspection.inspector_name} · {formatISODateBR(inspection.scheduled_date)}
                  </span>
                  {!isReadOnly && (
                    <AutosaveIndicator autosaving={autosaving} dirty={dirty} autoSavedAt={autoSavedAt} error={autosaveError} />
                  )}
                </p>
              </div>
              <div className="flex items-center justify-end gap-1.5 shrink-0">
                {expandButton}
                {closeButton}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-20 sm:w-28 h-1.5 rounded-full bg-muted overflow-hidden shrink-0" aria-hidden="true">
                  <div
                    className={clsx(
                      "h-full transition-all duration-300",
                      stats.total > 0 && stats.assessed === stats.total ? "bg-status-ok" : "bg-primary",
                    )}
                    style={{ width: `${stats.pct}%` }}
                  />
                </div>
                <span className="text-xs text-muted-foreground font-medium tabular-nums truncate">
                  {stats.assessed}/{stats.total} avaliados · {stats.photos} foto{stats.photos === 1 ? "" : "s"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {stats.total > 0 && (
                  <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5" role="group" aria-label="Filtrar itens">
                    <button
                      type="button"
                      onClick={() => setFilterMode("all")}
                      aria-pressed={filterMode === "all"}
                      className={clsx(
                        "px-2.5 py-1 text-xs font-medium rounded-md transition-colors",
                        filterMode === "all" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Todos ({stats.total})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterMode("pending")}
                      aria-pressed={filterMode === "pending"}
                      className={clsx(
                        "px-2.5 py-1 text-xs font-medium rounded-md transition-colors",
                        filterMode === "pending" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Pendentes ({stats.pending})
                    </button>
                  </div>
                )}

                {groupedByRoom.length > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={toggleAllRooms}
                    className="h-8 gap-1 px-2.5 text-xs"
                  >
                    {allRoomsCollapsed ? <ChevronsUpDown className="w-3.5 h-3.5" /> : <ChevronsDownUp className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{allRoomsCollapsed ? "Expandir tudo" : "Recolher tudo"}</span>
                  </Button>
                )}

                {!isReadOnly && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setRoomError(null);
                      setAddingRoom((prev) => !prev);
                    }}
                    className="h-8 gap-1 px-2.5 text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Cômodo
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      >
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 space-y-4 bg-muted/20">
          {addingRoom && !isReadOnly && (
            <NewRoomComposer
              inputId={newRoomInputId}
              inputRef={newRoomInputRef}
              value={newRoomName}
              error={roomError}
              suggestions={availableSuggestions}
              onChange={(val) => {
                setNewRoomName(val);
                if (roomError) setRoomError(null);
              }}
              onSubmit={() => submitNewRoom(newRoomName)}
              onPickSuggestion={(room) => submitNewRoom(room)}
              onCancel={() => {
                setAddingRoom(false);
                setRoomError(null);
              }}
            />
          )}

          {groupedByRoom.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card text-center py-10 px-4 text-sm text-muted-foreground space-y-3">
              <p>Nenhum item no checklist ainda.</p>
              {!isReadOnly && (
                <Button type="button" variant="outline" onClick={() => setAddingRoom(true)} className="gap-1.5">
                  <Plus className="w-4 h-4" />
                  Adicionar primeiro cômodo
                </Button>
              )}
            </div>
          ) : visibleGroups.length === 0 ? (
            <div className="rounded-xl border border-border bg-card text-center py-10 px-4 space-y-3">
              <p className="text-sm font-medium text-foreground">Todos os itens já foram avaliados.</p>
              <Button type="button" variant="outline" size="sm" onClick={() => setFilterMode("all")}>
                Mostrar todos os cômodos
              </Button>
            </div>
          ) : (
            visibleGroups.map(({ room, items }) => (
              <RoomBlock
                key={room}
                room={room}
                items={items}
                collapsed={!!collapsedRooms[room]}
                readOnly={isReadOnly}
                onToggle={() => toggleRoom(room)}
                onAddItem={() => addItem(room)}
                onChangeItem={updateFinding}
                onRemoveItem={removeFinding}
                onUploadPhotos={handleUpload}
                onRemovePhoto={removePhoto}
                onOpenPhoto={(photo) => setViewerPhoto(photo)}
              />
            ))
          )}

          <div className="rounded-xl border border-border bg-card p-3 sm:p-4">
            <label htmlFor={notesFieldId} className="block text-micro font-bold text-muted-foreground uppercase tracking-wide mb-1.5">
              Observações gerais
            </label>
            <textarea
              id={notesFieldId}
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={isReadOnly}
              placeholder="Observações que se aplicam ao laudo completo…"
              className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary disabled:opacity-50 resize-y"
            />
          </div>
        </div>

        <footer className="border-t border-border bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 shrink-0">
          {isReadOnly ? (
            <div className="flex justify-end">
              <Button type="button" variant="outline" onClick={onClose} className="w-full sm:w-auto min-h-[44px] sm:min-h-0">
                Fechar
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="hidden sm:block text-xs text-muted-foreground">
                Alterações em rascunho são salvas automaticamente enquanto você preenche.
              </p>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center w-full sm:w-auto">
                <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                  <Button type="button" variant="outline" onClick={onClose} className="min-h-[44px] sm:min-h-0">
                    Fechar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleSave}
                    disabled={saving || completing}
                    className="min-h-[44px] sm:min-h-0"
                  >
                    {saving && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                    Salvar Rascunho
                  </Button>
                </div>
                <Button
                  type="button"
                  onClick={handleComplete}
                  disabled={saving || completing}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-0 bg-status-ok hover:bg-status-ok/90 text-white"
                >
                  {completing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Check className="w-4 h-4 mr-2" />}
                  Concluir Vistoria
                </Button>
              </div>
            </div>
          )}
        </footer>
        <DocumentViewerDialog
          open={!!viewerPhoto}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setViewerPhoto(null);
          }}
          url={viewerPhoto?.url ?? ""}
          title={viewerPhoto?.title}
          zIndex={LAYER.panelAction}
        />
      </ExpandableSidePanel>
    </>
  );
}

interface NewRoomComposerProps {
  inputId: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  value: string;
  error: string | null;
  suggestions: readonly string[];
  onChange: (value: string) => void;
  onSubmit: () => void;
  onPickSuggestion: (room: string) => void;
  onCancel: () => void;
}

function NewRoomComposer({
  inputId,
  inputRef,
  value,
  error,
  suggestions,
  onChange,
  onSubmit,
  onPickSuggestion,
  onCancel,
}: NewRoomComposerProps) {
  return (
    <div className="rounded-xl border border-primary/30 bg-card p-3 sm:p-4 space-y-3 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-sm font-bold text-foreground">
          Novo cômodo
        </label>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Fechar novo cômodo"
          className="p-1 text-muted-foreground hover:text-foreground rounded-md"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          id={inputId}
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onSubmit();
            } else if (e.key === "Escape") {
              e.stopPropagation();
              onCancel();
            }
          }}
          placeholder="Ex.: Varanda gourmet, Escritório, Lavabo…"
          className="flex-1 min-w-0 min-h-[42px] sm:min-h-[36px] px-3 py-1.5 text-sm bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
        />
        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
          <Button type="button" variant="outline" size="sm" onClick={onCancel} className="min-h-[40px] sm:min-h-[36px]">
            Cancelar
          </Button>
          <Button type="button" size="sm" onClick={onSubmit} className="min-h-[40px] sm:min-h-[36px]">
            Adicionar
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium text-status-critical">
          {error}
        </p>
      )}

      {suggestions.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-micro font-bold uppercase tracking-wide text-muted-foreground">Sugestões rápidas</p>
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((room) => (
              <button
                key={room}
                type="button"
                onClick={() => onPickSuggestion(room)}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 hover:bg-primary/10 hover:border-primary/40 px-2.5 py-1 text-xs font-medium text-foreground transition-colors"
              >
                <Plus className="w-3 h-3" />
                {room}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface RoomBlockProps {
  room: string;
  items: FindingState[];
  collapsed: boolean;
  readOnly: boolean;
  onToggle: () => void;
  onAddItem: () => void;
  onChangeItem: (id: string, patch: Partial<FindingState>) => void;
  onRemoveItem: (id: string) => void;
  onUploadPhotos: (findingId: string, files: FileList | null) => void | Promise<void>;
  onRemovePhoto: (findingId: string, url: string) => void;
  onOpenPhoto: (photo: ViewerPhoto) => void;
}

function RoomBlock({
  room,
  items,
  collapsed,
  readOnly,
  onToggle,
  onAddItem,
  onChangeItem,
  onRemoveItem,
  onUploadPhotos,
  onRemovePhoto,
  onOpenPhoto,
}: RoomBlockProps) {
  const completed = items.filter((i) => i.condition !== "").length;
  const total = items.length;
  const ok = total > 0 && completed === total;

  return (
    <section className="rounded-xl border border-border overflow-hidden bg-card">
      <header className="flex items-center justify-between gap-2 px-3 py-2 sm:px-4 sm:py-2.5 bg-muted/40 border-b border-border">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className="flex items-center gap-2 flex-1 min-w-0 min-h-[38px] text-left"
        >
          {collapsed ? (
            <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
          )}
          <h4 className="text-sm font-bold text-foreground truncate">{room || "(sem nome)"}</h4>
          <span
            className={clsx(
              "text-micro font-bold px-2 py-0.5 rounded-full tabular-nums shrink-0",
              ok ? "bg-status-ok-soft text-status-ok" : "bg-muted text-muted-foreground",
            )}
          >
            {completed}/{total}
          </span>
        </button>
        {!readOnly && (
          <button
            type="button"
            onClick={onAddItem}
            className="min-h-[36px] px-2.5 rounded-lg text-caption font-bold text-primary hover:bg-primary/10 inline-flex items-center gap-1 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Item
          </button>
        )}
      </header>

      {!collapsed && (
        <div className="divide-y divide-border bg-card">
          {items.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              readOnly={readOnly}
              onChange={(patch) => onChangeItem(item.id, patch)}
              onRemove={() => onRemoveItem(item.id)}
              onUploadPhotos={(files) => onUploadPhotos(item.id, files)}
              onRemovePhoto={(url) => onRemovePhoto(item.id, url)}
              onOpenPhoto={onOpenPhoto}
            />
          ))}
        </div>
      )}
    </section>
  );
}

interface ItemRowProps {
  item: FindingState;
  readOnly: boolean;
  onChange: (patch: Partial<FindingState>) => void;
  onRemove: () => void;
  onUploadPhotos: (files: FileList | null) => void | Promise<void>;
  onRemovePhoto: (url: string) => void;
  onOpenPhoto: (photo: ViewerPhoto) => void;
}

function ItemRow({ item, readOnly, onChange, onRemove, onUploadPhotos, onRemovePhoto, onOpenPhoto }: ItemRowProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    setUploading(true);
    try {
      await onUploadPhotos(e.target.files);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="p-3 sm:px-4 sm:py-3 flex flex-col gap-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <input
          type="text"
          value={item.description}
          onChange={(e) => onChange({ description: e.target.value })}
          disabled={readOnly}
          placeholder="Descrição do item"
          aria-label="Descrição do item"
          className="w-full sm:flex-1 min-w-0 min-h-[40px] sm:min-h-[34px] px-2.5 py-1.5 text-sm font-medium bg-muted/20 sm:bg-transparent border border-border/60 sm:border-transparent focus:border-primary focus:bg-background rounded-lg focus:outline-none disabled:opacity-70"
        />

        <div className="flex items-center gap-2 w-full sm:w-auto sm:shrink-0">
          <NativeSelect
            compact
            value={item.condition}
            onChange={(e) => onChange({ condition: e.target.value as ConditionValue })}
            disabled={readOnly}
            aria-label="Condição do item"
            wrapperClassName="flex-1 sm:flex-none sm:w-auto"
            className={clsx(
              "w-full sm:w-auto sm:min-w-[146px] min-h-[42px] sm:min-h-0 text-sm sm:text-xs font-bold tabular-nums",
              inspectionConditionStyle(item.condition),
            )}
          >
            <option value="">— Condição —</option>
            {CONDITION_VALUES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </NativeSelect>

          {!readOnly && (
            <button
              type="button"
              onClick={onRemove}
              title="Remover item"
              aria-label={`Remover item ${item.description || ""}`.trim()}
              className="min-w-[42px] min-h-[42px] sm:min-w-[32px] sm:min-h-[32px] inline-flex items-center justify-center rounded-lg border border-border/60 sm:border-transparent text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft/50 shrink-0"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <input
        type="text"
        value={item.notes}
        onChange={(e) => onChange({ notes: e.target.value })}
        disabled={readOnly}
        placeholder="Observação (opcional)…"
        aria-label="Observação do item"
        className="w-full min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-sm sm:text-caption bg-muted/30 border border-border rounded-lg disabled:opacity-70"
      />

      <div className="flex flex-wrap items-center gap-2.5 sm:gap-2">
        {item.photos.length === 0 && readOnly && (
          <span className="text-caption text-muted-foreground inline-flex items-center gap-1">
            <ImageIcon className="w-3.5 h-3.5" /> Sem fotos
          </span>
        )}
        {item.photos.map((url, idx) => {
          const thumbUrl = item.thumbnails?.[idx];
          const displayUrl = thumbUrl && thumbUrl !== "" ? thumbUrl : url;
          const label = `${item.room || "Vistoria"} — ${item.description || "Item"} (Foto ${idx + 1})`;
          return (
            <PhotoThumb
              key={`${url}-${idx}`}
              url={displayUrl}
              label={label}
              readOnly={readOnly}
              onOpen={() => onOpenPhoto({ url, title: label })}
              onRemove={() => onRemovePhoto(url)}
            />
          );
        })}
        {!readOnly && (
          <>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-3 py-2 sm:px-2.5 sm:py-1.5 rounded-lg border border-dashed border-border hover:border-primary hover:bg-primary/5 text-caption font-bold text-foreground disabled:opacity-50"
            >
              {uploading ? <Loader2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 animate-spin" /> : <Camera className="w-4 h-4 sm:w-3.5 sm:h-3.5" />}
              {uploading ? "Enviando…" : "+ Foto"}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
          </>
        )}
      </div>
    </div>
  );
}

function PhotoThumb({
  url,
  label,
  readOnly,
  onOpen,
  onRemove,
}: {
  url: string;
  label: string;
  readOnly: boolean;
  onOpen: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="relative group">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Visualizar ${label}`}
        className="w-16 h-16 sm:w-14 sm:h-14 rounded-lg overflow-hidden border border-border bg-muted block hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <MediaImage src={url} alt={label} className="w-full h-full object-cover" loading="lazy" />
      </button>
      {!readOnly && (
        <button
          type="button"
          onClick={onRemove}
          title="Remover foto"
          aria-label={`Remover ${label}`}
          className="absolute -top-1.5 -right-1.5 w-6 h-6 sm:w-5 sm:h-5 rounded-full bg-status-critical text-white opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity flex items-center justify-center shadow-xs"
        >
          <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
        </button>
      )}
    </div>
  );
}

function AutosaveIndicator({
  autosaving,
  dirty,
  autoSavedAt,
  error,
}: {
  autosaving: boolean;
  dirty: boolean;
  autoSavedAt: Date | null;
  error: string | null;
}) {
  if (autosaving) {
    return (
      <span className="inline-flex items-center gap-1 text-status-info">
        <Loader2 className="w-3 h-3 animate-spin" /> Salvando…
      </span>
    );
  }
  if (error) {
    return (
      <span className="inline-flex items-center gap-1 text-status-critical font-bold">
        <AlertTriangle className="w-3 h-3" /> {error}
      </span>
    );
  }
  if (autoSavedAt && !dirty) {
    return (
      <span className="inline-flex items-center gap-1 text-status-ok">
        <CloudUpload className="w-3 h-3" /> Salvo às{" "}
        {autoSavedAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
      </span>
    );
  }
  if (dirty) {
    return (
      <span className="inline-flex items-center gap-1 text-status-warning">
        <span className="w-2 h-2 rounded-full bg-status-warning" /> Mudanças não salvas
      </span>
    );
  }
  return null;
}
