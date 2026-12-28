import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DealDTO } from "../../../../shared/services/deal.service";
import { StageProposal } from "./StageProposal";

afterEach(() => {
  cleanup();
});

function makeDeal(overrides: Partial<DealDTO> = {}): DealDTO {
  return {
    id: "deal-1",
    type: "SALE",
    status: "PROPOSAL",
    property_id: "prop-1",
    owner_id: "owner-1",
    customer_id: "buyer-1",
    broker_id: "broker-1",
    value: 3_000_000,
    commission: 6,
    created_at: "2026-11-30T10:00:00Z",
    updated_at: "2026-11-30T10:00:00Z",
    tenant_id: "tenant-1",
    my_party_id: "party-buyer",
    my_role: "buyer",
    parties: [
      {
        id: "party-buyer",
        name: "Renato Bossa",
        email: "renato@example.com",
        role: "buyer",
        is_primary: true,
        created_at: "2026-11-30T10:00:00Z",
        updated_at: "2026-11-30T10:00:00Z",
      },
      {
        id: "party-owner",
        name: "Geovana Martha",
        email: "geovana@example.com",
        role: "owner",
        is_primary: true,
        created_at: "2026-11-30T10:00:00Z",
        updated_at: "2026-11-30T10:00:00Z",
      },
    ],
    proposals: [
      {
        id: "prop-1",
        value: 3_000_000,
        payment_method: "À Vista",
        status: "SENT",
        notes: "**Sinal:** R$ 150.000 na assinatura.\n\n1. Saldo em 45 dias.",
        accepted_by: [],
        created_at: "2026-11-30T12:00:00Z",
        created_by: "broker-1",
      },
    ],
    ...overrides,
  };
}

describe("StageProposal — visualização rica e feedback de aceite", () => {
  it("exibe condições formatadas, placar de aceites e dispara aceite quando usuário ainda não respondeu", () => {
    const onAccept = vi.fn();
    render(
      <StageProposal
        deal={makeDeal()}
        onAcceptProposal={onAccept}
        onRejectProposal={vi.fn()}
        isSubmittingProposal={false}
      />,
    );

    expect(screen.getByText("0 de 2 confirmaram")).toBeInTheDocument();
    expect(screen.getByText("Sua resposta")).toBeInTheDocument();
    expect(screen.getByText("Aguardando")).toBeInTheDocument();
    expect(screen.getAllByText("Sinal:").length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole("button", { name: /Aceitar proposta/i }));
    expect(onAccept).toHaveBeenCalledWith("prop-1");
  });

  it("oculta botões de decisão e confirma aceite individual enquanto aguarda a outra parte", () => {
    const deal = makeDeal({
      proposals: [
        {
          id: "prop-1",
          value: 3_000_000,
          payment_method: "À Vista",
          status: "SENT",
          accepted_by: [
            {
              party_id: "party-buyer",
              role: "buyer",
              accepted_at: "2026-11-30T15:00:00Z",
            },
          ],
          created_at: "2026-11-30T12:00:00Z",
          created_by: "broker-1",
        },
      ],
    });

    render(
      <StageProposal
        deal={deal}
        onAcceptProposal={vi.fn()}
        onRejectProposal={vi.fn()}
        isSubmittingProposal={false}
      />,
    );

    expect(screen.getByText("1 de 2 confirmou")).toBeInTheDocument();
    expect(screen.getByText("Seu aceite foi registrado")).toBeInTheDocument();
    expect(screen.getByText(/Aguardando a confirmação de Geovana Martha/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Aceitar proposta/i })).not.toBeInTheDocument();
  });

  it("exibe confirmação unânime quando todas as partes obrigatórias aceitaram", () => {
    const deal = makeDeal({
      proposals: [
        {
          id: "prop-1",
          value: 3_000_000,
          payment_method: "À Vista",
          status: "ACCEPTED",
          accepted_by: [
            { party_id: "party-buyer", role: "buyer", accepted_at: "2026-11-30T15:00:00Z" },
            { party_id: "party-owner", role: "owner", accepted_at: "2026-11-30T16:00:00Z" },
          ],
          created_at: "2026-11-30T12:00:00Z",
          created_by: "broker-1",
        },
      ],
    });

    render(
      <StageProposal
        deal={deal}
        onAcceptProposal={vi.fn()}
        onRejectProposal={vi.fn()}
        isSubmittingProposal={false}
      />,
    );

    expect(screen.getByText("2 de 2 confirmaram")).toBeInTheDocument();
    expect(screen.getByText("Proposta aceita por todas as partes")).toBeInTheDocument();
  });

  it("oculta botões de aceite e contraproposta para fiador e testemunha", () => {
    const deal = makeDeal({
      type: "RENT",
      my_party_id: "party-guarantor",
      my_role: "guarantor",
      parties: [
        {
          id: "party-tenant",
          name: "Inquilino",
          email: "inq@example.com",
          role: "tenant",
          is_primary: true,
          created_at: "2026-11-30T10:00:00Z",
          updated_at: "2026-11-30T10:00:00Z",
        },
        {
          id: "party-owner",
          name: "Locador",
          email: "loc@example.com",
          role: "owner",
          is_primary: true,
          created_at: "2026-11-30T10:00:00Z",
          updated_at: "2026-11-30T10:00:00Z",
        },
        {
          id: "party-guarantor",
          name: "Fiador",
          email: "fiador@example.com",
          role: "guarantor",
          is_primary: false,
          created_at: "2026-11-30T10:00:00Z",
          updated_at: "2026-11-30T10:00:00Z",
        },
      ],
    });

    render(
      <StageProposal
        deal={deal}
        onAcceptProposal={vi.fn()}
        onRejectProposal={vi.fn()}
        isSubmittingProposal={false}
      />,
    );

    expect(screen.queryByRole("button", { name: /Aceitar proposta/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Contraproposta|Recusar/i })).not.toBeInTheDocument();
  });

  it("seleciona a proposta mais recente mesmo quando a lista vem fora de ordem", () => {
    const deal = makeDeal({
      proposals: [
        {
          id: "prop-new",
          value: 4_200,
          payment_method: "Mensal",
          status: "SENT",
          accepted_by: [],
          created_at: "2026-12-02T12:00:00Z",
          created_by: "broker-1",
        },
        {
          id: "prop-old",
          value: 3_500,
          payment_method: "Mensal",
          status: "REJECTED",
          accepted_by: [],
          created_at: "2026-11-30T12:00:00Z",
          created_by: "broker-1",
        },
      ],
    });

    const onAccept = vi.fn();
    render(
      <StageProposal
        deal={deal}
        onAcceptProposal={onAccept}
        onRejectProposal={vi.fn()}
        isSubmittingProposal={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Aceitar proposta/i }));
    expect(onAccept).toHaveBeenCalledWith("prop-new");
  });
});
