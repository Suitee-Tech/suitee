import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DealDTO } from "../../../../shared/services/deal.service";
import { DealNextActionSidebar } from "./DealNextActionSidebar";
import { PortalGuaranteeCard } from "./PortalGuaranteeCard";

const mocks = vi.hoisted(() => ({
  getMyDealGuarantee: vi.fn(),
}));

vi.mock("../../services/portal.service", () => ({
  portalService: {
    getMyDealGuarantee: mocks.getMyDealGuarantee,
  },
}));

vi.mock("../PortalAgencySiteCard", () => ({
  PortalAgencySiteCard: () => null,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PortalGuaranteeCard & DealNextActionSidebar (guarantor)", () => {
  it("renders transparent package breakdown, public message, and fiador privacy note", async () => {
    mocks.getMyDealGuarantee.mockResolvedValue({
      id: "g-1",
      type: "FIADOR",
      label: "Fiador",
      legal_category: "FIANCA",
      workflow_status: "PENDING_POST_SIGN",
      status_label: "Aguardando ativação",
      base_rent_cents: 300_000,
      package_cents: 380_000,
      tenant_total_monthly_cents: 385_000,
      public_message: "Contrato assinado. Aguardando confirmação final da garantia para liberação das chaves.",
    });

    render(<PortalGuaranteeCard dealId="deal-1" myRole="guarantor" />);

    await waitFor(() => {
      expect(screen.getByText("Garantia locatícia")).toBeInTheDocument();
    });
    expect(screen.getByText("Fiador")).toBeInTheDocument();
    expect(screen.getByText(/Aguardando confirmação final da garantia/)).toBeInTheDocument();
    expect(screen.getByText(/Boletos mensais regulares do inquilino não são exibidos/)).toBeInTheDocument();
  });

  it("hides 'Solicitar visita' when my_role is guarantor", () => {
    const deal = {
      id: "deal-1",
      tenant_id: "t-1",
      type: "RENT",
      status: "NEGOTIATION",
      my_role: "guarantor",
      created_at: "2026-12-01T10:00:00Z",
    } as DealDTO;

    render(
      <DealNextActionSidebar
        deal={deal}
        nextAction={{ title: "Assinatura", label: "", description: "Aguardando assinatura", tone: "info", stage: "CONTRACT" }}
        checklistProgress={{ total: 0, approved: 0, awaitingReview: 0, needsAction: 0, percent: 0 }}
        appointments={[]}
        chatLoadingDeal={false}
        onNextAction={vi.fn()}
        onOpenChat={vi.fn()}
        onScrollToNegotiation={vi.fn()}
        onOpenSchedule={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: /Solicitar visita/i })).not.toBeInTheDocument();
  });
});
