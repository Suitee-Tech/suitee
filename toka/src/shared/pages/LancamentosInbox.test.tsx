import { describe, expect, it } from "vitest";

import { parseOperationView } from "./lancamentosView";

// Relato: /financeiro/lancamentos deve abrir na PLANILHA; o cartão é o modo
// explícito (`?view=cards`). Antes o padrão era cartão e a planilha exigia
// `?view=sheet` na URL.
describe("visualização padrão de lançamentos", () => {
  it("abre na planilha quando a URL não diz nada", () => {
    expect(parseOperationView(null)).toBe("sheet");
    expect(parseOperationView("")).toBe("sheet");
  });
  it("respeita a escolha explícita do operador", () => {
    expect(parseOperationView("cards")).toBe("cards");
    expect(parseOperationView("sheet")).toBe("sheet");
  });
  it("ignora valor desconhecido caindo no padrão (planilha)", () => {
    expect(parseOperationView("tabela")).toBe("sheet");
  });
});
