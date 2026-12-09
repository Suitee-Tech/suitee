import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  get: vi.fn(),
}));

vi.mock("./api", () => ({
  default: {
    get: apiMocks.get,
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

import { brokerService } from "./broker.service";

describe("brokerService.getAll", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("solicita limit=200 na primeira página e pagina até completar meta.total", async () => {
    const page1 = Array.from({ length: 200 }, (_, i) => ({ id: `b-${i}` }));
    const page2 = [{ id: "b-200" }, { id: "b-201" }];

    apiMocks.get
      .mockResolvedValueOnce({ data: { data: page1, meta: { total: 202 } } })
      .mockResolvedValueOnce({ data: { data: page2, meta: { total: 202 } } });

    const res = await brokerService.getAll();

    expect(apiMocks.get).toHaveBeenNthCalledWith(1, "/brokers", {
      params: { limit: 200, offset: 0 },
    });
    expect(apiMocks.get).toHaveBeenNthCalledWith(2, "/brokers", {
      params: { limit: 200, offset: 200 },
    });
    expect(res.data.data).toHaveLength(202);
    expect(res.data.data[201].id).toBe("b-201");
  });
});
