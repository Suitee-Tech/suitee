import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOGIN_BANNER_ID,
  LOGIN_BANNERS,
  findLoginBanner,
  resolveLoginBanner,
} from "./loginBanners";

const srcOf = (id: string) => LOGIN_BANNERS.find((banner) => banner.id === id)?.src;
const defaultSrc = () => findLoginBanner(DEFAULT_LOGIN_BANNER_ID)?.src;

describe("loginBanners", () => {
  it("registra todo preset com id, rotulo e imagem", () => {
    expect(LOGIN_BANNERS.length).toBeGreaterThan(0);
    for (const banner of LOGIN_BANNERS) {
      expect(banner.id).toBeTruthy();
      expect(banner.label).toBeTruthy();
      expect(banner.src).toBeTruthy();
    }
  });

  it("mantem o preset padrao dentro do registro", () => {
    expect(findLoginBanner(DEFAULT_LOGIN_BANNER_ID)).toBeDefined();
    expect(defaultSrc()).toBeTruthy();
  });

  it("nao repete ids", () => {
    const ids = LOGIN_BANNERS.map((banner) => banner.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("resolveLoginBanner", () => {
  // A ordem importa: a imobiliária pode escolher um preset E ter enviado uma
  // imagem; a imagem enviada é a decisão mais recente e mais específica.
  it("prefere a imagem enviada pela imobiliaria sobre o preset", () => {
    expect(resolveLoginBanner("room", "https://cdn.exemplo.com/banner.png")).toBe(
      "https://cdn.exemplo.com/banner.png",
    );
  });

  it("usa o preset escolhido quando nao ha imagem propria", () => {
    expect(resolveLoginBanner("cliente", "")).toBe(srcOf("cliente"));
  });

  it("cai no preset padrao quando nada foi escolhido", () => {
    expect(resolveLoginBanner(undefined, undefined)).toBe(defaultSrc());
    expect(resolveLoginBanner(null, null)).toBe(defaultSrc());
    expect(resolveLoginBanner("", "")).toBe(defaultSrc());
  });

  // Um id removido do registro não pode deixar o painel sem imagem: é o caso de
  // um tenant que escolheu um preset que depois saiu do código.
  it("cai no padrao quando o preset e desconhecido", () => {
    expect(resolveLoginBanner("preset-que-nao-existe", "")).toBe(defaultSrc());
  });

  it("ignora imagem propria em branco", () => {
    expect(resolveLoginBanner("trm", "   ")).toBe(srcOf("trm"));
  });

  it("devolve uma imagem real, nunca um src vazio", () => {
    expect(resolveLoginBanner(undefined, undefined)).toMatch(/\.webp$/);
  });
});
