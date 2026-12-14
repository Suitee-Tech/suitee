import { useCallback, useEffect, useState, type ComponentType, type Ref } from "react";
import type { SuperDocEditorProps, SuperDocRef } from "@superdoc-dev/react";
import { AlertCircle, Loader2 } from "lucide-react";
import { clsx } from "clsx";
import { DocumentErrorState } from "../DocumentViewerStates";
import { inspectDocxBlobContent, type DocxBodyContentSummary } from "../../utils/docx";
import {
  ensureSuperDocTheme,
  localizeSuperDocUi,
  resetSuperDocScrollToTop,
  SUPERDOC_DISPLAY_FONT,
  SUPERDOC_MEASUREMENT_UNIT,
  SUPERDOC_ZOOM_CONFIG,
} from "./superdocConfig";

export interface SuperDocSurfaceProps {
  editorComponent: ComponentType<SuperDocEditorProps & { ref?: Ref<SuperDocRef> }>;
  editorRef?: Ref<SuperDocRef>;
  hostId: string;
  document: File;
  user: SuperDocEditorProps["user"];
  hideToolbar?: boolean;
  documentMode?: SuperDocEditorProps["documentMode"];
  allowSelectionInViewMode?: boolean;
  ui?: SuperDocEditorProps["ui"];
  zoom?: SuperDocEditorProps["zoom"];
  emptyMessage?: string;
  externalUrl?: string;
  onRetry?: () => void;
  onReady?: () => void;
  className?: string;
  stageClassName?: string;
}

function SuperDocLoadingFallback() {
  return (
    <div
      className="flex flex-1 min-h-[240px] w-full flex-col items-center justify-center gap-3 bg-card/70 p-6 text-center"
      aria-busy="true"
      aria-live="polite"
    >
      <Loader2 className="size-6 animate-spin text-primary-600" aria-hidden="true" />
      <p className="text-xs font-medium text-muted-foreground">Carregando prévia do documento...</p>
    </div>
  );
}

/**
 * Superfície compartilhada de prévia/edição DOCX no SuperDoc com loading explícito,
 * recuperação de erro e aviso claro quando o arquivo `.docx` não possui conteúdo.
 */
export function SuperDocSurface({
  editorComponent: EditorComponent,
  editorRef,
  hostId,
  document: docxFile,
  user,
  hideToolbar = false,
  documentMode,
  allowSelectionInViewMode,
  ui,
  zoom = SUPERDOC_ZOOM_CONFIG,
  emptyMessage = "Este arquivo .docx não possui conteúdo no corpo do documento (está em branco).",
  externalUrl,
  onRetry,
  onReady,
  className,
  stageClassName = "bg-card",
}: SuperDocSurfaceProps) {
  const [bodySummary, setBodySummary] = useState<DocxBodyContentSummary | null>(null);
  const [renderFailed, setRenderFailed] = useState(false);
  const [localRetryNonce, setLocalRetryNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setBodySummary(null);
    setRenderFailed(false);

    void inspectDocxBlobContent(docxFile).then((summary) => {
      if (!cancelled) setBodySummary(summary);
    });

    return () => {
      cancelled = true;
    };
  }, [docxFile, localRetryNonce]);

  const handleRetry = useCallback(() => {
    setRenderFailed(false);
    setLocalRetryNonce((nonce) => nonce + 1);
    onRetry?.();
  }, [onRetry]);

  const handleRenderError = useCallback((event: unknown) => {
    console.error("[SuperDocSurface] Falha ao renderizar DOCX", event);
    setRenderFailed(true);
  }, []);

  const handleReady = useCallback(() => {
    const host = window.document.querySelector<HTMLElement>(`[data-superdoc-host="${hostId}"]`);
    void ensureSuperDocTheme();
    resetSuperDocScrollToTop(host);
    localizeSuperDocUi(host);
    onReady?.();
  }, [hostId, onReady]);

  if (renderFailed) {
    return (
      <div className={clsx("flex min-h-[240px] flex-col overflow-hidden", className)}>
        <DocumentErrorState
          description="O documento Word não pôde ser renderizado neste navegador."
          url={externalUrl}
          onRetry={handleRetry}
        />
      </div>
    );
  }

  return (
    <div className={clsx("flex min-h-0 flex-col overflow-hidden", className)}>
      {bodySummary?.validArchive && !bodySummary.hasContent && (
        <div
          role="status"
          className="flex shrink-0 items-start gap-2 border-b border-status-warning/30 bg-status-warning-soft px-4 py-2.5 text-xs text-status-warning"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>{emptyMessage}</p>
        </div>
      )}
      <div data-superdoc-host={hostId} className={clsx("flex-1 min-h-0 overflow-hidden", stageClassName)}>
        <EditorComponent
          key={localRetryNonce}
          ref={editorRef}
          document={docxFile}
          user={user}
          isInternal={true}
          hideToolbar={hideToolbar}
          documentMode={documentMode}
          allowSelectionInViewMode={allowSelectionInViewMode}
          contained={true}
          measurementUnit={SUPERDOC_MEASUREMENT_UNIT}
          ui={ui}
          uiDisplayFallbackFont={SUPERDOC_DISPLAY_FONT}
          zoom={zoom}
          renderLoading={() => <SuperDocLoadingFallback />}
          onContentError={handleRenderError}
          onException={handleRenderError}
          onReady={handleReady}
          className="h-full w-full"
        />
      </div>
    </div>
  );
}
