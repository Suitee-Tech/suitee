import { useEffect, useMemo, useRef, useState } from "react";
import { useFieldArray } from "react-hook-form";
import { ArrowDown, ArrowUp, Plus, Trash2, UploadCloud } from "lucide-react";
import { getImgproxyUrl } from "../services/imgproxy";
import { toGatewayUrl } from "../services/api";
import { detectVideoPlatform } from "../services/video-platform";

type Props = {
  control: any;
  register: any;
  watch: any;
  setValue: any;
  getValues: any;
  propertyId?: string;
  onAddPendingFile: (pendingId: string, file: File) => void;
  onRemovePendingFile: (pendingId: string) => void;
  onMarkDeleteFilename: (filename: string) => void;
};

const newPendingId = () => {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? (crypto as any).randomUUID()
      : Math.random().toString(36).slice(2);
  return `pending:${id}`;
};

export function PropertyMediaSection({
  control,
  register,
  watch,
  setValue,
  getValues,
  propertyId,
  onAddPendingFile,
  onRemovePendingFile,
  onMarkDeleteFilename,
}: Props) {
  const {
    fields: imageFields,
    append: appendImage,
    remove: removeImage,
    move: moveImage,
  } = useFieldArray({
    control,
    name: "images",
  });

  const {
    fields: videoFields,
    append: appendVideo,
    remove: removeVideo,
    move: moveVideo,
  } = useFieldArray({
    control,
    name: "videos",
  });

  const images = watch("images") || [];
  const videos = watch("videos") || [];
  const [externalImageUrl, setExternalImageUrl] = useState("");

  // Ciclo de vida dos blob URLs de preview: criados aqui, revogados apenas
  // quando o item é removido DE VERDADE (ou no desmonte do form). Um blob
  // revogado antes do item sair da tela — ou nunca revogado até um reload —
  // gera ERR_FILE_NOT_FOUND intermitente no <img>.
  const liveBlobsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const live = liveBlobsRef.current;
    return () => {
      live.forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch {
          /* noop */
        }
      });
      live.clear();
    };
  }, []);

  const firstImageUrl = images[0]?.url;

  useEffect(() => {
    if (!firstImageUrl) return;
    if (getValues("image") === firstImageUrl) return;
    setValue("image", firstImageUrl, { shouldDirty: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstImageUrl, setValue]);

  const isNew = !propertyId;

  const renderUrl = (raw: string) => {
    if (!raw) return raw;
    if (raw.startsWith("blob:")) {
      // Blob revogado/inexistente não pode virar src (ERR_FILE_NOT_FOUND).
      return liveBlobsRef.current.has(raw) ? raw : "";
    }
    if (raw.startsWith("data:")) return raw;
    return getImgproxyUrl(toGatewayUrl(raw), { width: 900, height: 600 });
  };

  const onSelectFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (const f of Array.from(files)) {
      const pendingId = newPendingId();
      onAddPendingFile(pendingId, f);
      const url = URL.createObjectURL(f);
      liveBlobsRef.current.add(url);
      appendImage({ url, order: images.length, filename: pendingId });
    }
  };

  const onAddExternalUrl = () => {
    const url = externalImageUrl.trim();
    if (!url) return;
    appendImage({ url, order: images.length });
    setExternalImageUrl("");
  };

  const onRemoveImage = (idx: number) => {
    const current = images[idx];
    if (current?.filename && typeof current.filename === "string") {
      if (current.filename.startsWith("pending:")) onRemovePendingFile(current.filename);
      else onMarkDeleteFilename(current.filename);
    }
    // Revoga o blob DEPOIS de remover o campo — o <img> some no mesmo
    // render, sem janela em que a URL já revogada ainda é referenciada.
    removeImage(idx);
    if (current?.url?.startsWith("blob:")) {
      liveBlobsRef.current.delete(current.url);
      try {
        URL.revokeObjectURL(current.url);
      } catch {
        /* noop */
      }
    }
  };

  const videoPlatforms = useMemo(() => ["youtube", "vimeo", "other"], []);

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-sm font-bold text-foreground">Mídia</label>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-medium cursor-pointer hover:bg-muted bg-card border-border text-foreground">
              <UploadCloud className="w-4 h-4" />
              Upload
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={(e) => onSelectFiles(e.target.files)}
              />
            </label>
          </div>
        </div>

        {isNew && (
          <div className="text-xs text-muted-foreground">
            As imagens novas serão enviadas quando você criar o imóvel.
          </div>
        )}

        <div className="flex gap-2">
          <input
            value={externalImageUrl}
            onChange={(e) => setExternalImageUrl(e.target.value)}
            className="flex-1 bg-muted border border-border text-foreground text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
            placeholder="Adicionar URL externa de imagem"
          />
          <button
            type="button"
            onClick={onAddExternalUrl}
            className="px-4 py-3 bg-card border border-border text-foreground text-sm font-medium rounded-xl hover:bg-muted transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {imageFields.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {imageFields.map((f, idx) => {
              const item = images[idx] || {};
              const src = renderUrl(item.url);
              return (
                <div key={f.id} className="border border-border bg-card rounded-2xl overflow-hidden">
                  <div className="aspect-[16/10] bg-muted">
                    {src ? <img src={src} className="w-full h-full object-cover" /> : null}
                  </div>
                  <div className="p-3 space-y-2">
                    <input
                      {...register(`images.${idx}.description`)}
                      className="w-full bg-muted border border-border text-foreground text-sm rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                      placeholder="Descrição (opcional)"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveImage(idx, idx - 1)}
                          className="p-2 bg-card border border-border text-foreground rounded-lg disabled:opacity-50"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === imageFields.length - 1}
                          onClick={() => moveImage(idx, idx + 1)}
                          className="p-2 bg-card border border-border text-foreground rounded-lg disabled:opacity-50"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveImage(idx)}
                        className="p-2 bg-card border border-border text-status-critical rounded-lg hover:bg-status-critical-soft"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-sm font-bold text-foreground">Vídeos</label>
          <button
            type="button"
            onClick={() => appendVideo({ url: "", platform: "youtube" })}
            className="text-xs flex items-center gap-1 text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 font-medium"
          >
            <Plus className="w-3 h-3" /> Adicionar
          </button>
        </div>

        {videoFields.length > 0 && (
          <div className="space-y-3">
            {videoFields.map((f, idx) => (
              <div key={f.id} className="flex gap-2 items-start">
                <div className="flex-1 space-y-2">
                  <input
                    {...register(`videos.${idx}.url`, {
                      onChange: (e: any) => {
                        const platform = detectVideoPlatform(e.target.value || "");
                        setValue(`videos.${idx}.platform`, platform, { shouldDirty: true });
                      },
                    })}
                    className="w-full bg-muted border border-border text-foreground text-sm rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                    placeholder="URL do vídeo (YouTube, Vimeo...)"
                  />
                  <div className="flex gap-2">
                    <select
                      {...register(`videos.${idx}.platform`)}
                      className="bg-muted border border-border text-foreground text-sm rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all font-medium"
                    >
                      {videoPlatforms.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-1 ml-auto">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveVideo(idx, idx - 1)}
                        className="p-2 bg-card border border-border text-foreground rounded-lg disabled:opacity-50"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === videoFields.length - 1}
                        onClick={() => moveVideo(idx, idx + 1)}
                        className="p-2 bg-card border border-border text-foreground rounded-lg disabled:opacity-50"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeVideo(idx)}
                      className="p-2 bg-card border border-border text-status-critical rounded-lg hover:bg-status-critical-soft"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {videos.length === 0 ? (
          <div className="text-xs text-muted-foreground">Nenhum vídeo adicionado.</div>
        ) : null}
      </div>
    </div>
  );
}
