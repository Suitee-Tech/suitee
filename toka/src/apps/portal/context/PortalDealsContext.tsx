import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { DealDTO } from "../../../shared/services/deal.service";
import { notifyApiError } from "../../../shared/services/errorToast";
import { usePortalAuth } from "./PortalAuthContext";
import { portalKeys } from "../hooks/queryKeys";
import { fetchPortalDeal, fetchPortalDeals } from "../hooks/useDeals";

interface PortalDealsContextType {
  deals: DealDTO[];
  activeDeal: DealDTO | null;
  activeDealId: string | null;
  isLoading: boolean;
  error: Error | null;
  setActiveDealId: (id: string) => void;
  refreshDeals: () => Promise<void>;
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
  const queryClient = useQueryClient();
  const [activeDealId, setActiveDealIdState] = useState<string | null>(() => safeStorageGet(STORAGE_KEY));

  const dealsQuery = useQuery({
    queryKey: portalKeys.deals(),
    queryFn: fetchPortalDeals,
    enabled: isAuthenticated,
    // Refresca periodicamente para o cliente acompanhar a transição de
    // "pré-negociação" para o negócio assim que ele for aberto na Esteira
    // (sem depender de recarregar a página).
    refetchInterval: 60000,
    refetchIntervalInBackground: false,
  });

  const deals = useMemo(() => dealsQuery.data ?? [], [dealsQuery.data]);

  useEffect(() => {
    if (dealsQuery.isError && dealsQuery.error) {
      notifyApiError(dealsQuery.error, { context: "Carregar negócios do portal" });
    }
  }, [dealsQuery.isError, dealsQuery.error]);

  useEffect(() => {
    if (!isAuthenticated) return;
    if (!dealsQuery.isSuccess) return;
    const stored = safeStorageGet(STORAGE_KEY);
    const current = stored ? deals.find((d) => d.id === stored) : null;
    if (current) {
      if (stored !== activeDealId) setActiveDealIdState(stored);
      return;
    }
    const fallback = pickDefaultDeal(deals);
    if (fallback?.id) {
      setActiveDealIdState(fallback.id);
      safeStorageSet(STORAGE_KEY, fallback.id);
    } else {
      setActiveDealIdState(null);
      safeStorageRemove(STORAGE_KEY);
    }
  }, [activeDealId, deals, dealsQuery.isSuccess, isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) return;
    queryClient.removeQueries({ queryKey: portalKeys.all() });
    setActiveDealIdState(null);
    safeStorageRemove(STORAGE_KEY);
  }, [isAuthenticated, queryClient]);

  const refreshDeals = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: portalKeys.deals() });
  }, [queryClient]);

  const retry = useCallback(() => {
    refreshDeals().catch(() => {});
  }, [refreshDeals]);

  const setActiveDealId = useCallback((id: string) => {
    setActiveDealIdState(id);
    safeStorageSet(STORAGE_KEY, id);
  }, []);

  const getDeal = useCallback(
    (id: string): DealDTO | null => {
      if (!id) return null;
      const cached = queryClient.getQueryData<DealDTO>(portalKeys.deal(id));
      if (cached) return cached;
      return deals.find((d) => d.id === id) || null;
    },
    [deals, queryClient],
  );

  const fetchDeal = useCallback(
    async (id: string, options?: { force?: boolean }) => {
      if (!id) throw new Error("missing deal id");
      if (options?.force) {
        await queryClient.invalidateQueries({ queryKey: portalKeys.deal(id) });
      }
      const data = await queryClient.fetchQuery({
        queryKey: portalKeys.deal(id),
        queryFn: () => fetchPortalDeal(id),
      });
      queryClient.setQueryData<DealDTO[] | undefined>(portalKeys.deals(), (prev) => {
        if (!prev) return prev;
        const idx = prev.findIndex((d) => d.id === id);
        if (idx < 0) return [...prev, data];
        const next = prev.slice();
        next[idx] = data;
        return next;
      });
      return data;
    },
    [queryClient],
  );

  const invalidateDeal = useCallback(async (id: string) => {
    return fetchDeal(id, { force: true });
  }, [fetchDeal]);

  const updateDeal = useCallback(
    (id: string, updater: (prev: DealDTO) => DealDTO) => {
      if (!id) return;
      const current =
        queryClient.getQueryData<DealDTO>(portalKeys.deal(id)) ||
        (queryClient.getQueryData<DealDTO[]>(portalKeys.deals()) ?? []).find((d) => d.id === id);
      if (!current) return;
      const next = updater(current);
      queryClient.setQueryData<DealDTO>(portalKeys.deal(id), next);
      queryClient.setQueryData<DealDTO[] | undefined>(portalKeys.deals(), (prev) => {
        if (!prev) return prev;
        const idx = prev.findIndex((d) => d.id === id);
        if (idx < 0) return prev;
        const arr = prev.slice();
        arr[idx] = next;
        return arr;
      });
    },
    [queryClient],
  );

  const activeDeal = useMemo(() => {
    if (!activeDealId) return pickDefaultDeal(deals);
    return deals.find((d) => d.id === activeDealId) || pickDefaultDeal(deals);
  }, [activeDealId, deals]);

  const error =
    dealsQuery.error instanceof Error ? dealsQuery.error : dealsQuery.error ? new Error(String(dealsQuery.error)) : null;

  return (
    <PortalDealsContext.Provider
      value={{
        deals,
        activeDeal,
        activeDealId,
        isLoading: dealsQuery.isPending,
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
