import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { DealDTO } from "../../../../shared/services/deal.service";
import type { FirstChargeType } from "../../../../shared/rentals/types";
import { tenantFinancialSettingsService } from "../../../../shared/services/tenantFinancialSettings.service";
import { saleBillingPlanService, type SaleBillingPlanDraft } from "../../../../shared/services/saleBillingPlan.service";
import { formatDateISOBRT } from "../../../../shared/utils/format";
import {
  addMonthsClamped,
  DEFAULT_LEASE_TERM_MONTHS,
  MAX_LEASE_TERM_MONTHS,
  MIN_LEASE_TERM_MONTHS,
  wholeMonthsBetween,
} from "../../../../shared/lib/finance/rentalProration";
import {
  type CachedRentalPreContractPlan,
  rentalPlanCacheKey as buildRentalPlanCacheKey,
} from "../../../../shared/lib/finance/preContractPlanCache";
import { isRentalPreContractPlanReady, type RentalPreContractPlan } from "./PreContractFinancialSetup";

const isValidISODate = (value: string): boolean =>
  Boolean(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

export const defaultFirstChargeDateFor = (startDate: string, dueDay: number): string => {
  if (!isValidISODate(startDate)) return "";
  const start = new Date(`${startDate}T00:00:00Z`);
  const safeDueDay = Math.min(28, Math.max(1, dueDay));
  const target = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), safeDueDay));
  if (start.getUTCDate() > safeDueDay) target.setUTCMonth(target.getUTCMonth() + 1);
  return target.toISOString().slice(0, 10);
};

export function saleBillingPlanDraftQueryKey(dealId?: string, tenantId?: string | null) {
  return ["sale-billing-plan-draft", tenantId ?? "no-tenant", dealId ?? "no-deal"] as const;
}

export function useSaleBillingPlanDraft(
  dealDetails: DealDTO | null,
  tenantId: string,
  enabled: boolean,
) {
  const queryClient = useQueryClient();
  const isSale = dealDetails?.type === "SALE";
  const queryKey = useMemo(
    () => saleBillingPlanDraftQueryKey(dealDetails?.id, tenantId),
    [dealDetails?.id, tenantId],
  );

  const query = useQuery<SaleBillingPlanDraft | null>({
    queryKey,
    queryFn: () => saleBillingPlanService.getDraft(dealDetails!.id).catch(() => null),
    enabled: Boolean(dealDetails?.id && isSale && enabled),
    staleTime: 60_000,
  });

  const refresh = () => {
    if (!dealDetails?.id || !isSale || !enabled) return;
    void queryClient.invalidateQueries({ queryKey });
  };

  return {
    billingDraft: enabled && isSale ? (query.data ?? null) : null,
    refreshBillingDraft: refresh,
    queryKey,
  };
}

