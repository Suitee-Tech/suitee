import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PartyDTO } from "../services/deal.service";
import { PartyDueDiligenceCard } from "./PartyDueDiligenceCard";

const mocks = vi.hoisted(() => ({
  notifyApiError: vi.fn(),
}));

vi.mock("../services/errorToast", () => ({
  notifyApiError: mocks.notifyApiError,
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

function makeParty(id = "party-1"): PartyDTO {
  return {
    id,
    name: "Fernando Pessoa",
    email: "fernando@example.com",
    role: "tenant",
    is_primary: true,
    due_diligence: {
      score_serasa: 700,
      cnd_status: "OK",
      legal_opinion: "Sem restrições",
      monthly_income: 5000,
      status: "PENDING",
      updated_at: "2026-07-28T12:00:00.000Z",
    },
    created_at: "2026-07-28T12:00:00.000Z",
    updated_at: "2026-07-28T12:00:00.000Z",
  };
}

describe("PartyDueDiligenceCard async state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps the editor pending until the mutation succeeds and blocks duplicate saves", async () => {
    const user = userEvent.setup();
    const request = deferred<unknown>();
    const update = vi.fn().mockReturnValueOnce(request.promise);
    render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={makeParty()}
        onUpdatePartyDueDiligence={update}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Editar/i }));
    await user.click(screen.getByRole("button", { name: "Salvar análise" }));

    expect(update).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Salvando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Salvando…" }));
    expect(update).toHaveBeenCalledTimes(1);

    await act(async () => {
      request.resolve({});
      await request.promise;
    });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Salvar análise" })).not.toBeInTheDocument();
    });
  });

  it("keeps the editor open and surfaces a failed mutation", async () => {
    const user = userEvent.setup();
    const error = new Error("update failed");
    const update = vi.fn().mockRejectedValueOnce(error);
    render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={makeParty()}
        onUpdatePartyDueDiligence={update}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Editar/i }));
    await user.click(screen.getByRole("button", { name: "Salvar análise" }));

    await waitFor(() => {
      expect(mocks.notifyApiError).toHaveBeenCalledWith(error, {
        context: "Atualizar análise da parte",
      });
    });
    expect(screen.getByRole("button", { name: "Salvar análise" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeEnabled();
  });

  it("does not let an old deal request close the editor for the next deal", async () => {
    const user = userEvent.setup();
    const request = deferred<unknown>();
    const update = vi.fn().mockReturnValueOnce(request.promise);
    const view = render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={makeParty()}
        onUpdatePartyDueDiligence={update}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Editar/i }));
    await user.click(screen.getByRole("button", { name: "Salvar análise" }));

    view.rerender(
      <PartyDueDiligenceCard
        dealId="deal-2"
        party={makeParty()}
        onUpdatePartyDueDiligence={update}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Editar/i }));

    await act(async () => {
      request.resolve({});
      await request.promise;
    });

    expect(screen.getByRole("button", { name: "Salvar análise" })).toBeInTheDocument();
    expect(mocks.notifyApiError).not.toHaveBeenCalled();
  });

  it("shows independent evidence areas and uploads to the selected criterion", async () => {
    const user = userEvent.setup();
    const uploadEvidence = vi.fn().mockResolvedValue(undefined);
    const { container } = render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={makeParty()}
        onUpdatePartyDueDiligence={vi.fn()}
        evidenceByCriterion={{
          score: [
            {
              id: "document-score",
              tenant_id: "tenant-1",
              name: "consulta-score.pdf",
              file_type: "application/pdf",
              file_size: 100,
              category: "comprovante",
              status: "pendente",
              source: "toca-deal",
              uploaded_by: "broker-1",
              upload_date: "2026-07-28T12:00:00.000Z",
              signers: [],
              version: 1,
              created_at: "2026-07-28T12:00:00.000Z",
              updated_at: "2026-07-28T12:00:00.000Z",
            },
          ],
        }}
        onUploadEvidence={uploadEvidence}
      />,
    );

    expect(screen.getByRole("region", { name: "Critério Score" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Critério CND" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Critério Parecer" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Critério Renda" })).toBeInTheDocument();
    expect(screen.getByText("consulta-score.pdf")).toBeInTheDocument();
    expect(screen.getByText("R$ 5.000,00")).toBeInTheDocument();

    const inputs = container.querySelectorAll<HTMLInputElement>('input[type="file"]');
    expect(inputs).toHaveLength(4);
    const cndFile = new File(["cnd"], "cnd.pdf", { type: "application/pdf" });
    await user.upload(inputs[1], cndFile);

    expect(uploadEvidence).toHaveBeenCalledWith("cnd", cndFile);

    const incomeFile = new File(["renda"], "comprovante.pdf", { type: "application/pdf" });
    await user.upload(inputs[3], incomeFile);
    expect(uploadEvidence).toHaveBeenCalledWith("income", incomeFile);
  });

  it("salva a renda mensal no formulário de edição", async () => {
    const user = userEvent.setup();
    const update = vi.fn().mockResolvedValue(undefined);
    render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={makeParty()}
        onUpdatePartyDueDiligence={update}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Editar/i }));
    const income = screen.getByLabelText("Renda mensal (R$)");
    await user.clear(income);
    await user.type(income, "6000");
    await user.click(screen.getByRole("button", { name: "Salvar análise" }));

    expect(update).toHaveBeenCalledWith(
      "deal-1",
      "party-1",
      expect.objectContaining({ monthly_income: 6000 }),
    );
  });

  it("atualiza o status de um critério", async () => {
    const user = userEvent.setup();
    const updateCriterion = vi.fn().mockResolvedValue(undefined);
    render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={makeParty()}
        onUpdatePartyDueDiligence={vi.fn()}
        onUpdateCriterion={updateCriterion}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Aprovar Score" }));
    expect(updateCriterion).toHaveBeenCalledWith("score", "approved");
    await user.click(screen.getByRole("button", { name: "Dispensar CND" }));
    expect(updateCriterion).toHaveBeenCalledWith("cnd", "waived");
  });

  it("exibe presets de CND/Parecer, faixa de score, comprometimento de renda e atalho de aprovação", async () => {
    const user = userEvent.setup();
    const update = vi.fn().mockResolvedValue(undefined);
    const updateCriterion = vi.fn().mockResolvedValue(undefined);
    const openChecklistDoc = vi.fn();

    render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={makeParty()}
        dealType="RENT"
        dealValue={2000}
        checklistDocuments={[
          {
            id: "chk-renda",
            name: "Comprovante de Renda",
            category: "financeiro",
            status: "approved",
            required: true,
            fileName: "holerite.pdf",
            fileUrl: "/api/v1/deals/deal-1/checklist/chk-renda/download",
          },
        ]}
        onOpenChecklistDocument={openChecklistDoc}
        onUpdatePartyDueDiligence={update}
        onUpdateCriterion={updateCriterion}
      />,
    );

    expect(screen.getByText("Faixa: Favorável")).toBeInTheDocument();
    expect(screen.getByText(/Comprometimento de 40% do aluguel/i)).toBeInTheDocument();

    // Documentos enviados pela parte no checklist ficam acessíveis diretamente na análise
    await user.click(screen.getByRole("button", { name: /Documentos enviados pela parte no checklist/i }));
    await user.click(screen.getByRole("button", { name: "Abrir" }));
    expect(openChecklistDoc).toHaveBeenCalledWith(expect.objectContaining({ id: "chk-renda" }));

    // Edição por critério abre apenas o critério clicado e salva direto dentro dele
    await user.click(screen.getByRole("button", { name: "Ajustar CND" }));
    expect(screen.getByLabelText("Situação da CND")).toBeInTheDocument();
    expect(screen.queryByLabelText("Score Serasa")).not.toBeInTheDocument();
    expect(
      screen.getByText(/Salve ou cancele a edição acima para alterar a revisão deste critério/i),
    ).toBeInTheDocument();

    const presetChip = screen.getByRole("button", { name: "Negativa (Sem pendências)" });
    await user.click(presetChip);
    expect(presetChip.className).toContain("bg-primary");
    expect(presetChip.className).toContain("text-primary-foreground");

    const saveCndButton = screen.getByRole("button", { name: "Salvar CND" });
    expect(saveCndButton.className).toContain("bg-primary");
    expect(saveCndButton.className).toContain("text-primary-foreground");
    await user.click(saveCndButton);

    expect(update).toHaveBeenCalledWith(
      "deal-1",
      "party-1",
      expect.objectContaining({
        score_serasa: 700,
        cnd_status: "Negativa (Sem pendências)",
        legal_opinion: "Sem restrições",
        monthly_income: 5000,
      }),
    );
    expect(updateCriterion).toHaveBeenCalledWith("cnd", "approved");
  });

  it("evita perder rascunho ao sair de ajuste inline para edição completa e sinaliza alterações não salvas", async () => {
    const user = userEvent.setup();
    const update = vi.fn().mockResolvedValue(undefined);
    render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={makeParty()}
        onUpdatePartyDueDiligence={update}
      />,
    );

    // Não existe botão ambíguo "Concluir edição"
    await user.click(screen.getByRole("button", { name: "Editar análise" }));
    expect(screen.queryByRole("button", { name: /Concluir edição/i })).not.toBeInTheDocument();
    expect(screen.getByText("Modo de edição")).toBeInTheDocument();

    const scoreInput = screen.getByLabelText("Score Serasa");
    await user.clear(scoreInput);
    await user.type(scoreInput, "1200");
    expect(screen.getByText("Alterações não salvas")).toBeInTheDocument();
    expect(screen.getByText("Informe um score entre 0 e 1000.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar análise" })).toBeDisabled();

    // Cancelar restaura o valor original ao reabrir
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("button", { name: "Salvar análise" })).not.toBeInTheDocument();

    // Ajuste inline seguido de clique em Editar análise mantém rascunho digitado
    await user.click(screen.getByRole("button", { name: "Ajustar Score" }));
    const inlineScore = screen.getByLabelText("Score Serasa");
    await user.clear(inlineScore);
    await user.type(inlineScore, "850");
    await user.click(screen.getByRole("button", { name: "Editar análise" }));
    expect(screen.getByLabelText("Score Serasa")).toHaveValue("850");
    expect(screen.getByLabelText("Situação da CND")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Salvar análise" }));

    expect(update).toHaveBeenCalledWith(
      "deal-1",
      "party-1",
      expect.objectContaining({ score_serasa: 850, cnd_status: "OK" }),
    );
  });

  it("contabiliza critério dispensado nos totais do cabeçalho da parte", () => {
    const party = makeParty();
    party.due_diligence = {
      status: "PENDING",
      score_serasa: 900,
      cnd_status: "",
      criteria: {
        cnd: { status: "waived" },
      },
      updated_at: "2026-07-28T12:00:00.000Z",
    };
    render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={party}
        onUpdatePartyDueDiligence={vi.fn()}
        evidenceByCriterion={{
          score: [
            {
              id: "ev-1",
              tenant_id: "tenant-1",
              name: "score.pdf",
              file_type: "application/pdf",
              file_size: 120,
              category: "comprovante",
              status: "assinado",
              source: "toca-deal",
              uploaded_by: "user-1",
              upload_date: "2026-07-28T12:00:00.000Z",
              signers: [],
              version: 1,
              created_at: "2026-07-28T12:00:00.000Z",
              updated_at: "2026-07-28T12:00:00.000Z",
            },
          ],
        }}
      />,
    );

    expect(screen.getByText("2/4 obrig. · 2/4 completos · 1 disp.")).toBeInTheDocument();
    expect(screen.getByText("disp.")).toBeInTheDocument();
  });

  it("sugere e associa comprovante de renda do checklist com preenchimento de renda identificada pelo OCR", async () => {
    const user = userEvent.setup();
    const party = makeParty();
    party.due_diligence = {
      status: "PENDING",
      score_serasa: 720,
      cnd_status: "OK",
      legal_opinion: "Sem ressalvas",
      monthly_income: undefined,
      updated_at: "2026-12-10T00:00:00.000Z",
    };
    const linkChecklist = vi.fn().mockResolvedValue(undefined);
    const removeEvidence = vi.fn();

    render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={party}
        onUpdatePartyDueDiligence={vi.fn()}
        checklistDocuments={[
          {
            id: "chk-renda-1",
            name: "Comprovante de Renda ou Declaração de IR",
            category: "financeiro",
            status: "approved",
            required: true,
            fileName: "holerite.pdf",
            fileUrl: "/api/v1/deals/deal-1/checklist/chk-renda-1/download",
          },
        ]}
        dealDocuments={[
          {
            id: "doc-chk-renda-1",
            tenant_id: "tenant-1",
            name: "Comprovante de Renda — holerite.pdf",
            file_type: "application/pdf",
            file_size: 2048,
            category: "comprovante",
            status: "pendente",
            entity_id: "deal-1",
            entity_type: "deal",
            checklist_item_id: "chk-renda-1",
            source: "portal",
            uploaded_by: "cliente@example.com",
            upload_date: "2026-12-10T10:00:00Z",
            signers: [],
            version: 1,
            created_at: "2026-12-10T10:00:00Z",
            updated_at: "2026-12-10T10:00:00Z",
            extraction: {
              status: "completed",
              overall_confidence: 0.92,
              extracted_at: "2026-12-10T10:01:00Z",
              fields: [
                {
                  name: "monthly_income",
                  label: "Renda mensal (R$)",
                  target: "party.due_diligence.monthly_income",
                  value: "4165",
                  confidence: 0.92,
                  tier: "high",
                  source: "ocr",
                  validation_status: "valid",
                },
              ],
            },
          },
        ]}
        evidenceByCriterion={{
          cnd: [
            {
              id: "doc-cnd-chk",
              tenant_id: "tenant-1",
              name: "Certidão Negativa — cnd.pdf",
              file_type: "application/pdf",
              file_size: 1024,
              category: "fiscal",
              status: "pendente",
              entity_id: "deal-1",
              entity_type: "deal",
              source: "portal",
              uploaded_by: "cliente@example.com",
              upload_date: "2026-12-10T10:00:00Z",
              signers: [],
              version: 1,
              created_at: "2026-12-10T10:00:00Z",
              updated_at: "2026-12-10T10:00:00Z",
            },
          ],
        }}
        onLinkChecklistDocument={linkChecklist}
        onRemoveEvidence={removeEvidence}
      />,
    );

    expect(screen.getByText("Sugestão do checklist desta parte")).toBeInTheDocument();
    expect(screen.getByText(/OCR identificou:/i)).toBeInTheDocument();
    expect(screen.getByText("Do checklist")).toBeInTheDocument();

    const unlinkBtn = screen.getByRole("button", { name: "Desvincular Certidão Negativa — cnd.pdf de CND" });
    await user.click(unlinkBtn);
    expect(removeEvidence).toHaveBeenCalledWith(expect.objectContaining({ id: "doc-cnd-chk" }), "cnd");

    const associateAndApply = screen.getByRole("button", { name: /Associar e aplicar/i });
    await user.click(associateAndApply);

    expect(linkChecklist).toHaveBeenCalledWith(
      "income",
      expect.objectContaining({ id: "chk-renda-1" }),
      expect.objectContaining({ id: "doc-chk-renda-1" }),
      expect.objectContaining({ criterion: "income", numericValue: 4165 }),
    );
  });

  it("sincroniza automaticamente a revisão para Parecer aprovado e CND negativa/com efeito de negativa sem aprovar pendências", async () => {
    const user = userEvent.setup();
    const update = vi.fn().mockResolvedValue(undefined);
    const updateCriterion = vi.fn().mockResolvedValue(undefined);

    const party: PartyDTO = {
      ...makeParty("party-1"),
      due_diligence: {
        status: "PENDING",
        score_serasa: 750,
        cnd_status: "",
        legal_opinion: "",
        criteria: {
          cnd: { status: "pending" },
          legal_opinion: { status: "pending" },
        },
        updated_at: "2026-12-10T10:00:00.000Z",
      },
    };

    render(
      <PartyDueDiligenceCard
        dealId="deal-1"
        party={party}
        onUpdatePartyDueDiligence={update}
        onUpdateCriterion={updateCriterion}
      />,
    );

    // Parecer: Aprovado com ressalvas deve inferir Revisão -> Aprovado
    await user.click(screen.getByRole("button", { name: "Preencher Parecer" }));
    await user.click(screen.getByRole("button", { name: "Aprovado com ressalvas" }));
    expect(screen.getByText("Revisão ao salvar: Aprovado")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Salvar Parecer" }));
    expect(update).toHaveBeenCalledWith(
      "deal-1",
      "party-1",
      expect.objectContaining({ legal_opinion: "Aprovado com ressalvas" }),
    );
    expect(updateCriterion).toHaveBeenCalledWith("legal_opinion", "approved");

    updateCriterion.mockClear();

    // CND: Positiva com efeito de negativa -> approved; Positiva (Com pendências) -> in_review
    await user.click(screen.getByRole("button", { name: "Preencher CND" }));
    await user.click(screen.getByRole("button", { name: "Positiva (Com pendências)" }));
    expect(screen.getByText("Revisão ao salvar: Em análise")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Positiva com efeito de negativa" }));
    expect(screen.getByText("Revisão ao salvar: Aprovado")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Salvar CND" }));
    expect(updateCriterion).toHaveBeenCalledWith("cnd", "approved");

    updateCriterion.mockClear();

    // Salvando CND com pendências não aprova automaticamente
    await user.click(screen.getByRole("button", { name: "Preencher CND" }));
    await user.click(screen.getByRole("button", { name: "Positiva (Com pendências)" }));
    await user.click(screen.getByRole("button", { name: "Salvar CND" }));
    expect(updateCriterion).toHaveBeenCalledWith("cnd", "in_review");
  });
});
