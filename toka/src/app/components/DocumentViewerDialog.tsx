import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Keyboard,
  Maximize,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "./ui/button";
import { cn } from "./ui/utils";
import { getGatewayOrigin } from "../services/api";
import { ExpandableSidePanel } from "./ExpandableSidePanel";
import { useAuth } from "../context/AuthContext";
import {
  DocumentErrorState,
  DocumentUnsupportedState,
  ImageDocumentSkeleton,
  PdfPageSkeleton,
} from "./DocumentViewerStates";

type ReactPdfModule = typeof import("react-pdf");

let reactPdfWorkerConfigured = false;

function useReactPdf(enabled: boolean) {
  const [mod, setMod] = useState<ReactPdfModule | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled || mod || failed) return;
    let cancelled = false;
    import("react-pdf")
      .then((m) => {
        if (!reactPdfWorkerConfigured) {
          m.pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
          reactPdfWorkerConfigured = true;
        }
        if (!cancelled) setMod(m);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, mod, failed]);

  return { mod, failed };
}

function useSuperDocEditor(enabled: boolean) {
  const [superDoc, setSuperDoc] = useState<{
    Editor: React.ElementType;
  } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const Editor = superDoc?.Editor;
    if (!enabled || Editor || failed) return;
    let cancelled = false;
    (async () => {
      try {
        await import("@superdoc-dev/react/style.css");
        const m = await import("@superdoc-dev/react");
        if (!cancelled) setSuperDoc({ Editor: m.SuperDocEditor as unknown as React.ElementType });
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, superDoc, failed]);

  return { Editor: superDoc?.Editor ?? null, failed };
}

type FileKind = "pdf" | "image" | "docx" | "unknown";

function inferFileKind(url: string, contentType?: string | null): FileKind {
  const ct = (contentType || "").toLowerCase();
  if (ct.includes("pdf")) return "pdf";
  if (ct.startsWith("image/")) return "image";
  if (
    ct.includes("wordprocessingml") ||
    ct === "application/msword" ||
    ct.includes("officedocument")
  ) {
    return "docx";
  }

  const clean = url.split("#")[0]?.split("?")[0] || url;
  const ext = clean.split(".").pop()?.toLowerCase();

  if (ext === "pdf") return "pdf";
  if (ext === "docx" || ext === "doc") return "docx";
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
  if (ext === "docx" || ext === "doc") return "docx";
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

interface DocumentViewerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  url: string;
  title?: string;
  contentType?: string | null;
}

export function DocumentViewerDialog({ open, onOpenChange, url, title, contentType }: DocumentViewerDialogProps) {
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
  const initialKind = inferFileKind(effectiveUrl, contentType);
  const [kind, setKind] = useState<FileKind>(initialKind);
  // While `kind` is still "unknown" we may need a Range probe to determine the
  // file type. During that window we must NOT render the unsupported state —
  // otherwise users see a flash of "Pré-visualização indisponível" for every
  // document with a URL that lacks an extension or content-type. `detecting`
  // is true on mount when we don't yet know the kind, and flips to false
  // after the probe completes (success or failure).
  const [detecting, setDetecting] = useState<boolean>(initialKind === "unknown");
  const [zoom, setZoom] = useState(1);
  const [rotate, setRotate] = useState(0);

  const [numPages, setNumPages] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  // Refs for each rendered <Page> wrapper, populated by callback ref.
  // Index is page number minus 1 — matches the loop in PdfBody. We
  // keep them on a `useRef` instead of state so re-rendering doesn't
  // tear down the IntersectionObserver every time the active page
  // updates.
  const pdfPageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const pdfScrollerRef = useRef<HTMLDivElement | null>(null);

  const [imgOffset, setImgOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; baseX: number; baseY: number } | null>(null);

  const [pdfErrored, setPdfErrored] = useState(false);
  const [imgErrored, setImgErrored] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [pdfLoaded, setPdfLoaded] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const { mod: reactPdf, failed: reactPdfFailed } = useReactPdf(open && kind === "pdf");
  const PdfDocument = reactPdf?.Document;
  const PdfPage = reactPdf?.Page;

  const pdfFile = useMemo(() => `${effectiveUrl}${effectiveUrl.includes("?") ? "&" : "?"}__retry=${retryNonce}`, [effectiveUrl, retryNonce]);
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
      const reset = inferFileKind(effectiveUrl, contentType);
      setKind(reset);
      setDetecting(reset === "unknown");
      setPdfErrored(false);
      setImgErrored(false);
      setImgLoaded(false);
      setPdfLoaded(false);
      setShortcutsOpen(false);
    }
  }, [open, contentType, effectiveUrl]);

  useEffect(() => {
    if (!open) return;
    setResolvedContentType(contentType);
    const next = inferFileKind(effectiveUrl, contentType);
    setKind(next);
    setDetecting(next === "unknown");
  }, [open, effectiveUrl, contentType]);

  useEffect(() => {
    if (!open) return;
    if (kind !== "unknown") return;

    const controller = new AbortController();
    let cancelled = false;
    setDetecting(true);
    (async () => {
      try {
        const res = await fetch(effectiveUrl, {
          method: "GET",
          signal: controller.signal,
          credentials: "omit",
          headers: { Range: "bytes=0-1023" },
        });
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
      } finally {
        // Only flip detecting off once the probe finishes. If the effect was
        // cancelled (cleanup), the next run resets detecting itself.
        if (!cancelled) setDetecting(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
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

  // Scroll a specific page into the viewport. Used by the toolbar
  // prev/next buttons and the keyboard shortcuts — with continuous
  // scroll, "next page" means "scroll so the next page is at the top"
  // rather than swapping the rendered element. `block: "start"` keeps
  // the page anchored at the top so subsequent scroll input from the
  // user picks up naturally from the start of the new page.
  const scrollToPage = useCallback((target: number) => {
    if (target < 1) return;
    const el = pdfPageRefs.current[target - 1];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  const goPrev = useCallback(() => {
    setPage((p) => {
      const next = Math.max(1, p - 1);
      scrollToPage(next);
      return next;
    });
  }, [scrollToPage]);
  const goNext = useCallback(() => {
    setPage((p) => {
      const next = numPages ? Math.min(numPages, p + 1) : p + 1;
      scrollToPage(next);
      return next;
    });
  }, [numPages, scrollToPage]);

  const retry = useCallback(() => {
    setPdfErrored(false);
    setImgErrored(false);
    setImgLoaded(false);
    setPdfLoaded(false);
    setRetryNonce((n) => n + 1);
  }, []);

  // Keyboard shortcuts: arrows for paging, +/- for zoom, 0 for reset, ?/h for help.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      switch (e.key) {
        case "ArrowLeft":
        case "PageUp":
          if (kind === "pdf" && canPrev) {
            e.preventDefault();
            goPrev();
          }
          break;
        case "ArrowRight":
        case "PageDown":
          if (kind === "pdf" && canNext) {
            e.preventDefault();
            goNext();
          }
          break;
        case "+":
        case "=":
          e.preventDefault();
          zoomIn();
          break;
        case "-":
        case "_":
          e.preventDefault();
          zoomOut();
          break;
        case "0":
          e.preventDefault();
          resetView();
          break;
        case "?":
        case "h":
        case "H":
          setShortcutsOpen((s) => !s);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, kind, canPrev, canNext, goPrev, goNext, zoomIn, zoomOut, resetView]);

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

  // Track which page is currently the "active" one in the continuous
  // scroller — drives the "X / N" counter in the toolbar. We pick the
  // page whose top edge is closest to the top of the viewport that
  // has crossed into view, which matches how Acrobat / Chrome's
  // built-in PDF viewer behave. Using `rootMargin: -45% 0px -45% 0px`
  // narrows the intersection band to the vertical center so the
  // counter doesn't flicker between two pages that are both partially
  // visible.
  useEffect(() => {
    if (!open || kind !== "pdf" || !pdfLoaded || !numPages) return;
    const root = pdfScrollerRef.current;
    if (!root) return;

    // Observed pages currently inside the band; we resolve to the
    // lowest-numbered one on each update so the counter advances
    // monotonically as the user scrolls down.
    const inBand = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const idxAttr = entry.target.getAttribute("data-page-index");
          if (idxAttr === null) continue;
          const idx = Number(idxAttr);
          if (Number.isNaN(idx)) continue;
          if (entry.isIntersecting) {
            inBand.add(idx);
          } else {
            inBand.delete(idx);
          }
        }
        if (inBand.size === 0) return;
        let smallest = Number.POSITIVE_INFINITY;
        for (const i of inBand) {
          if (i < smallest) smallest = i;
        }
        if (smallest !== Number.POSITIVE_INFINITY) {
          // smallest is 0-indexed; UI uses 1-indexed.
          setPage(smallest + 1);
        }
      },
      {
        root,
        rootMargin: "-45% 0px -45% 0px",
        threshold: 0,
      },
    );

    for (const el of pdfPageRefs.current) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [open, kind, pdfLoaded, numPages]);

  const handleImgPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (kind !== "image") return;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      dragRef.current = { active: true, startX: e.clientX, startY: e.clientY, baseX: imgOffset.x, baseY: imgOffset.y };
    },
    [kind, imgOffset.x, imgOffset.y]
  );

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
        <div className="px-6 pt-5 pb-4 border-b border-border bg-card">
          <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-base font-bold text-foreground truncate">{title || "Documento"}</p>
              <p className="text-xs text-muted-foreground truncate">{resolvedContentType || "—"}</p>
            </div>
            <div className="flex items-center gap-1.5">
              {expandButton}
              {closeButton}
            </div>
          </div>

          {/* Toolbar — grouped by function (navigate | view | export). */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {kind === "pdf" && (
              <ToolbarGroup label="Navegação">
                <Button variant="ghost" size="icon" onClick={goPrev} disabled={!canPrev} aria-label="Página anterior" title="Página anterior (←)">
                  <ChevronLeft />
                </Button>
                <span className="text-xs font-medium tabular-nums text-muted-foreground px-2 select-none">
                  {numPages ? `${page} / ${numPages}` : `${page}`}
                </span>
                <Button variant="ghost" size="icon" onClick={goNext} disabled={!canNext} aria-label="Próxima página" title="Próxima página (→)">
                  <ChevronRight />
                </Button>
              </ToolbarGroup>
            )}

            {kind !== "docx" && (
              <ToolbarGroup label="Visualização">
                <Button variant="ghost" size="icon" onClick={zoomOut} aria-label="Diminuir zoom" title="Diminuir zoom (-)">
                  <ZoomOut />
                </Button>
                <span className="text-xs font-medium tabular-nums text-muted-foreground w-12 text-center select-none">
                  {Math.round(zoom * 100)}%
                </span>
                <Button variant="ghost" size="icon" onClick={zoomIn} aria-label="Aumentar zoom" title="Aumentar zoom (+)">
                  <ZoomIn />
                </Button>
                <span className="w-px h-5 bg-border mx-0.5" aria-hidden="true" />
                <Button variant="ghost" size="icon" onClick={rotateLeft} aria-label="Girar à esquerda" title="Girar à esquerda">
                  <RotateCcw />
                </Button>
                <Button variant="ghost" size="icon" onClick={rotateRight} aria-label="Girar à direita" title="Girar à direita">
                  <RotateCw />
                </Button>
                <Button variant="ghost" size="icon" onClick={resetView} aria-label="Restaurar visualização" title="Restaurar visualização (0)">
                  <Maximize />
                </Button>
              </ToolbarGroup>
            )}

            <ToolbarGroup label="Arquivo">
              <Button variant="ghost" size="icon" asChild aria-label="Abrir em nova aba" title="Abrir em nova aba">
                <a href={effectiveUrl} target="_blank" rel="noreferrer">
                  <ExternalLink />
                </a>
              </Button>
              <Button variant="ghost" size="icon" asChild aria-label="Baixar arquivo" title="Baixar arquivo">
                <a href={effectiveUrl} target="_blank" rel="noreferrer" download>
                  <Download />
                </a>
              </Button>
            </ToolbarGroup>

            <div className="ml-auto">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setShortcutsOpen((s) => !s)}
                aria-label="Atalhos de teclado"
                title="Atalhos (?)"
                aria-pressed={shortcutsOpen}
              >
                <Keyboard />
              </Button>
            </div>
          </div>

          {shortcutsOpen && <ShortcutsHelp onClose={() => setShortcutsOpen(false)} />}
        </div>
      )}
    >
      <div className="flex-1 bg-muted/30 overflow-hidden relative">
        {kind === "pdf" && (
          <div
            ref={pdfScrollerRef}
            className="h-full w-full overflow-auto"
            onWheel={handleWheelZoom}
          >
            <div className="min-h-full w-full flex flex-col items-center gap-4 px-4 py-6">
              {reactPdfFailed ? (
                <DocumentErrorState
                  description="O visualizador de PDF não pôde ser carregado neste navegador. Você pode abrir o arquivo externamente."
                  url={effectiveUrl}
                  onRetry={retry}
                />
              ) : !PdfDocument || !PdfPage ? (
                <PdfPageSkeleton pages={1} />
              ) : pdfErrored ? (
                <DocumentErrorState
                  description="O PDF não pôde ser renderizado neste navegador. Você pode tentar novamente ou abrir o arquivo externamente."
                  url={effectiveUrl}
                  onRetry={retry}
                />
              ) : (
                <PdfDocument
                  file={pdfFile}
                  options={pdfOptions}
                  onLoadSuccess={(info) => {
                    setNumPages(info.numPages);
                    setPage((p) => clamp(p, 1, info.numPages));
                    // Pre-size the ref array so the IntersectionObserver
                    // effect can attach immediately on the next render.
                    pdfPageRefs.current = new Array(info.numPages).fill(null);
                    setPdfLoaded(true);
                  }}
                  onLoadError={() => {
                    setPdfErrored(true);
                    setPdfLoaded(false);
                  }}
                  loading={<PdfPageSkeleton pages={1} />}
                  error={
                    <DocumentErrorState
                      description="O PDF não pôde ser renderizado neste navegador."
                      url={effectiveUrl}
                      onRetry={retry}
                    />
                  }
                >
                  {pdfLoaded && numPages
                    ? Array.from({ length: numPages }, (_, i) => (
                        <div
                          key={`pdf-page-${i + 1}`}
                          data-page-index={i}
                          ref={(el) => {
                            pdfPageRefs.current[i] = el;
                          }}
                          // Mild visual separation between pages mirrors
                          // Acrobat / Chrome behaviour without committing
                          // to a heavy "page card" look.
                          className="shadow-sm"
                        >
                          <PdfPage
                            pageNumber={i + 1}
                            scale={zoom}
                            rotate={rotate}
                            renderAnnotationLayer={false}
                            renderTextLayer={false}
                          />
                        </div>
                      ))
                    : null}
                </PdfDocument>
              )}
            </div>
          </div>
        )}

        {kind === "image" && (
          <div
            className={cn(
              "h-full w-full overflow-hidden flex items-center justify-center",
              zoom > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-default"
            )}
            onWheel={handleWheelZoom}
            onPointerDown={handleImgPointerDown}
            onPointerMove={handleImgPointerMove}
            onPointerUp={handleImgPointerUp}
          >
            {imgErrored ? (
              <DocumentErrorState
                description="A imagem não pôde ser carregada."
                url={effectiveUrl}
                onRetry={retry}
              />
            ) : (
              <>
                {!imgLoaded && (
                  <div className="absolute inset-0">
                    <ImageDocumentSkeleton />
                  </div>
                )}
                <img
                  key={retryNonce}
                  src={effectiveUrl}
                  alt={title || "Documento"}
                  draggable={false}
                  onLoad={() => setImgLoaded(true)}
                  onError={() => setImgErrored(true)}
                  style={{
                    transform: `translate(${imgOffset.x}px, ${imgOffset.y}px) scale(${zoom}) rotate(${rotate}deg)`,
                    transformOrigin: "center center",
                    maxWidth: "85%",
                    maxHeight: "85%",
                    userSelect: "none",
                    pointerEvents: "none",
                    opacity: imgLoaded ? 1 : 0,
                    transition: "opacity 200ms ease-out",
                  }}
                />
              </>
            )}
          </div>
        )}

        {kind === "docx" && (
          <DocxBody url={effectiveUrl} title={title} retryNonce={retryNonce} onRetry={retry} />
        )}

        {kind === "unknown" && detecting && <ImageDocumentSkeleton />}
        {kind === "unknown" && !detecting && (
          <DocumentUnsupportedState url={effectiveUrl} detectedType={resolvedContentType} />
        )}
      </div>
    </ExpandableSidePanel>
  );
}

