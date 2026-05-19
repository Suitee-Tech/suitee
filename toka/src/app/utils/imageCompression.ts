// imageCompression.ts — Resize de imagens client-side antes do upload
// para a vistoria (issue #433). Reduz tráfego (uploads no campo de
// vistoria geralmente via 4G) e o backend re-comprime para o padrão
// final (1920px / JPEG q85, ver pkg/storage/image.go).
//
// Estratégia: HTMLImageElement + Canvas para o resize, OffscreenCanvas
// quando disponível (Workers-friendly). EXIF é preservado APENAS se o
// browser nativamente preservar — nosso passo de canvas não tem como
// re-anexar metadados. Para vistoria isso é OK: a Meta de geo-localização
// vem do GPS do app (separadamente) e o timestamp do canal vai na
// resposta do backend.

/**
 * Opções do resize. Defaults vão ao encontro do que o backend espera:
 *   - maxDimension: 2000px (margem sobre o resize de 1920px do servidor)
 *   - quality: 0.85 (JPEG quality 85, casando com DefaultPhotoOptions)
 */
export interface CompressionOptions {
  maxDimensionPx?: number;
  quality?: number; // 0..1
  /**
   * Se true, mantém o formato original (PNG→PNG, JPEG→JPEG). Útil quando
   * o caller quer preservar transparência de PNG. Default: false (sempre
   * exporta JPEG, mais compacto).
   */
  preserveType?: boolean;
}

const DEFAULTS: Required<CompressionOptions> = {
  maxDimensionPx: 2000,
  quality: 0.85,
  preserveType: false,
};

/**
 * Comprime um File de imagem. Se a imagem já cabe em maxDimensionPx
 * (ambas dimensões), retorna o original sem re-encodar (preserva EXIF).
 *
 * Falha quando:
 *   - File.type não bate em image/* (jpeg, png, webp, etc.)
 *   - HTMLImageElement não consegue decodificar (corrompido)
 *   - Canvas.toBlob falha no encode
 */
export async function compressImageFile(
  file: File,
  options: CompressionOptions = {},
): Promise<File> {
  const opts = { ...DEFAULTS, ...options };

  if (!file.type.startsWith("image/")) {
    throw new Error(`Not an image: ${file.type}`);
  }

  const url = URL.createObjectURL(file);
  let img: HTMLImageElement;
  try {
    img = await loadImageElement(url);
  } finally {
    URL.revokeObjectURL(url);
  }

  // Short-circuit: imagem já é pequena → devolve o File original
  // (preserva EXIF, sem custo de CPU).
  if (img.naturalWidth <= opts.maxDimensionPx && img.naturalHeight <= opts.maxDimensionPx) {
    return file;
  }

  // Calcula a dimensão alvo preservando aspect ratio.
  let targetW: number, targetH: number;
  if (img.naturalWidth >= img.naturalHeight) {
    targetW = opts.maxDimensionPx;
    targetH = Math.round(img.naturalHeight * (opts.maxDimensionPx / img.naturalWidth));
  } else {
    targetH = opts.maxDimensionPx;
    targetW = Math.round(img.naturalWidth * (opts.maxDimensionPx / img.naturalHeight));
  }

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2d canvas context unavailable");
  }
  // imageSmoothingQuality=high consume mais CPU mas dá qualidade visual
  // próxima ao CatmullRom do backend. Sem isso, browsers usam bilinear
  // que faz fotos de vistoria parecerem desfocadas.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const mime = opts.preserveType ? file.type : "image/jpeg";
  const blob = await canvasToBlob(canvas, mime, opts.quality);
  if (!blob) {
    throw new Error("canvas.toBlob returned null");
  }

  // Renomeia com a nova extensão quando trocamos pra JPEG.
  const newName = opts.preserveType
    ? file.name
    : file.name.replace(/\.[a-z0-9]+$/i, "") + ".jpg";
  return new File([blob], newName, { type: mime, lastModified: Date.now() });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to decode image"));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), mime, quality);
  });
}
