import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ContractStatus, type Contract } from "../../contracts/types";
import { utilityAccountService, type UtilityAccount } from "../../services/utilityAccount.service";
import { ContasSection } from "./ContasSection";

vi.mock("../../components/finance/ManagedBillsPanel", () => ({
  ManagedBillsPanel: () => <div data-testid="managed-bills-stub" />,
}));

const activeContract: Contract = {
  id: "ctr-acc-1",
  deal_id: "deal-1",
  property_id: "prop-1",
  property_title: "Ed. Horizonte Ap 101",
  tenant_id: "tenant-1",
  client: "João Locatário",
  type: "locacao",
  content: "",
  value: 3000,
  status: ContractStatus.ACTIVE,
  start_date: "2026-01-01T00:00:00Z",
  signatories: [],
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const accounts: UtilityAccount[] = [
  {
    id: "ua-auto",
    tenant_id: "tenant-1",
    contract_id: "ctr-acc-1",
    property_id: "prop-1",
    type: "ENERGIA",
    provider: "Enel Auto",
    account_number: "111",
    responsible_party: "TENANT",
    estimated_amount_cents: 25000,
    auto_pay_enabled: true,
    billing_mode: "VARIABLE_SEPARATE",
    status: "ACTIVE",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "ua-manual",
    tenant_id: "tenant-1",
    contract_id: "ctr-acc-1",
    property_id: "prop-1",
    type: "SEGURO",
    provider: "Porto Seguro Manual",
    account_number: "222",
    responsible_party: "AGENCY",
    estimated_amount_cents: 8000,
    auto_pay_enabled: false,
    billing_mode: "BUNDLED",
    bundled_item_key: "seguro_fianca",
    apply_pro_rata: false,
    status: "ACTIVE",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

describe("ContasSection", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(utilityAccountService, "list").mockResolvedValue(accounts);
  });

  it("filtra pelas abas Todas, Com débito e Manuais e exibe billing_mode e responsável", async () => {
    const user = userEvent.setup();
    render(
      <ContasSection
        contracts={[activeContract]}
        selectedContractId="ctr-acc-1"
        focusMode={false}
        contasSearch=""
        filtersDispatch={vi.fn()}
        setExportConfig={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getAllByText("Inclusa no aluguel").length).toBeGreaterThan(0));
    expect(screen.getAllByText("Imobiliária").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("tab", { name: /Com débito \(1\)/i }));
    expect(screen.getAllByText("Luz").length).toBeGreaterThan(0);
    expect(screen.queryByText("Inclusa no aluguel")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Manuais \(1\)/i }));
    expect(screen.getAllByText("Inclusa no aluguel").length).toBeGreaterThan(0);
    expect(screen.queryByText("Variável separada")).not.toBeInTheDocument();
  });
});
