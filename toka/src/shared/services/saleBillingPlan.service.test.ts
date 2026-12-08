import { describe, expect, it, vi } from "vitest";
import api from "./api";
import { saleBillingPlanService } from "./saleBillingPlan.service";

describe("saleBillingPlanService", () => {
  it("silently returns null when draft or billing plan returns 404", async () => {
    const notFound = { response: { status: 404 } };
    const getSpy = vi.spyOn(api, "get").mockRejectedValue(notFound);

    try {
      await expect(saleBillingPlanService.getDraft("deal-1")).resolves.toBeNull();
      expect(getSpy).toHaveBeenCalledWith(
        "/sale-billing-plans/drafts/deals/deal-1",
        expect.objectContaining({ _ignoreDiagnosticStatuses: [404] }),
      );

      await expect(saleBillingPlanService.getByContractId("contract-1")).resolves.toBeNull();
      expect(getSpy).toHaveBeenCalledWith(
        "/sale-billing-plans/contracts/contract-1",
        expect.objectContaining({ _ignoreDiagnosticStatuses: [404] }),
      );
    } finally {
      getSpy.mockRestore();
    }
  });
});
