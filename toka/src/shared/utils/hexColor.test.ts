import { describe, expect, it } from "vitest";

import { isHexColor, normalizeHexColor } from "./hexColor";

describe("normalizeHexColor", () => {
  it("normaliza caixa e espaços para o formato do seletor de cores", () => {
    expect(normalizeHexColor("  #1C905B ")).toBe("#1c905b");
    expect(normalizeHexColor("1c905b")).toBe("#1c905b");
  });

  it("expande a forma curta", () => {
    expect(normalizeHexColor("#abc")).toBe("#aabbcc");
  });

  it("recusa o que o tema não conseguiria aplicar", () => {
    for (const invalid of ["", "#", "#12", "#12345", "#1234567", "rgb(1,2,3)", "#gggggg", "verde", null, undefined]) {
      expect(normalizeHexColor(invalid as string)).toBeNull();
      expect(isHexColor(invalid as string)).toBe(false);
    }
  });

  it("aceita o que é cor de verdade", () => {
    expect(isHexColor("#FFF")).toBe(true);
    expect(isHexColor("#1C905B")).toBe(true);
  });
});
