import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { ChecklistItemDTO, DealDTO } from "../../../../shared/services/deal.service";
import { getPortalAnalysisTrackingSummary } from "../../pages/PortalDealDetail.presentation";
import { DealNextActionCard } from "../dashboard/DealNextActionCard";
import { DealStageTimeline } from "./DealStageTimeline";
import { StageAnalysis } from "./StageAnalysis";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../../../../shared/components/DocumentViewerDialog", () => ({
  DocumentViewerDialog: () => null,
}));

function makePortalDeal(overrides?: Partial<DealDTO>): DealDTO {
  return {
    id: "deal-portal-1",
    tenant_id: "tenant-1",
    type: "RENT",
    status: "ANALYSIS",
    property_id: "prop-1",
    owner_id: "owner-1",
    customer_id: "cust-1",
    broker_id: "broker-1",
    value: 4_500,
    commission: 0,
    created_at: "2026-10-01T10:00:00.000Z",
    updated_at: "2026-10-01T10:00:00.000Z",
    my_party_id: "party-me",
    my_role: "tenant",
    parties: [
      {
        id: "party-me",
        name: "Ana Clara",
        email: "ana@example.com",
        document: "12345678909",
        role: "tenant",
        is_primary: true,
        created_at: "2026-10-01T10:00:00.000Z",
        updated_at: "2026-10-01T10:00:00.000Z",
      },
    ],
    ...overrides,
  };
}

function makeItem(overrides: Partial<ChecklistItemDTO>): ChecklistItemDTO {
  return {
    id: "item-1",
    storage_key: "",
    name: "Documento",
    category: "pessoal",
    party_id: "party-me",
    status: "PENDING",
    required: true,
    solicited: true,
    ...overrides,
  };
}

