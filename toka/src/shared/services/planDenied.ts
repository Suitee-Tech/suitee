export const PLAN_DENIED_EVENT = "suitee:plan-denied";

export type PlanDeniedCode =
  | "plan_required"
  | "plan_upgrade_required"
  | "plan_limit_reached";

export interface PlanDeniedDetail {
  code: PlanDeniedCode;
  status: number;
  message: string;
  feature?: string;
  resource?: string;
  used?: number;
  limit?: number;
  plan_tier?: string;
  upgrade_url: string;
}

const PLAN_DENIED_CODES = new Set<string>([
  "plan_required",
  "plan_upgrade_required",
  "plan_limit_reached",
]);

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function readNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function parsePlanDeniedDetail(err: unknown): PlanDeniedDetail | null {
  const response = (err as { response?: { status?: unknown; data?: unknown } } | null)?.response;
  const status = typeof response?.status === "number" ? response.status : undefined;
  if (status !== 402 && status !== 403) {
    return null;
  }

  const body =
    response?.data && typeof response.data === "object"
      ? (response.data as Record<string, unknown>)
      : undefined;
  const nested =
    body?.data && typeof body.data === "object"
      ? (body.data as Record<string, unknown>)
      : body;

  const rawCode = readString(body?.code) ?? readString(body?.error) ?? readString(nested?.code);
  if (status === 403 && (!rawCode || !PLAN_DENIED_CODES.has(rawCode))) {
    return null;
  }

  const code: PlanDeniedCode =
    rawCode === "plan_upgrade_required" || rawCode === "plan_limit_reached" || rawCode === "plan_required"
      ? rawCode
      : "plan_required";

  const feature = readString(nested?.feature) ?? readString(body?.feature);

  const defaultMessage =
    code === "plan_upgrade_required"
      ? feature === "custom_domain"
        ? "O domínio próprio faz parte do plano Enterprise sob consulta."
        : "Este recurso faz parte do plano Pro. Faça upgrade para liberar."
      : code === "plan_limit_reached"
        ? "Limite do seu plano atingido. Faça upgrade para ampliar sua capacidade."
        : "Seu período gratuito ou assinatura encerrou. Escolha um plano para continuar.";

  return {
    code,
    status,
    message: readString(body?.message) ?? readString(nested?.message) ?? defaultMessage,
    feature,
    resource: readString(nested?.resource) ?? readString(body?.resource),
    used: readNumber(nested?.used),
    limit: readNumber(nested?.limit),
    plan_tier: readString(nested?.plan_tier),
    upgrade_url: readString(nested?.upgrade_url) ?? "/assinatura",
  };
}

export function isPlanDeniedError(err: unknown): boolean {
  return parsePlanDeniedDetail(err) !== null;
}

export function dispatchPlanDeniedError(err: unknown): PlanDeniedDetail | null {
  const detail = parsePlanDeniedDetail(err);
  if (!detail) {
    return null;
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent<PlanDeniedDetail>(PLAN_DENIED_EVENT, { detail }));
  }
  return detail;
}
