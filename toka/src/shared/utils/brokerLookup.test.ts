import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getById: vi.fn(),
  getAll: vi.fn(),
}));

vi.mock("../services/broker.service", () => ({
  brokerService: {
    getById: mocks.getById,
    getAll: mocks.getAll,
  },
}));

import { resolveBrokersByIds } from "./brokerLookup";

describe("resolveBrokersByIds", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("faz fallback para GET /brokers quando GET /brokers/:id retorna 403", async () => {
    mocks.getById.mockRejectedValue({ response: { status: 403 } });
    mocks.getAll.mockResolvedValue({
      data: {
        data: [
          {
            id: "b-1",
            name: "Cauã de Souza",
            phone: "11992827347",
            creci: "CRECI-SP 333333-F",
          },
        ],
      },
    });

    const out = await resolveBrokersByIds(["b-1"]);
    expect(mocks.getAll).toHaveBeenCalledTimes(1);
    expect(out["b-1"]?.phone).toBe("11992827347");
    expect(out["b-1"]?.creci).toBe("CRECI-SP 333333-F");
  });
});
