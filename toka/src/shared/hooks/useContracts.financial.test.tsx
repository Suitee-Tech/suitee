import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PropsWithChildren } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chargeService } from "../services/charge.service";
import { contractService } from "../services/contract.service";
import { transferService } from "../services/transfer.service";
import {
  useAdjustContractMutation,
  useContractTransfersQuery,
  useMarkChargePaidMutation,
  useProcessTransferMutation,
} from "./useContracts";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}));

vi.mock("../services/contract.service", () => ({
  contractService: {
    readjust: vi.fn(),
  },
}));

vi.mock("../services/charge.service", () => ({
  chargeService: {
    markPaid: vi.fn(),
    create: vi.fn(),
  },
}));

vi.mock("../services/transfer.service", () => ({
  transferService: {
    getAll: vi.fn(),
    create: vi.fn(),
    approve: vi.fn(),
    process: vi.fn(),
  },
}));

const setup = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, invalidate, wrapper };
};

describe("financial contract mutations", () => {
  beforeEach(() => vi.clearAllMocks());

  it("encaminha comprovante e observação ao processar o repasse", async () => {
    vi.mocked(transferService.process).mockResolvedValue({ data: { id: "transfer-1" } } as never);
    const { queryClient, wrapper, invalidate } = setup();
    queryClient.setQueryData(["contracts", "no-tenant", "contract-1", "transfers"], [{ id: "tr-single" }]);
    queryClient.setQueryData(["contracts", "no-tenant", "c-old,contract-1", "transfers"], [{ id: "tr-chain" }]);
    const { result } = renderHook(() => useProcessTransferMutation("contract-1"), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        transferId: "transfer-1",
        evidence: { proof_url: "https://proof.example/transfer.pdf", note: "PIX conferido" },
      });
    });

    expect(transferService.process).toHaveBeenCalledWith("transfer-1", {
      proof_url: "https://proof.example/transfer.pdf",
      note: "PIX conferido",
    });
    expect(invalidate).toHaveBeenCalledWith({ predicate: expect.any(Function) });
    expect(queryClient.getQueryState(["contracts", "no-tenant", "contract-1", "transfers"])?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(["contracts", "no-tenant", "c-old,contract-1", "transfers"])?.isInvalidated).toBe(true);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["lancamentos", "no-tenant", "transfers"] });
  });

  it("atualiza cobranças, repasses e obrigações após registrar recebimento", async () => {
    vi.mocked(chargeService.markPaid).mockResolvedValue({ data: { id: "charge-1" } } as never);
    const { queryClient, wrapper, invalidate } = setup();
    queryClient.setQueryData(["contracts", "no-tenant", "contract-1", "transfers"], [{ id: "tr-single" }]);
    queryClient.setQueryData(["contracts", "no-tenant", "c-old,contract-1", "transfers"], [{ id: "tr-chain" }]);
    const { result } = renderHook(() => useMarkChargePaidMutation("contract-1"), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        chargeId: "charge-1",
        data: { payment_method: "pix", paid_amount: 900, paid_at: "2026-09-07T12:00:00.000Z" },
      });
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["contracts", "no-tenant", "contract-1", "charges"] });
    expect(invalidate).toHaveBeenCalledWith({ predicate: expect.any(Function) });
    expect(queryClient.getQueryState(["contracts", "no-tenant", "contract-1", "transfers"])?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(["contracts", "no-tenant", "c-old,contract-1", "transfers"])?.isInvalidated).toBe(true);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["lancamentos", "no-tenant", "charges"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["lancamentos", "no-tenant", "transfers"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["lancamentos", "no-tenant", "commissions"] });
  });

  it("chama POST /contracts/:id/readjust ao aplicar reajuste em Locações e invalida caches relacionados", async () => {
    vi.mocked(contractService.readjust).mockResolvedValue({
      id: "contract-1",
      value: 2750,
      adjust_index: "IPCA",
      next_adjustment: "2027-12-01",
    } as never);
    const { wrapper, invalidate } = setup();
    const { result } = renderHook(() => useAdjustContractMutation(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        id: "contract-1",
        data: {
          index_name: "IPCA",
          index_value: 10,
          effective_from: "2026-12-11T00:00:00Z",
          next_adjustment: "2027-12-01",
          note: "Reajuste anual",
        },
      });
    });

    expect(contractService.readjust).toHaveBeenCalledWith("contract-1", {
      index_name: "IPCA",
      index_value: 10,
      new_value: undefined,
      effective_from: "2026-12-11T00:00:00Z",
      next_adjustment: "2027-12-01",
      note: "Reajuste anual",
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["contracts", "no-tenant", "detail", "contract-1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["contracts", "no-tenant", "contract-1", "rental-charge-config"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["rentals", "no-tenant"] });
  });

  it("carrega e deduplica repasses ao longo da cadeia de renovação", async () => {
    vi.mocked(transferService.getAll)
      .mockResolvedValueOnce({ data: [{ id: "tr-old", contract_id: "c-old" }, { id: "tr-shared", contract_id: "c-old" }] } as never)
      .mockResolvedValueOnce({ data: [{ id: "tr-new", contract_id: "c-new" }, { id: "tr-shared", contract_id: "c-new" }] } as never);
    const { wrapper } = setup();
    const { result } = renderHook(() => useContractTransfersQuery(["c-old", "c-new"]), { wrapper });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(transferService.getAll).toHaveBeenCalledWith({ contract_id: "c-old", limit: 200 });
    expect(transferService.getAll).toHaveBeenCalledWith({ contract_id: "c-new", limit: 200 });
    expect(result.current.data?.map((t) => t.id)).toEqual(["tr-old", "tr-shared", "tr-new"]);
  });

  it("invalida também queries com dealId ao registrar recebimento no contrato", async () => {
    vi.mocked(chargeService.markPaid).mockResolvedValue({ data: { id: "charge-1" } } as never);
    const { queryClient, wrapper } = setup();
    queryClient.setQueryData(["contracts", "no-tenant", "contract-1", "charges", "deal-99"], [{ id: "c1" }]);
    const { result } = renderHook(() => useMarkChargePaidMutation("contract-1"), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        chargeId: "charge-1",
        data: { payment_method: "pix", paid_amount: 900, paid_at: "2026-09-07T12:00:00.000Z" },
      });
    });

    expect(
      queryClient.getQueryState(["contracts", "no-tenant", "contract-1", "charges", "deal-99"])?.isInvalidated,
    ).toBe(true);
  });
});
