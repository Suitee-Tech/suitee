import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({
  default: { post: vi.fn() },
}));

import api from "./api";
import { transactionService, type CreateTransactionBatchItem } from "./transaction.service";

const apiPost = api.post as unknown as ReturnType<typeof vi.fn>;

const items: CreateTransactionBatchItem[] = [
  {
    contract_id: "contract-1",
    type: "receita",
    description: "Recebimento manual",
    value: 1_000,
    date: "2026-08-13",
  },
  {
    contract_id: "contract-1",
    type: "despesa",
    description: "Despesa manual",
    value: 100,
    date: "2026-08-13",
  },
];

describe("transactionService.createBatch", () => {
  beforeEach(() => {
    apiPost.mockReset();
  });

  it("envia todas as linhas em uma chamada com uma operação comum", async () => {
    apiPost.mockResolvedValueOnce({ data: { data: [] } });

    await transactionService.createBatch(items, "manual-posting:operation-1");

    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(apiPost).toHaveBeenCalledWith(
      "/transactions/batch",
      { items },
      { headers: { "Idempotency-Key": "manual-posting:operation-1" } },
    );
  });

  it("inclui commissions relacionadas no mesmo comando atômico", async () => {
    apiPost.mockResolvedValueOnce({ data: { data: [] } });
    const commissions = [{
      deal_id: "deal-1",
      contract_id: "contract-1",
      broker_id: "broker-1",
      role: "fechamento",
      percentage: 100,
      amount: 100,
    }];

    const commissionItems: CreateTransactionBatchItem[] = [items[0], {
      contract_id: "contract-1",
      type: "comissao",
      description: "Comissão manual",
      value: 100,
      date: "2026-08-13",
      broker_id: "broker-1",
      role: "fechamento",
    }];

    await transactionService.createBatch(commissionItems, "manual-posting:operation-2", commissions);

    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(apiPost).toHaveBeenCalledWith(
      "/transactions/batch",
      { items: commissionItems, commissions },
      { headers: { "Idempotency-Key": "manual-posting:operation-2" } },
    );
  });
});
