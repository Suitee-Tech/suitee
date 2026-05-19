// inspectionDiff.ts — função pura de pareamento + classificação para
// o componente `InspectionDiff` (issue #434). Mantida em arquivo
// separado pra ser testada sem depender de DOM/canvas.
//
// O diff casa Findings entre uma vistoria ENTRY e uma EXIT do mesmo
// contrato e devolve pares anotados com o "status de mudança" (piorou /
// inalterado / melhorou). É a base do cálculo de multa: itens em
// `worsened` sugerem danos atribuíveis ao inquilino.

import type { Finding } from "../../services/inspection.service";

// Status do par no diff. As palavras refletem a perspectiva do
// proprietário (piorou = perda pra ele; melhorou = ganho — manutenção
// entre vistorias).
export type DiffStatus =
  | "worsened" // entry tinha condição melhor que exit
  | "unchanged" // mesma condição
  | "improved" // exit é melhor (raro; reformas durante o contrato)
  | "missing_in_exit" // ENTRY tem o item mas EXIT esqueceu/excluiu
  | "added_in_exit"; // EXIT tem item novo que não estava na ENTRY

export interface DiffPair {
  /** Chave estável `room::description` em lowercase para usar de React key. */
  key: string;
  /** Cômodo (sempre presente, vem do entry ou do exit). */
  room: string;
  /** Descrição do item (sempre presente). */
  description: string;
  entry?: Finding;
  exit?: Finding;
  status: DiffStatus;
}

// Pesos pra classificar a evolução. Ordem crítica: o valor maior é
// "melhor" (Ótimo > Bom > Regular > Ruim > Danificado). String vazia
// = condição não preenchida → menor que tudo, pra que comparações
// fiquem deterministicamente "piorou" quando uma das pontas omite.
const CONDITION_RANK: Record<string, number> = {
  "Ótimo": 5,
  "Bom": 4,
  "Regular": 3,
  "Ruim": 2,
  "Danificado": 1,
  "": 0,
};

export function rankOf(condition: string | undefined): number {
  if (!condition) return 0;
  return CONDITION_RANK[condition] ?? 0;
}

/**
 * Empareia findings de ENTRY e EXIT pelo par (room, description) em
 * lowercase + trim. Ordem do resultado: cômodos em ordem alfabética,
 * dentro de cada cômodo pela ordem original em ENTRY (depois EXIT,
 * para itens que só apareceram na saída).
 */
export function diffInspections(entryFindings: Finding[], exitFindings: Finding[]): DiffPair[] {
  // Index ENTRY por chave normalizada para lookup O(1) no cruzamento.
  const entryByKey = new Map<string, { f: Finding; matched: boolean }>();
  const entryOrderByRoom = new Map<string, string[]>(); // room → keys na ordem

  for (const f of entryFindings) {
    const key = makeKey(f);
    if (!entryByKey.has(key)) {
      entryByKey.set(key, { f, matched: false });
      const arr = entryOrderByRoom.get(normRoom(f.room)) || [];
      arr.push(key);
      entryOrderByRoom.set(normRoom(f.room), arr);
    }
  }

  // Walk EXIT, batendo contra ENTRY e marcando matched.
  const pairs: DiffPair[] = [];
  const exitOnlyByRoom = new Map<string, DiffPair[]>();

  for (const ef of exitFindings) {
    const key = makeKey(ef);
    const found = entryByKey.get(key);
    if (found) {
      found.matched = true;
      pairs.push({
        key,
        room: found.f.room || ef.room,
        description: found.f.description || ef.description,
        entry: found.f,
        exit: ef,
        status: classify(found.f, ef),
      });
    } else {
      // EXIT-only: item novo que apareceu só na saída → danos novos.
      const room = normRoom(ef.room);
      const p: DiffPair = {
        key,
        room: ef.room,
        description: ef.description,
        exit: ef,
        status: "added_in_exit",
      };
      const arr = exitOnlyByRoom.get(room) || [];
      arr.push(p);
      exitOnlyByRoom.set(room, arr);
    }
  }

  // ENTRY que não bateu com EXIT — item removido/esquecido na saída.
  for (const [key, { f, matched }] of entryByKey) {
    if (matched) continue;
    pairs.push({
      key,
      room: f.room,
      description: f.description,
      entry: f,
      status: "missing_in_exit",
    });
  }

  // Anexa os exit-only (depois dos pares + missing_in_exit), agrupados
  // pelo room do exit para manter o "feel" de checklist.
  for (const arr of exitOnlyByRoom.values()) {
    pairs.push(...arr);
  }

  // Ordenação final: room alfabético, depois pela ordem original em
  // ENTRY (quando aplicável), exit-only/missing por último dentro do
  // cômodo. Stable sort do JavaScript preserva a ordem dos empates.
  pairs.sort((a, b) => {
    const cmp = normRoom(a.room).localeCompare(normRoom(b.room), "pt-BR");
    if (cmp !== 0) return cmp;
    // Itens com pair ENTRY antes; usa o índice do ENTRY pra preservar
    // a ordem que o inspetor digitou.
    const ai = indexInEntry(entryOrderByRoom, a);
    const bi = indexInEntry(entryOrderByRoom, b);
    return ai - bi;
  });

  return pairs;
}

function indexInEntry(orderByRoom: Map<string, string[]>, pair: DiffPair): number {
  const arr = orderByRoom.get(normRoom(pair.room));
  if (!arr) return Number.MAX_SAFE_INTEGER;
  const idx = arr.indexOf(pair.key);
  return idx >= 0 ? idx : Number.MAX_SAFE_INTEGER;
}

function makeKey(f: Finding): string {
  return `${normRoom(f.room)}::${(f.description || "").trim().toLowerCase()}`;
}

function normRoom(room: string | undefined): string {
  return (room || "").trim().toLowerCase();
}

function classify(entry: Finding, exit: Finding): DiffStatus {
  const a = rankOf(entry.condition);
  const b = rankOf(exit.condition);
  if (a > b) return "worsened";
  if (a < b) return "improved";
  return "unchanged";
}

// ─────────────────────────── Summary stats ─────────────────────────

export interface DiffSummary {
  worsened: number;
  unchanged: number;
  improved: number;
  missingInExit: number;
  addedInExit: number;
  total: number;
}

/** Conta cada categoria. Útil para o card "Sumário do diff". */
export function summarize(pairs: DiffPair[]): DiffSummary {
  const s: DiffSummary = {
    worsened: 0,
    unchanged: 0,
    improved: 0,
    missingInExit: 0,
    addedInExit: 0,
    total: pairs.length,
  };
  for (const p of pairs) {
    switch (p.status) {
      case "worsened":
        s.worsened++;
        break;
      case "unchanged":
        s.unchanged++;
        break;
      case "improved":
        s.improved++;
        break;
      case "missing_in_exit":
        s.missingInExit++;
        break;
      case "added_in_exit":
        s.addedInExit++;
        break;
    }
  }
  return s;
}

/** Agrupa por cômodo preservando a ordem de DiffPair[]. */
export function groupByRoom(pairs: DiffPair[]): Array<{ room: string; pairs: DiffPair[] }> {
  const groups: Array<{ room: string; pairs: DiffPair[] }> = [];
  const byRoom = new Map<string, number>();
  for (const p of pairs) {
    const r = (p.room || "").trim() || "(sem cômodo)";
    if (!byRoom.has(r)) {
      byRoom.set(r, groups.length);
      groups.push({ room: r, pairs: [] });
    }
    groups[byRoom.get(r)!].pairs.push(p);
  }
  return groups;
}