describe("StageAnalysis e tracking no Portal do Cliente", () => {
  it("prioriza itens recusados e pendentes, exibe motivo da recusa e permite filtrar", async () => {
    const user = userEvent.setup();
    const checklist: ChecklistItemDTO[] = [
      makeItem({ id: "ok", name: "Comprovante de Residência", status: "APPROVED" }),
      makeItem({ id: "upl", name: "Comprovante de Renda", status: "UPLOADED", file_name: "holerite.pdf" }),
      makeItem({
        id: "rej",
        name: "Documento de Identidade (RG/CNH)",
        status: "REJECTED",
        rejection_reason: "Foto cortada no canto inferior.",
        description: "Envie frente e verso legíveis.",
      }),
    ];

    render(
      <StageAnalysis
        deal={makePortalDeal()}
        checklist={checklist}
        checklistError={false}
        onRetry={vi.fn()}
        onUpload={vi.fn()}
        onUpdatePartyFields={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByText("Ajustes solicitados em seus documentos")).toBeInTheDocument();
    expect(screen.getByText("Foto cortada no canto inferior.")).toBeInTheDocument();
    expect(screen.getByText("Envie frente e verso legíveis.")).toBeInTheDocument();

    const titles = screen
      .getAllByText(/Documento de Identidade|Comprovante de Renda|Comprovante de Residência/)
      .map((el) => el.textContent);
    expect(titles[0]).toContain("Documento de Identidade");

    await user.click(screen.getByRole("button", { name: "Aprovados (1)" }));
    expect(screen.getByText("Comprovante de Residência")).toBeInTheDocument();
    expect(screen.queryByText("Documento de Identidade (RG/CNH)")).not.toBeInTheDocument();
  });

  it("recolhe campos prévios já preenchidos na parte e expande ao clicar em Editar dados", async () => {
    const user = userEvent.setup();
    const updatePartyFields = vi.fn().mockResolvedValue(undefined);
    const checklist: ChecklistItemDTO[] = [
      makeItem({
        id: "rg-1",
        name: "RG ou CNH",
        status: "PENDING",
        requested_fields: [
          { key: "full_name", label: "Nome completo", type: "text", required: true },
        ],
      }),
    ];

    render(
      <StageAnalysis
        deal={makePortalDeal()}
        checklist={checklist}
        checklistError={false}
        onRetry={vi.fn()}
        onUpload={vi.fn()}
        onUpdatePartyFields={updatePartyFields}
      />,
    );

    expect(screen.getByText("Dados preenchidos e salvos")).toBeInTheDocument();
    expect(screen.getByText("Clique ou arraste um arquivo")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Editar dados" }));
    expect(screen.getByDisplayValue("Ana Clara")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Salvar dados" }));

    await waitFor(() => {
      expect(updatePartyFields).toHaveBeenCalledWith(
        "rg-1",
        expect.objectContaining({ name: "Ana Clara" }),
      );
    });
  });

  it("deriva corretamente as fases de acompanhamento do cliente", () => {
    const deal = makePortalDeal();
    expect(
      getPortalAnalysisTrackingSummary(deal, [makeItem({ id: "1", status: "REJECTED" })]).phase,
    ).toBe("correction_needed");
    expect(
      getPortalAnalysisTrackingSummary(deal, [makeItem({ id: "1", status: "PENDING" })]).phase,
    ).toBe("awaiting_client");
    expect(
      getPortalAnalysisTrackingSummary(deal, [makeItem({ id: "1", status: "UPLOADED" })]).phase,
    ).toBe("under_review");
    expect(
      getPortalAnalysisTrackingSummary(
        makePortalDeal({ due_diligence: { status: "APPROVED", cnd_status: "APPROVED", updated_at: "" } }),
        [makeItem({ id: "1", status: "APPROVED" })],
      ).phase,
    ).toBe("completed");
  });

  it("exibe resumo de documentos recusados no card de próxima ação com deep-link e chip na linha do tempo", () => {
    const deal = makePortalDeal({ status: "PROPOSAL" });
    const checklist: ChecklistItemDTO[] = [
      makeItem({ id: "rej", status: "REJECTED", rejection_reason: "Ilegível" }),
      makeItem({ id: "pend", status: "PENDING" }),
    ];

    render(
      <MemoryRouter>
        <DealNextActionCard
          activeDeal={deal}
          pendingDocs={2}
          rejectedDocs={1}
          isChecklistLoading={false}
          refreshChecklist={vi.fn()}
        />
        <DealStageTimeline
          deal={deal}
          checklist={checklist}
          appointments={[]}
          resourceErrors={{ checklist: false, appointments: false }}
          checklistQuery={{ data: checklist }}
          appointmentsQuery={{ data: [] }}
          expandedStage={null}
          busyAppointmentId={null}
          chatLoadingDeal={false}
          isSubmittingProposal={false}
          signatureRealtimeNonce={undefined}
          signatureView={null}
          appointmentPropertyLabel="Imóvel Teste"
          visitsCopy={{
            canSchedule: true,
            sectionIntro: "",
            notScheduled: { title: "Agendar", description: "", label: "Agendar" },
            scheduled: { title: "Agendada", description: "", label: "Ver" },
          }}
          userEmail="ana@example.com"
          onToggleStage={vi.fn()}
          onRetry={vi.fn()}
          onUpload={vi.fn()}
          onUpdatePartyFields={vi.fn()}
          onCreateAppointment={vi.fn()}
          onRescheduleAppointment={vi.fn()}
          onCancelAppointment={vi.fn()}
          onOpenChat={vi.fn()}
          onAcceptProposal={vi.fn()}
          onRejectProposal={vi.fn()}
        />
      </MemoryRouter>,
    );

    const nextLink = screen.getByRole("link", { name: /1 para corrigir e 1 pendente/i });
    expect(nextLink).toHaveAttribute("href", "/portal/deals/deal-portal-1?etapa=ANALYSIS");
    expect(screen.getByText("1 correção solicitada")).toBeInTheDocument();
  });
});
