import { describe, expect, it } from "vitest";

import { ContractStatus, type Contract } from "../../contracts/types";
import type { Lead, Property } from "../../data";
import type { Commission } from "../../services/commission.service";
import type { OwnerTransfer } from "../../services/transfer.service";
import type { TransactionDTO } from "../../services/transaction.service";
import { mapLancamentos } from "./mappers";
import { enrichLancamentos, groupEconomicOperations, sortLancamentosForOperations } from "./presentation";

const contract = {
  id: "contract-sale",
  display_id: "CTR-42",
  deal_id: "deal-1",
  status: ContractStatus.ACTIVE,
  content: "",
  signatories: [],
  start_date: "2026-08-01",
  type: "sale",
  property_id: "property-1",
  client: "Comprador Exemplo",
  created_at: "2026-08-01T10:00:00Z",
  updated_at: "2026-08-01T10:00:00Z",
  tenant_id: "tenant-1",
} as Contract;

const property = { id: "property-1", title: "Casa Jardins" } as Property;
const leads = [{ id: "owner-1", name: "Marisa Silva" }] as Lead[];

const transaction: TransactionDTO = {
  id: "transaction-sale",
  contract_id: contract.id,
  deal_id: "deal-1",
  type: "receita",
  description: "Recebimento da venda",
  value: 980000,
  date: "2026-08-28T10:00:00Z",
  status: "PAID",
  tenant_id: "tenant-1",
  created_at: "2026-08-28T10:00:00Z",
  updated_at: "2026-08-28T10:00:00Z",
  operation_id: "ledger-batch-sale",
  economic_breakdown: {
    flow: "sale",
    gross_cents: 98000000,
    commission_pool_cents: 5880000,
    commission_payable_cents: 3528000,
    partner_payable_cents: 0,
    agency_retained_cents: 2352000,
    owner_payable_cents: 92120000,
    discount_cents: 0,
  },
};

const transfer: OwnerTransfer = {
  id: "transfer-sale",
  tenant_id: "tenant-1",
  contract_id: contract.id,
  owner_id: "owner-1",
  property_id: property.id,
  reference_month: "2026-08",
  settlement_type: "sale",
  gross_rent: 980000,
  admin_fee_percent: 0,
  admin_fee_amount: 0,
  maintenance_deductions: 0,
  other_deductions: 0,
  net_amount: 921200,
  status: "PENDING",
  created_at: "2026-08-28T10:01:00Z",
  updated_at: "2026-08-28T10:01:00Z",
};

const commission: Commission = {
  id: "commission-1",
  deal_id: "deal-1",
  contract_id: contract.id,
  broker_id: "broker-1",
  role: "fechamento",
  amount: 23520,
  currency: "BRL",
  status: "PENDING",
  tenant_id: "tenant-1",
  created_at: "2026-08-28T10:02:00Z",
  updated_at: "2026-08-28T10:02:00Z",
};

describe("lancamentos presentation", () => {
  it("resolve nomes e reúne venda, comissão e repasse no mesmo evento econômico", () => {
    const enriched = enrichLancamentos(
      mapLancamentos({ transactions: [transaction], transfers: [transfer], commissions: [commission] }),
      { contracts: [contract], properties: [property], leads, agents: [{ id: "broker-1", name: "Bruno Lima", role: "broker" }] },
    );

    expect(enriched.find((item) => item.kind === "transfer")?.counterparty.label).toBe("Marisa Silva");
    expect(enriched.find((item) => item.kind === "commission")?.counterparty.label).toBe("Bruno Lima");
    expect(new Set(enriched.map((item) => item.presentation?.operation_key))).toEqual(
      new Set(["contract:contract-sale:sale"]),
    );

    const operations = groupEconomicOperations(enriched);
    expect(operations).toHaveLength(1);
    expect(operations[0].title).toBe("Venda · Casa Jardins");
    expect(operations[0].items).toHaveLength(3);
    expect(operations[0].breakdown).toMatchObject({
      gross: 980000,
      ownerPayable: 921200,
      commissionPayable: 35280,
      agencyRevenue: 23520,
    });
  });

  it("ordena vencidos e pendências antes do histórico concluído", () => {
    const rows = mapLancamentos({
      transactions: [
        { ...transaction, id: "paid", status: "PAID", economic_breakdown: undefined },
        { ...transaction, id: "pending", status: "PENDING", economic_breakdown: undefined },
        { ...transaction, id: "late", status: "OVERDUE", economic_breakdown: undefined },
      ],
    });
    expect(sortLancamentosForOperations(rows).map((item) => item.id)).toEqual(["late", "pending", "paid"]);
  });
});
