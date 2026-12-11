import { describe, expect, it, vi } from "vitest";
import api from "./api";
import { contractService } from "./contract.service";

describe("contractService distrato methods", () => {
  it("dispatches distrato signature request and unwraps contract", async () => {
    const postSpy = vi.spyOn(api, "post").mockResolvedValue({
      data: {
        data: {
          id: "ct-1",
          status: "TERMINATED",
          termination: {
            terminated_at: "2026-12-10T20:00:00Z",
            distrato_status: "PENDING",
          },
        },
      },
    } as any);

    try {
      const updated = await contractService.sendDistratoForSignature("ct-1", { locale: "pt-BR" });
      expect(postSpy).toHaveBeenCalledWith("/contracts/ct-1/distrato/send-for-signature", { locale: "pt-BR" });
      expect(updated.termination?.distrato_status).toBe("PENDING");
    } finally {
      postSpy.mockRestore();
    }
  });

  it("returns null on 404 and URL on 200 for signed distrato PDF", async () => {
    const getSpy = vi
      .spyOn(api, "get")
      .mockRejectedValueOnce({ response: { status: 404 } })
      .mockResolvedValueOnce({
        data: {
          data: {
            url: "https://minio.local/distrato.pdf",
            source: "minio",
            status: "SIGNED",
          },
        },
      } as any);

    try {
      await expect(contractService.getDistratoSignedFileUrl("ct-1")).resolves.toBeNull();
      await expect(contractService.getDistratoSignedFileUrl("ct-1")).resolves.toEqual({
        url: "https://minio.local/distrato.pdf",
        source: "minio",
        status: "SIGNED",
      });
      expect(getSpy).toHaveBeenCalledWith("/contracts/ct-1/distrato/signed-file");
    } finally {
      getSpy.mockRestore();
    }
  });
});
