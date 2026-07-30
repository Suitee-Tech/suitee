import { describe, expect, it } from "vitest";
import type { EsteiraDeal } from "../../../shared/deals/types";
import { buildEsteiraDealFormDefaults } from "./EsteiraDealModal";

describe("buildEsteiraDealFormDefaults", () => {
  it("rehydrates an edit form from the latest deal snapshot", () => {
    const deal: EsteiraDeal = {
      id: "deal-1",
      client: "Cliente antigo",
      clientId: "lead-1",
      property: "Imóvel antigo",
      propertyId: "property-1",
      type: "Locação",
      value: 4200,
      stage: "Contrato",
      date: "Hoje",
      avatarUrl: "",
    };

    expect(buildEsteiraDealFormDefaults({ dealToEdit: deal })).toEqual({
      client: "lead-1",
      property: "property-1",
      type: "Locação",
      value: 4200,
      stage: "Contrato",
      avatarUrl: "",
    });
  });

  it("uses resolved ids when a create form is reopened", () => {
    expect(
      buildEsteiraDealFormDefaults({
        initialLeadId: "lead-2",
        resolvedInitialPropertyId: "property-2",
      }),
    ).toMatchObject({
      client: "lead-2",
      property: "property-2",
      type: "Venda",
      stage: "Em Negociação",
    });
  });
});
