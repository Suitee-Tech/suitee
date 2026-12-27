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

  it("resolve via GET /brokers sem disparar GET /brokers/:id para IDs ausentes", async () => {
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

    const out = await resolveBrokersByIds(["b-1", "missing-user-id"]);
    expect(mocks.getAll).toHaveBeenCalledTimes(1);
    expect(mocks.getById).not.toHaveBeenCalled();
    expect(out["b-1"]?.phone).toBe("11992827347");
    expect(out["b-1"]?.creci).toBe("CRECI-SP 333333-F");
    expect(out["missing-user-id"]).toBeUndefined();
  });

  it("faz fallback para GET /brokers/:id quando GET /brokers falha", async () => {
    mocks.getAll.mockRejectedValue({ response: { status: 403 } });
    mocks.getById.mockResolvedValue({
      data: {
        data: {
          id: "b-2",
          name: "Ana Corretora",
          phone: "11999999999",
          creci: "CRECI-SP 123456-F",
        },
      },
    });

    const out = await resolveBrokersByIds(["b-2"]);
    expect(mocks.getAll).toHaveBeenCalledTimes(1);
    expect(mocks.getById).toHaveBeenCalledWith("b-2");
    expect(out["b-2"]?.name).toBe("Ana Corretora");
  });
});
