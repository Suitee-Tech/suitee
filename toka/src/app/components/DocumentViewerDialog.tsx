import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, ExternalLink, RotateCcw, RotateCw, Search, ZoomIn, ZoomOut } from "lucide-react";
import { Document, Page, pdfjs } from "react-pdf";
import { Button } from "./ui/button";
import { cn } from "./ui/utils";
import { getGatewayOrigin } from "../services/api";
import { ExpandableSidePanel } from "./ExpandableSidePanel";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

type FileKind = "pdf" | "image" | "unknown";

function inferFileKind(url: string, contentType?: string | null): FileKind {
  const ct = (contentType || "").toLowerCase();
  if (ct.includes("pdf")) return "pdf";
  if (ct.startsWith("image/")) return "image";

  const clean = url.split("#")[0]?.split("?")[0] || url;
  const ext = clean.split(".").pop()?.toLowerCase();

  if (ext === "pdf") return "pdf";
  if (ext && ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "svg"].includes(ext)) return "image";
  return "unknown";
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function inferFromFilename(filename: string): FileKind {
  const clean = filename.split("#")[0]?.split("?")[0] || filename;
  const ext = clean.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return "pdf";
  if (ext && ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "svg"].includes(ext)) return "image";
  return "unknown";
}

function parseContentDispositionFilename(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const mStar = headerValue.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (mStar?.[1]) {
    try {
      return decodeURIComponent(mStar[1].trim().replace(/^"|"$/g, ""));
    } catch {
      return mStar[1].trim().replace(/^"|"$/g, "");
    }
  }
  const m = headerValue.match(/filename\s*=\s*("?)([^";]+)\1/i);
  if (m?.[2]) return m[2].trim();
  return null;
}

function inferFromMagicBytes(bytes: Uint8Array): FileKind {
  if (bytes.length >= 5) {
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) return "pdf";
  }
  if (bytes.length >= 3) {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image";
  }
  if (bytes.length >= 8) {
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return "image";
    }
  }
  if (bytes.length >= 6) {
    if (
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) &&
      bytes[5] === 0x61
    ) {
      return "image";
    }
  }
  if (bytes.length >= 12) {
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return "image";
    }
  }
  return "unknown";
}

