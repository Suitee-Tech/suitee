import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { toast } from "sonner";
import {
  leadService,
  type RouletteAuditResponse,
  type RouletteConfig,
  type RouletteHistoryResponse,
  type UpdateRouletteConfigDTO,
} from "../services/lead.service";
import { useWsSubscription } from "../ws/useWsSubscription";
import { useOptionalAuth } from "../context/AuthContext";

export const ROULETTE_QUERY_KEY = (tenantId?: string | null) =>
  ["roulette-config", tenantId ?? "no-tenant"] as const;
export const ROULETTE_HISTORY_QUERY_KEY = (
  params?: { limit?: number; offset?: number },
  tenantId?: string | null,
) => ["roulette-history", tenantId ?? "no-tenant", params?.limit ?? null, params?.offset ?? null] as const;
export const ROULETTE_AUDIT_QUERY_KEY = (
  params?: {
    limit?: number;
    offset?: number;
    action?: string;
    target_id?: string;
    from?: string;
    to?: string;
  },
  tenantId?: string | null,
) =>
  [
    "roulette-audit",
    tenantId ?? "no-tenant",
    params?.limit ?? null,
    params?.offset ?? null,
    params?.action ?? null,
    params?.target_id ?? null,
    params?.from ?? null,
    params?.to ?? null,
  ] as const;

export function useRouletteConfig() {
  const tenantId = useOptionalAuth()?.user?.current_company_id;
  return useQuery<RouletteConfig>({
    queryKey: ROULETTE_QUERY_KEY(tenantId),
    queryFn: () => leadService.getRouletteConfig(),
    staleTime: 60_000,
  });
}

export function useUpdateRouletteConfig() {
  const qc = useQueryClient();
  const tenantId = useOptionalAuth()?.user?.current_company_id;
  return useMutation({
    mutationFn: (dto: UpdateRouletteConfigDTO) => leadService.updateRouletteConfig(dto),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ROULETTE_QUERY_KEY(tenantId) });
      qc.invalidateQueries({ queryKey: ["roulette-history", tenantId ?? "no-tenant"] });
      qc.invalidateQueries({ queryKey: ["roulette-audit", tenantId ?? "no-tenant"] });
      toast.success("Configuração salva");
    },
    onError: () => {
      toast.error("Erro ao salvar configuração");
    },
  });
}

export function useRouletteHistory(params?: { limit?: number; offset?: number }) {
  const tenantId = useOptionalAuth()?.user?.current_company_id;
  return useQuery<RouletteHistoryResponse>({
    queryKey: ROULETTE_HISTORY_QUERY_KEY(params, tenantId),
    queryFn: () => leadService.getRouletteHistory(params),
  });
}

export function useRouletteAudit(
  params?: { limit?: number; offset?: number; action?: string; target_id?: string; from?: string; to?: string },
  options?: { enabled?: boolean },
) {
  const tenantId = useOptionalAuth()?.user?.current_company_id;
  return useQuery<RouletteAuditResponse>({
    queryKey: ROULETTE_AUDIT_QUERY_KEY(params, tenantId),
    queryFn: () => leadService.getRouletteAudit(params),
    enabled: options?.enabled,
  });
}

export function useRouletteConfigWatcher() {
  const qc = useQueryClient();
  const user = useOptionalAuth()?.user;
  const currentUserId = user?.id;
  const tenantId = user?.current_company_id;

  const handler = useCallback(
    (event: { payload?: Record<string, unknown> }) => {
      const payload = event?.payload ?? {};
      const actorId = typeof payload.actor_id === "string" ? payload.actor_id : "";
      const changedFields = Array.isArray(payload.changed_fields) ? (payload.changed_fields as string[]) : [];
      qc.invalidateQueries({ queryKey: ROULETTE_QUERY_KEY(tenantId) });
      qc.invalidateQueries({ queryKey: ["roulette-history", tenantId ?? "no-tenant"] });
      qc.invalidateQueries({ queryKey: ["roulette-audit", tenantId ?? "no-tenant"] });
      if (actorId && currentUserId && actorId !== currentUserId) {
        const summary = changedFields.length > 0 ? changedFields.slice(0, 3).join(", ") : "configuração";
        toast.info(`Roleta atualizada por outro usuário (${summary}). A página foi recarregada.`);
      }
    },
    [qc, currentUserId, tenantId],
  );

  useWsSubscription("roulette_config_updated", handler);
}

