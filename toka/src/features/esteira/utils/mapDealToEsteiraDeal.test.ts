import { describe, expect, it } from "vitest";
import type { DealDTO } from "../../../shared/services/deal.service";
import type { Lead } from "../../../shared/data";
import { mapDealToEsteiraDeal } from "./mapDealToEsteiraDeal";
const deal: DealDTO = { id: "deal", type: "SALE", status: "CONTRACT", property_id: "property", owner_id: "owner", customer_id: "customer", broker_id: "broker", value: 100000, commission: 5, created_at: "2026-09-15T12:00:00Z", updated_at: "2026-09-16T12:00:00.123456789Z", tenant_id: "agency" };
const customer: Lead = { id: "customer", name: "Cliente", document: "synthetic-document", email: "client@example.invalid", phone: "", property: "", budget: 0, status: "Qualificado", date: deal.created_at };
describe("typed deal presentation mapping", () => {
  it("preserves exact temporal fields and the authorized customer document", () => {
    expect(mapDealToEsteiraDeal(deal, [], [customer])).toMatchObject({ id: "deal", client: "Cliente", client_doc: "synthetic-document", stage: "Contrato", created_at: deal.created_at, updated_at: deal.updated_at });
  });
  it("tolerates missing linked records without inventing client identity", () => {
    expect(mapDealToEsteiraDeal(deal, [], [])).toMatchObject({ client: "Cliente Desconhecido", client_doc: "", property: "Imóvel Desconhecido" });
  });
  it("falls back to primary customer party when lead lookup has not settled", () => {
    const withParty: DealDTO = {
      ...deal,
      parties: [
        { id: "party-1", role: "buyer", kind: "person", is_primary: true, name: "Fernanda Ribeiro", email: "f@example.invalid", phone: "11999990000", document: "39053344705", created_at: deal.created_at, updated_at: deal.updated_at },
      ],
    };
    expect(mapDealToEsteiraDeal(withParty, [], [])).toMatchObject({ client: "Fernanda Ribeiro", client_doc: "39053344705", clientId: "customer", propertyId: "property" });
  });
  it("flags allSignersSigned only when all required signers have signed", () => {
    const signedDeal: DealDTO = {
      ...deal,
      signers: [
        { id: "s1", name: "Parte 1", email: "p1@example.invalid", role: "buyer", status: "SIGNED" },
        { id: "s2", name: "Testemunha", email: "t1@example.invalid", role: "witness", status: "PENDING", is_required: false },
      ],
    };
    const pendingDeal: DealDTO = {
      ...deal,
      signers: [
        { id: "s1", name: "Parte 1", email: "p1@example.invalid", role: "buyer", status: "SIGNED" },
        { id: "s2", name: "Parte 2", email: "p2@example.invalid", role: "owner", status: "PENDING" },
      ],
    };
    expect(mapDealToEsteiraDeal(signedDeal, [], [])).toMatchObject({ allSignersSigned: true });
    expect(mapDealToEsteiraDeal(pendingDeal, [], [])).toMatchObject({ allSignersSigned: false });
  });
  it("flags proposalAccepted when at least one proposal is ACCEPTED", () => {
    const acceptedDeal: DealDTO = {
      ...deal,
      status: "PROPOSAL",
      proposals: [
        { id: "p1", status: "ACCEPTED", value: 3200, payment_method: "TRANSFER", installments: 1, down_payment: 0, created_at: deal.created_at, accepted_by: [] } as any,
      ],
    };
    const pendingProposalDeal: DealDTO = {
      ...deal,
      status: "PROPOSAL",
      proposals: [
        { id: "p1", status: "SENT", value: 3200, payment_method: "TRANSFER", installments: 1, down_payment: 0, created_at: deal.created_at, accepted_by: [] } as any,
      ],
    };
    expect(mapDealToEsteiraDeal(acceptedDeal, [], [])).toMatchObject({ proposalAccepted: true });
    expect(mapDealToEsteiraDeal(pendingProposalDeal, [], [])).toMatchObject({ proposalAccepted: false });
  });
});
