import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import api from "../../services/api";
import {
  managedBillService,
  type ManagedBill,
  type ManagedBillMutationResult,
} from "../../services/managedBill.service";
import { PermissionsContext } from "../../context/PermissionsContext";
import { getManagedBillActions, ManagedBillsPanel } from "./ManagedBillsPanel";

const approvedBill: ManagedBill = {
  id: "managed-bill-condominio",
  tenant_id: "imobiliaria-estrela",
  source_key: "managed-bill:charge-2026-08:item-condominio",
  source_transfer_id: "transfer-2026-08",
  source_charge_id: "charge-2026-08",
  charge_item_id: "item-condominio",
  contract_id: "ctr-palmeiras",
  property_id: "property-palmeiras",
  owner_id: "owner-marisa",
  component: "Condomínio",
  creditor_name: "Condomínio Palmeiras",
  description: "Condomínio de agosto/2026",
  amount_cents: 70_000,
  due_date: "2026-08-08",
  competence_month: "2026-08",
  status: "APPROVED",
  version: 2,
  reserved_by: "financeiro-1",
  reserved_at: "2026-08-01T10:00:00Z",
  approved_by: "financeiro-2",
  approved_at: "2026-08-05T10:00:00Z",
  evidence: [
    {
      kind: "approval_document",
      reference: "javascript:alert('não abrir')",
      actor: "financeiro-2",
      at: "2026-08-05T10:00:00Z",
    },
  ],
  history: [
    {
      action: "reserved",
      actor: "financeiro-1",
      at: "2026-08-01T10:00:00Z",
      version: 1,
    },
    {
      action: "approved",
      actor: "financeiro-2",
      at: "2026-08-05T10:00:00Z",
      version: 2,
      reference: "approval-batch-42",
    },
  ],
  created_at: "2026-08-01T10:00:00Z",
  updated_at: "2026-08-05T10:00:00Z",
};

const paidBill: ManagedBill = {
  ...approvedBill,
  status: "PAID",
  version: 3,
  payment_reference: "PIX-E2E-700",
  paid_by: "financeiro-3",
  paid_at: "2026-08-08T12:00:00Z",
  history: [
    ...approvedBill.history,
    {
      action: "paid",
      actor: "financeiro-3",
      at: "2026-08-08T12:00:00Z",
      version: 3,
      reference: "PIX-E2E-700",
    },
  ],
  updated_at: "2026-08-08T12:00:00Z",
};

const reservedBill: ManagedBill = {
  ...approvedBill,
  id: "managed-bill-iptu",
  source_key: "managed-bill:charge-2026-08:item-iptu",
  charge_item_id: "item-iptu",
  component: "IPTU",
  creditor_name: "Prefeitura Municipal",
  description: "IPTU de agosto/2026",
  amount_cents: 30_000,
  status: "RESERVED",
  version: 1,
  evidence: [],
  history: approvedBill.history.slice(0, 1),
  approved_by: undefined,
  approved_at: undefined,
};

const allManagedBillPermissions = ["finance:approve_transfer", "finance:write"];

const panelWithPermissions = (
  props: ComponentProps<typeof ManagedBillsPanel>,
  permissions: string[] = allManagedBillPermissions,
) => (
  <PermissionsContext.Provider
    value={{
      functionalRole: null,
      profile: null,
      permissions: new Set(permissions),
      can: (permissionId) => permissions.includes(permissionId),
      isLoading: false,
      refresh: async () => {},
    }}
  >
    <ManagedBillsPanel {...props} />
  </PermissionsContext.Provider>
);

