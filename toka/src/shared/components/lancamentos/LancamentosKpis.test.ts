import { describe, expect, it } from "vitest";

import { mapLancamentos } from "../../lib/lancamentos/mappers";
import type { Commission } from "../../services/commission.service";
import type { TransactionDTO } from "../../services/transaction.service";
import { classifyLancamentos } from "./LancamentosKpis";

const commission: Commission & { source_event_id: string } = {
  id: "commission-1",
  deal_id: "deal-1",
  broker_id: "broker-1",
  role: "fechamento",
  percentage: 50,
  amount: 500,
  currency: "BRL",
  status: "PENDING",
  contract_id: "contract-1",
  source_event_id: "284a8ad8-5119-5e6d-bf88-829be78df99b",
  tenant_id: "tenant-1",
  created_at: "2026-08-06T10:00:00Z",
  updated_at: "2026-08-06T10:00:00Z",
};

const ledgerTransaction: TransactionDTO & { source_event_id: string } = {
  id: "transaction-1",
  contract_id: "contract-1",
  type: "comissao",
  description: "Comissão - fechamento (50.0%)",
  value: 500,
  date: "2026-08-06T10:00:00Z",
  status: "Pendente",
  category: "Comissão",
  source_event_id: "d670b8e8-c7b2-57d7-9b35-218216f23c29",
  tenant_id: "tenant-1",
  created_at: "2026-08-06T10:00:00Z",
  updated_at: "2026-08-06T10:00:00Z",
};

describe("classifyLancamentos", () => {
  it("classifies an open commission as A PAGAR, not A RECEBER", () => {
    const reconciled = mapLancamentos({
      commissions: [commission],
      transactions: [ledgerTransaction],
    });
    const result = classifyLancamentos(reconciled);

    expect(reconciled).toHaveLength(1);
    expect(result.aPagar).toEqual({ count: 1, amount: 500 });
    expect(result.aReceber).toEqual({ count: 0, amount: 0 });
  });
});
