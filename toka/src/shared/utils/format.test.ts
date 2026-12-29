import { describe, expect, it } from "vitest";
import { formatCount, formatDecimalBR } from "./format";

describe("formatDecimalBR", () => {
  it("formats decimals with pt-BR comma separator", () => {
    expect(formatDecimalBR(12.5)).toBe("12,5");
    expect(formatDecimalBR(12.345, 2)).toBe("12,35");
    expect(formatDecimalBR(1234.5)).toBe("1.234,5");
    expect(formatDecimalBR(0)).toBe("0");
  });

  it("returns em dash for missing or non-finite values", () => {
    expect(formatDecimalBR(null)).toBe("—");
    expect(formatDecimalBR(undefined)).toBe("—");
    expect(formatDecimalBR(Number.NaN)).toBe("—");
    expect(formatDecimalBR(Number.POSITIVE_INFINITY)).toBe("—");
  });
});

describe("formatCount", () => {
  it("handles singular and plural forms naturally in pt-BR", () => {
    expect(formatCount(0, "cobrança", "cobranças")).toBe("0 cobranças");
    expect(formatCount(1, "cobrança", "cobranças")).toBe("1 cobrança");
    expect(formatCount(2, "cobrança", "cobranças")).toBe("2 cobranças");
    expect(formatCount(1250, "registro", "registros")).toBe("1.250 registros");
  });

  it("returns em dash with plural noun for missing or non-finite counts", () => {
    expect(formatCount(null, "caso criado", "casos criados")).toBe("— casos criados");
    expect(formatCount(undefined, "documento", "documentos")).toBe("— documentos");
    expect(formatCount(Number.NaN, "cobrança", "cobranças")).toBe("— cobranças");
  });
});
