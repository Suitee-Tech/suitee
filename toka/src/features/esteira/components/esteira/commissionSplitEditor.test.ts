import { describe, expect, it } from "vitest";

import type { BrokerParticipation } from "../../../../shared/services/deal.service";
import {
  buildCommissionSplitEditorRows,
  evaluateCommissionSplitRows,
  serializeCommissionSplitRows,
} from "./commissionSplitEditor";

const EXISTING_WITH_DUPLICATE_ROLE: BrokerParticipation[] = [
  { broker_id: "broker-captador-1", role: "captador", percentage: 20 },
  { broker_id: "broker-captador-2", role: "captador", percentage: 10 },
  { broker_id: "broker-visitador", role: "visitador", percentage: 20 },
  { broker_id: "broker-fechamento", role: "fechamento", percentage: 50 },
];

describe("commissionSplitEditor", () => {
  it("preserva todas as participações com o mesmo papel e cria defaults apenas para papéis ausentes", () => {
    const rows = buildCommissionSplitEditorRows(
      EXISTING_WITH_DUPLICATE_ROLE,
      { co_captador: 15, atendente: 10 },
    );

    expect(rows.filter((row) => row.role === "captador")).toEqual([
      expect.objectContaining({
        brokerId: "broker-captador-1",
        percentage: 20,
      }),
      expect.objectContaining({
        brokerId: "broker-captador-2",
        percentage: 10,
      }),
    ]);
    expect(rows.filter((row) => row.role === "co_captador")).toEqual([
      expect.objectContaining({ brokerId: "", percentage: 0 }),
    ]);
    expect(rows).toHaveLength(7);
    expect(serializeCommissionSplitRows(rows)).toEqual(EXISTING_WITH_DUPLICATE_ROLE);
  });

  it("compara cada beneficiário duplicado sem confundir participantes do mesmo papel", () => {
    const rows = buildCommissionSplitEditorRows(
      EXISTING_WITH_DUPLICATE_ROLE,
      {},
    );

    expect(
      evaluateCommissionSplitRows(rows, EXISTING_WITH_DUPLICATE_ROLE, {}),
    ).toMatchObject({
      sumOk: true,
      hasEmptyBroker: false,
      hasRowsChanged: false,
      canSaveWithoutCommissionChange: false,
    });

    const changedRows = rows.map((row) =>
      row.rowKey === "existing:captador:1"
        ? { ...row, brokerId: "broker-captador-3" }
        : row,
    );

    expect(
      evaluateCommissionSplitRows(
        changedRows,
        EXISTING_WITH_DUPLICATE_ROLE,
        {},
      ),
    ).toMatchObject({
      sumOk: true,
      hasEmptyBroker: false,
      hasRowsChanged: true,
      canSaveWithoutCommissionChange: true,
    });
  });

  it("habilita o save de um deal novo quando apenas os corretores dos defaults são escolhidos", () => {
    const initialRows = buildCommissionSplitEditorRows([], {});
    const rowsWithBrokers = initialRows.map((row) =>
      row.percentage > 0
        ? { ...row, brokerId: `broker-${row.role}` }
        : row,
    );

    expect(
      evaluateCommissionSplitRows(rowsWithBrokers, [], {}),
    ).toMatchObject({
      sum: 100,
      sumOk: true,
      hasEmptyBroker: false,
      hasRowsChanged: true,
      canSaveWithoutCommissionChange: true,
    });
    expect(serializeCommissionSplitRows(rowsWithBrokers)).toEqual([
      { broker_id: "broker-captador", role: "captador", percentage: 30 },
      { broker_id: "broker-visitador", role: "visitador", percentage: 20 },
      { broker_id: "broker-fechamento", role: "fechamento", percentage: 50 },
    ]);
  });

  it("serializa o remainder da imobiliária sem inventar um broker favorecido", () => {
    const initialRows = buildCommissionSplitEditorRows([], {
      captador: 30,
      fechamento: 50,
      imobiliaria: 20,
    });
    const rows = initialRows.map((row) =>
      row.role !== "imobiliaria" && row.percentage > 0
        ? { ...row, brokerId: `broker-${row.role}` }
        : row,
    );

    expect(evaluateCommissionSplitRows(rows, [], {})).toMatchObject({
      sum: 100,
      sumOk: true,
      hasEmptyBroker: false,
      hasDuplicateParticipant: false,
    });
    expect(serializeCommissionSplitRows(rows)).toContainEqual({
      broker_id: "",
      role: "imobiliaria",
      percentage: 20,
    });
  });

  it("bloqueia o mesmo corretor repetido na mesma função", () => {
    const rows = buildCommissionSplitEditorRows(EXISTING_WITH_DUPLICATE_ROLE, {}).map(
      (row) =>
        row.role === "captador"
          ? { ...row, brokerId: "broker-repetido" }
          : row,
    );

    expect(
      evaluateCommissionSplitRows(rows, EXISTING_WITH_DUPLICATE_ROLE, {}),
    ).toMatchObject({
      hasDuplicateParticipant: true,
      canSaveWithoutCommissionChange: false,
    });
  });
});
