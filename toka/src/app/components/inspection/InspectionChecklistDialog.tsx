import { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  CloudUpload,
  Loader2,
  Plus,
  Trash2,
  X,
  AlertTriangle,
  ImageIcon,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Button } from "../ui/button";
import { inspectionService, type Inspection, type Finding } from "../../services/inspection.service";
import { compressImageFile } from "../../utils/imageCompression";
import {
  CONDITION_VALUES,
  DEFAULT_RESIDENTIAL_TEMPLATE,
  buildFindingsFromTemplate,
  loadInspectionTemplate,
  makeFindingId,
  type ConditionValue,
  type RoomTemplate,
} from "./inspectionTemplates";

// InspectionChecklistDialog — Issue #432 (checklist por cômodo) + #433
// (upload de fotos por item). Dialog modal que substitui o handler de
// edição livre de inspections por um fluxo guiado:
//   1. Inspetor entra na vistoria → vê 5 cômodos default carregados
//   2. Pode adicionar cômodos e itens livremente
//   3. Por item: condição (Ótimo/Bom/Regular/Ruim/Danificado) + observação
//      + fotos (upload via Meta endpoint #440)
//   4. Save grava findings via PUT /inspections/:id
//
// Photo upload flow:
//   - findings novas têm uuid client-side (`makeFindingId`)
//   - "+ Foto" salva a inspection PRIMEIRO (garante que o finding existe
//     no backend), depois faz upload via POST /findings/:id/photos
//   - Backend devolve URLs (já comprimidas 1920px/q85); anexamos no
//     estado local
//   - Client-side compression antes do upload (max 2000px/q85) — reduz
//     tráfego em conexão 4G no campo

type FindingState = Required<Pick<Finding, "id" | "room" | "description" | "condition">> & {
  notes: string;
  photos: string[];
  // Thumbnails é parallel-array de photos (mesmo índice = mesma foto).
  // Issue #440: backend gera thumb síncrono no upload. Vazio quando
  // legacy ou quando a geração do thumb falhou.
  thumbnails: string[];
};

interface InspectionChecklistDialogProps {
  inspection: Inspection;
  open: boolean;
  onClose: () => void;
  /** Chamado após salvar com sucesso — pai usa para refetch da lista. */
  onSaved?: (updated: Inspection) => void;
}

