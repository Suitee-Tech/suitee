import { describe, it, expect, vi } from "vitest";
import {
  PLAN_DENIED_EVENT,
  dispatchPlanDeniedError,
  isPlanDeniedError,
  parsePlanDeniedDetail,
} from "./planDenied";

describe("planDenied helpers", () => {
  it("parses 402 plan_required payload and dispatches global event", () => {
    const handler = vi.fn();
    window.addEventListener(PLAN_DENIED_EVENT, handler);

    const err = {
      response: {
        status: 402,
        data: {
          success: false,
          code: "plan_required",
          message: "Seu período gratuito encerrou.",
          data: { feature: "crm", upgrade_url: "/assinatura" },
        },
      },
    };

    const detail = dispatchPlanDeniedError(err);
    expect(detail).toEqual({
      code: "plan_required",
      status: 402,
      message: "Seu período gratuito encerrou.",
      feature: "crm",
      resource: undefined,
      used: undefined,
      limit: undefined,
      plan_tier: undefined,
      upgrade_url: "/assinatura",
    });
    expect(isPlanDeniedError(err)).toBe(true);
    expect(handler).toHaveBeenCalledOnce();
    window.removeEventListener(PLAN_DENIED_EVENT, handler);
  });

  it("parses 403 plan_limit_reached and ignores standard 403 permissions", () => {
    const quotaErr = {
      response: {
        status: 403,
        data: {
          code: "plan_limit_reached",
          message: "Limite de leads atingido.",
          data: { resource: "leads", used: 200, limit: 200, plan_tier: "starter" },
        },
      },
    };
    expect(parsePlanDeniedDetail(quotaErr)).toMatchObject({
      code: "plan_limit_reached",
      resource: "leads",
      used: 200,
      limit: 200,
      plan_tier: "starter",
    });

    const rbacErr = { response: { status: 403, data: { message: "permission denied" } } };
    expect(isPlanDeniedError(rbacErr)).toBe(false);
    expect(dispatchPlanDeniedError(rbacErr)).toBeNull();
  });
});