const paidResult: ManagedBillMutationResult = {
  bill: paidBill,
  owner_balance_before: {
    total_cents: 560_000,
    reserved_cents: 100_000,
    blocked_cents: 0,
    available_cents: 460_000,
  },
  owner_balance_after: {
    total_cents: 490_000,
    reserved_cents: 30_000,
    blocked_cents: 0,
    available_cents: 460_000,
  },
  coverage_complete: true,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getManagedBillActions", () => {
  it("expõe somente as ações válidas em cada estado", () => {
    expect(getManagedBillActions("RESERVED")).toEqual(["approve", "cancel"]);
    expect(getManagedBillActions("APPROVED")).toEqual(["pay", "cancel"]);
    expect(getManagedBillActions("PAID")).toEqual(["reconcile"]);
    expect(getManagedBillActions("RECONCILED")).toEqual([]);
    expect(getManagedBillActions("CANCELLED")).toEqual([]);
  });
});

describe("ManagedBillsPanel", () => {
  it("paga R$ 700, mostra o impacto autoritativo e mantém a conta PAID, não RECONCILED", async () => {
    vi.spyOn(managedBillService, "list").mockResolvedValue({
      data: [approvedBill],
      meta: { total: 1, limit: 25, page: 1, totalPages: 1 },
    });
    const pay = vi.spyOn(managedBillService, "pay").mockResolvedValue(paidResult);
    const user = userEvent.setup();

    render(
      panelWithPermissions({
        contractId: "ctr-palmeiras",
        propertyLabels: { "property-palmeiras": "Rua das Palmeiras, 245" },
      }),
    );

    expect(await screen.findByText("Condomínio Palmeiras")).toBeInTheDocument();
    await user.click(screen.getByText("Trilha (2) · evidências (1)"));
    const opaqueReference = screen.getByText("Referência: javascript:alert('não abrir')");
    expect(opaqueReference).toBeInTheDocument();
    expect(opaqueReference.closest("a")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Registrar pagamento" }));

    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Referência do pagamento/i), "PIX-E2E-700");
    await user.click(within(dialog).getByRole("button", { name: "Registrar pagamento" }));

    await waitFor(() => {
      expect(pay).toHaveBeenCalledWith("managed-bill-condominio", {
        expected_version: 2,
        payment_reference: "PIX-E2E-700",
        proof_url: undefined,
      });
    });

    expect(await screen.findByText("Paga — aguardando conciliação")).toBeInTheDocument();
    expect(screen.getByText("PAID: pagamento registrado; ainda não conciliado.")).toBeInTheDocument();
    expect(screen.queryByText("Conciliada")).not.toBeInTheDocument();

    const before = screen.getByTestId("managed-bill-balance-before");
    const after = screen.getByTestId("managed-bill-balance-after");
    expect(before).toHaveTextContent(/Total\s*R\$ 5\.600,00/);
    expect(before).toHaveTextContent(/Reservado\s*R\$ 1\.000,00/);
    expect(before).toHaveTextContent(/Disponível\s*R\$ 4\.600,00/);
    expect(after).toHaveTextContent(/Total\s*R\$ 4\.900,00/);
    expect(after).toHaveTextContent(/Reservado\s*R\$ 300,00/);
    expect(after).toHaveTextContent(/Disponível\s*R\$ 4\.600,00/);
    expect(screen.getAllByText(/não representa saldo bancário/i).length).toBeGreaterThan(0);
  });

  it("mantém usuário somente leitura sem ações mutáveis", async () => {
    vi.spyOn(managedBillService, "list").mockResolvedValue({
      data: [approvedBill],
      meta: { total: 1, limit: 25, page: 1, totalPages: 1 },
    });

    render(panelWithPermissions({ contractId: "ctr-palmeiras" }, ["finance:read"]));

    expect(await screen.findByText("Condomínio Palmeiras")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Registrar pagamento" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancelar" })).not.toBeInTheDocument();
    expect(screen.getByText("Sem permissão para agir")).toBeInTheDocument();
  });

  it("mapeia aprovação e escrita para as mesmas permissões das rotas", async () => {
    vi.spyOn(managedBillService, "list").mockResolvedValue({
      data: [reservedBill],
      meta: { total: 1, limit: 25, page: 1, totalPages: 1 },
    });

    const { rerender } = render(
      panelWithPermissions({ contractId: "ctr-palmeiras" }, ["finance:approve_transfer"]),
    );

    expect(await screen.findByText("Prefeitura Municipal")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aprovar" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancelar" })).not.toBeInTheDocument();

    rerender(panelWithPermissions({ contractId: "ctr-palmeiras" }, ["finance:write"]));
    expect(screen.queryByRole("button", { name: "Aprovar" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeInTheDocument();
  });

  it("pagina no servidor, mostra o total e volta à primeira página ao trocar escopo ou busca", async () => {
    const list = vi.spyOn(managedBillService, "list").mockImplementation(async (params) => {
      const query = params ?? {};
      if (query.search) {
        return {
          data: [reservedBill],
          meta: { total: 1, limit: 25, page: 1, totalPages: 1 },
        };
      }
      if (query.offset === 25) {
        return {
          data: [reservedBill],
          meta: { total: 26, limit: 25, page: 2, totalPages: 2 },
        };
      }
      return {
        data: [approvedBill],
        meta: { total: 26, limit: 25, page: 1, totalPages: 2 },
      };
    });
    const user = userEvent.setup();

    const { rerender } = render(
      panelWithPermissions({ contractId: "ctr-palmeiras", search: "" }),
    );

    expect(await screen.findByText("26 contas administradas")).toBeInTheDocument();
    expect(list).toHaveBeenLastCalledWith({
      contract_id: "ctr-palmeiras",
      search: undefined,
      limit: 25,
      offset: 0,
    });
    expect(screen.getByText("Página 1 de 2")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Próxima" }));
    expect(await screen.findByText("Prefeitura Municipal")).toBeInTheDocument();
    expect(list).toHaveBeenLastCalledWith({
      contract_id: "ctr-palmeiras",
      search: undefined,
      limit: 25,
      offset: 25,
    });

    rerender(panelWithPermissions({ contractId: "ctr-novo", search: "" }));
    await waitFor(() => {
      expect(list).toHaveBeenLastCalledWith({
        contract_id: "ctr-novo",
        search: undefined,
        limit: 25,
        offset: 0,
      });
    });

    expect(await screen.findByText("Página 1 de 2")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Próxima" }));
    expect(await screen.findByText("Página 2 de 2")).toBeInTheDocument();
    rerender(panelWithPermissions({ contractId: "ctr-novo", search: "  IPTU  " }));
    await waitFor(() => {
      expect(list).toHaveBeenLastCalledWith({
        contract_id: "ctr-novo",
        search: "IPTU",
        limit: 25,
        offset: 0,
      });
    });
    expect(await screen.findByText("1 conta administrada")).toBeInTheDocument();
  });
});

describe("managedBillService", () => {
  it("envia somente o DTO versionado, sem header de idempotência não suportado", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: { data: paidResult } });

    await managedBillService.approve(approvedBill.id, { expected_version: 2 });
    await managedBillService.pay(approvedBill.id, {
      expected_version: 2,
      payment_reference: "PIX-E2E-700",
      proof_url: "https://files.example/proof.pdf",
    });
    await managedBillService.reconcile(approvedBill.id, {
      expected_version: 3,
      reconciliation_reference: "bank-transaction-700",
    });
    await managedBillService.cancel(approvedBill.id, {
      expected_version: 2,
      reason: "Documento emitido em duplicidade",
    });

    expect(post.mock.calls.map((call) => call[0])).toEqual([
      "/managed-bills/managed-bill-condominio/approve",
      "/managed-bills/managed-bill-condominio/pay",
      "/managed-bills/managed-bill-condominio/reconcile",
      "/managed-bills/managed-bill-condominio/cancel",
    ]);
    expect(post.mock.calls.map((call) => call[1])).toEqual([
      { expected_version: 2 },
      {
        expected_version: 2,
        payment_reference: "PIX-E2E-700",
        proof_url: "https://files.example/proof.pdf",
      },
      { expected_version: 3, reconciliation_reference: "bank-transaction-700" },
      { expected_version: 2, reason: "Documento emitido em duplicidade" },
    ]);

    expect(post.mock.calls.every((call) => call.length === 2)).toBe(true);
  });
});
