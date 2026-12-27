import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { DealStageProgress, computeDealCommissionBreakdown } from "./DealStageProgress";

describe("computeDealCommissionBreakdown", () => {
  it("returns null when commission percentage is missing or zero", () => {
    expect(computeDealCommissionBreakdown({ dealValue: 500_000, commissionPct: 0 })).toBeNull();
    expect(computeDealCommissionBreakdown({ dealValue: 500_000, commissionPct: undefined })).toBeNull();
    expect(computeDealCommissionBreakdown({ dealValue: 0, commissionPct: 6 })).toBeNull();
  });

  it("calculates total without split when there are no broker participations", () => {
    const result = computeDealCommissionBreakdown({ dealValue: 1_000_000, commissionPct: 6, participations: [] });
    expect(result).toEqual({
      commissionPct: 6,
      totalAmount: 60_000,
      agencyAmount: null,
      brokersAmount: null,
      hasSplit: false,
    });
  });

  it("splits total commission between agency and brokers", () => {
    const result = computeDealCommissionBreakdown({
      dealValue: 1_000_000,
      commissionPct: 6,
      participations: [
        { broker_id: "b-1", role: "captador", percentage: 25 },
        { broker_id: "b-2", role: "fechamento", percentage: 35 },
        { broker_id: "ag-1", role: "imobiliaria", percentage: 40 },
      ],
    });
    expect(result).toEqual({
      commissionPct: 6,
      totalAmount: 60_000,
      agencyAmount: 24_000,
      brokersAmount: 36_000,
      hasSplit: true,
    });
  });
});

describe("DealStageProgress", () => {
  it("shows progress value and next step for active stage", () => {
    render(<DealStageProgress stage="Análise" />);
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("3");
    expect(bar.getAttribute("aria-valuemax")).toBe("4");
    expect(screen.getByText("Validar documentos para minuta")).toBeTruthy();
  });

  it("shows signed-contract next step when all signers signed", () => {
    render(<DealStageProgress stage="Contrato" allSignersSigned />);
    expect(screen.getByText("Contrato assinado — pronto para concluir")).toBeTruthy();
  });

  it("shows accepted-proposal next step instead of waiting for acceptance", () => {
    render(<DealStageProgress stage="Proposta" proposalAccepted />);
    expect(screen.getByText("Proposta aceita — avançar para análise")).toBeTruthy();
    expect(screen.queryByText("Aguardando aceite das partes")).toBeNull();
  });

  it("shows zero progress for cancelled deals", () => {
    render(<DealStageProgress stage="Perdido" />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
    expect(screen.getByText("Negócio cancelado")).toBeTruthy();
  });

  it("renders full-width stepper with interactive steps and optional commission summary", () => {
    const picked: string[] = [];
    render(
      <DealStageProgress
        variant="stepper"
        stage="Análise"
        onSelectTab={(tab) => picked.push(tab)}
        commissionSummary={{
          commissionPct: 6,
          totalAmount: 60_000,
          agencyAmount: 24_000,
          brokersAmount: 36_000,
          hasSplit: true,
        }}
        formatCurrency={(val) => `R$ ${val.toLocaleString("pt-BR")}`}
      />,
    );

    const list = screen.getByRole("list", { name: /Progresso da negociação: Análise/i });
    const items = list.querySelectorAll("li");
    expect(items).toHaveLength(4);
    expect(items[2].getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("Validar documentos para minuta")).toBeTruthy();
    expect(screen.getByText(/Comissão \(6%\): R\$ 60\.000/)).toBeTruthy();

    screen.getByRole("button", { name: /Contrato/i }).click();
    expect(picked).toEqual(["contrato"]);
  });
});
