import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DealDTO } from "../../../../shared/services/deal.service";
import { StageContract } from "./StageContract";

const mocks = vi.hoisted(() => ({
  getDealSignature: vi.fn(),
}));

vi.mock("../../services/portal.service", () => ({
  portalService: {
    getDealSignature: mocks.getDealSignature,
  },
}));

vi.mock("../../../../shared/components/signature/ClicksignWidget", () => ({
  ClicksignWidget: () => <div data-testid="clicksign-widget" />,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const finishedDeal: DealDTO = {
  id: "deal-1",
  type: "SALE",
  status: "CONVERTED",
  property_id: "prop-1",
  owner_id: "owner-1",
  customer_id: "buyer-1",
  broker_id: "broker-1",
  value: 1_850_000,
  commission: 6,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-02T10:00:00Z",
  tenant_id: "tenant-1",
  my_party_id: "party-buyer",
  my_role: "buyer",
  signers: [
    {
      id: "sig-buyer",
      name: "Lucas Comprador",
      email: "lucas.comprador@teste.com",
      role: "buyer",
      status: "SIGNED",
    },
    {
      id: "sig-owner",
      name: "Marcelo Proprietário",
      email: "marcelo@teste.com",
      role: "owner",
      status: "SIGNED",
    },
  ],
};

describe("StageContract", () => {
  it("matches signer email case-insensitively, shows finished copy, and avoids duplicate signer lists", async () => {
    mocks.getDealSignature.mockResolvedValue({
      has_envelope: true,
      envelope_status: "FINISHED",
      provider: "documenso",
      signed_count: 2,
      total_count: 2,
      my_signer: {
        signer_id: "sig-buyer",
        name: "Lucas Comprador",
        role: "buyer",
        status: "SIGNED",
      },
      other_signers: [
        {
          signer_id: "sig-owner",
          name: "Marcelo Proprietário",
          role: "owner",
          status: "SIGNED",
        },
      ],
    });

    render(
      <StageContract
        deal={finishedDeal}
        userEmail="Lucas.Comprador@Teste.com"
        signatureView={{
          has_envelope: true,
          envelope_status: "FINISHED",
          signed_count: 2,
          total_count: 2,
          other_signers: [],
        }}
      />,
    );

    expect(
      screen.getByText("Todas as assinaturas deste contrato foram concluídas."),
    ).toBeInTheDocument();
    expect(screen.getByText("Sua Assinatura")).toBeInTheDocument();
    expect(screen.getByText("Papel: Comprador")).toBeInTheDocument();

    await waitFor(() => {
      expect(mocks.getDealSignature).toHaveBeenCalledWith("deal-1");
    });

    // Marcelo Proprietário appears once inside DealSignersList, not duplicated inside ClientSignaturePanel
    expect(screen.getAllByText("Marcelo Proprietário")).toHaveLength(1);
    expect(screen.getByText("Proprietário")).toBeInTheDocument();
  });

  it("shows amendment summary copy when signatureView marks is_amendment", async () => {
    mocks.getDealSignature.mockResolvedValue({
      has_envelope: true,
      is_amendment: true,
      envelope_status: "RUNNING",
      signed_count: 0,
      total_count: 2,
      other_signers: [],
    });

    render(
      <StageContract
        deal={{ ...finishedDeal, status: "CONTRACT" }}
        userEmail="Lucas.Comprador@Teste.com"
        signatureView={{
          has_envelope: true,
          is_amendment: true,
          envelope_status: "RUNNING",
          signed_count: 0,
          total_count: 2,
          other_signers: [],
        }}
      />,
    );

    expect(
      screen.getByText("O aditivo contratual está pronto para assinatura digital."),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.getDealSignature).toHaveBeenCalledWith("deal-1");
    });
  });
});
