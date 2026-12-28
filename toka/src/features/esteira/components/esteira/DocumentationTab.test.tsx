import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DealDTO } from "../../../../shared/services/deal.service";
import type { DocumentChecklistItem } from "../../../../shared/data";
import { DocumentationTab } from "./DocumentationTab";

const mocks = vi.hoisted(() => ({
  dealChecklists: {} as Record<string, DocumentChecklistItem[]>,
  guaranteeData: null as { active: { id: string; type: string; subtype?: string } | null } | null,
  initDealChecklist: vi.fn(),
  addChecklistItem: vi.fn(),
  removeChecklistItem: vi.fn(),
  updateChecklistItemStatus: vi.fn(),
  solicitChecklistItem: vi.fn(),
  solicitItemForParties: vi.fn(),
  solicitAllPending: vi.fn(),
  fetchDealById: vi.fn(),
  listChecklistTemplates: vi.fn(),
  getByEntity: vi.fn(),
  reExtract: vi.fn(),
  solicitChecklistItemApi: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
    info: mocks.toastInfo,
  },
}));

vi.mock("../../../../shared/hooks/useDealGuarantee", () => ({
  useDealGuarantee: () => ({ data: mocks.guaranteeData }),
}));

vi.mock("../../../../shared/config/flags", () => ({
  flags: { multiPartyUI: true },
}));

vi.mock("../../../../shared/context/DealChecklistsContext", () => ({
  useDealChecklistsContext: () => ({
    dealChecklists: mocks.dealChecklists,
    initDealChecklist: mocks.initDealChecklist,
    addChecklistItem: mocks.addChecklistItem,
    removeChecklistItem: mocks.removeChecklistItem,
    updateChecklistItemStatus: mocks.updateChecklistItemStatus,
    solicitChecklistItem: mocks.solicitChecklistItem,
    solicitItemForParties: mocks.solicitItemForParties,
    solicitAllPending: mocks.solicitAllPending,
  }),
}));

vi.mock("../../../../shared/context/DealsContext", () => ({
  useDealsContext: () => ({
    fetchDealById: mocks.fetchDealById,
  }),
}));

vi.mock("../../../../shared/context/PermissionsContext", () => ({
  usePermissionsContext: () => ({
    can: () => true,
    functionalRole: "admin",
    isLoading: false,
  }),
}));

vi.mock("../../../../shared/services/deal.service", async () => {
  const actual = await vi.importActual<typeof import("../../../../shared/services/deal.service")>(
    "../../../../shared/services/deal.service",
  );
  return {
    ...actual,
    dealService: {
      ...actual.dealService,
      listChecklistTemplates: mocks.listChecklistTemplates,
      solicitChecklistItem: mocks.solicitChecklistItemApi,
    },
  };
});

vi.mock("../../../../shared/services/document.service", () => ({
  documentService: {
    getByEntity: mocks.getByEntity,
    reExtract: mocks.reExtract,
    getPresignedDownloadUrl: vi.fn(),
  },
}));

vi.mock("../../../../shared/components/signature/SignedDocumentsSection", () => ({
  SignedDocumentsSection: () => null,
}));

vi.mock("../../../../shared/components/DocumentViewerDialog", () => ({
  DocumentViewerDialog: () => null,
}));

function makeDeal(): DealDTO {
  return {
    id: "deal-docs-1",
    tenant_id: "tenant-1",
    type: "SALE",
    status: "ANALYSIS",
    property_id: "prop-1",
    owner_id: "owner-1",
    customer_id: "cust-1",
    broker_id: "broker-1",
    value: 950_000,
    commission: 0,
    created_at: "2026-10-01T10:00:00.000Z",
    updated_at: "2026-10-01T10:00:00.000Z",
    parties: [
      {
        id: "party-buyer",
        name: "Lucas Mendes",
        email: "lucas@example.com",
        role: "buyer",
        is_primary: true,
        document: "12345678901",
        created_at: "2026-10-01T10:00:00.000Z",
        updated_at: "2026-10-01T10:00:00.000Z",
      },
    ],
  };
}

