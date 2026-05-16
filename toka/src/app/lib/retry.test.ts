import { describe, expect, it, vi } from "vitest";
import { retry } from "./retry";

describe("retry", () => {
  it("retorna o valor na primeira tentativa quando fn resolve", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    const result = await retry(fn);
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retenta erros de rede (sem response) até sucesso", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("network error"))
      .mockRejectedValueOnce(new Error("network error"))
      .mockResolvedValueOnce("ok");
    const result = await retry(fn, { attempts: 3, baseDelayMs: 1 });
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("retenta 5xx até sucesso", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce({ response: { status: 500 } })
      .mockResolvedValueOnce("ok");
    const result = await retry(fn, { attempts: 3, baseDelayMs: 1 });
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("retenta 429 (rate limit)", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce({ response: { status: 429 } })
      .mockResolvedValueOnce("ok");
    const result = await retry(fn, { attempts: 3, baseDelayMs: 1 });
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("NÃO retenta erro 4xx (request inválida)", async () => {
    const err = { response: { status: 400 } };
    const fn = vi.fn().mockRejectedValue(err);
    await expect(retry(fn, { attempts: 3, baseDelayMs: 1 })).rejects.toEqual(err);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("NÃO retenta 401 nem 403", async () => {
    const fn = vi.fn().mockRejectedValue({ response: { status: 401 } });
    await expect(retry(fn, { attempts: 3, baseDelayMs: 1 })).rejects.toBeDefined();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("desiste após esgotar as tentativas e relança o último erro", async () => {
    const err = new Error("persistent failure");
    const fn = vi.fn().mockRejectedValue(err);
    await expect(retry(fn, { attempts: 2, baseDelayMs: 1 })).rejects.toEqual(err);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("chama onRetry antes de cada nova tentativa", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("blip"))
      .mockRejectedValueOnce(new Error("blip"))
      .mockResolvedValueOnce("ok");
    const onRetry = vi.fn();
    await retry(fn, { attempts: 3, baseDelayMs: 1, onRetry });
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenNthCalledWith(1, 1, expect.any(Error));
    expect(onRetry).toHaveBeenNthCalledWith(2, 2, expect.any(Error));
  });

  it("respeita shouldRetry customizado", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("any"));
    const shouldRetry = vi.fn().mockReturnValue(false);
    await expect(retry(fn, { attempts: 3, baseDelayMs: 1, shouldRetry })).rejects.toBeDefined();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(shouldRetry).toHaveBeenCalledTimes(1);
  });

  it("aplica backoff exponencial entre tentativas", async () => {
    const start = Date.now();
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("blip"))
      .mockRejectedValueOnce(new Error("blip"))
      .mockResolvedValueOnce("ok");
    await retry(fn, { attempts: 3, baseDelayMs: 30 });
    const elapsed = Date.now() - start;
    // Após 1ª falha espera 30ms, após 2ª falha espera 60ms → total ≥ 90ms.
    expect(elapsed).toBeGreaterThanOrEqual(90);
  });
});
