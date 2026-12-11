import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChecklistItemDTO, DealDTO } from "../../../shared/services/deal.service";
import { useChecklistRow } from "./useChecklistRow";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("useChecklistRow", () => {
  it("submits strictly the fields requested by the checklist item without echoing preexisting phone", async () => {
    const onUpdatePartyFields = vi.fn().mockResolvedValue(undefined);
    const item: ChecklistItemDTO = {
      id: "chk-cpf",
      name: "CPF",
      category: "pessoal",
      required: true,
      status: "PENDING",
      storage_key: "",
      solicited: true,
      request_mode: "form",
      party_id: "party-1",
      requested_fields: [{ key: "cpf", label: "CPF", type: "text", required: true }],
    };
    const dealParties: DealDTO["parties"] = [
      {
        id: "party-1",
        name: "Amaranta Juvenil",
        email: "amaranta@gmail.com",
        phone: "(11) 92838-4433",
        document: "",
        role: "buyer",
        is_primary: true,
        created_at: "2026-12-10T10:00:00Z",
        updated_at: "2026-12-10T10:00:00Z",
      },
    ];

    const { result } = renderHook(() =>
      useChecklistRow({
        item,
        onUpload: vi.fn(),
        onUpdatePartyFields,
        dealParties,
      }),
    );

    act(() => {
      result.current.setCpf("684.205.731-08");
    });

    await act(async () => {
      const ok = await result.current.handleSaveFields();
      expect(ok).toBe(true);
    });

    expect(onUpdatePartyFields).toHaveBeenCalledTimes(1);
    expect(onUpdatePartyFields).toHaveBeenCalledWith("chk-cpf", {
      document: "68420573108",
    });
  });
});
