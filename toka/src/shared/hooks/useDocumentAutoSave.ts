import { useCallback, useEffect, useRef, useState } from "react";
import { documentService, type UpdateDocumentDTO } from "../services/document.service";

const DEBOUNCE_MS = 600;

export type AutoSaveStatus = "idle" | "saving" | "saved" | "error";

interface UseDocumentAutoSaveArgs {
  docId: string | null | undefined;
  draft: UpdateDocumentDTO | null;
  baseline?: UpdateDocumentDTO | null;
  onSaved?: () => void;
  paused?: boolean;
}

function isEqual(a: UpdateDocumentDTO | null, b: UpdateDocumentDTO | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function useDocumentAutoSave({
  docId,
  draft,
  baseline,
  onSaved,
  paused,
}: UseDocumentAutoSaveArgs): { status: AutoSaveStatus; savedAt: number | null; error: string | null } {
  const [status, setStatus] = useState<AutoSaveStatus>("idle");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedRef = useRef<UpdateDocumentDTO | null>(baseline ?? null);
  const inFlightRef = useRef<boolean>(false);

  useEffect(() => {
    lastSavedRef.current = baseline ?? null;
    setStatus("idle");
    setError(null);
  }, [docId, baseline]);

  const flush = useCallback(
    async (id: string, payload: UpdateDocumentDTO) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setStatus("saving");
      try {
        await documentService.update(id, payload);
        lastSavedRef.current = payload;
        setSavedAt(Date.now());
        setStatus("saved");
        setError(null);
        if (onSaved) onSaved();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setStatus("error");
        setError(msg);
      } finally {
        inFlightRef.current = false;
      }
    },
    [onSaved],
  );

  useEffect(() => {
    if (paused || !docId || !draft) return;
    if (isEqual(draft, lastSavedRef.current)) return;

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      void flush(docId, draft);
    }, DEBOUNCE_MS);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [docId, draft, paused, flush]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return { status, savedAt, error };
}

