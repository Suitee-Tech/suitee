import { useEffect, useState } from "react";
import { useFieldArray, type Control, type UseFormRegister, type UseFormSetValue, type UseFormWatch } from "react-hook-form";
import { ArrowDown, ArrowUp, Plus, Trash2, UploadCloud } from "lucide-react";
import { getImgproxyUrl } from "../services/imgproxy";
import { toGatewayUrl } from "../services/api";

/**
 * Phase 8.2 — DeferredMediaSection
 *
 * Variante de `PropertyMediaSection` que NÃO exige `propertyId`. Usado no
 * CaptacaoWizard quando o imóvel ainda não foi criado (modo "novo"): o
 * usuário escolhe arquivos no input, eles são guardados em-memória no
 * estado do form (campo `images: { url, pending_file?, description? }[]`)
 * e o upload acontece **depois** que o wizard submete e recebe o
 * `property.id` do agregador.
 *
 * Diferenças em relação a `PropertyMediaSection`:
 * - Sem dependência de propertyId — o upload é deferido.
 * - Não chama `propertyService.uploadImage` aqui — só popula o array.
 * - Sem suporte a vídeos (escopo é só wizard de captação).
 *
 * O parent (wizard) é responsável por iterar `images.filter(i => i.pending_file)`
 * após o submit do POST /captacao e fazer os uploads em paralelo.
 */

type DeferredImage = {
  url?: string;          // URL externa OU blob:URL temporária para preview
  pending_file?: File;   // se presente, faz upload pós-submit
  description?: string;
};

// Loose form-shape — wizard's full schema is more strict but para este
// componente só precisamos saber que o campo `images` é um array.
type FormShape = { images?: DeferredImage[] } & Record<string, unknown>;

type Props = {
  control: Control<any>;
  register: UseFormRegister<any>;
  watch: UseFormWatch<any>;
  setValue: UseFormSetValue<any>;
  /** Field name dentro do form pai (default: "images") */
  name?: string;
};

export function DeferredMediaSection({
  control,
  register,
  watch,
  setValue,
  name = "images",
}: Props) {
  const { fields, append, remove, move } = useFieldArray({
    control,
    name: name as any,
  });

  const images = (watch(name as any) || []) as DeferredImage[];
  const [externalUrl, setExternalUrl] = useState("");

  // Revoke blob URLs on unmount so the browser can free memory.
  useEffect(() => {
    return () => {
      for (const img of images) {
        if (img.url?.startsWith("blob:") && img.pending_file) {
          URL.revokeObjectURL(img.url);
        }
      }
    };
    // intentional: only on unmount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderUrl = (raw?: string) => {
    if (!raw) return "";
    if (raw.startsWith("blob:") || raw.startsWith("data:")) return raw;
    return getImgproxyUrl(toGatewayUrl(raw), { width: 900, height: 600 });
  };

  const onSelectFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (const f of Array.from(files)) {
      const blob = URL.createObjectURL(f);
      append({ url: blob, pending_file: f, description: "" });
    }
  };

  const onAddExternalUrl = () => {
    const url = externalUrl.trim();
    if (!url) return;
    append({ url, description: "" });
    setExternalUrl("");
  };

  const onRemove = (idx: number) => {
    const current = images[idx];
    if (current?.url?.startsWith("blob:") && current.pending_file) {
      URL.revokeObjectURL(current.url);
    }
    remove(idx);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <label className="text-sm font-bold text-foreground">Mídia (opcional)</label>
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

      <p className="text-xs text-muted-foreground">
        Adicione fotos do imóvel agora ou pule e adicione depois em PropertyDetails.
        Aceitamos arquivos (JPEG/PNG/WebP até 10MB) e URLs externas.
      </p>

      {/* URL externa */}
      <div className="flex gap-2">
        <input
          type="url"
          value={externalUrl}
          onChange={(e) => setExternalUrl(e.target.value)}
          className="flex-1 px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none"
          placeholder="https://… (URL externa)"
        />
        <button
          type="button"
          onClick={onAddExternalUrl}
          disabled={!externalUrl.trim()}
          className="px-4 py-2.5 bg-card border border-border text-foreground text-sm font-medium rounded-lg hover:bg-muted transition-colors disabled:opacity-50"
          title="Adicionar URL"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* Galeria */}
      {fields.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {fields.map((f, idx) => {
            const item = images[idx] || {};
            const src = renderUrl(item.url);
            const isPending = Boolean(item.pending_file);
            return (
              <div key={f.id} className="border border-border bg-card rounded-xl overflow-hidden">
                <div className="aspect-[16/10] bg-muted relative">
                  {src ? <img src={src} alt="" className="w-full h-full object-cover" /> : null}
                  {isPending && (
                    <span className="absolute top-2 left-2 text-[10px] font-bold uppercase tracking-wider bg-primary-600 text-white px-2 py-0.5 rounded-full">
                      Pendente
                    </span>
                  )}
                </div>
                <div className="p-3 space-y-2">
                  <input
                    {...register(`${name}.${idx}.description` as any)}
                    type="text"
                    placeholder="Descrição (opcional)"
                    className="w-full px-3 py-2 rounded-lg border border-border bg-card text-xs focus:ring-2 focus:ring-primary/30 focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => move(idx, idx - 1)}
                        className="p-1.5 bg-muted border border-border rounded-md text-foreground hover:bg-muted/80 disabled:opacity-40"
                        title="Mover para cima"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === fields.length - 1}
                        onClick={() => move(idx, idx + 1)}
                        className="p-1.5 bg-muted border border-border rounded-md text-foreground hover:bg-muted/80 disabled:opacity-40"
                        title="Mover para baixo"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemove(idx)}
                      className="p-1.5 text-status-critical hover:bg-status-critical-soft rounded-md transition-colors"
                      title="Remover"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border-2 border-dashed border-border bg-muted/30 p-6 text-center">
          <UploadCloud className="w-6 h-6 text-muted-foreground mx-auto mb-2" />
          <p className="text-sm text-muted-foreground">
            Nenhuma imagem adicionada. Use Upload ou cole uma URL acima.
          </p>
        </div>
      )}
    </div>
  );
}
