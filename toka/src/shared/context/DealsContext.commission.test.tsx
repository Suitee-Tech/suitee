import type { PropsWithChildren } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DealDTO } from "../services/deal.service";
import { dealQueryKey, dealsListQueryKey } from "../deals/queries";
import { DealsProvider, useDealsContext } from "./DealsContext";

const mocks = vi.hoisted(() => ({
  getAll: vi.fn(),
  updateBrokerParticipations: vi.fn(),
  notifyApiError: vi.fn(),
}));

vi.mock("../services/deal.service", () => ({
  dealService: {
    getAll: mocks.getAll,
    updateBrokerParticipations: mocks.updateBrokerParticipations,
  },
}));

vi.mock("../services/errorToast", () => ({
  notifyApiError: mocks.notifyApiError,
}));

function dealDto(overrides: Partial<DealDTO> = {}): DealDTO {
  return {
    id: "deal-1",
    type: "SALE",
    status: "NEGOTIATION",
    property_id: "property-1",
    owner_id: "owner-1",
    customer_id: "lead-1",
    lead_id: "lead-1",
    broker_id: "broker-operator",
    broker_participations: [
      { broker_id: "broker-property", role: "captador", percentage: 100 },
    ],
    value: 980_000,
    commission: 6,
    created_at: "2026-08-28T10:00:00Z",
    updated_at: "2026-08-28T10:00:00Z",
    tenant_id: "tenant-a",
    ...overrides,
  };
}

describe("DealsProvider.updateBrokerParticipations", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    mocks.getAll.mockReset().mockResolvedValue({
      data: { data: [dealDto()] },
    });
    mocks.updateBrokerParticipations.mockReset();
    mocks.notifyApiError.mockReset();
  });

  function wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={queryClient}>
        <DealsProvider
          isAuthenticated
          companyId="tenant-a"
          permissionsLoading={false}
          canReadDeals
        >
          {children}
        </DealsProvider>
      </QueryClientProvider>
    );
  }

  it("publica a resposta persistida imediatamente no snapshot, detalhe e lista", async () => {
    const participations = [
      { broker_id: "broker-property", role: "captador" as const, percentage: 20 },
      { broker_id: "broker-lead", role: "fechamento" as const, percentage: 40 },
      { broker_id: "", role: "imobiliaria" as const, percentage: 40 },
    ];
    const persisted = dealDto({
      broker_participations: participations,
      updated_at: "2026-08-28T11:00:00Z",
    });
    mocks.updateBrokerParticipations.mockResolvedValue({
      data: { data: persisted },
    });

    const { result } = renderHook(() => useDealsContext(), { wrapper });
    await waitFor(() => expect(result.current.dealDTOs).toHaveLength(1));

    await act(async () => {
      await result.current.updateBrokerParticipations(
        "deal-1",
        participations,
      );
    });

    expect(mocks.updateBrokerParticipations).toHaveBeenCalledWith(
      "deal-1",
      participations,
      undefined,
    );
    expect(result.current.latestDeals["deal-1"]).toEqual(persisted);
    expect(queryClient.getQueryData(dealQueryKey("deal-1", "tenant-a"))).toEqual(persisted);
    expect(
      queryClient.getQueryData<DealDTO[]>(dealsListQueryKey(100, 0, "tenant-a")),
    ).toEqual([persisted]);
  });
});
