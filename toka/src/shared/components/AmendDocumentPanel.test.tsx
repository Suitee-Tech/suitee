import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { contractService } from "../services/contract.service";
import { templateService } from "../services/template.service";
import type { Contract } from "../contracts/types";

vi.mock("../services/contract.service", () => ({
  contractService: { amend: vi.fn() },
}));

vi.mock("../services/template.service", () => ({
  templateService: { list: vi.fn() },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("react-router", () => ({ useNavigate: () => vi.fn() }));

// O editor é um componente de terceiro pesado; aqui interessa o contrato do
// painel com o serviço, não o SuperDoc em si.
vi.mock("@superdoc-dev/react", () => ({ SuperDocEditor: () => <div data-testid="editor" /> }));
vi.mock("@superdoc-dev/react/style.css", () => ({}));

import { AmendDocumentPanel } from "./AmendDocumentPanel";

const contract = { id: "c1", content: "Y29udHJhdG8tb3JpZ2luYWw=" } as Contract;

const renderPanel = () =>
  render(<AmendDocumentPanel open onClose={vi.fn()} contract={contract} />);

describe("AmendDocumentPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(templateService.list).mockResolvedValue([]);
    vi.mocked(contractService.amend).mockResolvedValue({ id: "novo" } as Contract);
  });

  // O fluxo antigo criava o aditivo sem documento: o que ia para assinatura era
  // o conteúdo do contrato original. Este é o comportamento que não pode voltar.
  it("envia o documento carregado como conteúdo do aditivo", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByText("Carregar documento"));
    const file = new File(["docx-aditivo"], "aditivo.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, file);

    await user.type(screen.getByPlaceholderText(/prorrogação de prazo/), "Prorrogação");
    await user.click(screen.getByRole("button", { name: /Criar aditivo/ }));

    await waitFor(() => expect(contractService.amend).toHaveBeenCalledTimes(1));
    const [id, payload] = vi.mocked(contractService.amend).mock.calls[0];
    expect(id).toBe("c1");
    expect(payload.reason).toBe("Prorrogação");
    // Conteúdo do ARQUIVO, e não o `contract.content` herdado.
    expect(payload.content).toBeTruthy();
    expect(payload.content).not.toBe(contract.content);
  });

  it("recusa arquivo que não é .docx", async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByText("Carregar documento"));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(["x"], "aditivo.pdf", { type: "application/pdf" }));

    const { toast } = await import("sonner");
    expect(toast.error).toHaveBeenCalledWith("Envie um arquivo .docx.");
    expect(contractService.amend).not.toHaveBeenCalled();
  });

  // Sem motivo o backend rejeita ("amendment reason is required"): a interface
  // não deve deixar a chamada acontecer.
  it("não cria o aditivo sem motivo", async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByText("Carregar documento"));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(["x"], "aditivo.docx"));

    const submit = screen.getByRole("button", { name: /Criar aditivo/ });
    expect(submit).toBeDisabled();
    await user.click(submit);
    expect(contractService.amend).not.toHaveBeenCalled();
  });

  it("oferece os dois caminhos de documento", () => {
    renderPanel();
    expect(screen.getByText("Carregar documento")).toBeInTheDocument();
    expect(screen.getByText("Criar a partir de modelo")).toBeInTheDocument();
  });

  it("lista os modelos disponíveis no caminho do editor", async () => {
    vi.mocked(templateService.list).mockResolvedValue([
      { id: "t1", name: "Aditivo de prazo", description: "", content: "bW9kZWxv", variables: [], created_at: "", updated_at: "" },
    ]);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByText("Criar a partir de modelo"));

    await waitFor(() => expect(screen.getByRole("option", { name: "Aditivo de prazo" })).toBeInTheDocument());
  });
});
