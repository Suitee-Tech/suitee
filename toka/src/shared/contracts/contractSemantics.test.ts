import { describe, expect, it } from "vitest";
import { formatContractRoleLabel, formatEnvelopeStatusLabel } from "./contractSemantics";

describe("contractSemantics", () => {
  it("traduz status técnicos de envelope para português", () => {
    expect(formatEnvelopeStatusLabel("RUNNING")).toBe("Aguardando assinatura");
    expect(formatEnvelopeStatusLabel("FINISHED")).toBe("Assinado");
    expect(formatEnvelopeStatusLabel("PARTIALLY_SIGNED")).toBe("Parcialmente assinado");
  });

  it("traduz papéis de signatários sem vazar identificadores crus", () => {
    expect(formatContractRoleLabel("locatario")).toBe("Locatário");
    expect(formatContractRoleLabel("LOCADOR")).toBe("Locador");
    expect(formatContractRoleLabel("tenant")).toBe("Inquilino");
    expect(formatContractRoleLabel("owner")).toBe("Proprietário");
  });
});
