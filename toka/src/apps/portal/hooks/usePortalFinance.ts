/**
 * usePortalFinance — lógica de estado e dados financeiros do portal do cliente.
 *
 * Extrai de PortalFinance.tsx:
 *  - Derivação do filtro a partir da URL (?tab=pagos|abertos)
 *  - Estado local do filtro (ALL | OPEN | PAID)
 *  - Efeito de sincronização do filtro quando a URL muda
 *  - Queries de deals e charges
 *  - Derivações: charges, filteredBills, nextDue, nextDueDays, nextDueLabel
 *  - Handler selectFilter (atualiza estado + URL)
 *  - Determinação da view (isOwnerView)
 *
 * Wave XXVI
 */
import { useEffect, useState, useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router";
import { portalService, type PortalCharge } from "../services/portal.service";
import { usePortalDeals } from "../context/PortalDealsContext";
import { usePortalPersona } from "./usePortalPersona";
import { usePortalDealCharges } from "./useDealResources";
import { civilDayDiff } from "../components/PortalChargeBreakdown";

export type ChargeFilter = "ALL" | "OPEN" | "PAID";

export interface UsePortalFinanceReturn {
  // Deals
  deals: ReturnType<typeof usePortalDeals>["deals"];
  activeDeal: ReturnType<typeof usePortalDeals>["activeDeal"];
  activeDealId: ReturnType<typeof usePortalDeals>["activeDealId"];
  isLoading: boolean;
  error: ReturnType<typeof usePortalDeals>["error"];
  retry: ReturnType<typeof usePortalDeals>["retry"];
  setActiveDealId: ReturnType<typeof usePortalDeals>["setActiveDealId"];
  // Charges
  charges: PortalCharge[];
  filteredBills: PortalCharge[];
  chargesError: ReturnType<typeof usePortalDealCharges>["error"];
  isChargesLoading: boolean;
  chargesRefetch: () => void;
  // Filtro
  filter: ChargeFilter;
  selectFilter: (next: ChargeFilter) => void;
  // Próximo vencimento
  nextDue: PortalCharge | null;
  nextDueDays: number | null;
  nextDueLabel: string;
  // Persona
  copy: ReturnType<typeof usePortalPersona>["copy"];
  isOwnerView: boolean;
}

export function usePortalFinance(): UsePortalFinanceReturn {
  const navigate = useNavigate();
  const location = useLocation();

  const { deals, activeDeal, activeDealId, isLoading, error, retry, setActiveDealId } = usePortalDeals();
  const chargesQuery = usePortalDealCharges(activeDeal?.id);
  const { persona, copy } = usePortalPersona();

  // ── Derivação do filtro a partir da query string ──────────────────────
  const filterFromUrl = useMemo<ChargeFilter>(() => {
    try {
      const tab = new URLSearchParams(location.search).get("tab");
      if (tab === "pagos") return "PAID";
      if (tab === "abertos") return "OPEN";
      return "ALL";
    } catch {
      return "ALL";
    }
  }, [location.search]);

  const [filter, setFilter] = useState<ChargeFilter>(filterFromUrl);

  // Sincronizar filtro quando URL muda (ex: navegação do menu)
  useEffect(() => {
    setFilter(filterFromUrl);
  }, [filterFromUrl]);

  // Deep-link ?rental_id= (links vindos de PortalRentalDetails)
  const rentalIdFromUrl = useMemo(() => {
    try {
      return new URLSearchParams(location.search).get("rental_id");
    } catch {
      return null;
    }
  }, [location.search]);
  const appliedRentalIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!rentalIdFromUrl || appliedRentalIdRef.current === rentalIdFromUrl) return;
    let cancelled = false;
    portalService
      .getMyRentals()
      .then((rentals) => {
        if (cancelled) return;
        const match = (rentals ?? []).find((item) => item.rental.id === rentalIdFromUrl);
        if (match?.rental.deal_id) {
          appliedRentalIdRef.current = rentalIdFromUrl;
          setActiveDealId(match.rental.deal_id);
        }
      })
      .catch(() => {
        // Best-effort deep-link resolution.
      });
    return () => {
      cancelled = true;
    };
  }, [rentalIdFromUrl, setActiveDealId]);

  // Deep-link ?charge= (links vindos de notificações de cobrança)
  const chargeIdFromUrl = useMemo(() => {
    try {
      return new URLSearchParams(location.search).get("charge");
    } catch {
      return null;
    }
  }, [location.search]);
  const appliedChargeIdRef = useRef<string | null>(null);
  const charges: PortalCharge[] = useMemo(() => chargesQuery.data ?? [], [chargesQuery.data]);
  useEffect(() => {
    if (!chargeIdFromUrl || appliedChargeIdRef.current === chargeIdFromUrl || charges.length === 0) return;
    const match = charges.find((c) => c.id === chargeIdFromUrl);
    if (!match) return;
    appliedChargeIdRef.current = chargeIdFromUrl;
    if (match.status === "PAID") {
      setFilter("PAID");
    } else if (match.status === "PENDING" || match.status === "OVERDUE" || match.status === "PARTIALLY_PAID") {
      setFilter("OPEN");
    } else {
      setFilter("ALL");
    }
  }, [chargeIdFromUrl, charges]);

  // Proprietários sem negócio ativo em /client-portal/deals ainda podem possuir repasses.
  const [hasTransfersWithoutDeal, setHasTransfersWithoutDeal] = useState(false);
  useEffect(() => {
    if (isLoading || activeDeal?.id) {
      setHasTransfersWithoutDeal(false);
      return;
    }
    let cancelled = false;
    portalService
      .getMyTransfers()
      .then((list) => {
        if (!cancelled) setHasTransfersWithoutDeal(Array.isArray(list) && list.length > 0);
      })
      .catch(() => {
        if (!cancelled) setHasTransfersWithoutDeal(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isLoading, activeDeal?.id]);

  // ── Derivações de charges ─────────────────────────────────────────────
  const isChargesLoading = chargesQuery.isPending && Boolean(activeDeal?.id);
  const chargesError = chargesQuery.error;

  const isOwnerView = (Boolean(activeDeal) && persona.isOwnerSide) || (!activeDeal && hasTransfersWithoutDeal);

  const filteredBills = charges.filter((bill) => {
    if (filter === "OPEN") {
      return bill.status === "PENDING" || bill.status === "OVERDUE" || bill.status === "PARTIALLY_PAID";
    }
    if (filter === "PAID") return bill.status === "PAID" || bill.status === "PARTIALLY_PAID";
    return true;
  });

  const nextDue = useMemo(() => {
    const open = charges.filter(
      (c) => c.status === "PENDING" || c.status === "OVERDUE" || c.status === "PARTIALLY_PAID",
    );
    if (open.length === 0) return null;
    return open.reduce((prev, curr) =>
      new Date(prev.due_date) < new Date(curr.due_date) ? prev : curr,
    );
  }, [charges]);

  // ── Label de vencimento ───────────────────────────────────────────────
  const nextDueDays = nextDue ? -civilDayDiff(new Date(), new Date(nextDue.due_date)) : null;
  const nextDueLabel =
    nextDueDays === null
      ? ""
      : nextDueDays < 0
        ? "Venceu há " + Math.abs(nextDueDays) + " " + (Math.abs(nextDueDays) === 1 ? "dia" : "dias")
        : nextDueDays === 0
          ? "Vence hoje"
          : nextDueDays === 1
            ? "Vence amanhã"
            : "Vence em " + nextDueDays + " dias";

  // ── Handler de filtro ─────────────────────────────────────────────────
  const selectFilter = (next: ChargeFilter): void => {
    setFilter(next);
    const params = new URLSearchParams(location.search);
    if (next === "PAID") params.set("tab", "pagos");
    else if (next === "OPEN") params.set("tab", "abertos");
    else params.delete("tab");
    navigate(
      { pathname: location.pathname, search: params.toString() ? "?" + params.toString() : "" },
      { replace: true },
    );
  };

  const chargesRefetch = (): void => {
    void chargesQuery.refetch();
  };

  return {
    deals,
    activeDeal,
    activeDealId,
    isLoading,
    error,
    retry,
    setActiveDealId,
    charges,
    filteredBills,
    chargesError,
    isChargesLoading,
    chargesRefetch,
    filter,
    selectFilter,
    nextDue,
    nextDueDays,
    nextDueLabel,
    copy,
    isOwnerView,
  };
}