export function DocumentViewerDialog({
  open,
  onOpenChange,
  url,
  title,
  contentType,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  url: string;
  title?: string;
  contentType?: string | null;
}) {
  const effectiveUrl = useMemo(() => {
    try {
      const u = new URL(url, window.location.origin);
      const gatewayOrigin = getGatewayOrigin();
      if (
        u.origin === gatewayOrigin &&
        u.origin !== window.location.origin &&
        gatewayOrigin === window.location.origin &&
        (u.pathname.startsWith("/uploads/") || u.pathname.startsWith("/api/") || u.pathname.startsWith("/api/v1"))
      ) {
        u.protocol = window.location.protocol;
        u.host = window.location.host;
      }
      return u.toString();
    } catch {
      return url;
    }
  }, [url]);

  const [resolvedContentType, setResolvedContentType] = useState<string | null | undefined>(contentType);
  const [kind, setKind] = useState<FileKind>(() => inferFileKind(effectiveUrl, contentType));
  const [zoom, setZoom] = useState(1);
  const [rotate, setRotate] = useState(0);

  const [numPages, setNumPages] = useState<number | null>(null);
  const [page, setPage] = useState(1);

  const [imgOffset, setImgOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; baseX: number; baseY: number } | null>(null);

  const pdfFile = useMemo(() => effectiveUrl, [effectiveUrl]);
  const pdfOptions = useMemo(() => {
    const isSupabaseObject = /\/storage\/v1\/object\//i.test(effectiveUrl);
    if (!isSupabaseObject) return undefined;
    return { disableRange: true, disableStream: true };
  }, [effectiveUrl]);

  useEffect(() => {
    if (!open) {
      setZoom(1);
      setRotate(0);
      setNumPages(null);
      setPage(1);
      setImgOffset({ x: 0, y: 0 });
      dragRef.current = null;
      setResolvedContentType(contentType);
      setKind(inferFileKind(effectiveUrl, contentType));
    }
  }, [open, contentType, effectiveUrl]);

  useEffect(() => {
    if (!open) return;
    setResolvedContentType(contentType);
    setKind(inferFileKind(effectiveUrl, contentType));
  }, [open, effectiveUrl, contentType]);

  useEffect(() => {
    if (!open) return;
    if (kind !== "unknown") return;

    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch(effectiveUrl, { method: "GET", signal: controller.signal, credentials: "omit", headers: { Range: "bytes=0-1023" } });
        if (!res.ok) return;

        const ct = res.headers.get("content-type");
        const cd = res.headers.get("content-disposition");
        const filename = parseContentDispositionFilename(cd);

        if (ct) setResolvedContentType(ct);
        const fromCt = inferFileKind(effectiveUrl, ct);
        if (fromCt !== "unknown") {
          setKind(fromCt);
          return;
        }

        if (filename) {
          const fromName = inferFromFilename(filename);
          if (fromName !== "unknown") {
            setKind(fromName);
            return;
          }
        }

        const buf = await res.arrayBuffer();
        const bytes = new Uint8Array(buf.slice(0, 64));
        const fromMagic = inferFromMagicBytes(bytes);
        if (fromMagic !== "unknown") {
          setKind(fromMagic);
          return;
        }
      } catch {
      }
    })();

    return () => controller.abort();
  }, [open, kind, effectiveUrl]);

  const zoomIn = useCallback(() => setZoom((z) => clamp(Number((z * 1.15).toFixed(4)), 0.25, 6)), []);
  const zoomOut = useCallback(() => setZoom((z) => clamp(Number((z / 1.15).toFixed(4)), 0.25, 6)), []);
  const resetView = useCallback(() => {
    setZoom(1);
    setRotate(0);
    setImgOffset({ x: 0, y: 0 });
  }, []);
  const rotateLeft = useCallback(() => setRotate((r) => (r - 90 + 360) % 360), []);
  const rotateRight = useCallback(() => setRotate((r) => (r + 90) % 360), []);

  const canPrev = page > 1;
  const canNext = numPages ? page < numPages : false;

  const goPrev = useCallback(() => setPage((p) => Math.max(1, p - 1)), []);
  const goNext = useCallback(() => setPage((p) => (numPages ? Math.min(numPages, p + 1) : p + 1)), [numPages]);

  const handleWheelZoom = useCallback(
    (e: React.WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const direction = e.deltaY > 0 ? "out" : "in";
      if (direction === "in") zoomIn();
      else zoomOut();
    },
    [zoomIn, zoomOut]
  );

  const handleImgPointerDown = useCallback((e: React.PointerEvent) => {
    if (kind !== "image") return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { active: true, startX: e.clientX, startY: e.clientY, baseX: imgOffset.x, baseY: imgOffset.y };
  }, [kind, imgOffset.x, imgOffset.y]);

  const handleImgPointerMove = useCallback((e: React.PointerEvent) => {
    const st = dragRef.current;
    if (!st?.active) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    setImgOffset({ x: st.baseX + dx, y: st.baseY + dy });
  }, []);

  const handleImgPointerUp = useCallback((e: React.PointerEvent) => {
    const st = dragRef.current;
    if (!st?.active) return;
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    dragRef.current = null;
  }, []);

  return (
    <ExpandableSidePanel
      open={open}
      onClose={() => onOpenChange(false)}
      defaultSize="3xl"
      expandedSize="full"
      renderHeader={({ expandButton, closeButton }) => (
        <div className="px-6 pt-6 pb-4 border-b border-border bg-card">
          <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <div className="text-base font-bold text-foreground truncate">{title || "Documento"}</div>
              <div className="text-xs text-muted-foreground truncate">{resolvedContentType || ""}</div>
            </div>
            <div className="flex items-center gap-1">
              {kind === "pdf" && (
                <>
                  <Button variant="ghost" size="icon" onClick={goPrev} disabled={!canPrev} aria-label="Página anterior">
                    <ChevronLeft />
                  </Button>
                  <div className="text-xs font-medium tabular-nums text-muted-foreground px-2">
                    {numPages ? `${page} / ${numPages}` : `${page}`}
                  </div>
                  <Button variant="ghost" size="icon" onClick={goNext} disabled={!canNext} aria-label="Próxima página">
                    <ChevronRight />
                  </Button>
                  <div className="w-px h-6 bg-border mx-1" />
                </>
              )}
              <Button variant="ghost" size="icon" onClick={zoomOut} aria-label="Diminuir zoom">
                <ZoomOut />
              </Button>
              <div className="text-xs font-medium tabular-nums text-muted-foreground w-14 text-center">{Math.round(zoom * 100)}%</div>
              <Button variant="ghost" size="icon" onClick={zoomIn} aria-label="Aumentar zoom">
                <ZoomIn />
              </Button>
              <div className="w-px h-6 bg-border mx-1" />
              <Button variant="ghost" size="icon" onClick={rotateLeft} aria-label="Girar à esquerda">
                <RotateCcw />
              </Button>
              <Button variant="ghost" size="icon" onClick={rotateRight} aria-label="Girar à direita">
                <RotateCw />
              </Button>
              <Button variant="ghost" size="icon" onClick={resetView} aria-label="Resetar visualização">
                <Search />
              </Button>
              <div className="w-px h-6 bg-border mx-1" />
              <Button variant="ghost" size="icon" asChild aria-label="Abrir em nova aba">
                <a href={effectiveUrl} target="_blank" rel="noreferrer">
                  <ExternalLink />
                </a>
              </Button>
              <Button variant="ghost" size="icon" asChild aria-label="Baixar arquivo">
                <a href={effectiveUrl} target="_blank" rel="noreferrer">
                  <Download />
                </a>
              </Button>
              <div className="ml-2 flex items-center gap-2">
                {expandButton}
                {closeButton}
              </div>
            </div>
          </div>
        </div>
      )}
    >
      <div className="flex-1 bg-muted/30 overflow-hidden">
        {kind === "pdf" && (
          <div className="h-full w-full overflow-auto" onWheel={handleWheelZoom}>
            <div className="min-h-full w-full flex justify-center px-4 py-6">
              <Document
                file={pdfFile}
                options={pdfOptions}
                onLoadSuccess={(info) => {
                  setNumPages(info.numPages);
                  setPage((p) => clamp(p, 1, info.numPages));
                }}
                loading={<div className="text-sm text-muted-foreground">Carregando PDF…</div>}
                error={<div className="text-sm text-destructive">Não foi possível carregar o PDF.</div>}
              >
                <Page pageNumber={page} scale={zoom} rotate={rotate} renderAnnotationLayer={false} renderTextLayer={false} />
              </Document>
            </div>
          </div>
        )}

        {kind === "image" && (
          <div
            className={cn("h-full w-full overflow-hidden flex items-center justify-center", zoom > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-default")}
            onWheel={handleWheelZoom}
            onPointerDown={handleImgPointerDown}
            onPointerMove={handleImgPointerMove}
            onPointerUp={handleImgPointerUp}
          >
            <img
              src={effectiveUrl}
              alt={title || "Documento"}
              draggable={false}
              style={{
                transform: `translate(${imgOffset.x}px, ${imgOffset.y}px) scale(${zoom}) rotate(${rotate}deg)`,
                transformOrigin: "center center",
                maxWidth: "85%",
                maxHeight: "85%",
                userSelect: "none",
                pointerEvents: "none",
              }}
            />
          </div>
        )}

        {kind === "unknown" && (
          <div className="h-full w-full flex flex-col items-center justify-center gap-3 px-6 text-center">
            <div className="text-sm text-muted-foreground">Não foi possível exibir este arquivo dentro do sistema.</div>
            <div className="text-xs text-muted-foreground">Tipo detectado: {resolvedContentType || "desconhecido"}</div>
            <div className="flex items-center gap-2">
              <Button asChild>
                <a href={effectiveUrl} target="_blank" rel="noreferrer">
                  Abrir em nova aba
                </a>
              </Button>
              <Button variant="outline" asChild>
                <a href={effectiveUrl} target="_blank" rel="noreferrer">
                  Baixar
                </a>
              </Button>
            </div>
          </div>
        )}
      </div>
    </ExpandableSidePanel>
  );
}
