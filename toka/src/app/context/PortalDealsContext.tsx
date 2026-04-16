import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { portalService } from "../services/portal.service";
import type { DealDTO } from "../services/deal.service";
import { usePortalAuth } from "./PortalAuthContext";

interface PortalDealsContextType {
  deals: DealDTO[];
  activeDeal: DealDTO | null;
  activeDealId: string | null;
  isLoading: boolean;
  setActiveDealId: (id: string) => void;
  refreshDeals: () => Promise<void>;
}

const PortalDealsContext = createContext<PortalDealsContextType | undefined>(undefined);

const STORAGE_KEY = "portal_active_deal_id";

function pickDefaultDeal(deals: DealDTO[]): DealDTO | null {
  const open = deals.find((d) => d.status !== "CONVERTED" && d.status !== "CANCELLED");
  return open || deals[0] || null;
}

export function PortalDealsProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = usePortalAuth();
  const [deals, setDeals] = useState<DealDTO[]>([]);
  const [activeDealId, setActiveDealIdState] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(STORAGE_KEY);
  });
  const [isLoading, setIsLoading] = useState(true);

  const refreshDeals = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await portalService.getDeals();
      const list = Array.isArray(data) ? (data as DealDTO[]) : [];
      setDeals(list);

      const current = activeDealId ? list.find((d) => d.id === activeDealId) : null;
      if (current) return;

      const fallback = pickDefaultDeal(list);
      if (fallback?.id) {
        setActiveDealIdState(fallback.id);
        window.localStorage.setItem(STORAGE_KEY, fallback.id);
      } else {
        setActiveDealIdState(null);
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } finally {
      setIsLoading(false);
    }
  }, [activeDealId]);

  useEffect(() => {
    if (!isAuthenticated) return;
    refreshDeals().catch(() => {});
  }, [isAuthenticated, refreshDeals]);

  const setActiveDealId = useCallback((id: string) => {
    setActiveDealIdState(id);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, id);
    }
  }, []);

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
        setActiveDealId,
        refreshDeals,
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

