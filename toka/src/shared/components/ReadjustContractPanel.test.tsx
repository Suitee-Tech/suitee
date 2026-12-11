import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { contractService } from "../services/contract.service";
import { ContractStatus, type Contract } from "../contracts/types";

vi.mock("../services/contract.service", () => ({
  contractService: {
    readjust: vi.fn(),
    getReadjustIndexQuote: vi.fn(),
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ReadjustContractPanel } from "./ReadjustContractPanel";

const contrato = (overrides: Partial<Contract> = {}) =>
  ({
    id: "c1",
    status: ContractStatus.SIGNED,
    value: 3430,
    adjust_index: "IGPM",
    ...overrides,
  }) as Contract;

const renderPanel = (contract = contrato(), onCompleted = vi.fn()) => {
  render(
    <ReadjustContractPanel open onClose={vi.fn()} contract={contract} onCompleted={onCompleted} />,
  );
  return onCompleted;
};

describe("ReadjustContractPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(contractService.readjust).mockResolvedValue(contrato({ value: 3584.35 }));
    vi.mocked(contractService.getReadjustIndexQuote).mockResolvedValue({
      index_name: "IGPM",
      supported: true,
      available: false,
      source: "BCB_SGS",
    });
  });

  // O modal anterior aplicava o reajuste no clique do botão: uma alteração de
  // valor com efeito em cobranças já emitidas, sem nenhuma confirmação. Agora o
  // primeiro clique apenas abre a confirmação.
  it("não aplica o reajuste ao revisar: só abre a confirmação", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.type(screen.getByLabelText(/%\s*de reajuste/i), "4.5");
    await user.click(screen.getByRole("button", { name: /Revisar e aplicar/ }));

    await waitFor(() => expect(screen.getByText(/Confirmar reajuste do contrato/)).toBeInTheDocument());
    expect(contractService.readjust).not.toHaveBeenCalled();
  });

  it("aplica o reajuste somente na confirmação, com o índice informado", async () => {
    const user = userEvent.setup();
    const onCompleted = renderPanel();

    await user.type(screen.getByLabelText(/%\s*de reajuste/i), "4.5");
    await user.click(screen.getByRole("button", { name: /Revisar e aplicar/ }));
    await waitFor(() => expect(screen.getByText(/Confirmar reajuste do contrato/)).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /^Aplicar reajuste$/ }));

    await waitFor(() => expect(contractService.readjust).toHaveBeenCalledTimes(1));
    const [id, req] = vi.mocked(contractService.readjust).mock.calls[0];
    expect(id).toBe("c1");
    expect(req.index_value).toBe(4.5);
    expect(req.index_name).toBe("IGPM");
    // `effective_from` é o que define QUAIS cobranças são recalculadas: precisa ir.
    expect(req.effective_from).toBeTruthy();
    await waitFor(() => expect(onCompleted).toHaveBeenCalled());
  });

  // O aviso dizia que cobranças já emitidas não são alteradas. O financeiro
  // recalcula as PENDING com vencimento a partir da vigência — o operador tem de
  // saber disso antes de confirmar.
  it("avisa que cobranças em aberto a partir da vigência serão recalculadas", async () => {
    const user = userEvent.setup();
    renderPanel();
    // Aparece na descrição do painel e no aviso: os dois precisam existir.
    expect(screen.getAllByText(/recalcula as cobranças em aberto/i).length).toBeGreaterThanOrEqual(2);

    await user.type(screen.getByLabelText(/%\s*de reajuste/i), "4.5");
    await user.click(screen.getByRole("button", { name: /Revisar e aplicar/ }));

    // O texto é quebrado por um <strong> no meio; compara pelo conteúdo
    // normalizado do parágrafo.
    await waitFor(() => {
      const paragrafos = Array.from(document.querySelectorAll("p"));
      const achou = paragrafos.some((p) =>
        /em aberto com vencimento a partir da vigência serão recalculadas/i.test(p.textContent || ""),
      );
      expect(achou).toBe(true);
    });
    expect(screen.queryByText(/já emitidas não são alteradas/i)).not.toBeInTheDocument();
  });

  it("mostra o valor atual e o novo valor com a variação", async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.type(screen.getByLabelText(/%\s*de reajuste/i), "4.5");

    // 3430 * 1.045 = 3584.35
    await waitFor(() => expect(screen.getByText("R$ 3.584,35")).toBeInTheDocument());
  });

  it("não deixa aplicar sem índice informado", () => {
    renderPanel();
    expect(screen.getByRole("button", { name: /Revisar e aplicar/ })).toBeDisabled();
  });

  // A data já agendada no contrato é o padrão do reajuste: usar hoje mudaria
  // quais cobranças entram no recálculo.
  it("usa a data agendada do contrato como vigência", () => {
    renderPanel(contrato({ next_adjustment: "2027-09-14T00:00:00Z" }));
    expect(screen.getByLabelText(/Vigente a partir de/)).toHaveValue("2027-09-14");
  });

  it("envia effective_from em meia-noite UTC sem deslocamento de fuso horário", async () => {
    const user = userEvent.setup();
    renderPanel(contrato({ next_adjustment: "2027-09-14T00:00:00Z" }));

    await user.type(screen.getByLabelText(/%\s*de reajuste/i), "5");
    await user.click(screen.getByRole("button", { name: /Revisar e aplicar/ }));
    await waitFor(() => expect(screen.getByText(/Confirmar reajuste do contrato/)).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /^Aplicar reajuste$/ }));

    await waitFor(() => expect(contractService.readjust).toHaveBeenCalledTimes(1));
    const [, req] = vi.mocked(contractService.readjust).mock.calls[0];
    expect(req.effective_from).toBe("2027-09-14T00:00:00Z");
  });

  it("formata o campo Novo valor mensal com máscara de moeda BRL e envia new_value correto", async () => {
    const user = userEvent.setup();
    renderPanel(contrato({ value: 3000 }));

    await user.click(screen.getByRole("button", { name: /Valor direto/i }));
    const valueInput = screen.getByLabelText(/Novo valor mensal/i) as HTMLInputElement;
    expect(valueInput).toHaveAttribute("type", "text");
    expect(valueInput.value).toBe("");

    // MoneyInput lê dígitos como centavos: 400000 → R$ 4.000,00
    await user.type(valueInput, "400000");
    expect(valueInput.value.replace(/\u00a0/g, " ")).toBe("R$ 4.000,00");

    await user.click(screen.getByRole("button", { name: /Revisar e aplicar/ }));
    await waitFor(() => expect(screen.getByText(/Confirmar reajuste do contrato/)).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /^Aplicar reajuste$/ }));

    await waitFor(() => expect(contractService.readjust).toHaveBeenCalledTimes(1));
    const [, req] = vi.mocked(contractService.readjust).mock.calls[0];
    expect(req.new_value).toBe(4000);
    expect(req.index_value).toBeUndefined();
  });

  it("valida novo valor mensal zerado/vazio e valor igual ao atual", async () => {
    const user = userEvent.setup();
    renderPanel(contrato({ value: 3000 }));

    await user.click(screen.getByRole("button", { name: /Valor direto/i }));
    const submitBtn = screen.getByRole("button", { name: /Revisar e aplicar/ });
    expect(submitBtn).toBeDisabled();

    const valueInput = screen.getByLabelText(/Novo valor mensal/i);

    // Valor igual ao atual (300000 = R$ 3.000,00) → bloqueia com alerta explícito
    await user.type(valueInput, "300000");
    expect(submitBtn).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/diferente do valor atual/i);

    // Zerar / esvaziar campo → alerta de valor > R$ 0,00
    await user.clear(valueInput);
    expect(submitBtn).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/maior que R\$ 0,00/i);
  });

  it("aceita vírgula decimal no percentual e bloqueia percentual 0 ou que zera o valor", async () => {
    const user = userEvent.setup();
    renderPanel(contrato({ value: 3000 }));
    const pctInput = screen.getByLabelText(/%\s*de reajuste/i) as HTMLInputElement;
    const submitBtn = screen.getByRole("button", { name: /Revisar e aplicar/ });

    await user.type(pctInput, "4,5");
    expect(pctInput.value).toBe("4,5");
    expect(submitBtn).toBeEnabled();
    await waitFor(() => expect(screen.getByText("R$ 3.135,00")).toBeInTheDocument());

    await user.clear(pctInput);
    await user.type(pctInput, "0");
    expect(submitBtn).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/diferente de zero/i);

    await user.clear(pctInput);
    await user.type(pctInput, "-120");
    expect(submitBtn).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/menor ou igual a R\$ 0,00/i);
  });

  it("exige que o próximo reajuste seja posterior à vigência", async () => {
    const user = userEvent.setup();
    renderPanel(contrato({ next_adjustment: "2027-09-14T00:00:00Z" }));

    await user.type(screen.getByLabelText(/%\s*de reajuste/i), "5");
    const submitBtn = screen.getByRole("button", { name: /Revisar e aplicar/ });
    expect(submitBtn).toBeEnabled();

    const nextInput = screen.getByLabelText(/Próximo reajuste/i);
    await user.clear(nextInput);
    await user.type(nextInput, "2027-09-14");

    expect(submitBtn).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(/posterior à data de vigência/i);
  });

  it("consulta automaticamente o serviço BCB para o índice do contrato (ex.: INPC) e preenche o percentual", async () => {
    vi.mocked(contractService.getReadjustIndexQuote).mockResolvedValueOnce({
      index_name: "INPC",
      supported: true,
      available: true,
      series_code: 188,
      accumulated_12m_pct: 4.19,
      reference_start: "2025-11",
      reference_end: "2026-10",
      months: 12,
      source: "BCB_SGS",
    });

    renderPanel(contrato({ value: 4000, adjust_index: "INPC" }));

    await waitFor(() =>
      expect(contractService.getReadjustIndexQuote).toHaveBeenCalledWith("c1", "INPC"),
    );
    expect(screen.getByLabelText(/^Índice$/i)).toHaveValue("INPC");
    await waitFor(() => expect(screen.getByLabelText(/%\s*de reajuste/i)).toHaveValue("4,19"));
    await waitFor(() => expect(screen.getByText("R$ 4.167,60")).toBeInTheDocument());
    expect(screen.getByText(/BCB SGS 188/i)).toBeInTheDocument();
  });

  it("atualiza automaticamente o percentual ao trocar o índice selecionado", async () => {
    const user = userEvent.setup();
    vi.mocked(contractService.getReadjustIndexQuote)
      .mockResolvedValueOnce({
        index_name: "IGPM",
        supported: true,
        available: true,
        series_code: 189,
        accumulated_12m_pct: 6.16,
        reference_start: "2025-12",
        reference_end: "2026-11",
        months: 12,
        source: "BCB_SGS",
      })
      .mockResolvedValueOnce({
        index_name: "IPCA",
        supported: true,
        available: true,
        series_code: 433,
        accumulated_12m_pct: 4.83,
        reference_start: "2025-12",
        reference_end: "2026-11",
        months: 12,
        source: "BCB_SGS",
      });

    renderPanel(contrato({ value: 4000, adjust_index: "IGPM" }));
    await waitFor(() => expect(screen.getByLabelText(/%\s*de reajuste/i)).toHaveValue("6,16"));

    await user.selectOptions(screen.getByLabelText(/^Índice$/i), "IPCA");
    await waitFor(() =>
      expect(contractService.getReadjustIndexQuote).toHaveBeenLastCalledWith("c1", "IPCA"),
    );
    await waitFor(() => expect(screen.getByLabelText(/%\s*de reajuste/i)).toHaveValue("4,83"));
    await waitFor(() => expect(screen.getByText("R$ 4.193,20")).toBeInTheDocument());
  });

  it("permite edição manual e restauração da cotação BCB em um clique", async () => {
    const user = userEvent.setup();
    vi.mocked(contractService.getReadjustIndexQuote).mockResolvedValue({
      index_name: "IGPM",
      supported: true,
      available: true,
      series_code: 189,
      accumulated_12m_pct: 6.16,
      reference_start: "2025-12",
      reference_end: "2026-11",
      months: 12,
      source: "BCB_SGS",
    });

    renderPanel(contrato({ value: 4000, adjust_index: "IGPM" }));
    const pctInput = screen.getByLabelText(/%\s*de reajuste/i);
    await waitFor(() => expect(pctInput).toHaveValue("6,16"));

    await user.clear(pctInput);
    await user.type(pctInput, "5");
    expect(pctInput).toHaveValue("5");

    const restoreBtn = screen.getByRole("button", { name: /Usar 6,16%/i });
    await user.click(restoreBtn);
    expect(pctInput).toHaveValue("6,16");
  });

  it("não consulta o BCB para OUTROS e orienta entrada manual", async () => {
    const user = userEvent.setup();
    renderPanel(contrato({ value: 4000, adjust_index: "IGPM" }));

    await user.selectOptions(screen.getByLabelText(/^Índice$/i), "OUTROS");
    expect(screen.getByText(/Índice sem série automática/i)).toBeInTheDocument();
  });

  it("não refaz consulta BCB ao alternar entre Por índice e Valor direto e preserva prefixo YYYY-MM-DD", async () => {
    const user = userEvent.setup();
    vi.mocked(contractService.getReadjustIndexQuote).mockResolvedValue({
      index_name: "IGPM",
      supported: true,
      available: true,
      series_code: 189,
      accumulated_12m_pct: 6.16,
      reference_start: "2025-12",
      reference_end: "2026-11",
      months: 12,
      source: "BCB_SGS",
    });

    renderPanel(contrato({ value: 4000, adjust_index: "IGPM", next_adjustment: "2026-12-10" }));
    await waitFor(() => expect(contractService.getReadjustIndexQuote).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText(/Vigente a partir de/i)).toHaveValue("2026-12-10");

    await user.click(screen.getByRole("button", { name: "Valor direto" }));
    await user.click(screen.getByRole("button", { name: "Por índice" }));
    expect(contractService.getReadjustIndexQuote).toHaveBeenCalledTimes(1);
  });
});
