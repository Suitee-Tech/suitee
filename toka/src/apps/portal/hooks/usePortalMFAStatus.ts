import { useCallback, useEffect, useState } from "react";
import { getMFAStatus, type MFAStatus } from "../../../shared/services/auth.service";
import { usePortalAuth } from "../context/PortalAuthContext";
import portalApi from "../services/portal-api";

const DISMISS_KEY_PREFIX = "portal_2fa_onboarding_dismissed";

let cachedAccountId: string | null = null;
let cachedStatus: MFAStatus | null = null;
let cachedLoading = false;
let inFlightAccountId: string | null = null;
let inFlightPromise: Promise<void> | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function publishPortalMFAStatus(accountId: string | null, status: MFAStatus | null): void {
  cachedAccountId = accountId;
  cachedStatus = status;
  if (accountId === null) {
    cachedLoading = false;
    inFlightAccountId = null;
    inFlightPromise = null;
  }
  notifyListeners();
}

function dismissStorageKey(accountId?: string): string {
  return accountId ? `${DISMISS_KEY_PREFIX}:${accountId}` : DISMISS_KEY_PREFIX;
}

export function isPortal2FADismissed(accountId?: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(dismissStorageKey(accountId)) === "1";
  } catch {
    return false;
  }
}

export function dismissPortal2FAPrompt(accountId?: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(dismissStorageKey(accountId), "1");
  } catch {
    // ignore storage restrictions
  }
  notifyListeners();
}

export function clearPortal2FADismissal(accountId?: string): void {
  if (typeof window === "undefined") return;
  try {
    if (accountId) {
      window.sessionStorage.removeItem(dismissStorageKey(accountId));
      return;
    }
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(DISMISS_KEY_PREFIX)) {
        window.sessionStorage.removeItem(k);
      }
    }
  } catch {
    // ignore storage restrictions
  }
}

function isValidMFAStatus(data: unknown): data is MFAStatus {
  return Boolean(data && typeof data === "object" && !Array.isArray(data) && typeof (data as MFAStatus).enabled === "boolean");
}

export function usePortalMFAStatus() {
  const { user } = usePortalAuth();
  const accountId = user?.id ?? null;
  const [, setVersion] = useState(0);

  useEffect(() => {
    const onChange = () => setVersion((v) => v + 1);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!accountId || typeof portalApi?.get !== "function") {
      publishPortalMFAStatus(accountId, null);
      return;
    }
    if (inFlightPromise && inFlightAccountId === accountId) {
      return inFlightPromise;
    }
    inFlightAccountId = accountId;
    cachedLoading = true;
    notifyListeners();
    const promise = (async () => {
      try {
        const data = await getMFAStatus(portalApi);
        publishPortalMFAStatus(accountId, isValidMFAStatus(data) ? data : null);
      } catch {
        publishPortalMFAStatus(accountId, null);
      } finally {
        if (inFlightAccountId === accountId) {
          inFlightAccountId = null;
          inFlightPromise = null;
        }
        cachedLoading = false;
        notifyListeners();
      }
    })();
    inFlightPromise = promise;
    return promise;
  }, [accountId]);

  useEffect(() => {
    if (!accountId) {
      if (cachedAccountId !== null || cachedStatus !== null) {
        publishPortalMFAStatus(null, null);
      }
      return;
    }
    if (cachedAccountId !== accountId || (cachedStatus === null && inFlightAccountId !== accountId)) {
      void refresh();
    }
  }, [accountId, refresh]);

  const status = accountId && cachedAccountId === accountId ? cachedStatus : null;
  const loading = Boolean(accountId && cachedLoading && inFlightAccountId === accountId);

  const setStatus = useCallback(
    (next: MFAStatus | null) => publishPortalMFAStatus(accountId, next),
    [accountId],
  );

  return {
    status,
    loading,
    refresh,
    setStatus,
  };
}
