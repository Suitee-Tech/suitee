import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DealDTO } from "../../../../shared/services/deal.service";
import { AnalysisTab } from "./AnalysisTab";

const mocks = vi.hoisted(() => ({
  updateDueDiligence: vi.fn(),
  updatePartyDueDiligence: vi.fn(),
  notifyApiError: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  getAnalysisDocuments: vi.fn(),
  uploadAnalysisDocument: vi.fn(),
  deleteAnalysisDocument: vi.fn(),
  getPresignedDownloadUrl: vi.fn(),
  saveBlobFile: vi.fn(),
  exportAnalysisReportPdf: vi.fn(),
  getDealById: vi.fn(),
  getAuditLog: vi.fn(),
  updateCriterion: vi.fn(),
  linkAnalysisEvidence: vi.fn(),
  unlinkAnalysisEvidence: vi.fn(),
  listCompanyMembers: vi.fn(),
}));

vi.mock("../../../../shared/services/deal.service", () => ({
  dealService: {
    getById: mocks.getDealById,
    getAuditLog: mocks.getAuditLog,
    updatePartyDueDiligenceCriterion: mocks.updateCriterion,
    linkAnalysisEvidence: mocks.linkAnalysisEvidence,
    unlinkAnalysisEvidence: mocks.unlinkAnalysisEvidence,
  },
}));

vi.mock("../../../../shared/services/settings.service", () => ({
  settingsService: {
    listCompanyMembers: mocks.listCompanyMembers,
  },
}));

vi.mock("../../../../shared/utils/downloadFile", () => ({
  saveBlobFile: mocks.saveBlobFile,
}));

vi.mock("./analysisReport/analysisReportPdf", () => ({
  exportAnalysisReportPdf: mocks.exportAnalysisReportPdf,
}));

vi.mock("../../../../shared/context/DealsContext", () => ({
  useDealsContext: () => ({
    updateDueDiligence: mocks.updateDueDiligence,
    updatePartyDueDiligence: mocks.updatePartyDueDiligence,
  }),
}));

vi.mock("../../../../shared/services/errorToast", () => ({
  notifyApiError: mocks.notifyApiError,
}));

vi.mock("../../../../shared/config/flags", () => ({
  flags: { multiPartyUI: true },
}));

vi.mock("../../../../shared/components/PartyDueDiligenceCard", () => ({
  ANALYSIS_CRITERIA: ["score", "cnd", "legal_opinion", "income"],
  PartyDueDiligenceCard: ({
    party,
    onUploadEvidence,
    evidenceByCriterion,
  }: {
    party: { name: string };
    onUploadEvidence?: (criterion: "cnd", file: File) => Promise<void>;
    evidenceByCriterion?: { score?: Array<{ id: string }> };
  }) => (
    <div>
      Análise individual: {party.name}
      <span>Evidências de Score: {evidenceByCriterion?.score?.length ?? 0}</span>
      {onUploadEvidence && (
        <button type="button" onClick={() => void onUploadEvidence("cnd", new File(["cnd"], "cnd.pdf", { type: "application/pdf" }))}>
          Anexar CND de {party.name}
        </button>
      )}
    </div>
  ),
}));

