import { useCallback, useEffect, useRef, useState } from "react";
import { documentService, UpdateDocumentDTO } from "../services/document.service";

const DEBOUNCE_MS = 600;

export type AutoSaveStatus = "idle" | "saving" | "saved" | "error";

interface UseDocumentAutoSaveArgs {
  docId: string | null | undefined;
  /** Partial fields to send on PUT /documents/:id. Pass a *fresh* object on
   *  each render — the hook diffs against the last successfully saved draft
   *  to decide whether a save is actually needed. */
  draft: UpdateDocumentDTO | null;
  /** Optional baseline so the first render of an existing document does not
   *  fire a redundant save. Should match what's currently on the server. */
  baseline?: UpdateDocumentDTO | null;
  /** Called after a successful save with the server's response so the parent
   *  can patch its local list/cache. */
  onSaved?: () => void;
  /** Disables the auto-save loop entirely (e.g. drawer is closed). */
  paused?: boolean;
}

function isEqual(a: UpdateDocumentDTO | null, b: UpdateDocumentDTO | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Debounced auto-save for document metadata edits (name, tags, notes,
 * category). Modeled after the Finance.tsx pattern but persisting through
 * the documents API instead of localStorage. Watches `draft` and fires
 * documentService.update() after {@link DEBOUNCE_MS} of inactivity.
 *
 * The hook is intentionally local-state-free for the draft itself: callers
 * own the controlled inputs and pass the latest draft on each render. This
 * keeps the drawer component as the single source of truth and avoids
 * stale-state races when the user closes the panel mid-edit.
 *
 * Cancels pending saves on unmount or when `docId` changes — prevents a
 * stale draft from one document landing on another.
 */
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

  // Reset the comparison baseline whenever the doc changes — we don't want
  // edits on document A to be measured against the saved state of B.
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

  // Cancel pending save on unmount.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return { status, savedAt, error };
}
