import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { TransactionDTO } from "../services/transaction.service";
import { FinanceProvider, useFinanceContext } from "./FinanceContext";

const mocks = vi.hoisted(() => ({
  transactionGetAll: vi.fn(),
  transactionUpdate: vi.fn(),
  transferGetAll: vi.fn(),
  appendAuditLogEntry: vi.fn(),
  toastError: vi.fn(),
  can: vi.fn((permission: string) => permission === "finance:read"),
}));

vi.mock("./AuthContext", () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { current_company_id: "company-1" },
  }),
}));

vi.mock("./PermissionsContext", () => ({
  usePermissionsContext: () => ({
    can: mocks.can,
    isLoading: false,
  }),
}));

vi.mock("./AuditLogContext", () => ({
  useAuditLogContext: () => ({
    appendAuditLogEntry: mocks.appendAuditLogEntry,
  }),
}));

vi.mock("../hooks/useDataChangeRefresh", () => ({
  useDataChangeRefresh: vi.fn(),
}));

vi.mock("../services/transaction.service", () => ({
  transactionService: {
    getAll: mocks.transactionGetAll,
    update: mocks.transactionUpdate,
  },
}));

vi.mock("../services/transfer.service", () => ({
  transferService: {
    getAll: mocks.transferGetAll,
  },
}));

vi.mock("sonner", () => ({
  toast: {
    error: mocks.toastError,
    success: vi.fn(),
  },
}));

const transactionDto = (
  overrides: Partial<TransactionDTO> = {},
): TransactionDTO => ({
  id: "tx-1",
  contract_id: "contract-1",
  type: "receita",
  description: "Aluguel",
  value: 1200,
  date: "2026-07-01",
  status: "Pendente",
  tenant_id: "company-1",
  created_at: "2026-07-01T00:00:00Z",
  updated_at: "2026-07-01T00:00:00Z",
  ...overrides,
});

let finance: ReturnType<typeof useFinanceContext>;

function CaptureFinanceContext({ children }: { children?: ReactNode }) {
  finance = useFinanceContext();
  return children ?? null;
}

describe("FinanceContext.updateTransaction", () => {
  beforeEach(() => {
    mocks.transactionGetAll.mockReset();
    mocks.transactionUpdate.mockReset();
    mocks.transferGetAll.mockReset();
    mocks.appendAuditLogEntry.mockReset();
    mocks.toastError.mockReset();
    mocks.can.mockClear();

    mocks.transactionGetAll.mockResolvedValue({ data: [transactionDto()] });
    mocks.transferGetAll.mockResolvedValue({ data: [] });
  });

  it("reconcilia o estado otimista com a resposta persistida", async () => {
    mocks.transactionUpdate.mockResolvedValue({
      data: transactionDto({
        description: "Aluguel confirmado pelo servidor",
        value: 1250,
      }),
    });

    render(
      <FinanceProvider>
        <CaptureFinanceContext />
      </FinanceProvider>,
    );

    await waitFor(() => expect(finance.transactions).toHaveLength(1));

    await act(async () => {
      await finance.updateTransaction("tx-1", {
        description: "Alteração local",
        value: 1300,
      });
    });

    expect(finance.transactions[0]).toMatchObject({
      description: "Aluguel confirmado pelo servidor",
      value: 1250,
    });
    expect(mocks.appendAuditLogEntry).toHaveBeenCalledTimes(1);
  });

  it("propaga a falha, desfaz o estado otimista e reconcilia com o servidor", async () => {
    let rejectUpdate!: (error: Error) => void;
    mocks.transactionUpdate.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectUpdate = reject;
        }),
    );

    render(
      <FinanceProvider>
        <CaptureFinanceContext />
      </FinanceProvider>,
    );

    await waitFor(() => expect(finance.transactions[0]?.description).toBe("Aluguel"));
    await waitFor(() => expect(finance.loading.transactions).toBe(false));

    let updatePromise!: Promise<boolean>;
    act(() => {
      updatePromise = finance.updateTransaction("tx-1", {
        description: "Alteração otimista",
      });
    });

    await waitFor(() =>
      expect(finance.transactions[0]?.description).toBe("Alteração otimista"),
    );

    const failure = new Error("backend indisponível");
    await act(async () => {
      rejectUpdate(failure);
      await expect(updatePromise).rejects.toBe(failure);
    });

    await waitFor(() => expect(finance.transactions[0]?.description).toBe("Aluguel"));
    expect(mocks.transactionGetAll).toHaveBeenCalledTimes(2);
    expect(mocks.toastError).toHaveBeenCalledWith("Erro ao atualizar transação.");
    expect(mocks.appendAuditLogEntry).not.toHaveBeenCalled();
  });
});
