import { useContext, useEffect, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { useOptionalAuth } from "../context/AuthContext";
import { getActiveCompanyId } from "../utils/tenant";
import { DEFAULT_ANALYSIS_POLICY, type AnalysisPolicyDTO } from "../documents/analysisPolicy";
import { settingsService } from "../services/settings.service";

export const analysisPolicyQueryKey = (tenantId?: string | null) =>
  ["analysis-policy", tenantId ?? "default"] as const;

/**
 * Loads the tenant's versioned analysis policy, sharing the React Query cache
 * when a `QueryClientProvider` is present and gracefully falling back to
 * `DEFAULT_ANALYSIS_POLICY` in offline/isolated environments.
 */
export function useAnalysisPolicy(): AnalysisPolicyDTO {
  const queryClient = useContext(QueryClientContext);
  const tenantId = getActiveCompanyId(useOptionalAuth()?.user) ?? null;
  const cached = queryClient?.getQueryData<AnalysisPolicyDTO>(analysisPolicyQueryKey(tenantId));
  const [policy, setPolicy] = useState<AnalysisPolicyDTO>(cached ?? DEFAULT_ANALYSIS_POLICY);

  useEffect(() => {
    if (!queryClient) {
      setPolicy(DEFAULT_ANALYSIS_POLICY);
      return;
    }

    const key = analysisPolicyQueryKey(tenantId);
    const existing = queryClient.getQueryData<AnalysisPolicyDTO>(key);
    if (existing) setPolicy(existing);

    let active = true;
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (
        event?.query?.queryKey?.[0] === "analysis-policy" &&
        event?.query?.queryKey?.[1] === key[1]
      ) {
        const next = queryClient.getQueryData<AnalysisPolicyDTO>(key);
        if (active && next) setPolicy(next);
      }
    });

    if (tenantId && typeof settingsService?.getAnalysisPolicy === "function") {
      void queryClient
        .fetchQuery<AnalysisPolicyDTO>({
          queryKey: key,
          queryFn: () => settingsService.getAnalysisPolicy(),
          staleTime: 5 * 60 * 1000,
        })
        .then((next) => {
          if (active && next) setPolicy(next);
        })
        .catch(() => {
          if (active) setPolicy(existing ?? DEFAULT_ANALYSIS_POLICY);
        });
    }

    return () => {
      active = false;
      unsubscribe();
    };
  }, [queryClient, tenantId]);

  return policy;
}