function renderDocumentationTab(
  deal: DealDTO = makeDeal(),
  onGoToTab = vi.fn(),
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DocumentationTab dealDetails={deal} onGoToTab={onGoToTab} />
    </QueryClientProvider>,
  );
}

describe("DocumentationTab UX flows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.dealChecklists = {};
    mocks.guaranteeData = null;
    mocks.listChecklistTemplates.mockResolvedValue([
      {
        id: "pf_compra_avista",
        label: "PF — Compra à Vista",
        items: [
          { name: "RG ou CNH", category: "pessoal", required: true },
          { name: "Comprovante de Renda", category: "financeiro", required: false },
        ],
      },
      {
        id: "locacao_pf",
        label: "PF — Locação",
        items: [{ name: "Comprovante de Residência", category: "pessoal", required: true }],
      },
    ]);
    mocks.getByEntity.mockResolvedValue({ data: [] });
    mocks.updateChecklistItemStatus.mockResolvedValue(undefined);
    mocks.solicitChecklistItem.mockResolvedValue(undefined);
    mocks.solicitItemForParties.mockResolvedValue(undefined);
    mocks.solicitAllPending.mockResolvedValue(undefined);
    mocks.addChecklistItem.mockResolvedValue(undefined);
  });

  it("permite selecionar parte alvo e destaca pacotes recomendados no estado vazio", async () => {
    const user = userEvent.setup();
    renderDocumentationTab();

    const compraCard = await screen.findByRole("button", { name: /PF — Compra à Vista/i });
    expect(within(compraCard).getByText("Recomendado")).toBeInTheDocument();
    const locacaoCard = screen.getByRole("button", { name: /PF — Locação/i });
    expect(within(locacaoCard).queryByText("Recomendado")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Comprador — Lucas Mendes/i }));
    await user.click(compraCard);

    await waitFor(() => {
      expect(mocks.addChecklistItem).toHaveBeenCalledWith(
        "deal-docs-1",
        expect.objectContaining({ name: "RG ou CNH", partyId: "party-buyer", required: true }),
      );
      expect(mocks.addChecklistItem).toHaveBeenCalledWith(
        "deal-docs-1",
        expect.objectContaining({ name: "Comprovante de Renda", partyId: "party-buyer", required: false }),
      );
    });
  });

  it("permite selecionar quais itens enviar no lote e abre diálogo de reprovação com motivos prontos", async () => {
    const user = userEvent.setup();
    mocks.dealChecklists["deal-docs-1"] = [
      {
        id: "item-approved",
        name: "Certidão de Casamento",
        category: "pessoal",
        partyId: "party-buyer",
        status: "approved",
        required: false,
      },
      {
        id: "item-pending-1",
        name: "RG ou CNH",
        category: "pessoal",
        partyId: "party-buyer",
        status: "pending",
        required: true,
        solicited: false,
      },
      {
        id: "item-pending-2",
        name: "Comprovante de Renda opcional",
        category: "financeiro",
        partyId: "party-buyer",
        status: "pending",
        required: false,
        solicited: false,
      },
      {
        id: "item-uploaded",
        name: "Comprovante de Residência",
        category: "pessoal",
        partyId: "party-buyer",
        status: "uploaded",
        required: true,
        fileUrl: "/api/v1/deals/deal-docs-1/checklist/item-uploaded/download",
      },
    ];

    renderDocumentationTab();

    // Em análise aparece no topo do grupo para conferência imediata
    const itemsText = screen.getAllByText(/Comprovante de Residência|RG ou CNH|Certidão de Casamento/);
    expect(itemsText[0]).toHaveTextContent("Comprovante de Residência");

    // Abrir reprovação pelo menu de ações (evita clique acidental antes de revisar)
    await user.click(screen.getByRole("button", { name: "Ações de Comprovante de Residência" }));
    await user.click(await screen.findByRole("menuitem", { name: /Rejeitar e pedir correção/i }));
    const rejectDialog = await screen.findByRole("dialog");
    await user.click(within(rejectDialog).getByRole("button", { name: "Documento ilegível ou sem nitidez" }));
    await user.click(within(rejectDialog).getByRole("button", { name: "Rejeitar e notificar cliente" }));

    await waitFor(() => {
      expect(mocks.updateChecklistItemStatus).toHaveBeenCalledWith(
        "deal-docs-1",
        "item-uploaded",
        "rejected",
        "Documento ilegível ou sem nitidez",
      );
    });

    // Abrir solicitação em lote selecionável e filtrar somente obrigatórios
    await user.click(screen.getAllByRole("button", { name: /Solicitar 2/i })[0]);
    const batchDialog = await screen.findByRole("dialog");
    await user.click(within(batchDialog).getByRole("button", { name: /Somente obrigatórios/i }));
    await user.click(within(batchDialog).getByRole("button", { name: /Solicitar 1/i }));

    await waitFor(() => {
      expect(mocks.solicitAllPending).toHaveBeenCalledWith(
        "deal-docs-1",
        undefined,
        ["item-pending-1"],
      );
    });
  });

  it("permite atalho de solicitação para campos faltantes e CTA para Análise quando documentação completa", async () => {
    const user = userEvent.setup();
    const onGoToTab = vi.fn();
    mocks.dealChecklists["deal-docs-1"] = [
      {
        id: "item-ok",
        name: "RG ou CNH",
        category: "pessoal",
        partyId: "party-buyer",
        status: "approved",
        required: true,
      },
      {
        id: "item-pend",
        name: "Procuração",
        category: "juridico",
        partyId: "party-buyer",
        status: "pending",
        required: false,
        solicited: false,
      },
    ];

    renderDocumentationTab(makeDeal(), onGoToTab);

    // Como todos os itens obrigatórios já estão aprovados, o resumo libera atalho para Análise
    await user.click(screen.getByRole("button", { name: "Abrir Análise →" }));
    expect(onGoToTab).toHaveBeenCalledWith("analise");

    // Modal de solicitação individual pré-visualiza dados preenchidos na parte e oferece "Completar faltantes"
    await user.click(screen.getByRole("button", { name: "Solicitar" }));
    const solicitDialog = await screen.findByRole("dialog");
    expect(within(solicitDialog).getByText(/Atual na parte: Lucas Mendes/i)).toBeInTheDocument();

    await user.click(within(solicitDialog).getByRole("button", { name: /Completar faltantes/i }));
    await user.click(within(solicitDialog).getByRole("button", { name: "Solicitar" }));

    await waitFor(() => {
      expect(mocks.solicitChecklistItem).toHaveBeenCalledWith(
        "deal-docs-1",
        "item-pend",
        "party-buyer",
        expect.arrayContaining([
          expect.objectContaining({ key: "birth_date", required: true }),
          expect.objectContaining({ key: "phone", required: true }),
        ]),
        "upload",
      );
    });
  });

  it("permite solicitar documento adicionado em Geral simultaneamente para todas as partes", async () => {
    const user = userEvent.setup();
    const multiPartyDeal: DealDTO = {
      ...makeDeal(),
      parties: [
        ...(makeDeal().parties ?? []),
        {
          id: "party-seller",
          name: "Maria Oliveira",
          email: "maria@example.com",
          role: "owner",
          is_primary: false,
          document: "98765432100",
          created_at: "2026-10-01T10:00:00.000Z",
          updated_at: "2026-10-01T10:00:00.000Z",
        },
      ],
    };
    mocks.dealChecklists["deal-docs-1"] = [
      {
        id: "item-geral-1",
        name: "Comprovante de Estado Civil",
        category: "pessoal",
        status: "pending",
        required: true,
        solicited: false,
      },
    ];

    renderDocumentationTab(multiPartyDeal);

    await user.click(screen.getByRole("button", { name: "Solicitar" }));
    const solicitDialog = await screen.findByRole("dialog");

    expect(
      within(solicitDialog).getByRole("button", { name: /Todas as partes \(2\)/i }),
    ).toBeInTheDocument();
    await user.click(within(solicitDialog).getByRole("button", { name: "Nome + CPF" }));
    await user.click(within(solicitDialog).getByRole("button", { name: /Solicitar para 2 partes/i }));

    await waitFor(() => {
      expect(mocks.solicitItemForParties).toHaveBeenCalledWith(
        "deal-docs-1",
        "item-geral-1",
        ["party-buyer", "party-seller"],
        expect.arrayContaining([
          expect.objectContaining({ key: "full_name", required: true }),
          expect.objectContaining({ key: "cpf", required: true }),
        ]),
        "upload",
      );
    });

    // Também suporta envio em lote no grupo Geral distribuindo para todas as partes
    await user.click(screen.getAllByRole("button", { name: /Solicitar 1/i })[0]);
    const batchDialog = await screen.findByRole("dialog");
    expect(
      within(batchDialog).getByText(/Solicitar itens de Geral para todas as partes simultaneamente \(2\)/i),
    ).toBeInTheDocument();
    await user.click(within(batchDialog).getByRole("button", { name: /Solicitar 1 \(2 partes\)/i }));

    await waitFor(() => {
      expect(mocks.solicitAllPending).toHaveBeenCalledWith(
        "deal-docs-1",
        undefined,
        ["item-geral-1"],
        ["party-buyer", "party-seller"],
      );
    });
  });

  it("aplica documentos da garantia em modo silencioso e emite apenas um toast deduplicado", async () => {
    const user = userEvent.setup();
    mocks.guaranteeData = {
      active: { id: "guar-1", type: "FIADOR" },
    };
    const rentDeal: DealDTO = {
      ...makeDeal(),
      id: "deal-rent-1",
      type: "RENT",
      parties: [
        {
          id: "party-guarantor",
          name: "Marcos Fiador",
          email: "marcos@example.com",
          role: "guarantor",
          is_primary: false,
          document: "11122233344",
          created_at: "2026-10-01T10:00:00.000Z",
          updated_at: "2026-10-01T10:00:00.000Z",
        },
      ],
    };

    renderDocumentationTab(rentDeal);

    await user.click(await screen.findByRole("button", { name: /Adicionar 4 itens/i }));

    await waitFor(() => {
      expect(mocks.addChecklistItem).toHaveBeenCalledTimes(4);
      expect(mocks.toastSuccess).toHaveBeenCalledTimes(1);
    });
    for (const call of mocks.addChecklistItem.mock.calls) {
      expect(call[0]).toBe("deal-rent-1");
      expect(call[2]).toEqual({ silent: true });
    }
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "4 documento(s) da garantia adicionado(s) ao checklist.",
      { id: "guarantee-checklist-deal-rent-1" },
    );
  });

  it("recolhe Geral vazio, evita pill de parte repetida e sinaliza conflito de fiador sob caução", async () => {
    mocks.guaranteeData = { active: { id: "guar-2", type: "CAUCAO" } };
    mocks.dealChecklists["deal-rent-2"] = [
      {
        id: "item-fiador",
        name: "Documentos do Fiador",
        description: "Caso a garantia seja fiança",
        category: "pessoal",
        partyId: "party-buyer",
        status: "pending",
        required: false,
        solicited: true,
        solicitedAt: "2026-12-28T10:00:00.000Z",
      },
    ];
    const rentDeal: DealDTO = { ...makeDeal(), id: "deal-rent-2", type: "RENT" };
    renderDocumentationTab(rentDeal);

    expect(screen.queryByText("Nenhum documento neste escopo.")).not.toBeInTheDocument();
    expect(screen.getAllByText(/Comprador — Lucas Mendes/i)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Lembrar" })).toBeInTheDocument();
    expect(screen.getByText(/item de fiador pode não ser necessário/i)).toBeInTheDocument();
  });
});
