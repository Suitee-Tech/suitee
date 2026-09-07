import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TransactionDetailSlideover } from "./TransactionDetailSlideover";

const baseTransaction = {
  id: "tx-1",
  status: "Pendente",
  valor: 1_000,
  desc: "Recebimento manual",
  contractId: "contract-1",
  data: "06/09/2026",
};

const renderSlideover = (transaction: Record<string, unknown>, overrides: Record<string, unknown> = {}) => {
  const onRegisterPayment = vi.fn();
  render(
    <TransactionDetailSlideover
      transaction={transaction}
      isExpanded={false}
      onToggleExpand={vi.fn()}
      onClose={vi.fn()}
      onRegisterPayment={onRegisterPayment}
      {...overrides}
    />,
  );
  return onRegisterPayment;
};

describe("TransactionDetailSlideover", () => {
  it("não oferece baixa para documento cujo vínculo está a apurar", () => {
    renderSlideover({ ...baseTransaction, _includedInTotals: false });

    expect(screen.queryByRole("button", { name: /Registrar pagamento/i })).not.toBeInTheDocument();
  });

  it("oferece baixa para recebível independente em aberto", () => {
    const onRegisterPayment = renderSlideover(baseTransaction);

    fireEvent.click(screen.getByRole("button", { name: /Registrar pagamento/i }));
    expect(onRegisterPayment).toHaveBeenCalledWith(baseTransaction);
  });

  it("permite tornar o detalhe canônico de repasse explicitamente somente leitura", () => {
    renderSlideover(baseTransaction, {
      title: "Detalhes do repasse",
      canRegisterPayment: false,
      operationalNotice: "A apurar: vínculo econômico ainda não conciliado.",
    });

    expect(screen.getByRole("heading", { name: "Detalhes do repasse" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/A apurar/);
    expect(screen.queryByRole("button", { name: /Registrar pagamento/i })).not.toBeInTheDocument();
  });
});
