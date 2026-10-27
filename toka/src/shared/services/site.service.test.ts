import { describe, expect, it } from "vitest";

import { previewSiteUrl, suggestSiteSlug, validateSiteSlug } from "./site.service";

describe("site.service — contrato do host comercial", () => {
  it("monta o preview com o sufixo configurado no servidor", () => {
    expect(previewSiteUrl("https", "imobiliaria-cariri", "imoveis.suitee.com.br")).toBe(
      "https://imobiliaria-cariri.imoveis.suitee.com.br",
    );
    expect(previewSiteUrl("http", "cariri", "imoveis.localhost")).toBe(
      "http://cariri.imoveis.localhost",
    );
    expect(previewSiteUrl("https", "", "imoveis.suitee.com.br")).toBe("");
    expect(previewSiteUrl("http", "cariri", "imoveis.localhost", "3002")).toBe(
      "http://cariri.imoveis.localhost:3002",
    );
    expect(previewSiteUrl("https", "cariri", "imoveis.suitee.com.br", "")).toBe(
      "https://cariri.imoveis.suitee.com.br",
    );
  });

  it("recusa marcas reservadas e malformadas", () => {
    for (const slug of [
      "www", "app", "api", "admin", "portal", "sites", "mail", "cdn", "imoveis", "suitee",
      "login", "painel", "teste", "demo", "imobiliaria", "imovel",
    ]) {
      expect(validateSiteSlug(slug)).not.toBeNull();
    }
    expect(validateSiteSlug("123")).not.toBeNull();
    expect(validateSiteSlug("2026")).not.toBeNull();
    expect(validateSiteSlug("ab")).not.toBeNull();
    expect(validateSiteSlug("cariri-")).not.toBeNull();
    expect(validateSiteSlug("-cariri")).not.toBeNull();
    expect(validateSiteSlug("ca--riri")).not.toBeNull();
    expect(validateSiteSlug("Cariri")).not.toBeNull();
  });

  it("aceita as marcas válidas que o backend aceita", () => {
    for (const slug of ["cariri", "imobiliaria-cariri", "casa-2", "a1b"]) {
      expect(validateSiteSlug(slug)).toBeNull();
    }
  });

  it("sugere um slug semântico a partir do nome, sem acentos", () => {
    expect(suggestSiteSlug("Imobiliária Cariri")).toBe("imobiliaria-cariri");
    expect(suggestSiteSlug("  João & Cia Imóveis  ")).toBe("joao-cia-imoveis");
    expect(suggestSiteSlug("123")).toBe("123");
    expect(suggestSiteSlug("")).toBe("");
  });
});
