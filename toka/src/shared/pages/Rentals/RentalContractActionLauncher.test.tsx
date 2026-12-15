import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ContractStatus, type Contract } from "../../contracts/types";
import { RentalContractActionLauncher } from "./RentalContractActionLauncher";

describe("RentalContractActionLauncher", () => {
  it("exibe contrato de locação aguardando assinatura para configurar plano financeiro", () => {
    const onSelect = vi.fn();
    const pendingRental = {
      id: "87c5f92a-5a34-4a0e-aa04-d7bc5fed487c",
      display_id: "87c5f92a",
      client: "João Comprador Teste",
      property_title: "Apartamento Paulista E2E",
      type: "locacao",
      status: ContractStatus.PENDING_SIGNATURE,
      value: 4500,
    } as Contract;

    render(
      <RentalContractActionLauncher
        action="plan"
        contracts={[pendingRental]}
        onClose={vi.fn()}
        onSelect={onSelect}
      />,
    );

    expect(screen.getByText("Configurar plano financeiro")).toBeInTheDocument();
    expect(screen.getByText("Aguardando assinatura")).toBeInTheDocument();

    fireEvent.click(screen.getByText("João Comprador Teste"));
    expect(onSelect).toHaveBeenCalledWith(pendingRental, "plan");
  });

  it("exibe estado vazio explicativo quando não há contratos ativos para ação", () => {
    render(
      <RentalContractActionLauncher
        action="account"
        contracts={[]}
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText("Nenhuma locação encontrada")).toBeInTheDocument();
    expect(screen.getByText(/Não há contratos ativos disponíveis/)).toBeInTheDocument();
  });
});
