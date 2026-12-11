import { describe, expect, it } from "vitest";
import {
  canAmendContractStatus,
  canHaveSignedDocument,
  resolveEffectiveSignerStatus,
  selectPrimaryEsteiraContract,
} from "./contractSelection";
import { ContractStatus, type Contract } from "./types";

function makeContract(overrides: Partial<Contract> = {}): Contract {
  return {
    id: "c-1",
    status: ContractStatus.SIGNED,
    content: "",
    signatories: [],
    start_date: "2026-01-01T00:00:00Z",
    created_at: "2026-01-01T10:00:00Z",
    updated_at: "2026-01-01T10:00:00Z",
    tenant_id: "t-1",
    ...overrides,
  };
}

describe("contractSelection", () => {
  it("prioritizes the newest contract when original and amendments coexist", () => {
    const original = makeContract({
      id: "orig-1",
      status: ContractStatus.SUPERSEDED,
      created_at: "2026-01-01T10:00:00Z",
    });
    const amendment = makeContract({
      id: "amend-1",
      amends_contract_id: "orig-1",
      status: ContractStatus.DRAFT,
      created_at: "2026-06-01T10:00:00Z",
    });

    expect(selectPrimaryEsteiraContract([original, amendment])?.id).toBe("amend-1");
    expect(selectPrimaryEsteiraContract([amendment, original])?.id).toBe("amend-1");
  });

  it("includes SUPERSEDED for signed document access but blocks amending a superseded contract", () => {
    expect(canHaveSignedDocument(ContractStatus.SUPERSEDED)).toBe(true);
    expect(canHaveSignedDocument(ContractStatus.DRAFT)).toBe(false);
    expect(canAmendContractStatus(ContractStatus.SUPERSEDED)).toBe(false);
    expect(canAmendContractStatus(ContractStatus.SIGNED)).toBe(true);
    expect(canAmendContractStatus(ContractStatus.ACTIVE)).toBe(true);
  });

  it("does not leak stale deal signer SIGNED status onto an unsent amendment", () => {
    const amendment = makeContract({
      id: "amend-1",
      amends_contract_id: "orig-1",
      status: ContractStatus.DRAFT,
      signatories: [
        { id: "sig-1", name: "Ana", email: "ana@example.com", role: "comprador" },
      ],
    });

    expect(
      resolveEffectiveSignerStatus(
        { id: "sig-1", email: "ana@example.com", status: "SIGNED" },
        undefined,
        amendment,
      ),
    ).toBe("PENDING");

    expect(
      resolveEffectiveSignerStatus(
        { id: "sig-1", email: "ana@example.com", status: "PENDING" },
        {
          signer_id: "sig-1",
          name: "Ana",
          email: "ana@example.com",
          role: "sign",
          auth: ["email"],
          status: "SIGNED",
        },
        amendment,
      ),
    ).toBe("SIGNED");
  });

  it("permite aditivo/renovação para locação expirada, mantendo bloqueio para venda expirada", () => {
    expect(canAmendContractStatus(ContractStatus.ACTIVE, "locacao")).toBe(true);
    expect(canAmendContractStatus(ContractStatus.EXPIRED, "locacao")).toBe(true);
    expect(canAmendContractStatus(ContractStatus.EXPIRED, "RENT")).toBe(true);
    expect(canAmendContractStatus(ContractStatus.EXPIRED, "venda")).toBe(false);
    expect(canAmendContractStatus(ContractStatus.DRAFT, "locacao")).toBe(false);
  });
});