function DocxBody({
  url,
  title,
  retryNonce,
  onRetry,
}: {
  url: string;
  title?: string;
  retryNonce: number;
  onRetry: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [errored, setErrored] = useState(false);
  const { user } = useAuth();
  const { Editor: SuperDocEditor, failed: superDocFailed } = useSuperDocEditor(true);

  // SuperDoc uses the user identity for cursor/selection attribution in
  // collaborative mode and to stamp comments. Pull it from AuthContext
  // so we don't leak a generic "Admin · admin@suitee.com" into every
  // operator's edit session. Falls back to a neutral placeholder when
  // the viewer is opened from an unauthenticated context (e.g. the
  // client portal during deferred document loading).
  const superDocUser = useMemo(() => {
    const fullName = (user?.fullname?.trim() || `${user?.firstname ?? ""} ${user?.lastname ?? ""}`.trim()) || "Operador";
    return {
      name: fullName,
      email: user?.email ?? "anon@suitee.com",
    };
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    setFile(null);
    setErrored(false);
    (async () => {
      try {
        // credentials: "omit" — presigned Supabase URLs (and Clicksign
        // signed-doc URLs) encode auth in the querystring; sending cookies
        // forces a non-wildcard CORS header that those providers don't emit.
        const res = await fetch(url, { credentials: "omit" });
        if (!res.ok) throw new Error(`status ${res.status}`);
        const blob = await res.blob();
        const name = title || "documento.docx";
        const f = new File([blob], name, {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });
        if (!cancelled) setFile(f);
      } catch {
        if (!cancelled) setErrored(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [url, title, retryNonce]);

  if (errored) {
    return (
      <div className="h-full w-full flex items-center justify-center">
        <DocumentErrorState
          description="O documento Word não pôde ser carregado neste navegador."
          url={url}
          onRetry={onRetry}
        />
      </div>
    );
  }
  if (!file) {
    return (
      <div className="h-full w-full">
        <ImageDocumentSkeleton />
      </div>
    );
  }
  if (superDocFailed) {
    return (
      <div className="h-full w-full flex items-center justify-center">
        <DocumentErrorState
          description="O visualizador de DOCX não pôde ser carregado neste navegador. Você pode abrir o arquivo externamente."
          url={url}
          onRetry={onRetry}
        />
      </div>
    );
  }
  if (!SuperDocEditor) {
    return (
      <div className="h-full w-full">
        <ImageDocumentSkeleton />
      </div>
    );
  }
  return (
    <div className="h-full w-full overflow-hidden bg-card">
      <SuperDocEditor
        document={file}
        user={superDocUser}
        isInternal={true}
        hideToolbar={true}
      />
    </div>
  );
}

function ToolbarGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex items-center gap-0.5 px-1 py-0.5 rounded-lg border border-border bg-card/50"
    >
      {children}
    </div>
  );
}

function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  const items: Array<[string, string]> = [
    ["←  /  →", "Página anterior / próxima"],
    ["PgUp  /  PgDn", "Página anterior / próxima"],
    ["Scroll", "Rolar pelo documento"],
    ["+  /  −", "Aumentar / diminuir zoom"],
    ["Ctrl + scroll", "Zoom suave"],
    ["0", "Restaurar visualização"],
    ["Esc", "Fechar"],
    ["?", "Mostrar / ocultar atalhos"],
  ];
  return (
    <div
      role="dialog"
      aria-label="Atalhos de teclado"
      className="mt-3 rounded-xl border border-border bg-muted/40 p-3"
    >
      <div className="flex items-center justify-between mb-2">
        <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-[0.06em]">Atalhos</p>
        <button onClick={onClose} className="text-[11px] text-muted-foreground hover:text-foreground" aria-label="Fechar atalhos">
          fechar
        </button>
      </div>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5">
        {items.map(([key, label]) => (
          <li key={key} className="flex items-center justify-between text-xs gap-3">
            <kbd className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded bg-card border border-border text-foreground">
              {key}
            </kbd>
            <span className="text-muted-foreground text-right truncate">{label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