export function InspectionChecklistDialog({ inspection, open, onClose, onSaved }: InspectionChecklistDialogProps) {
  const [findings, setFindings] = useState<FindingState[]>([]);
  const [notes, setNotes] = useState(inspection.notes || "");
  const [saving, setSaving] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [collapsedRooms, setCollapsedRooms] = useState<Record<string, boolean>>({});
  const [template, setTemplate] = useState<RoomTemplate[]>(DEFAULT_RESIDENTIAL_TEMPLATE);

  // Issue #432 follow-up: autosave indicator state.
  // - dirty: o estado foi alterado desde o último save bem-sucedido
  // - autosaving: chamada em vôo
  // - autoSavedAt: timestamp do último save OK (null se ainda não salvou)
  // - autosaveError: msg quando o autosave falhou (UI mostra "Falhou — tentar")
  const [dirty, setDirty] = useState(false);
  const [autosaving, setAutosaving] = useState(false);
  const [autoSavedAt, setAutoSavedAt] = useState<Date | null>(null);
  const [autosaveError, setAutosaveError] = useState<string | null>(null);
  // suppressDirtyRef impede que a hidratação inicial (load from inspection
  // + template fetch) marque dirty. Setado true durante o ciclo de
  // hidratação; volta a false depois.
  const suppressDirtyRef = useRef(true);

  const isReadOnly = inspection.status === "Concluída" || inspection.status === "Cancelada";

  // Carrega findings da inspection ao abrir. Quando não há findings,
  // popula com o template default (5 cômodos × itens básicos) — evita
  // tela em branco e dá ao inspetor um ponto de partida claro.
  //
  // Issue #432 follow-up: tenta carregar o template do tenant via
  // `loadInspectionTemplate()`. Se o backend cair, fica com o default
  // local — UX nunca trava por causa da chamada.
  useEffect(() => {
    if (!open) return;
    suppressDirtyRef.current = true;

    let cancelled = false;
    loadInspectionTemplate().then((tpl) => {
      if (cancelled) return;
      setTemplate(tpl);
      // Quando a vistoria está sem findings, popula com o template que
      // acabou de chegar. Se já tinha findings, não toca.
      if (!isReadOnly && (!inspection.findings || inspection.findings.length === 0)) {
        suppressDirtyRef.current = true;
        setFindings(buildFindingsFromTemplate(tpl));
      }
    });

    if (inspection.findings && inspection.findings.length > 0) {
      const normalized: FindingState[] = inspection.findings.map((f) => {
        const photos = f.photos || [];
        // Normaliza thumbnails para o mesmo comprimento de photos —
        // legacy data sem thumbs fica com "" em cada slot. Frontend
        // faz fallback via Photos[i] no PhotoThumb. Issue #440.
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
    }
    setNotes(inspection.notes || "");
    setCollapsedRooms({});
    setDirty(false);
    setAutosaveError(null);
    setAutoSavedAt(null);

    // Dois ticks para o suppressDirtyRef "absorver" o re-render
    // causado pelos setFindings/setNotes acima (que disparariam o
    // useEffect de dirty-watch antes do flag desligar).
    const t = setTimeout(() => {
      suppressDirtyRef.current = false;
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, inspection.id, inspection.findings, inspection.notes, isReadOnly]);

  // Watch dirty. Qualquer mudança em findings/notes depois da
  // hidratação marca dirty + dispara o debounce de autosave.
  useEffect(() => {
    if (suppressDirtyRef.current) return;
    setDirty(true);
  }, [findings, notes]);

  // Agrupa findings por cômodo preservando ordem de inserção.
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

  // ── State mutators ────────────────────────────────────────────────────

  const updateFinding = (id: string, patch: Partial<FindingState>) => {
    setFindings((curr) => curr.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeFinding = (id: string) => {
    setFindings((curr) => curr.filter((f) => f.id !== id));
  };

  const addItem = (room: string) => {
    setFindings((curr) => [
      ...curr,
      { id: makeFindingId(), room, description: "", condition: "", notes: "", photos: [], thumbnails: [] },
    ]);
  };

  const addRoom = () => {
    const name = window.prompt("Nome do novo cômodo:")?.trim();
    if (!name) return;
    if (findings.some((f) => f.room.toLowerCase() === name.toLowerCase())) {
      toast.error("Já existe um cômodo com esse nome.");
      return;
    }
    addItem(name);
  };

  const removePhoto = (findingId: string, photoUrl: string) => {
    // Issue #440: ao remover uma foto também elimina o thumbnail
    // pareado pelo índice. Sem isso, a Thumbnails fica desalinhada e
    // PhotoThumb mostra thumb errada na próxima foto.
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

  // ── Save (PUT) ────────────────────────────────────────────────────────

  const persist = async (overrides?: { status?: string; completedDate?: string }): Promise<Inspection | null> => {
    // Sanity: cada finding precisa de room + description, senão o PUT
    // do backend não valida (Findings sem room/description geram lixo
    // na audit).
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
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || "Erro ao salvar.";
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

  // Issue #432 follow-up: autosave debounced.
  // Inspetor no campo (sinal 4G instável, app pode travar) não pode
  // perder dados. Salva 3s depois da última edição, mas só quando:
  //   - vistoria está editável (não Concluída/Cancelada)
  //   - tem mudança real desde último save (dirty)
  //   - não há já um save manual em vôo (saving / completing)
  //
  // O save em si reusa a persist() existente — sem mudança de payload.
  // UX: header mostra "Salvando…" / "Salvo às 14:32" / "Falha — toque
  // pra tentar de novo" próximo ao botão Fechar.
  useEffect(() => {
    if (isReadOnly || !dirty || saving || completing || autosaving) return;
    const handle = setTimeout(async () => {
      setAutosaving(true);
      setAutosaveError(null);
      const updated = await persist();
      setAutosaving(false);
      if (updated) {
        setAutoSavedAt(new Date());
        setDirty(false);
        // Não chama onSaved aqui — autosave é silent; o parent só
        // refetcha quando o usuário clica "Salvar Rascunho" ou
        // "Concluir Vistoria" explicitamente.
      } else {
        setAutosaveError("Falha no autosave. Salve manualmente.");
      }
    }, 3000);
    return () => clearTimeout(handle);
  }, [dirty, saving, completing, autosaving, isReadOnly, findings, notes]);

  const handleComplete = async () => {
    // Sanity: avisa quando há itens sem condição preenchida. Não bloqueia
    // (pode haver itens "N/A"), só pede confirmação.
    const missing = findings.filter((f) => f.room && f.description && !f.condition).length;
    if (missing > 0) {
      const ok = window.confirm(`${missing} ite${missing === 1 ? "m" : "ns"} sem condição preenchida. Concluir mesmo assim?`);
      if (!ok) return;
    }
    setCompleting(true);
    const updated = await persist({ status: "Concluída", completedDate: new Date().toISOString() });
    setCompleting(false);
    if (updated) {
      toast.success("Vistoria concluída.");
      onSaved?.(updated);
      onClose();
    }
  };

  // ── Photo upload ──────────────────────────────────────────────────────

  // Helper invocado pelo botão "+ Foto" de cada item. Faz:
  //   1. compress client-side (canvas resize → ~JPEG q85)
  //   2. PUT inspection — garante que o finding_id está persistido no
  //      backend antes do upload (UUIDs gerados client-side são aceitos
  //      via EnsureIDs no service).
  //   3. POST /findings/:id/photos com até 5 files
  //   4. anexa URLs ao state.
  const handleUpload = async (findingId: string, files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (files.length > 5) {
      toast.error("Máximo de 5 fotos por upload.");
      return;
    }

    // 1) Compressão paralela (cada uma decoda + canvas + encode JPEG)
    let compressed: File[];
    try {
      compressed = await Promise.all(
        Array.from(files).map((f) => compressImageFile(f, { maxDimensionPx: 2000, quality: 0.85 })),
      );
    } catch (err: any) {
      toast.error("Falha ao processar imagem: " + (err?.message || "erro desconhecido"));
      return;
    }

    // 2) Persiste antes do upload — garante o finding no backend e
    //    estabiliza o ID (EnsureIDs é no-op para IDs já preenchidos).
    const persisted = await persist();
    if (!persisted) return; // toast já apareceu via persist()

    // 3) Upload
    try {
      const { urls } = await inspectionService.uploadFindingPhotos(inspection.id, findingId, compressed);
      if (urls.length === 0) {
        toast.error("Nenhuma foto foi processada com sucesso.");
        return;
      }
      updateFinding(findingId, {
        photos: [...(findings.find((f) => f.id === findingId)?.photos || []), ...urls],
      });
      toast.success(
        `${urls.length} foto${urls.length === 1 ? "" : "s"} enviada${urls.length === 1 ? "" : "s"} com sucesso.`,
      );
    } catch (err: any) {
      const status = err?.response?.status;
      const msg = err?.response?.data?.message || err?.message || "Erro no upload.";
      if (status === 404) {
        toast.error("Item ou vistoria não encontrada.");
      } else if (status === 422) {
        toast.error("Nenhuma foto foi processada (formato inválido?).");
      } else {
        toast.error(msg);
      }
    }
  };

  // ── Render ────────────────────────────────────────────────────────────

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              Checklist da Vistoria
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
            </DialogTitle>
            <p className="text-caption text-muted-foreground flex items-center flex-wrap gap-x-2">
              <span>
                {inspection.type === "ENTRY" ? "Vistoria de Entrada" : inspection.type === "EXIT" ? "Vistoria de Saída" : "Vistoria Periódica"}
                {" · "}
                {inspection.inspector_name}
                {" · "}
                {new Date(inspection.scheduled_date).toLocaleDateString("pt-BR")}
              </span>
              {/* Issue #432 follow-up: indicador de autosave. Sai
                  somente quando a vistoria é editável; texto reflete o
                  último estado do save automático. */}
              {!isReadOnly && (
                <AutosaveIndicator
                  autosaving={autosaving}
                  dirty={dirty}
                  autoSavedAt={autoSavedAt}
                  error={autosaveError}
                />
              )}
            </p>
          </DialogHeader>

          {/* Scrollable body */}
          <div className="flex-1 overflow-y-auto pr-1 -mr-1 space-y-4 py-2">
            {groupedByRoom.length === 0 ? (
              <div className="text-center py-8 text-sm text-muted-foreground">
                Nenhum item no checklist ainda.{" "}
                {!isReadOnly && (
                  <button onClick={addRoom} className="text-primary underline-offset-2 hover:underline font-bold">
                    Adicionar primeiro cômodo
                  </button>
                )}
              </div>
            ) : (
              groupedByRoom.map(({ room, items }) => (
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
                  onOpenLightbox={setLightboxUrl}
                />
              ))
            )}
          </div>

          {/* Footer */}
          <DialogFooter className="gap-2 flex-col sm:flex-row pt-3 border-t border-border">
            <div className="flex-1 min-w-0 mr-auto">
              <label className="block text-micro font-bold text-muted-foreground uppercase tracking-wide mb-1">
                Observações gerais
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={isReadOnly}
                placeholder="Observações que aplicam ao laudo todo…"
                className="w-full px-3 py-1.5 text-sm bg-card border border-border rounded-lg disabled:opacity-50"
              />
            </div>
            <div className="flex items-center gap-2">
              {!isReadOnly && (
                <Button variant="outline" onClick={addRoom} className="gap-1.5">
                  <Plus className="w-4 h-4" />
                  Cômodo
                </Button>
              )}
              <Button variant="outline" onClick={onClose}>
                Fechar
              </Button>
              {!isReadOnly && (
                <>
                  <Button variant="outline" onClick={handleSave} disabled={saving || completing}>
                    {saving && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                    Salvar Rascunho
                  </Button>
                  <Button onClick={handleComplete} disabled={saving || completing} className="bg-status-ok hover:bg-status-ok/90 text-white">
                    {completing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Check className="w-4 h-4 mr-2" />}
                    Concluir Vistoria
                  </Button>
                </>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {lightboxUrl && (
        <Lightbox url={lightboxUrl} onClose={() => setLightboxUrl(null)} />
      )}
    </>
  );
}

// ─────────────────────────── RoomBlock ────────────────────────────────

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
  onOpenLightbox: (url: string) => void;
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
  onOpenLightbox,
}: RoomBlockProps) {
  // Indicador de completude do cômodo: quantos itens têm condition
  const completed = items.filter((i) => i.condition !== "").length;
  const total = items.length;
  const ok = total > 0 && completed === total;

  return (
    <section className="rounded-xl border border-border overflow-hidden">
      <header className="flex items-center justify-between px-4 py-2.5 bg-muted/40 border-b border-border">
        <button onClick={onToggle} className="flex items-center gap-2 flex-1 text-left">
          {collapsed ? (
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          )}
          <h4 className="text-sm font-bold text-foreground">{room || "(sem nome)"}</h4>
          <span
            className={clsx(
              "text-micro font-bold px-1.5 py-0.5 rounded-full tabular-nums",
              ok ? "bg-status-ok-soft text-status-ok" : "bg-muted text-muted-foreground",
            )}
          >
            {completed}/{total}
          </span>
        </button>
        {!readOnly && (
          <button
            onClick={onAddItem}
            className="text-caption font-bold text-primary hover:underline underline-offset-2 inline-flex items-center gap-1"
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
              onOpenLightbox={onOpenLightbox}
            />
          ))}
        </div>
      )}
    </section>
  );
}

// ─────────────────────────── ItemRow ──────────────────────────────────

interface ItemRowProps {
  item: FindingState;
  readOnly: boolean;
  onChange: (patch: Partial<FindingState>) => void;
  onRemove: () => void;
  onUploadPhotos: (files: FileList | null) => void | Promise<void>;
  onRemovePhoto: (url: string) => void;
  onOpenLightbox: (url: string) => void;
}

function ItemRow({ item, readOnly, onChange, onRemove, onUploadPhotos, onRemovePhoto, onOpenLightbox }: ItemRowProps) {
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
    <div className="px-4 py-3 flex flex-col gap-2">
      <div className="flex items-start gap-3">
        {/* Description (editable when not read-only) */}
        <input
          type="text"
          value={item.description}
          onChange={(e) => onChange({ description: e.target.value })}
          disabled={readOnly}
          placeholder="Descrição do item"
          className="flex-1 px-2 py-1 text-sm font-medium bg-transparent border-0 border-b border-transparent focus:border-primary focus:outline-none disabled:opacity-70"
        />

        {/* Condition dropdown */}
        <select
          value={item.condition}
          onChange={(e) => onChange({ condition: e.target.value as ConditionValue })}
          disabled={readOnly}
          className={clsx(
            "text-caption font-bold px-2 py-1 rounded border tabular-nums shrink-0",
            conditionStyle(item.condition),
          )}
        >
          <option value="">— Condição —</option>
          {CONDITION_VALUES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        {/* Remove */}
        {!readOnly && (
          <button
            onClick={onRemove}
            title="Remover item"
            className="p-1 text-muted-foreground hover:text-status-critical shrink-0"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Notes */}
      <input
        type="text"
        value={item.notes}
        onChange={(e) => onChange({ notes: e.target.value })}
        disabled={readOnly}
        placeholder="Observação (opcional)…"
        className="w-full px-2 py-1 text-caption bg-muted/30 border border-border rounded disabled:opacity-70"
      />

      {/* Photos */}
      <div className="flex flex-wrap items-center gap-2">
        {item.photos.length === 0 && readOnly && (
          <span className="text-caption text-muted-foreground inline-flex items-center gap-1">
            <ImageIcon className="w-3.5 h-3.5" /> Sem fotos
          </span>
        )}
        {item.photos.map((url, idx) => {
          // Issue #440 follow-up: usa thumbnail (320px ~50KB) na grade,
          // foto cheia (1920px ~500KB) só no lightbox. Thumb pode estar
          // ausente (legacy) ou "" (geração falhou no backend) → fallback
          // para Photos[i].
          const thumbUrl = item.thumbnails?.[idx];
          const displayUrl = thumbUrl && thumbUrl !== "" ? thumbUrl : url;
          // PhotoThumb recebe a URL de display (thumb quando disponível,
          // foto cheia como fallback) — a foto cheia para o lightbox vai
          // via closure no callback onOpen, não como prop separado.
          return (
            <PhotoThumb
              key={url}
              url={displayUrl}
              readOnly={readOnly}
              onOpen={() => onOpenLightbox(url)}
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
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-dashed border-border hover:border-primary hover:bg-primary/5 text-caption font-bold text-foreground disabled:opacity-50"
            >
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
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

// ─────────────────────────── PhotoThumb + Lightbox ────────────────────

function PhotoThumb({ url, readOnly, onOpen, onRemove }: { url: string; readOnly: boolean; onOpen: () => void; onRemove: () => void }) {
  return (
    <div className="relative group">
      <button
        type="button"
        onClick={onOpen}
        className="w-14 h-14 rounded-md overflow-hidden border border-border bg-muted block hover:opacity-90"
      >
        <img src={url} alt="" className="w-full h-full object-cover" loading="lazy" />
      </button>
      {!readOnly && (
        <button
          type="button"
          onClick={onRemove}
          title="Remover foto"
          className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-status-critical text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}

function Lightbox({ url, onClose }: { url: string; onClose: () => void }) {
  // Dialog secundário (full-screen) renderiza a foto em tamanho grande.
  // Reusa o Dialog primitive para herdar overlay + ESC-to-close.
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-5xl p-0 overflow-hidden bg-black border-0">
        <img src={url} alt="" className="w-full h-auto max-h-[85vh] object-contain bg-black" />
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────── styles ───────────────────────────────────

// AutosaveIndicator — Issue #432 follow-up. Mostra o estado do
// autosave no header do dialog para o inspetor saber se seu progresso
// está sendo persistido. 4 estados visuais distintos:
//   - autosaving=true   → spinner + "Salvando…"
//   - error != null     → status critical + texto da falha
//   - autoSavedAt != null && !dirty → ícone check + "Salvo às HH:MM"
//   - dirty=true        → ponto laranja + "Mudanças não salvas"
//   - inicial (nada)    → nada renderiza (evita ruído quando o
//     usuário acabou de abrir o dialog e ainda não tocou em nada)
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
        <CloudUpload className="w-3 h-3" /> Salvo às {autoSavedAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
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

function conditionStyle(condition: string): string {
  switch (condition) {
    case "Ótimo":
      return "bg-status-ok-soft text-status-ok border-status-ok/30";
    case "Bom":
      return "bg-status-info-soft text-status-info border-status-info/30";
    case "Regular":
      return "bg-status-warning-soft text-status-warning border-status-warning/30";
    case "Ruim":
      return "bg-status-critical-soft text-status-critical border-status-critical/30";
    case "Danificado":
      return "bg-status-critical text-white border-status-critical";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

// AlertTriangle keeps import valid in scenarios where we conditionally
// render warnings — keeping it in scope avoids tree-shake confusion when
// the dialog grows.
const _unused = AlertTriangle;
void _unused;
