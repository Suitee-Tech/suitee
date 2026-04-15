import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, ExternalLink, Maximize2, Minimize2, RotateCcw, RotateCw, Search, ZoomIn, ZoomOut } from "lucide-react";
import { Document, Page, pdfjs } from "react-pdf";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { cn } from "./ui/utils";
import { getGatewayOrigin } from "../services/api";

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
        (u.pathname.startsWith("/uploads/") || u.pathname.startsWith("/api/"))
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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rotate, setRotate] = useState(0);

  const [numPages, setNumPages] = useState<number | null>(null);
  const [page, setPage] = useState(1);

  const [imgOffset, setImgOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; baseX: number; baseY: number } | null>(null);

  useEffect(() => {
    if (!open) {
      setIsFullscreen(false);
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
        const res = await fetch(effectiveUrl, {
          method: "HEAD",
          signal: controller.signal,
          credentials: "include",
        });
        if (!res.ok) return;
        const ct = res.headers.get("content-type");
        if (!ct) return;
        setResolvedContentType(ct);
        const nextKind = inferFileKind(effectiveUrl, ct);
        if (nextKind !== "unknown") setKind(nextKind);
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

  const dialogClassName = cn(
    "p-0 overflow-hidden",
    isFullscreen
      ? "w-[calc(100vw-2rem)] max-w-none h-[calc(100vh-2rem)] max-h-none"
      : "w-[min(1100px,calc(100vw-2rem))] max-w-none h-[min(820px,calc(100vh-2rem))] max-h-none"
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={dialogClassName}>
        <div className="flex flex-col h-full">
          <DialogHeader className="px-5 pt-5 pb-3 border-b border-border">
            <div className="flex items-center gap-3">
              <DialogTitle className="flex-1 min-w-0 truncate">{title || "Documento"}</DialogTitle>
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
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsFullscreen((v) => !v)}
                  aria-label={isFullscreen ? "Sair da tela cheia" : "Tela cheia"}
                >
                  {isFullscreen ? <Minimize2 /> : <Maximize2 />}
                </Button>
              </div>
            </div>
          </DialogHeader>

          <div className="flex-1 bg-muted/30 overflow-hidden">
            {kind === "pdf" && (
              <div className="h-full w-full overflow-auto" onWheel={handleWheelZoom}>
                <div className="min-h-full w-full flex justify-center px-4 py-6">
                  <Document
                    file={effectiveUrl}
                    onLoadSuccess={(info) => {
                      setNumPages(info.numPages);
                      setPage((p) => clamp(p, 1, info.numPages));
                    }}
                    loading={<div className="text-sm text-muted-foreground">Carregando PDF…</div>}
                    error={<div className="text-sm text-destructive">Não foi possível carregar o PDF.</div>}
                  >
                    <Page
                      pageNumber={page}
                      scale={zoom}
                      rotate={rotate}
                      renderAnnotationLayer={false}
                      renderTextLayer={false}
                    />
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
                <div className="text-sm text-muted-foreground">
                  Não foi possível exibir este arquivo dentro do sistema.
                </div>
                <div className="text-xs text-muted-foreground">
                  Tipo detectado: {resolvedContentType || "desconhecido"}
                </div>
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
