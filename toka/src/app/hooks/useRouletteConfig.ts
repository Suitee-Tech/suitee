import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { leadService, type RouletteAuditResponse, type RouletteConfig, type RouletteHistoryResponse, type UpdateRouletteConfigDTO } from "../services/lead.service";

export const ROULETTE_QUERY_KEY = ["roulette-config"] as const;
export const ROULETTE_HISTORY_QUERY_KEY = (params?: { limit?: number; offset?: number }) =>
  ["roulette-history", params?.limit ?? null, params?.offset ?? null] as const;
export const ROULETTE_AUDIT_QUERY_KEY = (params?: { limit?: number; offset?: number; action?: string }) =>
  ["roulette-audit", params?.limit ?? null, params?.offset ?? null, params?.action ?? null] as const;

export function useRouletteConfig() {
  return useQuery<RouletteConfig>({
    queryKey: ROULETTE_QUERY_KEY,
    queryFn: () => leadService.getRouletteConfig(),
    staleTime: 60_000,
  });
}

export function useUpdateRouletteConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dto: UpdateRouletteConfigDTO) => leadService.updateRouletteConfig(dto),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ROULETTE_QUERY_KEY });
      qc.invalidateQueries({ queryKey: ["roulette-history"] });
      qc.invalidateQueries({ queryKey: ["roulette-audit"] });
      toast.success("Configuração salva");
    },
    onError: () => {
      toast.error("Erro ao salvar configuração");
    },
  });
}

export function useRouletteHistory(params?: { limit?: number; offset?: number }) {
  return useQuery<RouletteHistoryResponse>({
    queryKey: ROULETTE_HISTORY_QUERY_KEY(params),
    queryFn: () => leadService.getRouletteHistory(params),
  });
}

export function useRouletteAudit(
  params?: { limit?: number; offset?: number; action?: string },
  options?: { enabled?: boolean }
) {
  return useQuery<RouletteAuditResponse>({
    queryKey: ROULETTE_AUDIT_QUERY_KEY(params),
    queryFn: () => leadService.getRouletteAudit(params),
    enabled: options?.enabled,
  });
}