export function useRentalPreContractPlan({
  dealDetails,
  tenantId,
  canSeeFinancialPlan,
}: {
  dealDetails: DealDTO | null;
  tenantId: string;
  canSeeFinancialPlan: boolean;
}) {
  const queryClient = useQueryClient();
  const todayDate = formatDateISOBRT();
  const rentalPlanCacheKey = useMemo(
    () => buildRentalPlanCacheKey(dealDetails?.id, tenantId),
    [dealDetails?.id, tenantId],
  );
  const cachedRentalPlan = dealDetails?.id
    ? queryClient.getQueryData<CachedRentalPreContractPlan>(rentalPlanCacheKey)
    : undefined;

  const [rentalStartDate, setRentalStartDate] = useState<string>(cachedRentalPlan?.startDate ?? todayDate);
  const [rentalTermMonths, setRentalTermMonths] = useState<number>(
    cachedRentalPlan?.termMonths ?? DEFAULT_LEASE_TERM_MONTHS,
  );
  const [rentalEndDate, setRentalEndDate] = useState<string>(
    () => cachedRentalPlan?.endDate ?? addMonthsClamped(todayDate, DEFAULT_LEASE_TERM_MONTHS),
  );
  const rentalEndUserEdited = useRef(Boolean(cachedRentalPlan?.endDate));
  const dueDayUserEdited = useRef(Boolean(cachedRentalPlan?.defaultDueDay));
  const termUserEdited = useRef(Boolean(cachedRentalPlan?.termMonths));
  const firstChargeDateUserEdited = useRef(Boolean(cachedRentalPlan?.firstChargeDate));
  const lastDealIdRef = useRef<string | undefined>(dealDetails?.id);

  const [defaultDueDay, setDefaultDueDay] = useState<number>(cachedRentalPlan?.defaultDueDay ?? 7);
  const [firstChargeType, setFirstChargeType] = useState<FirstChargeType>(
    cachedRentalPlan?.firstChargeType ?? "same_month_pro_rata",
  );
  const [firstChargeDate, setFirstChargeDate] = useState<string>(
    () => cachedRentalPlan?.firstChargeDate ?? defaultFirstChargeDateFor(todayDate, 7),
  );
  const [adminFeeOverride, setAdminFeeOverride] = useState<number | undefined>(
    cachedRentalPlan?.adminFeePct,
  );

  // Hidrata quando troca de negócio sem perder rascunho em cache do novo deal.
  useEffect(() => {
    if (lastDealIdRef.current === dealDetails?.id) return;
    lastDealIdRef.current = dealDetails?.id;
    const cached = dealDetails?.id
      ? queryClient.getQueryData<CachedRentalPreContractPlan>(rentalPlanCacheKey)
      : undefined;
    const nextStart = cached?.startDate ?? todayDate;
    const nextTerm = cached?.termMonths ?? DEFAULT_LEASE_TERM_MONTHS;
    const nextDue = cached?.defaultDueDay ?? 7;
    rentalEndUserEdited.current = Boolean(cached?.endDate);
    dueDayUserEdited.current = Boolean(cached?.defaultDueDay);
    termUserEdited.current = Boolean(cached?.termMonths);
    firstChargeDateUserEdited.current = Boolean(cached?.firstChargeDate);
    setRentalStartDate(nextStart);
    setRentalTermMonths(nextTerm);
    setRentalEndDate(cached?.endDate ?? addMonthsClamped(nextStart, nextTerm));
    setDefaultDueDay(nextDue);
    setFirstChargeType(cached?.firstChargeType ?? "same_month_pro_rata");
    setFirstChargeDate(cached?.firstChargeDate ?? defaultFirstChargeDateFor(nextStart, nextDue));
    setAdminFeeOverride(cached?.adminFeePct);
  }, [dealDetails?.id, queryClient, rentalPlanCacheKey, todayDate]);

  const financialSettingsQuery = useQuery({
    queryKey: ["financial-settings", tenantId],
    queryFn: () => tenantFinancialSettingsService.get(),
    enabled: Boolean(dealDetails?.id) && canSeeFinancialPlan,
    staleTime: 5 * 60_000,
  });

  const computedEndDate = addMonthsClamped(rentalStartDate, rentalTermMonths);

  useEffect(() => {
    if (rentalEndUserEdited.current) return;
    if (!computedEndDate) return;
    setRentalEndDate(computedEndDate);
  }, [computedEndDate]);

  useEffect(() => {
    const configuredDay = financialSettingsQuery.data?.default_due_day;
    if (!configuredDay || dueDayUserEdited.current) return;
    setDefaultDueDay(Math.min(28, Math.max(1, configuredDay)));
  }, [financialSettingsQuery.data?.default_due_day]);

  const configuredTermMonths = financialSettingsQuery.data?.default_lease_term_months;
  useEffect(() => {
    if (termUserEdited.current) return;
    if (!configuredTermMonths || configuredTermMonths < MIN_LEASE_TERM_MONTHS) return;
    const months = Math.min(MAX_LEASE_TERM_MONTHS, configuredTermMonths);
    setRentalTermMonths(months);
    const derived = addMonthsClamped(rentalStartDate, months);
    if (derived) setRentalEndDate(derived);
  }, [configuredTermMonths, rentalStartDate]);

  useEffect(() => {
    if (firstChargeDateUserEdited.current) return;
    setFirstChargeDate(defaultFirstChargeDateFor(rentalStartDate, defaultDueDay));
  }, [rentalStartDate, defaultDueDay]);

  useEffect(() => {
    if (!dealDetails?.id || dealDetails.type !== "RENT") return;
    queryClient.setQueryData<CachedRentalPreContractPlan>(rentalPlanCacheKey, {
      startDate: rentalStartDate,
      endDate: rentalEndDate,
      firstChargeType,
      firstChargeDate,
      defaultDueDay,
      termMonths: rentalTermMonths,
      ...(adminFeeOverride !== undefined ? { adminFeePct: adminFeeOverride } : {}),
    });
  }, [
    adminFeeOverride,
    dealDetails?.id,
    dealDetails?.type,
    defaultDueDay,
    firstChargeDate,
    firstChargeType,
    queryClient,
    rentalEndDate,
    rentalTermMonths,
    rentalPlanCacheKey,
    rentalStartDate,
  ]);

  const defaultAdminFeePct = financialSettingsQuery.data?.admin_fee_pct;
  const defaultCommissionPctRent = financialSettingsQuery.data?.default_commission_pct_rent;
  const effectiveAdminFeePct = adminFeeOverride ?? defaultAdminFeePct;

  const rentalPreContractPlan: RentalPreContractPlan = {
    startDate: rentalStartDate,
    endDate: rentalEndDate,
    suggestedEndDate: computedEndDate,
    firstChargeType,
    firstChargeDate,
    defaultDueDay,
    termMonths: rentalTermMonths,
    adminFeePct: effectiveAdminFeePct,
    defaultAdminFeePct,
    adminFeeOverridden: adminFeeOverride !== undefined,
    defaultCommissionPctRent,
    onAdminFeePctChange: (value) => setAdminFeeOverride(value),
    onResetAdminFeePct: () => setAdminFeeOverride(undefined),
    onStartDateChange: (value: string) => {
      rentalEndUserEdited.current = false;
      setRentalStartDate(value);
      const derived = addMonthsClamped(value, rentalTermMonths);
      if (derived) setRentalEndDate(derived);
    },
    onTermMonthsChange: (value: number) => {
      const months = Number.isFinite(value)
        ? Math.min(MAX_LEASE_TERM_MONTHS, Math.max(MIN_LEASE_TERM_MONTHS, Math.trunc(value)))
        : DEFAULT_LEASE_TERM_MONTHS;
      termUserEdited.current = true;
      rentalEndUserEdited.current = false;
      setRentalTermMonths(months);
      const derived = addMonthsClamped(rentalStartDate, months);
      if (derived) setRentalEndDate(derived);
    },
    onEndDateChange: (value: string) => {
      termUserEdited.current = true;
      rentalEndUserEdited.current = true;
      setRentalEndDate(value);
      const months = wholeMonthsBetween(rentalStartDate, value);
      if (months >= MIN_LEASE_TERM_MONTHS) setRentalTermMonths(Math.min(MAX_LEASE_TERM_MONTHS, months));
    },
    onFirstChargeTypeChange: setFirstChargeType,
    onFirstChargeDateChange: (value: string) => {
      firstChargeDateUserEdited.current = true;
      setFirstChargeDate(value);
    },
    onDefaultDueDayChange: (value: number) => {
      dueDayUserEdited.current = true;
      setDefaultDueDay(Number.isFinite(value) ? value : 0);
    },
  };

  const applyContractConfig = (config: {
    startDate: string;
    endDate: string;
    firstChargeDate?: string;
    firstChargeType?: FirstChargeType;
    defaultDueDay?: number;
    adminFeePercent?: number;
  }) => {
    rentalEndUserEdited.current = true;
    firstChargeDateUserEdited.current = Boolean(config.firstChargeDate);
    dueDayUserEdited.current = Boolean(config.defaultDueDay);
    setRentalStartDate(config.startDate);
    setRentalEndDate(config.endDate);
    if (config.firstChargeDate) setFirstChargeDate(config.firstChargeDate);
    if (config.firstChargeType) setFirstChargeType(config.firstChargeType);
    if (config.defaultDueDay) setDefaultDueDay(config.defaultDueDay);
    if (config.adminFeePercent !== undefined) setAdminFeeOverride(config.adminFeePercent);
  };

  const rentalFinancialReady = isRentalPreContractPlanReady(rentalPreContractPlan);

  return {
    rentalStartDate,
    rentalEndDate,
    rentalTermMonths,
    computedEndDate,
    firstChargeType,
    firstChargeDate,
    defaultDueDay,
    effectiveAdminFeePct,
    rentalPlanCacheKey,
    rentalPreContractPlan,
    rentalFinancialReady,
    financialSettingsQuery,
    applyContractConfig,
  };
}
