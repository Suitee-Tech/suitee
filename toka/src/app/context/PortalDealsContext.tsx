import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { portalService } from "../services/portal.service";
import type { DealDTO } from "../services/deal.service";
import { notifyApiError } from "../services/errorToast";
import { usePortalAuth } from "./PortalAuthContext";

interface PortalDealsContextType {
  deals: DealDTO[];
  activeDeal: DealDTO | null;
  activeDealId: string | null;
  isLoading: boolean;
  /** Last error from refreshDeals. Cleared on the next successful refresh. */
  error: Error | null;
  setActiveDealId: (id: string) => void;
  refreshDeals: () => Promise<void>;
  /** Convenience helper for PortalError "Tentar novamente". */
  retry: () => void;
  getDeal: (id: string) => DealDTO | null;
  fetchDeal: (id: string, options?: { force?: boolean }) => Promise<DealDTO>;
  invalidateDeal: (id: string) => Promise<DealDTO>;
  updateDeal: (id: string, updater: (prev: DealDTO) => DealDTO) => void;
}

const PortalDealsContext = createContext<PortalDealsContextType | undefined>(undefined);

const STORAGE_KEY = "portal_active_deal_id";

function safeStorageGet(key: string): string | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string) {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(key, value);
  } catch {}
}

function safeStorageRemove(key: string) {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(key);
  } catch {}
}

function pickDefaultDeal(deals: DealDTO[]): DealDTO | null {
  const open = deals.find((d) => d.status !== "CONVERTED" && d.status !== "CANCELLED");
  return open || deals[0] || null;
}

export function PortalDealsProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = usePortalAuth();
  const [deals, setDeals] = useState<DealDTO[]>([]);
  const dealCacheRef = useRef<Record<string, DealDTO>>({});
  const [dealCache, setDealCache] = useState<Record<string, DealDTO>>({});
  const inFlightFetch = useRef<Record<string, Promise<DealDTO> | undefined>>({});
  const [activeDealId, setActiveDealIdState] = useState<string | null>(() => {
    return safeStorageGet(STORAGE_KEY);
  });
  const activeDealIdRef = useRef<string | null>(activeDealId);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    activeDealIdRef.current = activeDealId;
  }, [activeDealId]);

  const upsertDeal = useCallback((deal: DealDTO) => {
    setDealCache((prev) => {
      const next = { ...prev, [deal.id]: deal };
      dealCacheRef.current = next;
      return next;
    });
    setDeals((prev) => {
      const idx = prev.findIndex((d) => d.id === deal.id);
      if (idx < 0) return [...prev, deal];
      const next = prev.slice();
      next[idx] = deal;
      return next;
    });
  }, []);

  const refreshDeals = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await portalService.getDeals();
      const list = Array.isArray(data) ? (data as DealDTO[]) : [];
      setDeals(list);
      setDealCache((prev) => {
        const next = { ...prev };
        for (const d of list) {
          next[d.id] = d;
        }
        dealCacheRef.current = next;
        return next;
      });

      const currentID = activeDealIdRef.current;
      const current = currentID ? list.find((d) => d.id === currentID) : null;
      if (current) return;

      const fallback = pickDefaultDeal(list);
      if (fallback?.id) {
        setActiveDealIdState(fallback.id);
        activeDealIdRef.current = fallback.id;
        safeStorageSet(STORAGE_KEY, fallback.id);
      } else {
        setActiveDealIdState(null);
        activeDealIdRef.current = null;
        safeStorageRemove(STORAGE_KEY);
      }
    } catch (e) {
      // Surface the error so pages can render PortalError; keep notifying the
      // user via toast so the failure is visible even on screens that haven't
      // adopted PortalError yet.
      const err = e instanceof Error ? e : new Error("Erro ao carregar negócios do portal");
      setError(err);
      notifyApiError(e, { context: 'Carregar negócios do portal' });
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const retry = useCallback(() => {
    refreshDeals().catch(() => {
      // already surfaced via toast + error state
    });
  }, [refreshDeals]);

  useEffect(() => {
    if (!isAuthenticated) return;
    refreshDeals().catch(() => {
      // surfaced via error state + toast inside refreshDeals
    });
  }, [isAuthenticated, refreshDeals]);

  useEffect(() => {
    if (isAuthenticated) return;
    setDeals([]);
    setDealCache({});
    dealCacheRef.current = {};
    inFlightFetch.current = {};
    setActiveDealIdState(null);
    safeStorageRemove(STORAGE_KEY);
    setIsLoading(false);
  }, [isAuthenticated]);

  const setActiveDealId = useCallback((id: string) => {
    setActiveDealIdState(id);
    safeStorageSet(STORAGE_KEY, id);
  }, []);

  const getDeal = useCallback(
    (id: string) => {
      if (!id) return null;
      return dealCache[id] || deals.find((d) => d.id === id) || null;
    },
    [dealCache, deals]
  );

  const fetchDeal = useCallback(
    async (id: string, options?: { force?: boolean }) => {
      if (!id) throw new Error("missing deal id");
      const cached = dealCacheRef.current[id];
      if (cached && !options?.force) return cached;

      const inflight = inFlightFetch.current[id];
      if (inflight) return inflight;

      const p = (async () => {
        try {
          const d = (await portalService.getDealById(id)) as DealDTO;
          upsertDeal(d);
          return d;
        } finally {
          delete inFlightFetch.current[id];
        }
      })();

      inFlightFetch.current[id] = p;
      return p;
    },
    [upsertDeal]
  );

  const invalidateDeal = useCallback(
    async (id: string) => {
      return fetchDeal(id, { force: true });
    },
    [fetchDeal]
  );

  const updateDeal = useCallback(
    (id: string, updater: (prev: DealDTO) => DealDTO) => {
      if (!id) return;
      const current = dealCacheRef.current[id];
      if (!current) return;
      const next = updater(current);
      upsertDeal(next);
    },
    [upsertDeal]
  );

  const activeDeal = useMemo(() => {
    if (!activeDealId) return pickDefaultDeal(deals);
    return deals.find((d) => d.id === activeDealId) || pickDefaultDeal(deals);
  }, [activeDealId, deals]);

  return (
    <PortalDealsContext.Provider
      value={{
        deals,
        activeDeal,
        activeDealId,
        isLoading,
        error,
        setActiveDealId,
        refreshDeals,
        retry,
        getDeal,
        fetchDeal,
        invalidateDeal,
        updateDeal,
      }}
    >
      {children}
    </PortalDealsContext.Provider>
  );
}

export function usePortalDeals(): PortalDealsContextType {
  const ctx = useContext(PortalDealsContext);
  if (!ctx) throw new Error("usePortalDeals must be used within a PortalDealsProvider");
  return ctx;
}
