import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Transaction } from "../../types/transaction";
import { ConciliacaoSection } from "./ConciliacaoSection";

const transaction = (id: string, status: Transaction["status"]): Transaction => ({
  id,
  contractId: "contract-1",
  type: "receita",
  description: `Recebível ${id}`,
  value: 500,
  date: "2026-09-01",
  dueDate: "2026-09-10",
  status,
});

describe("ConciliacaoSection", () => {
  it("diferencia baixa de conciliação bancária e não altera o lançamento", () => {
    render(
      <ConciliacaoSection
        contracts={[]}
        transactions={[
          transaction("paid", "Pago"),
          transaction("pending", "Pendente"),
          transaction("late", "Em Atraso"),
          transaction("reversed", "Estornado"),
        ]}
        charges={[]}
        transfers={[]}
        focusMode={false}
        conciliacaoSearch=""
        conciliacaoStatusFilter="Todos"
        conciliacaoStatusOpen={false}
        filtersDispatch={vi.fn()}
        setExportConfig={vi.fn()}
      />,
    );

    expect(screen.getByText("Conferência manual de baixas")).toBeInTheDocument();
    expect(screen.getAllByText("Baixado").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Aguardando baixa").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Vencido").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Encerrado").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Conciliar/i })).not.toBeInTheDocument();
    expect(screen.getByText(/não importa nem cruza extrato bancário/i)).toBeInTheDocument();
  });
});
