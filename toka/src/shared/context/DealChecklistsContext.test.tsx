import { renderHook, act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { DealDTO } from "../services/deal.service";
import { DealChecklistsProvider, useDealChecklistsContext } from "./DealChecklistsContext";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock("../services/errorToast", () => ({
  notifyApiError: vi.fn(),
}));

function makePersistedDeal(): DealDTO {
  return {
    id: "deal-100",
    tenant_id: "tenant-1",
    type: "SALE",
    status: "ANALYSIS",
    property_id: "prop-1",
    owner_id: "owner-1",
    customer_id: "cust-1",
    broker_id: "broker-1",
    value: 500_000,
    commission: 0,
    created_at: "2026-10-01T10:00:00.000Z",
    updated_at: "2026-10-01T10:00:00.000Z",
    checklist: [
      {
        id: "chk-general-1",
        storage_key: "",
        name: "Certidão de Estado Civil",
        category: "pessoal",
        status: "PENDING",
        required: true,
        solicited: false,
      },
      {
        id: "chk-existing-p3",
        storage_key: "",
        name: "Certidão de Estado Civil",
        category: "pessoal",
        party_id: "party-3",
        status: "PENDING",
        required: true,
        solicited: false,
      },
    ],
  };
}

describe("DealChecklistsContext — solicitar item de Geral para todas as partes", () => {
  const fetchDealById = vi.fn();
  const initChecklist = vi.fn();
  const addChecklistItem = vi.fn();
  const removeChecklistItem = vi.fn();
  const updateChecklistItemStatus = vi.fn();
  const solicitChecklistItem = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <DealChecklistsProvider
      isAuthenticated
      companyId="tenant-1"
      canReadDeals
      permissionsLoading={false}
      dealDTOs={[makePersistedDeal()]}
      fetchDealById={fetchDealById}
      initChecklist={initChecklist}
      addChecklistItem={addChecklistItem}
      removeChecklistItem={removeChecklistItem}
      updateChecklistItemStatus={updateChecklistItemStatus}
      solicitChecklistItem={solicitChecklistItem}
    >
      {children}
    </DealChecklistsProvider>
  );

  it("converte o item de Geral para a 1ª parte, clona para novas partes e reaproveita item já existente sem duplicar", async () => {
    addChecklistItem.mockResolvedValueOnce({
      ...makePersistedDeal(),
      checklist: [
        ...(makePersistedDeal().checklist ?? []),
        {
          id: "chk-created-p2",
          storage_key: "",
          name: "Certidão de Estado Civil",
          category: "pessoal",
          party_id: "party-2",
          status: "PENDING",
          required: true,
          solicited: false,
        },
      ],
    });
    solicitChecklistItem.mockResolvedValue(makePersistedDeal());
    fetchDealById.mockResolvedValueOnce({
      ...makePersistedDeal(),
      checklist: [
        {
          id: "chk-general-1",
          storage_key: "",
          name: "Certidão de Estado Civil",
          category: "pessoal",
          party_id: "party-1",
          status: "PENDING",
          required: true,
          solicited: true,
        },
        {
          id: "chk-created-p2",
          storage_key: "",
          name: "Certidão de Estado Civil",
          category: "pessoal",
          party_id: "party-2",
          status: "PENDING",
          required: true,
          solicited: true,
        },
        {
          id: "chk-existing-p3",
          storage_key: "",
          name: "Certidão de Estado Civil",
          category: "pessoal",
          party_id: "party-3",
          status: "PENDING",
          required: true,
          solicited: true,
        },
      ],
    });

    const { result } = renderHook(() => useDealChecklistsContext(), { wrapper });

    await act(async () => {
      await result.current.solicitItemForParties(
        "deal-100",
        "chk-general-1",
        ["party-1", "party-2", "party-3"],
        [{ key: "cpf", label: "CPF", type: "text", required: true }],
        "upload",
      );
    });

    expect(solicitChecklistItem).toHaveBeenNthCalledWith(
      1,
      "deal-100",
      "chk-general-1",
      "party-1",
      [{ key: "cpf", label: "CPF", type: "text", required: true }],
      "upload",
    );
    expect(addChecklistItem).toHaveBeenCalledTimes(1);
    expect(addChecklistItem).toHaveBeenCalledWith(
      "deal-100",
      expect.objectContaining({
        name: "Certidão de Estado Civil",
        party_id: "party-2",
        request_mode: "upload",
      }),
    );
    expect(solicitChecklistItem).toHaveBeenNthCalledWith(
      2,
      "deal-100",
      "chk-created-p2",
      "party-2",
      [{ key: "cpf", label: "CPF", type: "text", required: true }],
      "upload",
    );
    expect(solicitChecklistItem).toHaveBeenNthCalledWith(
      3,
      "deal-100",
      "chk-existing-p3",
      "party-3",
      [{ key: "cpf", label: "CPF", type: "text", required: true }],
      "upload",
    );
    expect(fetchDealById).toHaveBeenCalledWith("deal-100");
    expect(result.current.dealChecklists["deal-100"]).toHaveLength(3);
    expect(result.current.dealChecklists["deal-100"].every((i) => i.solicited && !!i.partyId)).toBe(true);
  });

  it("omite toast individual quando addChecklistItem recebe { silent: true }", async () => {
    const { toast } = await import("sonner");
    addChecklistItem.mockResolvedValueOnce({
      ...makePersistedDeal(),
      checklist: [
        ...(makePersistedDeal().checklist ?? []),
        {
          id: "chk-silent-1",
          storage_key: "",
          name: "RG do Fiador",
          category: "pessoal",
          status: "PENDING",
          required: true,
          solicited: false,
        },
      ],
    });

    const { result } = renderHook(() => useDealChecklistsContext(), { wrapper });

    await act(async () => {
      await result.current.addChecklistItem(
        "deal-100",
        {
          name: "RG do Fiador",
          category: "pessoal",
          required: true,
        },
        { silent: true },
      );
    });

    expect(addChecklistItem).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
  });
});
