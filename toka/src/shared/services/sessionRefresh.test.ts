import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isSessionRefreshActive,
  isTransientRefreshError,
  resetSessionRefreshForTests,
  runSessionRefresh,
  subscribeSessionRefresh,
} from "./sessionRefresh";

afterEach(() => {
  resetSessionRefreshForTests();
});

/**
 * O Supabase invalida a sessão ao ver REUSO de refresh token: se o boot do
 * AuthProvider, o interceptor do httpClient e a recuperação por foco trocarem o
 * token ao mesmo tempo, o segundo pedido derruba o usuário. Por isso a troca é
 * single-flight.
 */
describe("sessionRefresh", () => {
  it("executa a troca uma única vez para chamadas concorrentes", async () => {
    const work = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return "novo-token";
    });

    const [a, b, c] = await Promise.all([
      runSessionRefresh(work),
      runSessionRefresh(work),
      runSessionRefresh(work),
    ]);

    expect(a).toBe("novo-token");
    expect(b).toBe("novo-token");
    expect(c).toBe("novo-token");
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("libera nova troca depois que a anterior termina", async () => {
    const work = vi.fn(async () => "token");
    await runSessionRefresh(work);
    await runSessionRefresh(work);
    expect(work).toHaveBeenCalledTimes(2);
  });

  it("avisa os interessados enquanto a renovação está em andamento", async () => {
    const states: boolean[] = [];
    subscribeSessionRefresh((active) => states.push(active));

    await runSessionRefresh(async () => {
      expect(isSessionRefreshActive()).toBe(true);
      return "token";
    });

    expect(states).toEqual([true, false]);
    expect(isSessionRefreshActive()).toBe(false);
  });

  it("propaga o erro e volta ao estado ocioso", async () => {
    await expect(runSessionRefresh(async () => {
      throw new Error("refresh recusado");
    })).rejects.toThrow("refresh recusado");

    expect(isSessionRefreshActive()).toBe(false);
  });
});

describe("isTransientRefreshError", () => {
  it("reconhece 5xx e falha de rede como transitórios", () => {
    expect(isTransientRefreshError({ response: { status: 503 } })).toBe(true);
    expect(isTransientRefreshError({ response: { status: 504 } })).toBe(true);
    expect(isTransientRefreshError({ isAxiosError: true, config: {} })).toBe(true);
  });

  it("trata 400/401/403 e erros genéricos sem response HTTP como rejeição de sessão", () => {
    expect(isTransientRefreshError({ response: { status: 401 } })).toBe(false);
    expect(isTransientRefreshError({ response: { status: 400 } })).toBe(false);
    expect(isTransientRefreshError({ response: { status: 403 } })).toBe(false);
    expect(isTransientRefreshError(new Error("No access token"))).toBe(false);
  });
});

describe("concorrência entre refreshAdminAccessToken e refreshTokenRequest", () => {
  it("compartilha uma única chamada /auth/refresh e preserva os tipos de retorno esperados", async () => {
    const [{ default: api, getAccessToken, refreshAdminAccessToken }, { refreshTokenRequest }] =
      await Promise.all([import("./api"), import("./auth.service")]);

    const postSpy = vi.spyOn(api, "post").mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return { data: { data: { access_token: "token-unificado-123" } } };
    });

    try {
      const [tokenStr, loginObj] = await Promise.all([
        refreshAdminAccessToken(),
        refreshTokenRequest(),
      ]);

      expect(postSpy).toHaveBeenCalledTimes(1);
      expect(tokenStr).toBe("token-unificado-123");
      expect(typeof tokenStr).toBe("string");
      expect(loginObj).toEqual({ access_token: "token-unificado-123" });
      expect(getAccessToken()).toBe("token-unificado-123");
    } finally {
      postSpy.mockRestore();
    }
  });
});
