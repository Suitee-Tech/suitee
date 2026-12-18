import { afterEach, describe, expect, it, vi } from "vitest";

const ENV_KEY = "__TOCA_ENV__";

async function loadFlags() {
  vi.resetModules();
  return (await import("./flags")).flags;
}

describe("flags.multiPartyUI", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>)[ENV_KEY];
    vi.unstubAllEnvs();
  });

  it("permanece ativada por padrão quando VITE_MULTI_PARTY_UI não é informada", async () => {
    vi.stubEnv("VITE_MULTI_PARTY_UI", "");
    delete (globalThis as Record<string, unknown>)[ENV_KEY];
    // No Vitest, import.meta.env pode carregar VITE_MULTI_PARTY_UI="" se sobrescrito;
    // removendo a chave garantimos testar o fallback de getEnvBool.
    delete (import.meta.env as Record<string, unknown>).VITE_MULTI_PARTY_UI;
    const loaded = await loadFlags();
    expect(loaded.multiPartyUI).toBe(true);
  });

  it("respeita VITE_MULTI_PARTY_UI=false no runtime env", async () => {
    (globalThis as Record<string, unknown>)[ENV_KEY] = { VITE_MULTI_PARTY_UI: "false" };
    const loaded = await loadFlags();
    expect(loaded.multiPartyUI).toBe(false);
  });

  it("aceita 'true' e '1' no runtime env", async () => {
    (globalThis as Record<string, unknown>)[ENV_KEY] = { VITE_MULTI_PARTY_UI: "1" };
    expect((await loadFlags()).multiPartyUI).toBe(true);

    (globalThis as Record<string, unknown>)[ENV_KEY] = { VITE_MULTI_PARTY_UI: "true" };
    expect((await loadFlags()).multiPartyUI).toBe(true);
  });
});
