import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Regressão de mobile: as duas linhas do cabeçalho de Leads agrupam
// (`flex`) o toggle de visualização + botões de ação e o toggle de origem +
// três selects. Sem `flex-wrap`, a largura mínima da linha (os selects são
// `w-full` no mobile e os botões têm rótulos longos) ultrapassava a viewport
// e empurrava o `<main className="overflow-auto">` do layout: a página
// inteira ganhava scroll horizontal — inclusive o título e a lista — embora
// o kanban já role dentro do próprio board.
//
// O invariante é lido do arquivo porque nenhum teste de componente enxerga a
// largura mínima de uma linha flex no layout do navegador.

const source = readFileSync(join(__dirname, "Leads.tsx"), "utf8");

describe("cabeçalho de Leads no mobile", () => {
  it("a linha de ações (toggle + botões) quebra em vez de vazar", () => {
    expect(
      source.includes("flex flex-wrap items-center gap-3 w-full sm:w-auto"),
      "a linha de ações perdeu o flex-wrap (volta o scroll horizontal do body no mobile)",
    ).toBe(true);
  });

  it("a linha de filtros (abas + selects) quebra em vez de vazar", () => {
    expect(
      source.includes("flex flex-wrap items-center gap-2 w-full sm:w-auto"),
      "a linha de filtros perdeu o flex-wrap (volta o scroll horizontal do body no mobile)",
    ).toBe(true);
  });
});