vi.mock("../../../../shared/services/document.service", () => ({
  documentService: {
    getByEntity: mocks.getAnalysisDocuments,
    upload: mocks.uploadAnalysisDocument,
    delete: mocks.deleteAnalysisDocument,
    getPresignedDownloadUrl: mocks.getPresignedDownloadUrl,
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function makeDeal(withParty = false): DealDTO {
  return {
    id: "deal-1",
    tenant_id: "tenant-1",
    type: "RENT",
    status: "ANALYSIS",
    property_id: "property-1",
    owner_id: "owner-1",
    customer_id: "customer-1",
    broker_id: "broker-1",
    value: 3_200,
    commission: 0,
    created_at: "2026-07-28T12:00:00.000Z",
    updated_at: "2026-07-28T12:00:00.000Z",
    due_diligence: {
      score_serasa: 700,
      cnd_status: "OK",
      legal_opinion: "Sem restrições",
      status: "PENDING",
      updated_at: "2026-07-28T12:00:00.000Z",
    },
    parties: withParty
      ? [
          {
            id: "party-1",
            name: "Fernando Pessoa",
            email: "fernando@example.com",
            role: "tenant",
            is_primary: true,
            created_at: "2026-07-28T12:00:00.000Z",
            updated_at: "2026-07-28T12:00:00.000Z",
          },
        ]
      : [],
    signers: [],
  };
}

describe("AnalysisTab async state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAnalysisDocuments.mockResolvedValue({ data: [] });
    mocks.uploadAnalysisDocument.mockResolvedValue({ id: "document-1", name: "cnd.pdf" });
    mocks.getDealById.mockResolvedValue(null);
    mocks.getAuditLog.mockResolvedValue([]);
    mocks.listCompanyMembers.mockResolvedValue([]);
    mocks.updateCriterion.mockResolvedValue({});
  });

  it("uses the canonical context mutation and keeps the aggregate editor pending", async () => {
    const user = userEvent.setup();
    const request = deferred<DealDTO | null>();
    mocks.updateDueDiligence.mockReturnValueOnce(request.promise);
    render(<AnalysisTab dealDetails={makeDeal()} />);

    await user.click(screen.getByRole("button", { name: "Editar" }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(mocks.updateDueDiligence).toHaveBeenCalledWith(
      "deal-1",
      expect.objectContaining({
        score_serasa: 700,
        cnd_status: "OK",
        legal_opinion: "Sem restrições",
        status: "PENDING",
      }),
    );
    expect(screen.getByRole("button", { name: "Salvando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();

    await act(async () => {
      request.resolve(makeDeal());
      await request.promise;
    });

    await waitFor(() => {
      expect(mocks.toastSuccess).toHaveBeenCalledWith("Análise atualizada!");
    });
    expect(screen.queryByRole("button", { name: "Salvar" })).not.toBeInTheDocument();
  });

  it("keeps aggregate edits visible when persistence fails", async () => {
    const user = userEvent.setup();
    const error = new Error("update failed");
    mocks.updateDueDiligence.mockRejectedValueOnce(error);
    render(<AnalysisTab dealDetails={makeDeal()} />);

    await user.click(screen.getByRole("button", { name: "Editar" }));
    await user.clear(screen.getByPlaceholderText("Ex: 750"));
    await user.type(screen.getByPlaceholderText("Ex: 750"), "650");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => {
      expect(mocks.notifyApiError).toHaveBeenCalledWith(error, {
        context: "Atualizar análise",
      });
    });
    expect(screen.getByDisplayValue("650")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });

  it("can switch from the aggregate view to party cards without changing hook order", () => {
    const view = render(<AnalysisTab dealDetails={makeDeal()} />);
    expect(screen.getByText("Consulta CPF/CNPJ")).toBeInTheDocument();

    view.rerender(<AnalysisTab dealDetails={makeDeal(true)} />);

    expect(screen.getByText("Análise individual: Fernando Pessoa")).toBeInTheDocument();
    expect(screen.getByText("Resumo da análise")).toBeInTheDocument();
  });

  it("links an uploaded criterion document to the deal, party and CND", async () => {
    const user = userEvent.setup();
    render(<AnalysisTab dealDetails={makeDeal(true)} />);

    await waitFor(() => {
      expect(mocks.getAnalysisDocuments).toHaveBeenCalledWith("deal-1", "analysis");
    });
    await user.click(screen.getByRole("button", { name: "Anexar CND de Fernando Pessoa" }));

    await waitFor(() => {
      expect(mocks.uploadAnalysisDocument).toHaveBeenCalledWith(
        expect.objectContaining({ name: "cnd.pdf" }),
        expect.objectContaining({
          category: "fiscal",
          entity_id: "deal-1",
          entity_type: "analysis",
          analysis_party_id: "party-1",
          analysis_criterion: "cnd",
        }),
      );
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Evidência de CND anexada.");
  });

  it("keeps general documents separate from party criterion evidence", async () => {
    mocks.getAnalysisDocuments.mockResolvedValueOnce({
      data: [
        {
          id: "score-document",
          name: "score-fernando.pdf",
          analysis_party_id: "party-1",
          analysis_criterion: "score",
        },
        {
          id: "general-document",
          name: "politica-geral.pdf",
          category: "comprovante",
          status: "pendente",
        },
      ],
    });

    render(<AnalysisTab dealDetails={makeDeal(true)} />);

    expect(await screen.findByText("Evidências de Score: 1")).toBeInTheDocument();
    expect(screen.getByText("politica-geral.pdf")).toBeInTheDocument();
    expect(screen.queryByText("score-fernando.pdf")).not.toBeInTheDocument();
    const documentsHeading = screen.getByRole("heading", { name: /Documentos de apoio/i });
    const partyHeading = screen.getByRole("heading", { name: /Inquilino/i });
    expect(
      partyHeading.compareDocumentPosition(documentsHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("expande automaticamente a primeira parte pendente e permite navegar para Documentos", async () => {
    const user = userEvent.setup();
    const onGoToTab = vi.fn();
    const dealWithChecklist: DealDTO = {
      ...makeDeal(true),
      checklist: [
        {
          id: "doc-1",
          storage_key: "",
          name: "RG",
          category: "pessoal",
          status: "APPROVED",
          required: true,
          solicited: true,
        },
      ],
    };

    render(<AnalysisTab dealDetails={dealWithChecklist} onGoToTab={onGoToTab} />);

    await waitFor(() => {
      expect(mocks.getAnalysisDocuments).toHaveBeenCalledWith("deal-1", "analysis");
    });

    await user.click(screen.getByRole("button", { name: /Checklist: 1\/1 aprovados/i }));
    expect(onGoToTab).toHaveBeenCalledWith("documentacao");

    await user.click(screen.getByRole("button", { name: /Ver pendências/i }));
    expect(screen.getAllByRole("button", { name: "Preencher agora" }).length).toBeGreaterThan(0);
  });

  it("abre o relatório infográfico consolidado e exporta em SVG e PDF padrão", async () => {
    const user = userEvent.setup();
    mocks.exportAnalysisReportPdf.mockResolvedValueOnce(new Blob(["%PDF-1.4"], { type: "application/pdf" }));

    render(
      <AnalysisTab
        dealDetails={makeDeal(true)}
        dealMeta={{ property: "Casa Jardins 220m²", client: "Fernando Pessoa" }}
      />,
    );

    await waitFor(() => {
      expect(mocks.getAnalysisDocuments).toHaveBeenCalledWith("deal-1", "analysis");
    });

    await user.click(screen.getByRole("button", { name: /Exportar relatório/i }));
    const dialog = await screen.findByRole("dialog");

    expect(dialog).toHaveTextContent("Relatório Consolidado de Análise & Infográfico");
    expect(dialog).toHaveTextContent("Casa Jardins 220m²");
    expect(dialog).toHaveTextContent("Dossiê consolidado das partes (1)");

    await user.click(screen.getByRole("button", { name: /Exportar infográfico \(SVG\)/i }));
    expect(mocks.saveBlobFile).toHaveBeenCalledWith(
      expect.stringMatching(/-infografico\.svg$/),
      expect.any(Blob),
    );

    await user.click(screen.getByRole("button", { name: /Exportar PDF padrão/i }));
    await waitFor(() => {
      expect(mocks.exportAnalysisReportPdf).toHaveBeenCalledTimes(1);
      expect(mocks.saveBlobFile).toHaveBeenCalledWith(
        expect.stringMatching(/\.pdf$/),
        expect.any(Blob),
      );
    });
  });

  it("exibe o estado real com critério dispensado, metadados de governança e largura expandida no modal", async () => {
    const user = userEvent.setup();
    const deal = makeDeal(true);
    deal.analysis_overrides = {
      "party-1": { score: "required", cnd: "required", legal_opinion: "required", income: "required" },
    };
    deal.parties![0].due_diligence = {
      status: "PENDING",
      score_serasa: 900,
      cnd_status: "",
      criteria: {
        score: {
          status: "approved",
          reviewed_by: "user-aud",
          reviewed_at: "2026-12-02T21:40:00.000Z",
          notes: "Score aprovado",
        },
        cnd: {
          status: "waived",
          reviewed_by: "user-aud",
          reviewed_at: "2026-12-02T21:45:00.000Z",
        },
      },
      updated_at: "2026-12-02T21:45:00.000Z",
    };

    mocks.getAnalysisDocuments.mockResolvedValue({
      data: [
        {
          id: "doc-score",
          name: "score-fernando.pdf",
          category: "comprovante",
          status: "assinado",
          analysis_party_id: "party-1",
          analysis_criterion: "score",
          uploaded_by: "user-op",
          upload_date: "2026-12-02T21:30:00.000Z",
        },
      ],
    });
    mocks.getDealById.mockResolvedValue({ data: { data: deal } });
    mocks.getAuditLog.mockResolvedValue({
      data: {
        data: [
          {
            id: "audit-1",
            entity_type: "due_diligence",
            entity_id: "party-1",
            action: "due_diligence.updated",
            actor_id: "user-aud",
            actor_type: "user",
            after: { status: "APPROVED" },
            created_at: "2026-12-02T21:46:00.000Z",
          },
        ],
      },
    });
    mocks.listCompanyMembers.mockResolvedValue([
      {
        id: "m-1",
        account_id: "user-aud",
        name: "Mariana Auditora",
        email: "mariana@example.com",
      },
    ]);

    render(
      <AnalysisTab
        dealDetails={deal}
        dealMeta={{ property: "Casa Condomínio Parque", client: "Fernando Pessoa" }}
        generatedBy="Marina Gestora"
        usersById={{ "user-op": "Rafael Operador" }}
      />,
    );

    await waitFor(() => {
      expect(mocks.getAnalysisDocuments).toHaveBeenCalledWith("deal-1", "analysis");
    });

    // Tanto o resumo quanto a barra contabilizam Score (valor+anexo) + CND (dispensado) = 2/4
    expect(screen.getAllByText("2/4")).toHaveLength(2);
    expect(screen.getByText(/1 dispensado\(s\)/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Exportar relatório/i }));
    const dialog = await screen.findByRole("dialog");

    expect(dialog.className).toContain("sm:max-w-5xl");
    expect(dialog).toHaveTextContent("Emitido por Marina Gestora");
    expect(dialog).toHaveTextContent("Dispensado pela revisão");
    await waitFor(() => {
      expect(dialog).toHaveTextContent("Mariana Auditora");
    });
    expect(dialog).toHaveTextContent("Rafael Operador");
    expect(dialog).toHaveTextContent("Governança & Trilha de Auditoria");

    await user.click(screen.getByRole("button", { name: /Atualizar estado/i }));
    await waitFor(() => {
      expect(mocks.getDealById).toHaveBeenCalledTimes(2);
    });
  });

  it("contabiliza documentos do checklist associados via analysis_links fora de Documentos de apoio", async () => {
    mocks.getAnalysisDocuments.mockResolvedValueOnce({
      data: [
        {
          id: "doc-renda-portal",
          name: "Comprovante de Renda — holerite.pdf",
          category: "comprovante",
          status: "pendente",
          entity_type: "deal",
          entity_id: "deal-1",
          analysis_links: [{ party_id: "party-1", criterion: "income" }],
        },
        {
          id: "doc-geral",
          name: "politica-analise.pdf",
          category: "comprovante",
          status: "pendente",
          entity_type: "analysis",
          entity_id: "deal-1",
        },
      ],
    });

    const deal = makeDeal(true);
    deal.analysis_overrides = {
      "party-1": { score: "required", cnd: "required", legal_opinion: "required", income: "required" },
    };
    deal.parties![0].due_diligence = {
      status: "PENDING",
      score_serasa: 750,
      cnd_status: "OK",
      legal_opinion: "Aprovado",
      monthly_income: 4165,
      updated_at: "2026-12-10T00:00:00.000Z",
    };

    render(<AnalysisTab dealDetails={deal} />);

    await waitFor(() => {
      expect(screen.getByText("politica-analise.pdf")).toBeInTheDocument();
    });
    expect(screen.queryByText("Comprovante de Renda — holerite.pdf")).not.toBeInTheDocument();
    expect(screen.getByText("Comprovantes anexados")).toBeInTheDocument();
    expect(screen.getByText("1/4")).toBeInTheDocument();
  });
});
